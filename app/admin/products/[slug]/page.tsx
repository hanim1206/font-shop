import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/admin/auth";
import { getProduct } from "@/lib/admin/products";
import AdminNav from "../../AdminNav";
import ActionForm from "../../ActionForm";
import { saveProductAction } from "../../actions";
import ProductFields from "../fields";

export const dynamic = "force-dynamic";
export const metadata = { title: "상품 고치기" };

export default async function EditProduct({ params }: { params: Promise<{ slug: string }> }) {
  await requireAdmin();
  const p = await getProduct((await params).slug);
  if (!p) notFound();
  return (
    <div className="narrow">
      <AdminNav />
      <p className="muted"><Link href="/admin/products">← 상품</Link></p>
      <h1>{p.name} {p.style}</h1>
      <ActionForm action={saveProductAction} submit="저장하기">
        {/* 저장하면 새 값과 version 으로 칸을 다시 그린다 */}
        <div key={p.updated_at}>
          <input type="hidden" name="slug" value={p.slug} />
          <input type="hidden" name="version" value={p.updated_at} />
          <ProductFields kind={p.kind} p={p} />
        </div>
      </ActionForm>
    </div>
  );
}
