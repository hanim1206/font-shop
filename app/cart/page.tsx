import { LICENSE_TYPES, LICENSES, MAX_CART_ITEMS, publicCatalog } from "@/lib/catalog";
import { listFonts } from "@/lib/products";
import CartView from "./CartView";

export const dynamic = "force-dynamic";

// 장바구니. 담은 목록은 브라우저에 있고, 이름·가격은 서버 카탈로그로 그린다.
export default async function CartPage() {
  return (
    <div className="narrow">
      <h1>장바구니</h1>
      <CartView
        catalog={publicCatalog(await listFonts())}
        licenseLabels={Object.fromEntries(LICENSE_TYPES.map((t) => [t, LICENSES[t].label]))}
        maxItems={MAX_CART_ITEMS}
      />
    </div>
  );
}
