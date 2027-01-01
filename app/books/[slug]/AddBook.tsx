"use client";

import Link from "next/link";
import { useState } from "react";
import { addBook, useBookCart } from "@/lib/cart-client";

// 수량 고르기 → 장바구니 담기
export default function AddBook({ slug, max }: { slug: string; max: number }) {
  const [quantity, setQuantity] = useState(1);
  const cart = useBookCart();
  const inCart = cart?.find((i) => i.slug === slug)?.quantity ?? 0;
  const left = max - inCart; // 이미 담은 만큼 빼고 더 담을 수 있는 권수

  if (max === 0) return <div className="card"><strong>품절</strong></div>;
  const picked = Math.min(quantity, Math.max(left, 1));
  return (
    <div className="card">
      <div className="row">
        <span>수량</span>
        <span className="stepper">
          <button className="ghost" type="button" aria-label="한 권 줄이기" disabled={picked <= 1} onClick={() => setQuantity(picked - 1)}>−</button>
          <span aria-live="polite">{picked}권</span>
          <button className="ghost" type="button" aria-label="한 권 늘리기" disabled={picked >= left} onClick={() => setQuantity(picked + 1)}>+</button>
        </span>
      </div>
      <div className="actions">
        <button type="button" disabled={cart === null || left <= 0} onClick={() => { addBook(slug, picked, max); setQuantity(1); }}>장바구니 담기</button>
      </div>
      {inCart > 0 && (
        <p className="muted" style={{ marginBottom: 0 }}>
          장바구니에 {inCart}권 있습니다.{left <= 0 && " 더 담을 수 없습니다."} <Link href="/cart">장바구니 보기</Link>
        </p>
      )}
    </div>
  );
}
