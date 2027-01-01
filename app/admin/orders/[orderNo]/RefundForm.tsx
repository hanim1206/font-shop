"use client";

import { useState } from "react";
import { quoteRefund, type RefundItem, type RefundOrder } from "@/lib/refund";
import ActionForm from "../../ActionForm";
import { refundAction } from "../../actions";

type Props = { orderNo: number; order: RefundOrder; items: RefundItem[]; shipped: boolean; downloads: number };
const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;

export default function RefundForm({ orderNo, order, items, shipped, downloads }: Props) {
  const [mode, setMode] = useState<"all" | "items">("all");
  const [qty, setQty] = useState<Record<string, number>>({});
  const [ship, setShip] = useState(false);
  const [deduction, setDeduction] = useState("");
  // 환불이 끝나 남은 금액이 바뀌면 고른 것을 비운다
  const [seen, setSeen] = useState(order.refunded);
  if (seen !== order.refunded) {
    setSeen(order.refunded);
    setQty({});
    setShip(false);
    setDeduction("");
  }
  const quote = quoteRefund(order, items, mode === "all" ? { mode } : { mode, quantities: qty, includeShipping: ship, deduction: Number(deduction || 0) });
  const amount = "error" in quote ? null : quote.amount;

  return (
    <ActionForm action={refundAction} submit={amount ? `${won(amount)} 환불하기` : "환불하기"} confirm="환불하면 되돌릴 수 없어요. 금액을 확인했어요.">
      <input type="hidden" name="orderNo" value={orderNo} />
      <input type="hidden" name="seenRefunded" value={order.refunded} />
      {order.kind === "book" && (
        <div className="seg" role="radiogroup" aria-label="환불 범위">
          <label className="check"><input type="radio" name="mode" value="all" checked={mode === "all"} onChange={() => setMode("all")} /><span>남은 금액 모두</span></label>
          <label className="check"><input type="radio" name="mode" value="items" checked={mode === "items"} onChange={() => setMode("items")} /><span>일부만</span></label>
        </div>
      )}
      {mode === "items" && (
        <>
          {items.filter((i) => i.left > 0).map((i) => (
            <div key={i.id}>
              <label htmlFor={`qty-${i.id}`}>{i.name} <span className="muted">({won(i.price)}, {i.left}권까지)</span></label>
              <select id={`qty-${i.id}`} name={`qty:${i.id}`} value={qty[i.id] ?? 0} onChange={(e) => setQty({ ...qty, [i.id]: Number(e.target.value) })}>
                {Array.from({ length: i.left + 1 }, (_, n) => <option key={n} value={n}>{n}권</option>)}
              </select>
            </div>
          ))}
          {order.shippingFee > 0 && !order.shippingRefunded && (
            <label className="check"><input type="checkbox" name="includeShipping" checked={ship} onChange={(e) => setShip(e.target.checked)} /><span>처음 배송비 {won(order.shippingFee)}도 환불</span></label>
          )}
          <label htmlFor="deduction">뺄 반품 배송비 <span className="muted">(구매자가 낼 때만, 원)</span></label>
          <input id="deduction" name="deduction" type="text" inputMode="numeric" value={deduction} onChange={(e) => setDeduction(e.target.value.replace(/\D/g, ""))} placeholder="0" />
          {"error" in quote && Object.values(qty).some(Boolean) && <p className="error">{quote.error}</p>}
        </>
      )}
      {order.kind === "book" && (shipped
        ? <label className="check"><input type="checkbox" name="restock" /><span>돌려받은 책을 판매 재고에 다시 넣기</span></label>
        : <p className="muted">아직 보내지 않은 책이라 환불한 권수는 재고로 돌아가요.</p>)}
      {order.kind === "font" && downloads > 0 && (
        <label className="check"><input type="checkbox" name="downloadedOk" required /><span className="error">구매자가 이미 {downloads}번 내려받았어요. 그래도 환불할게요.</span></label>
      )}
      {order.kind === "font" && <p className="muted">환불하면 다운로드가 바로 막혀요.</p>}
      <label htmlFor="reason">환불 사유 <span className="muted">(토스 기록에 남아요)</span></label>
      <input id="reason" name="reason" type="text" required maxLength={200} placeholder="구매자 요청" />
    </ActionForm>
  );
}
