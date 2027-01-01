// 환불 금액 계산. 관리자 화면의 미리 보기와 서버가 같은 함수를 쓴다. 실제 금액은 항상 서버가 다시 계산한다.
export type RefundOrder = { kind: "font" | "book"; amount: number; refunded: number; taxFree: number; refundedTaxFree: number; shippingFee: number; shippingRefunded: boolean };
export type RefundItem = { id: string; name: string; price: number; left: number; taxFree: boolean };
export type RefundChoice =
  | { mode: "all" }
  | { mode: "items"; quantities: Record<string, number>; includeShipping: boolean; deduction: number };
export type RefundQuote = { amount: number; taxFreeAmount: number; items: Record<string, number>; includeShipping: boolean; deduction: number };

export function quoteRefund(o: RefundOrder, items: RefundItem[], c: RefundChoice): RefundQuote | { error: string } {
  const left = o.amount - o.refunded;
  const leftTaxFree = Math.max(0, o.taxFree - o.refundedTaxFree);
  if (left <= 0) return { error: "이미 전액 환불한 주문이에요." };
  if (c.mode === "all") {
    return {
      amount: left, taxFreeAmount: leftTaxFree, includeShipping: o.shippingFee > 0 && !o.shippingRefunded, deduction: 0,
      items: Object.fromEntries(items.filter((i) => i.left > 0).map((i) => [i.id, i.left])),
    };
  }
  // 폰트 하나만 환불하면 그 파일만 막을 방법이 없어 주문 전체만 환불한다
  if (o.kind === "font") return { error: "폰트 주문은 전액만 환불할 수 있어요." };
  const picked: Record<string, number> = {};
  let sum = 0;
  let taxFreeSum = 0;
  for (const i of items) {
    const n = c.quantities[i.id] ?? 0;
    if (!Number.isInteger(n) || n < 0 || n > i.left) return { error: `${i.name}의 환불 권수를 확인해 주세요.` };
    if (!n) continue;
    picked[i.id] = n;
    sum += i.price * n;
    if (i.taxFree) taxFreeSum += i.price * n;
  }
  if (c.includeShipping && o.shippingRefunded) return { error: "배송비는 이미 환불했어요." };
  if (!Number.isInteger(c.deduction) || c.deduction < 0) return { error: "뺄 반품 배송비를 확인해 주세요." };
  const amount = sum + (c.includeShipping ? o.shippingFee : 0) - c.deduction;
  if (amount <= 0) return { error: "환불할 금액이 0원이에요. 환불할 권수를 골라 주세요." };
  if (amount > left) return { error: `남은 금액(${left.toLocaleString("ko-KR")}원)보다 많이 환불할 수 없어요.` };
  // 이번 면세 금액은 환불 금액을 넘을 수 없고, 남는 면세 금액은 남는 결제 금액을 넘을 수 없다
  const taxFreeAmount = Math.max(Math.min(taxFreeSum, amount, leftTaxFree), leftTaxFree - (left - amount));
  return { amount, taxFreeAmount, items: picked, includeShipping: c.includeShipping, deduction: c.deduction };
}
