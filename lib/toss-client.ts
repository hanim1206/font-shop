"use client";
// 결제창을 여는 공통 부분. 폰트 결제와 책 결제가 함께 쓴다.
import { useCallback, useEffect, useRef, useState } from "react";
import { loadTossPayments, type TossPaymentsPayment } from "@tosspayments/tosspayments-sdk";

const ERRORS: Record<string, string> = {
  EMPTY_CART: "장바구니가 비어 있습니다.",
  TOO_MANY_ITEMS: "한 번에 결제할 수 있는 개수를 넘었습니다.",
  INVALID_ITEM: "판매하지 않는 상품이 담겨 있습니다. 장바구니를 확인해 주세요.",
  DUPLICATE_ITEM: "같은 상품이 두 번 담겨 있습니다.",
  INVALID_LICENSEE: "라이선스 사용자 이름을 확인해 주세요.",
  INVALID_BIZ_NO: "사업자등록번호는 숫자 10자리입니다.",
  INVALID_DOMAIN: "Web 라이선스를 쓸 도메인을 example.com 형태로 적어 주세요.",
  CONSENT_REQUIRED: "필수 동의 항목을 확인해 주세요.",
  INVALID_QUANTITY: "책 수량을 확인해 주세요.",
  OUT_OF_STOCK: "재고가 모자랍니다. 장바구니에서 수량을 줄여 주세요.",
  INVALID_SHIPPING: "받는 사람, 전화번호, 우편번호 5자리, 주소를 확인해 주세요.",
};

/** card: 통합결제창에서 카드사나 간편결제를 고른다. tosspay: 토스페이로 바로 간다. */
export const PAY_METHODS = {
  card: { label: "카드·간편결제", card: { flowMode: "DEFAULT" } },
  tosspay: { label: "토스페이", card: { flowMode: "DIRECT", easyPay: "TOSSPAY" } },
} as const;
export type PayMethodId = keyof typeof PAY_METHODS;

/** pay(주문 내용, 화면에 보인 합계, 구매자 이름, 결제수단): 서버에 주문을 만들고 토스 결제창을 연다. */
export function useTossPay(clientKey: string, customerKey: string) {
  const payment = useRef<TossPaymentsPayment | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false; // 개발 모드 effect 두 번 실행 대비
    loadTossPayments(clientKey)
      .then((toss) => {
        if (cancelled) return;
        // customerKey 는 추측하기 어려운 값이어야 한다 → Supabase user id(UUID)
        payment.current = toss.payment({ customerKey });
        setReady(true);
      })
      .catch((e) => !cancelled && setError(`결제 모듈을 불러오지 못했습니다: ${(e as Error).message}`));
    return () => { cancelled = true; };
  }, [clientKey, customerKey]);

  const pay = useCallback(async (body: object, total: number, customerName: string, method: PayMethodId) => {
    if (!payment.current) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/orders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const order = await res.json();
      if (!res.ok) throw new Error(ERRORS[order.error] ?? order.error ?? "주문 생성 실패");
      if (order.amount !== total) throw new Error("가격이 바뀌었습니다. 새로고침 후 다시 시도해 주세요.");
      await payment.current.requestPayment({
        method: "CARD",
        amount: { currency: "KRW", value: order.amount },
        // 면세 금액은 복합과세로 계약한 상점에서만 쓰인다. 면세 상품이 있을 때만 보낸다.
        ...(order.taxFreeAmount > 0 ? { taxFreeAmount: order.taxFreeAmount } : {}),
        card: PAY_METHODS[method].card,
        orderId: order.orderId,
        orderName: order.orderName,
        customerEmail: order.customerEmail,
        customerName,
        successUrl: `${window.location.origin}/checkout/success`,
        failUrl: `${window.location.origin}/checkout/fail`,
      });
    } catch (e) {
      // 결제창을 닫으면 여기로 온다. 주문은 READY 로 남는다.
      setError((e as Error).message);
      setBusy(false);
    }
  }, []);

  return { pay, ready, busy, error };
}
