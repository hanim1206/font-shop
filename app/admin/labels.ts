export const ORDER_STATUS: Record<string, string> = { READY: "결제 전", CONFIRMING: "결제 확인 중", PAID: "결제 완료", FAILED: "결제 실패", CANCELED: "취소됨" };
export const SHIPPING_STATUS: Record<string, string> = { preparing: "준비 중", shipped: "발송함", delivered: "배송 완료" };
const EVENTS: Record<string, string> = {
  created: "주문 만듦", confirm_started: "결제 확인 시작", paid: "결제 완료", webhook_paid: "결제 완료 (토스 알림)",
  confirm_failed: "결제 실패", confirm_mismatch: "결제 응답이 주문과 다름", amount_mismatch: "금액이 주문과 다름", webhook_amount_mismatch: "금액이 주문과 다름 (토스 알림)",
  webhook_canceled: "전액 취소됨", webhook_failed: "결제 중단됨", out_of_stock: "재고가 없어 결제 안 함",
  stock_reserved: "재고에서 뺌", stock_short: "재고 모자람", stock_released: "재고로 되돌림",
  watermarked: "파일 만듦", fulfill_failed: "파일을 만들지 못함", mail_sent: "메일 보냄", mail_failed: "메일을 보내지 못함", mail_skipped: "메일 설정이 없어 보내지 않음",
  shipped: "발송 처리", tracking_updated: "송장번호 고침", delivered: "배송 완료", shipping_undone: "발송 전으로 되돌림",
  refunded: "환불 반영 (누적 / 결제 금액)", refund_by_admin: "관리자가 환불", refund_failed: "환불 실패", refund_unknown: "환불 결과를 못 받음",
};
export const eventLabel = (e: string) => EVENTS[e] ?? e;
