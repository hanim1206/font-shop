import Link from "next/link";
import { notFound } from "next/navigation";
import { publicBooks, SHIPPING_FEE, won } from "@/lib/catalog";
import { findBook } from "@/lib/products";
import AddBook from "./AddBook";

export const dynamic = "force-dynamic";

export default async function BookPage({ params }: { params: Promise<{ slug: string }> }) {
  const book = await findBook((await params).slug);
  if (!book) notFound();
  const [view] = publicBooks([book]);
  return (
    <div className="narrow">
      <p className="muted"><Link href="/books">책</Link></p>
      <h1>{book.name}</h1>
      <p><strong>{won(book.price)}</strong></p>
      <p className="muted">{book.description}</p>
      <AddBook slug={view.slug} max={view.max} />
      <p className="muted">국내에만 배송합니다. 배송비는 주문마다 {won(SHIPPING_FEE)}입니다.</p>
    </div>
  );
}
