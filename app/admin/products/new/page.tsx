import Link from "next/link";
import { requireAdmin } from "@/lib/admin/auth";
import AdminNav from "../../AdminNav";
import ActionForm from "../../ActionForm";
import { createBookAction } from "../../actions";
import ProductFields from "../fields";

export const metadata = { title: "새 책 추가" };

export default async function NewBook() {
  await requireAdmin();
  return (
    <div className="narrow">
      <AdminNav />
      <p className="muted"><Link href="/admin/products">← 상품</Link></p>
      <h1>새 책 추가</h1>
      <ActionForm action={createBookAction} submit="추가하기">
        <label htmlFor="slug">주소 이름 <span className="muted">(영문 소문자, 숫자, -. 나중에 바꿀 수 없어요)</span></label>
        <input id="slug" name="slug" type="text" required maxLength={60} placeholder="letter-book" autoCapitalize="none" />
        <ProductFields kind="book" />
      </ActionForm>
    </div>
  );
}
