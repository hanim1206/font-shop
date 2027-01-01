// 관리자 환불: 요청을 먼저 적고 → 토스에 취소를 보내고 → 항목·재고·주문 상태에 반영한다.
import "server-only";
import { getOrderByNo, getOrderItems, logEvent, shippingStatus, type Order } from "../orders";
import { syncPayment } from "../payment-sync";
import { quoteRefund, type RefundChoice, type RefundItem, type RefundOrder } from "../refund";
import { supabaseAdmin } from "../supabase/admin";
import type { Tables } from "../supabase/database.types";
import { cancelPayment, getPayment } from "../toss";

export type RefundResult = { ok: true; amount: number } | { ok: false; error: string };
const RETRY_DAYS = 14; // 토스는 같은 Idempotency-Key 를 15일 동안만 기억한다

export async function refundContext(order: Order): Promise<{ order: RefundOrder; items: RefundItem[]; pending: Tables<"refund_requests"> | null; downloads: number }> {
  const db = supabaseAdmin();
  const [items, refunds, requests, downloads] = await Promise.all([
    getOrderItems(order.order_no),
    db.from("refunds").select("tax_free_amount").eq("order_no", order.order_no),
    db.from("refund_requests").select().eq("order_no", order.order_no).neq("status", "failed"),
    db.from("downloads").select("id", { count: "exact", head: true }).eq("order_no", order.order_no),
  ]);
  const error = refunds.error ?? requests.error ?? downloads.error;
  if (error) throw new Error(`refundContext: ${error.message}`);
  return {
    order: {
      kind: order.kind,
      amount: order.amount,
      refunded: order.refunded_amount,
      taxFree: order.tax_free_amount,
      refundedTaxFree: refunds.data!.reduce((s, r) => s + r.tax_free_amount, 0),
      shippingFee: order.shipping_fee,
      shippingRefunded: requests.data!.some((r) => r.status === "done" && r.include_shipping),
    },
    items: items.map((i) => ({ id: i.id, name: i.item_name, price: i.unit_price, left: i.quantity - i.refunded_quantity, taxFree: i.tax_free })),
    pending: requests.data!.find((r) => r.status === "pending") ?? null,
    downloads: downloads.count ?? 0,
  };
}

export async function refundOrder(input: {
  orderNo: number;
  choice: RefundChoice;
  reason: string;
  restock: boolean;
  /** 화면을 연 뒤 다른 환불이 끝났는지 본다 */
  seenRefunded: number;
  /** 이미 내려받은 폰트라는 경고를 확인했는지 */
  downloadedOk: boolean;
  by: string;
}): Promise<RefundResult> {
  const fail = (error: string): RefundResult => ({ ok: false, error });
  const order = await getOrderByNo(input.orderNo);
  if (!order || order.status !== "PAID" || !order.payment_key) return fail("결제가 끝난 주문만 환불할 수 있어요.");
  const reason = input.reason.trim();
  if (!reason || reason.length > 200) return fail("환불 사유를 200자 안으로 적어 주세요.");
  const changed = "그 사이 환불 내역이 바뀌었어요. 새로고침한 뒤 다시 해 주세요.";
  if (order.refunded_amount !== input.seenRefunded) return fail(changed);
  const ctx = await refundContext(order);
  if (ctx.pending) return fail("끝나지 않은 환불이 있어요. 먼저 그 결과를 확인해 주세요.");
  if (order.kind === "font" && ctx.downloads > 0 && !input.downloadedOk) return fail("이미 내려받은 주문이에요. 그래도 환불하려면 확인란을 체크해 주세요.");
  const quote = quoteRefund(ctx.order, ctx.items, input.choice);
  if ("error" in quote) return fail(quote.error);

  const db = supabaseAdmin();
  const { data: req, error } = await db.from("refund_requests").insert({
    order_no: order.order_no,
    amount: quote.amount,
    tax_free_amount: quote.taxFreeAmount,
    items: quote.items,
    include_shipping: quote.includeShipping,
    deduction: quote.deduction,
    // 아직 안 보낸 책은 늘 재고로 돌린다. 보낸 책은 돌려받아 다시 팔 수 있을 때만 관리자가 고른다
    restock: order.kind === "book" && ((await shippingStatus(order.order_no)) === "preparing" || input.restock),
    reason,
    requested_by: input.by,
  }).select().single();
  if (error?.code === "23505") return fail("다른 환불이 진행 중이에요. 잠시 뒤 새로고침해 주세요.");
  if (error) throw new Error(`refund_requests: ${error.message}`);

  // 계산하고 적는 사이에 다른 환불이 끝났으면 보내지 않는다
  const now = await getOrderByNo(order.order_no);
  if (now?.status !== "PAID" || now.refunded_amount !== order.refunded_amount) {
    await closeFailed(req.id, "changed before send");
    return fail(changed);
  }
  return send(now, req);
}

/** 응답을 못 받은 환불을 같은 키로 다시 보낸다. 토스가 이미 처리했으면 처음 결과가 돌아온다. */
export async function retryRefund(orderNo: number): Promise<RefundResult> {
  const order = await getOrderByNo(orderNo);
  if (!order) return { ok: false, error: "주문을 찾지 못했어요." };
  const { pending } = await refundContext(order);
  if (!pending) return { ok: false, error: "끝나지 않은 환불이 없어요. 새로고침해 주세요." };
  if (Date.now() - Date.parse(pending.created_at) > RETRY_DAYS * 86400_000)
    return { ok: false, error: "너무 오래된 요청이라 다시 보내면 두 번 환불될 수 있어요. 토스 상점관리자에서 확인해 주세요." };
  return send(order, pending);
}

async function send(order: Order, req: Tables<"refund_requests">): Promise<RefundResult> {
  const result = await cancelPayment(order.payment_key!, {
    cancelReason: req.reason,
    cancelAmount: req.amount,
    // 면세 금액은 복합과세 상점에서만 쓰인다. 면세 상품이 있는 주문에만 보낸다 (결제할 때와 같게)
    ...(order.tax_free_amount > 0 ? { taxFreeAmount: req.tax_free_amount } : {}),
  }, `refund-${req.id}`);

  if (!result.ok) {
    // 응답을 못 받았거나 토스 쪽 오류면 돈이 나갔는지 알 수 없다. 요청을 열어 두고 다시 확인하게 한다
    if (result.status === 0 || result.status >= 500) {
      await supabaseAdmin().from("refund_requests").update({ error: result.error.code }).eq("id", req.id).eq("status", "pending");
      await logEvent(order.order_no, "refund_unknown", result.error.code);
      return { ok: false, error: "토스의 답을 받지 못해 환불됐는지 아직 몰라요. ‘결과 다시 확인’을 눌러 주세요. 두 번 환불되지는 않아요." };
    }
    await closeFailed(req.id, `${result.error.code}: ${result.error.message}`);
    await logEvent(order.order_no, "refund_failed", result.error.code);
    // 토스 상점관리자에서 먼저 취소한 경우처럼 우리 기록이 늦었을 수 있으니 맞춰 둔다
    const fresh = await getPayment(order.payment_key!);
    if (fresh.ok) await syncPayment(order, fresh.payment);
    return { ok: false, error: `환불하지 못했어요: ${result.error.message}` };
  }

  const { error } = await supabaseAdmin().rpc("finish_refund", { p_id: req.id });
  if (error) throw new Error(`finish_refund: ${error.message}`);
  await logEvent(order.order_no, "refund_by_admin", `${req.amount} · ${req.requested_by}`);
  // 재전송의 답은 처음 취소한 때의 상태라서, 지금 상태를 다시 물어본다
  const fresh = await getPayment(order.payment_key!);
  await syncPayment(order, fresh.ok ? fresh.payment : result.payment);
  return { ok: true, amount: req.amount };
}

async function closeFailed(id: string, error: string) {
  await supabaseAdmin().from("refund_requests").update({ status: "failed", error, finished_at: new Date().toISOString() }).eq("id", id).eq("status", "pending");
}
