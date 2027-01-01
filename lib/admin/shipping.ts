// 책 배송 상태: 준비 중 → 발송 → 배송 완료
import "server-only";
import { siteUrl } from "../env";
import { sendMail, shippedMail } from "../mail";
import { getOrderByNo, logEvent } from "../orders";
import { supabaseAdmin } from "../supabase/admin";

export const COURIERS = ["CJ대한통운", "우체국택배", "한진택배", "롯데택배", "로젠택배"];

/** 송장을 저장하고 발송 처리한다. 처음 발송할 때만 메일을 보내고, 그 뒤에는 송장만 고친다. */
export async function shipOrder(orderNo: number, courierRaw: string, trackingRaw: string, by: string): Promise<{ ok?: "shipped" | "updated"; mail?: string; error?: string }> {
  const courier = courierRaw.trim();
  const tracking = trackingRaw.replace(/[\s-]/g, "");
  if (!courier || courier.length > 40) return { error: "택배사를 적어 주세요." };
  if (!/^[0-9A-Za-z]{8,30}$/.test(tracking)) return { error: "송장번호를 확인해 주세요. 숫자나 영문 8자 이상이에요." };
  const order = await getOrderByNo(orderNo);
  if (!order || order.kind !== "book" || order.status !== "PAID") return { error: "결제가 끝난 책 주문만 발송할 수 있어요." };

  const db = supabaseAdmin();
  const first = await db.from("order_shipping")
    .update({ courier, tracking_no: tracking, status: "shipped", shipped_at: new Date().toISOString() })
    .eq("order_no", orderNo).eq("status", "preparing").select("recipient").maybeSingle();
  if (first.error) throw new Error(`order_shipping: ${first.error.message}`);
  if (!first.data) {
    const { error } = await db.from("order_shipping").update({ courier, tracking_no: tracking }).eq("order_no", orderNo);
    if (error) throw new Error(`order_shipping: ${error.message}`);
    await logEvent(orderNo, "tracking_updated", `${courier} ${tracking} · ${by}`);
    return { ok: "updated" };
  }
  await logEvent(orderNo, "shipped", `${courier} ${tracking} · ${by}`);
  const sent = await sendMail({
    to: order.customer_email, orderNo,
    ...shippedMail({ orderNo, orderName: order.order_name, recipient: first.data.recipient, courier, trackingNo: tracking, accountUrl: `${siteUrl()}/account` }),
  });
  await logEvent(orderNo, `mail_${sent.status}`, sent.error);
  return { ok: "shipped", mail: sent.status };
}

/** 배송 완료로 바꾸거나, 잘못 누른 발송을 준비 중으로 되돌린다. 이미 바뀌었으면 false */
export async function moveShipping(orderNo: number, to: "delivered" | "preparing", by: string): Promise<boolean> {
  const patch = to === "delivered"
    ? { status: "delivered", delivered_at: new Date().toISOString() }
    : { status: "preparing", courier: null, tracking_no: null, shipped_at: null };
  const { data, error } = await supabaseAdmin().from("order_shipping").update(patch).eq("order_no", orderNo).eq("status", "shipped").select("order_no").maybeSingle();
  if (error) throw new Error(`order_shipping: ${error.message}`);
  if (data) await logEvent(orderNo, to === "delivered" ? "delivered" : "shipping_undone", by);
  return Boolean(data);
}
