// 토스에서 조회한 결제 상태를 주문에 반영한다. 웹훅과 관리자 환불이 함께 쓰고, 여러 번 불러도 결과가 같다.
import "server-only";
import { fulfillOrder } from "./fulfill";
import { getOrder, recordRefunds, releaseStock, shippingStatus, transition, type Order } from "./orders";
import type { TossPayment } from "./toss";

export async function syncPayment(order: Order, p: TossPayment): Promise<void> {
  if (p.totalAmount !== order.amount) {
    await transition(order.order_id, null, {
      status: "FAILED",
      failure: { code: "WEBHOOK_AMOUNT_MISMATCH", message: String(p.totalAmount) },
    }, "webhook_amount_mismatch");
    return;
  }

  switch (p.status) {
    case "DONE":
    case "PARTIAL_CANCELED": {
      // 일부만 취소한 결제는 나머지가 살아 있다. 주문은 PAID 로 두고 환불 기록만 남긴다.
      // 승인 응답을 못 받은 경우(CONFIRMING 에 멈춤)를 여기서 마무리
      const paid = await transition(order.order_id, ["READY", "CONFIRMING"], {
        status: "PAID",
        payment_key: p.paymentKey,
        method: p.method ?? null,
        approved_at: p.approvedAt ?? null,
        receipt_url: p.receipt?.url ?? null,
      }, "webhook_paid");
      const cur = paid ?? (await getOrder(order.order_id))!;
      await recordRefunds(cur, p);
      if (cur.status === "PAID" && !cur.fulfilled_at) await fulfillOrder(cur);
      break;
    }
    case "CANCELED":
      // 전액 취소되면 다운로드가 막힌다 (다운로드는 status = PAID 일 때만)
      await transition(order.order_id, null, { status: "CANCELED" }, "webhook_canceled", p.status);
      await recordRefunds(order, p);
      // 아직 안 보낸 책은 바로 재고로 돌린다. 이미 보낸 책은 돌려받은 뒤 사람이 확인하고 올린다.
      if ((await shippingStatus(order.order_no)) === "preparing") await releaseStock(order.order_no);
      break;
    case "ABORTED":
    case "EXPIRED":
      if (await transition(order.order_id, ["READY", "CONFIRMING"], {
        status: "FAILED",
        failure: { code: p.status, message: "payment aborted or expired" },
      }, "webhook_failed", p.status)) await releaseStock(order.order_no);
      break;
  }
}
