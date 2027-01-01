// 개발자센터 > 웹훅 에 이 주소를 PAYMENT_STATUS_CHANGED 로 등록한다.
// 결제 상태 웹훅에는 서명이 없으므로 본문을 믿지 않고 paymentKey 로 재조회한 결과만 반영한다.
import { NextResponse } from "next/server";
import { getOrder } from "@/lib/orders";
import { syncPayment } from "@/lib/payment-sync";
import { getPayment } from "@/lib/toss";

export const maxDuration = 300;

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  if (body?.eventType !== "PAYMENT_STATUS_CHANGED" || !body?.data?.paymentKey) {
    return NextResponse.json({ ignored: true });
  }
  const fetched = await getPayment(String(body.data.paymentKey));
  if (!fetched.ok) {
    // 404(없는 결제)는 위조로 보고 200 으로 끝낸다. 그 외 실패는 500 → 토스가 재전송
    return NextResponse.json({ error: fetched.error.code }, { status: fetched.status === 404 ? 200 : 500 });
  }
  const p = fetched.payment;
  const order = await getOrder(p.orderId);
  if (!order) return NextResponse.json({ ignored: "unknown order" });
  await syncPayment(order, p);
  return NextResponse.json({ ok: true });
}
