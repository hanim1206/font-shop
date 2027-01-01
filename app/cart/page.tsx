import { LICENSE_TYPES, LICENSES, MAX_CART_ITEMS, publicBooks, publicCatalog, SHIPPING_FEE } from "@/lib/catalog";
import { listBooks, listFonts } from "@/lib/products";
import CartView from "./CartView";

export const dynamic = "force-dynamic";

// 장바구니. 담은 목록은 브라우저에 있고, 이름·가격은 서버 카탈로그로 그린다.
export default async function CartPage() {
  const [fonts, books] = await Promise.all([listFonts(), listBooks()]);
  return (
    <div className="narrow">
      <h1>장바구니</h1>
      <CartView
        catalog={publicCatalog(fonts)}
        books={publicBooks(books)}
        licenseLabels={Object.fromEntries(LICENSE_TYPES.map((t) => [t, LICENSES[t].label]))}
        maxItems={MAX_CART_ITEMS}
        shippingFee={SHIPPING_FEE}
      />
    </div>
  );
}
