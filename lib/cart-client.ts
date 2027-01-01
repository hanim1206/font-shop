"use client";
// 장바구니는 브라우저 localStorage 에만 둔다 (유빈 사이트의 typiEung-cart 와 같은 방식).
// 가격은 저장하지 않는다. 화면은 서버가 준 상품표로, 결제 금액은 서버가 다시 계산한다.
// 폰트와 책은 따로 결제하므로 저장하는 칸도 나눈다. 한쪽을 결제해도 다른 쪽은 남는다.
import { useEffect, useState } from "react";
import type { BookCartItem, CartItem, LicenseType } from "./catalog";

const EVENT = "fontshop-cart-change";

function createCart<T>(key: string, isItem: (v: Partial<T>) => boolean) {
  const read = (): T[] => {
    try {
      const v = JSON.parse(localStorage.getItem(key) ?? "[]");
      return Array.isArray(v) ? v.filter((i) => i && isItem(i)) : [];
    } catch {
      return [];
    }
  };
  const write = (items: T[]) => {
    localStorage.setItem(key, JSON.stringify(items));
    window.dispatchEvent(new Event(EVENT));
  };
  /** 다른 탭·컴포넌트에서 바뀌어도 따라가는 상태. 첫 렌더(서버)에서는 null. */
  const use = (): T[] | null => {
    const [items, setItems] = useState<T[] | null>(null);
    useEffect(() => {
      const sync = () => setItems(read());
      sync();
      window.addEventListener(EVENT, sync);
      window.addEventListener("storage", sync);
      return () => {
        window.removeEventListener(EVENT, sync);
        window.removeEventListener("storage", sync);
      };
    }, []);
    return items;
  };
  return { read, write, use };
}

const fonts = createCart<CartItem>("fontshop-cart", (i) => typeof i.slug === "string" && (i.license === "desktop" || i.license === "web"));
const books = createCart<BookCartItem>("fontshop-book-cart", (i) => typeof i.slug === "string" && Number.isInteger(i.quantity) && i.quantity! > 0);

export const useCart = fonts.use;
export const useBookCart = books.use;

export function addToCart(slug: string, license: LicenseType): boolean {
  const cart = fonts.read();
  if (cart.some((i) => i.slug === slug && i.license === license)) return false;
  fonts.write([...cart, { slug, license }]);
  return true;
}
export function removeFromCart(slug: string, license: LicenseType) {
  fonts.write(fonts.read().filter((i) => !(i.slug === slug && i.license === license)));
}

/** 이미 담은 책이면 수량을 더한다. max 를 넘지 않는다. */
export function addBook(slug: string, quantity: number, max: number) {
  const cart = books.read();
  const prev = cart.find((i) => i.slug === slug);
  const next = Math.min((prev?.quantity ?? 0) + quantity, max);
  books.write(prev ? cart.map((i) => (i === prev ? { slug, quantity: next } : i)) : [...cart, { slug, quantity: next }]);
}
export function setBookQuantity(slug: string, quantity: number) {
  books.write(books.read().map((i) => (i.slug === slug ? { slug, quantity } : i)));
}
export function removeBook(slug: string) {
  books.write(books.read().filter((i) => i.slug !== slug));
}

/** 결제가 끝난 종류만 비운다. */
export const clearCart = (kind: "font" | "book") => (kind === "book" ? books : fonts).write([]);
