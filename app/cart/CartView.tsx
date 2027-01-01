"use client";

import Link from "next/link";
import { removeBook, removeFromCart, setBookQuantity, useBookCart, useCart } from "@/lib/cart-client";
import type { PublicBook, PublicProduct } from "@/lib/catalog";

const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;

export function useCartLines(catalog: PublicProduct[]) {
  const items = useCart();
  const lines = (items ?? []).flatMap((i) => {
    const p = catalog.find((c) => c.slug === i.slug);
    return p ? [{ ...i, product: p, price: p.prices[i.license] }] : []; // 판매가 끝난 상품은 빼고 보여 준다
  });
  return { loaded: items !== null, lines, total: lines.reduce((s, l) => s + l.price, 0) };
}

export function CartLines({ catalog, licenseLabels, removable }: { catalog: PublicProduct[]; licenseLabels: Record<string, string>; removable: boolean }) {
  const { lines, total } = useCartLines(catalog);
  return (
    <div className="card">
      <ul className="cart-lines">
        {lines.map((l) => (
          <li key={`${l.slug}:${l.license}`} className="row">
            <span>
              <Link href={`/fonts/${l.slug}`}>{l.product.family} {l.product.style}</Link>
              <span className="muted"> · {licenseLabels[l.license]}</span>
            </span>
            <span className="row" style={{ gap: 8 }}>
              {won(l.price)}
              {removable && (
                <button className="ghost" type="button" aria-label={`${l.product.family} ${l.product.style} ${licenseLabels[l.license]} 빼기`} onClick={() => removeFromCart(l.slug, l.license)}>
                  빼기
                </button>
              )}
            </span>
          </li>
        ))}
      </ul>
      <div className="row cart-total"><strong>합계</strong><strong>{won(total)}</strong></div>
    </div>
  );
}

export function useBookLines(books: PublicBook[]) {
  const items = useBookCart();
  const lines = (items ?? []).flatMap((i) => {
    const book = books.find((b) => b.slug === i.slug);
    return book ? [{ book, quantity: i.quantity, price: book.price * i.quantity }] : [];
  });
  return { loaded: items !== null, lines, short: lines.some((l) => l.quantity > l.book.max), subtotal: lines.reduce((s, l) => s + l.price, 0) };
}

export function BookLines({ books, shippingFee, editable }: { books: PublicBook[]; shippingFee: number; editable: boolean }) {
  const { lines, subtotal } = useBookLines(books);
  return (
    <div className="card">
      <ul className="cart-lines">
        {lines.map(({ book, quantity, price }) => (
          <li key={book.slug}>
            <div className="row">
              <Link href={`/books/${book.slug}`}>{book.name}</Link>
              <span>{won(price)}</span>
            </div>
            {editable ? (
              <div className="row book-controls">
                <span className="stepper">
                  <button className="ghost" type="button" aria-label={`${book.name} 한 권 줄이기`} disabled={quantity <= 1} onClick={() => setBookQuantity(book.slug, Math.max(1, Math.min(quantity - 1, book.max)))}>−</button>
                  <span aria-live="polite">{quantity}권</span>
                  <button className="ghost" type="button" aria-label={`${book.name} 한 권 늘리기`} disabled={quantity >= book.max} onClick={() => setBookQuantity(book.slug, quantity + 1)}>+</button>
                </span>
                <button className="ghost" type="button" aria-label={`${book.name} 빼기`} onClick={() => removeBook(book.slug)}>빼기</button>
              </div>
            ) : (
              <span className="muted">{quantity}권</span>
            )}
            {quantity > book.max && <p className="error">{book.max === 0 ? "품절됐습니다. 빼 주세요." : `지금은 ${book.max}권까지 살 수 있습니다.`}</p>}
          </li>
        ))}
      </ul>
      <div className="row cart-total"><span>배송비</span><span>{won(shippingFee)}</span></div>
      <div className="row cart-total"><strong>합계</strong><strong>{won(subtotal + shippingFee)}</strong></div>
    </div>
  );
}

type Props = { catalog: PublicProduct[]; books: PublicBook[]; licenseLabels: Record<string, string>; maxItems: number; shippingFee: number };

// 폰트와 책은 따로 결제한다. 칸마다 합계와 결제 버튼이 하나씩 있다.
export default function CartView({ catalog, books, licenseLabels, maxItems, shippingFee }: Props) {
  const fonts = useCartLines(catalog);
  const book = useBookLines(books);
  if (!fonts.loaded || !book.loaded) return null;
  const hasFonts = fonts.lines.length > 0;
  const hasBooks = book.lines.length > 0;
  if (!hasFonts && !hasBooks) return <p>장바구니가 비어 있습니다. <Link href="/">상품 보러 가기</Link></p>;
  const tooMany = (n: number) => <p className="error">한 번에 {maxItems}개까지 결제할 수 있습니다. {n - maxItems}개를 빼 주세요.</p>;
  return (
    <>
      {hasFonts && hasBooks && <p className="muted">폰트와 책은 따로 결제합니다. 하나를 결제해도 다른 하나는 장바구니에 남습니다.</p>}
      {hasFonts && (
        <section aria-labelledby="cart-fonts">
          <h2 id="cart-fonts">폰트</h2>
          <CartLines catalog={catalog} licenseLabels={licenseLabels} removable />
          {fonts.lines.length > maxItems ? tooMany(fonts.lines.length) : <p><Link className="btn block" href="/checkout">폰트 결제하기</Link></p>}
          <p className="muted">Desktop은 PC에 설치하는 폰트 파일, Web은 웹사이트용 웹폰트 파일입니다. 같은 웨이트를 둘 다 쓰려면 둘 다 담아 주세요.</p>
        </section>
      )}
      {hasBooks && (
        <section aria-labelledby="cart-books">
          <h2 id="cart-books">책</h2>
          <BookLines books={books} shippingFee={shippingFee} editable />
          {book.lines.length > maxItems ? tooMany(book.lines.length) : book.short ? (
            <p className="error">재고가 모자란 책의 수량을 줄이거나 빼 주세요.</p>
          ) : (
            <p><Link className="btn block" href="/checkout/book">책 결제하기</Link></p>
          )}
        </section>
      )}
    </>
  );
}
