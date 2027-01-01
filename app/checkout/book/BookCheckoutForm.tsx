"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import type { PublicBook } from "@/lib/catalog";
import { useTossPay, type PayMethodId } from "@/lib/toss-client";
import { BookLines, useBookLines } from "../../cart/CartView";
import PayMethod from "../PayMethod";

type Props = { books: PublicBook[]; shippingFee: number; clientKey: string; customerKey: string };

const EMPTY = { recipient: "", phone: "", postcode: "", address1: "", address2: "", memo: "" };

export default function BookCheckoutForm({ books, shippingFee, clientKey, customerKey }: Props) {
  const { loaded, lines, short, subtotal } = useBookLines(books);
  const [to, setTo] = useState(EMPTY);
  const [method, setMethod] = useState<PayMethodId>("card");
  const { pay, ready, busy, error } = useTossPay(clientKey, customerKey);

  if (!loaded) return null;
  if (!lines.length) return <p>담은 책이 없습니다. <Link href="/books">책 보러 가기</Link></p>;

  const total = subtotal + shippingFee;
  const field = (name: keyof typeof EMPTY) => ({
    id: name,
    name,
    value: to[name],
    onChange: (e: { target: { value: string } }) => setTo({ ...to, [name]: e.target.value }),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    pay({ kind: "book", items: lines.map((l) => ({ slug: l.book.slug, quantity: l.quantity })), shipping: to }, total, to.recipient, method);
  };

  return (
    <form onSubmit={submit}>
      <BookLines books={books} shippingFee={shippingFee} editable={false} />

      <h2>배송지</h2>
      <p className="muted">국내에만 배송합니다.</p>
      <label htmlFor="recipient">받는 사람</label>
      <input type="text" required maxLength={60} autoComplete="name" {...field("recipient")} />
      <label htmlFor="phone">전화번호</label>
      <input type="text" required inputMode="tel" autoComplete="tel-national" placeholder="010-0000-0000" {...field("phone")} />
      <label htmlFor="postcode">우편번호</label>
      <input type="text" required inputMode="numeric" pattern="[0-9]{5}" title="숫자 5자리" maxLength={5} autoComplete="postal-code" {...field("postcode")} />
      <label htmlFor="address1">주소</label>
      <input type="text" required maxLength={200} autoComplete="address-line1" {...field("address1")} />
      <label htmlFor="address2">상세 주소 <span className="muted">(선택)</span></label>
      <input type="text" maxLength={200} autoComplete="address-line2" {...field("address2")} />
      <label htmlFor="memo">배송 메모 <span className="muted">(선택)</span></label>
      <input type="text" maxLength={200} {...field("memo")} />

      <PayMethod value={method} onChange={setMethod} />
      {short && <p className="error">재고가 모자랍니다. <Link href="/cart">장바구니</Link>에서 수량을 줄여 주세요.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <button className="block" type="submit" disabled={!ready || busy || short}>{total.toLocaleString("ko-KR")}원 결제하기</button>
      <p className="muted">테스트 결제입니다. 실제 돈은 나가지 않습니다.</p>
    </form>
  );
}
