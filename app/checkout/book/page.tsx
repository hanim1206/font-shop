import Link from "next/link";
import { redirect } from "next/navigation";
import { publicBooks, SHIPPING_FEE } from "@/lib/catalog";
import { listBooks } from "@/lib/products";
import { currentUser } from "@/lib/supabase/server";
import BookCheckoutForm from "./BookCheckoutForm";

// 책 결제 페이지. 폰트 결제(/checkout)와 따로 있다.
export default async function BookCheckoutPage() {
  const user = await currentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent("/checkout/book")}`);
  return (
    <div className="narrow">
      <p className="muted"><Link href="/cart">← 장바구니</Link></p>
      <h1>책 결제</h1>
      <BookCheckoutForm
        books={publicBooks(await listBooks())}
        shippingFee={SHIPPING_FEE}
        clientKey={process.env.NEXT_PUBLIC_TOSS_CLIENT_KEY ?? ""}
        customerKey={user.id}
      />
    </div>
  );
}
