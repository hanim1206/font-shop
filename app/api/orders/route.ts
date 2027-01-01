// 결제창을 띄우기 직전에 주문을 만든다. 로그인 필수. 금액은 서버 상품표로 계산한다.
// 폰트와 책은 따로 결제하므로 주문 하나에 한 종류만 담는다.
// 폰트: { kind: "font", items: [{ slug, license }], licenseeName, licenseeType, bizNo?, webDomain?, agreed… }
// 책:   { kind: "book", items: [{ slug, quantity }], shipping: { recipient, phone, postcode, address1, address2?, memo? } }
import { NextResponse } from "next/server";
import { normalizeDomain, orderNameOf, parseShipping, priceBookCart, priceFontCart, type PricedCart } from "@/lib/catalog";
import { insertOrder, newOrderId, type Order } from "@/lib/orders";
import { listBooks, listFonts } from "@/lib/products";
import { currentUser } from "@/lib/supabase/server";

const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });

export async function POST(req: Request) {
  const user = await currentUser();
  if (!user?.email) return fail("LOGIN_REQUIRED", 401);

  const body = await req.json().catch(() => null);
  if (!body) return fail("INVALID_JSON");
  if (body.kind !== "font" && body.kind !== "book") return fail("INVALID_KIND");

  const base = (cart: PricedCart) => ({
    order_id: newOrderId(),
    user_id: user.id,
    order_name: orderNameOf(cart.items),
    amount: cart.total, // 클라이언트가 보낸 금액은 쓰지 않는다
    tax_free_amount: cart.taxFreeAmount,
    shipping_fee: cart.shippingFee,
    customer_email: user.email!, // 메일은 가입한 이메일로
  });

  if (body.kind === "book") {
    const cart = priceBookCart(body.items, await listBooks());
    if ("error" in cart) return fail(cart.error, cart.error === "OUT_OF_STOCK" ? 409 : 400);
    const shipping = parseShipping(body.shipping);
    if (!shipping) return fail("INVALID_SHIPPING");
    return created(await insertOrder({ kind: "book", ...base(cart) }, cart.items, shipping));
  }

  const cart = priceFontCart(body.items, await listFonts());
  if ("error" in cart) return fail(cart.error);

  const licensee = String(body.licenseeName ?? "").trim();
  if (!licensee || licensee.length > 60) return fail("INVALID_LICENSEE");
  const licenseeType = body.licenseeType === "company" ? "company" : "personal";
  const bizNo = licenseeType === "company" ? String(body.bizNo ?? "").replace(/\D/g, "") : "";
  if (bizNo && bizNo.length !== 10) return fail("INVALID_BIZ_NO");

  // Web 라이선스가 있으면 쓸 도메인 1개가 필요하다 (라이선스 증서와 폰트 파일에 기록)
  const hasWeb = cart.items.some((i) => i.license === "web");
  const webDomain = hasWeb ? normalizeDomain(body.webDomain) : null;
  if (hasWeb && !webDomain) return fail("INVALID_DOMAIN");

  // 체크박스를 서버에서도 확인한다. 동의 없이는 주문을 만들지 않는다.
  if (body.agreedWithdrawalWaiver !== true || body.agreedEula !== true) return fail("CONSENT_REQUIRED");

  const now = new Date().toISOString();
  return created(await insertOrder(
    {
      kind: "font",
      ...base(cart),
      licensee_name: licensee,
      licensee_type: licenseeType,
      biz_no: bizNo ? `${bizNo.slice(0, 3)}-${bizNo.slice(3, 5)}-${bizNo.slice(5)}` : null,
      web_domain: webDomain,
      withdrawal_waiver_agreed_at: now,
      eula_agreed_at: now,
    },
    cart.items,
  ));
}

const created = (order: Order) =>
  NextResponse.json({
    orderId: order.order_id,
    orderName: order.order_name,
    amount: order.amount,
    taxFreeAmount: order.tax_free_amount,
    customerEmail: order.customer_email,
  });
