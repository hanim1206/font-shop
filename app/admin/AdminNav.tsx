import Link from "next/link";

export default function AdminNav() {
  return (
    <p className="admin-nav">
      <Link href="/admin/orders">주문</Link>
      <Link href="/admin/products">상품</Link>
      <Link href="/admin/leak-check">유출 파일 검사</Link>
    </p>
  );
}
