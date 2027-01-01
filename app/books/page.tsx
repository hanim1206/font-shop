import Link from "next/link";
import { won } from "@/lib/catalog";
import { listBooks } from "@/lib/products";

export const dynamic = "force-dynamic";

export default async function BooksPage() {
  const books = await listBooks();
  return (
    <>
      <h1>책</h1>
      <p className="muted">테스트용 가짜 책입니다.</p>
      {!books.length && <p>판매 중인 책이 없습니다.</p>}
      <div className="grid">
        {books.map((b) => (
          <Link key={b.slug} href={`/books/${b.slug}`} className="card font-card">
            <div className="row">
              <strong>{b.name}</strong>
              <span className="muted">{b.stock > 0 ? won(b.price) : "품절"}</span>
            </div>
            <p className="muted" style={{ marginBottom: 0 }}>{b.description}</p>
          </Link>
        ))}
      </div>
    </>
  );
}
