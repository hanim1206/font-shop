"use client";

import Link from "next/link";
import { useBookCart, useCart } from "@/lib/cart-client";

// 상단 메뉴의 장바구니 (담은 상품 가짓수)
export default function CartLink() {
  const fonts = useCart();
  const books = useBookCart();
  const count = (fonts?.length ?? 0) + (books?.length ?? 0);
  return <Link href="/cart">장바구니{count ? ` (${count})` : ""}</Link>;
}
