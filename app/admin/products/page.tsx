import Link from "next/link";
import { requireAdmin } from "@/lib/admin/auth";
import { listProducts } from "@/lib/admin/products";
import { won } from "@/lib/catalog";
import AdminNav from "../AdminNav";

export const dynamic = "force-dynamic";
export const metadata = { title: "상품 관리" };

export default async function AdminProducts() {
  await requireAdmin();
  const products = await listProducts();
  const list = (kind: "font" | "book") => (
    <ul className="cart-lines">
      {products.filter((p) => p.kind === kind).map((p) => (
        <li key={p.slug} className="row">
          <div>
            <Link href={`/admin/products/${p.slug}`}>{p.name} {p.style}</Link>
            <div className="muted">
              {kind === "font" ? `Desktop ${won(p.price_desktop!)} · Web ${won(p.price_web!)}` : `${won(p.price!)} · 재고 ${p.stock}권${p.tax_free ? " · 면세" : ""}`}
            </div>
          </div>
          <span className="badge">{!p.on_sale ? "숨김" : p.stock === 0 ? "품절" : "판매 중"}</span>
        </li>
      ))}
    </ul>
  );
  return (
    <>
      <AdminNav />
      <h1>상품</h1>
      <h2>책</h2>
      {list("book")}
      <p><Link className="btn ghost" href="/admin/products/new">새 책 추가</Link></p>
      <h2>폰트</h2>
      {list("font")}
      <p className="muted">새 폰트는 원본 파일과 워터마크 설정이 필요해서 개발자가 추가해요.</p>
    </>
  );
}
