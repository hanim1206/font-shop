// 상품 타입과 금액 계산. 상품과 가격은 DB products 표에 있고 lib/products.ts 가 읽는다.
// 클라이언트가 보낸 금액은 믿지 않고 서버가 항상 여기서 다시 계산한다.
// 라이선스는 2종: Desktop(설치용 OTF/TTF) · Web(웹폰트 WOFF/WOFF2, 도메인 1개). 웨이트 하나당 가격이 따로 있다.

export type FontProduct = {
  kind: "font";
  slug: string;
  family: string;
  style: string;
  weight: number;
  fontId: string; // fontmark --font-id. 마스터 버전과 묶이므로 판매 시작 후에는 바꾸지 않는다
  masterFile: string; // fonts/masters/ 아래 파일명 (서버 전용, 공개 폴더 아님)
  downloadName: string; // 구매자가 받는 파일명 (개인정보는 넣지 않는다)
  prices: Record<LicenseType, number>;
  sample: string;
  description: string;
};

export type BookProduct = {
  kind: "book";
  slug: string;
  name: string;
  price: number;
  taxFree: boolean;
  stock: number;
  description: string;
};

// 결제는 폰트와 책을 나눠서 한다. 주문 하나에는 한 종류만 담는다.
export type OrderKind = "font" | "book";

// 사이트 하단 사업자 정보 (전자상거래법상 표시 의무). 지금은 더미.
export const SELLER = {
  name: "하니무스 (더미)",
  bizNo: "000-00-00000 (더미)",
  mailOrderNo: "제0000-서울-0000호 (더미)",
  email: process.env.NEXT_PUBLIC_SELLER_EMAIL || "seller@example.com",
};

export type LicenseType = "desktop" | "web";

export const LICENSES: Record<LicenseType, { label: string; desc: string; formats: string[] }> = {
  desktop: {
    label: "Desktop",
    desc: "PC에 설치해서 인쇄물, 영상, 이미지, 로고·CI/BI 제작 · PC 1대 · 영구",
    formats: ["otf/ttf"], // 마스터와 같은 형식
  },
  web: {
    label: "Web",
    desc: "웹사이트에 웹폰트로 임베딩 · 도메인 1개 · 영구",
    formats: ["woff", "woff2"],
  },
};
export const LICENSE_TYPES = Object.keys(LICENSES) as LicenseType[];
export const isLicenseType = (v: unknown): v is LicenseType => typeof v === "string" && v in LICENSES;

export const itemNameOf = (p: FontProduct, license: LicenseType) => `${p.family} ${p.style} · ${LICENSES[license].label}`;

export const MAX_CART_ITEMS = 10; // 결제 후 항목마다 워터마크를 넣으므로(항목당 수 초) 한 주문의 상한

export type CartItem = { slug: string; license: LicenseType };
export type BookCartItem = { slug: string; quantity: number };

/** order_items 에 저장할 항목. 책은 fontId 와 license 가 없다. */
export type PricedItem = {
  slug: string;
  fontId: string | null;
  license: LicenseType | null;
  name: string;
  price: number;
  quantity: number;
  taxFree: boolean;
};
export type PricedCart = { items: PricedItem[]; shippingFee: number; taxFreeAmount: number; total: number };

/** 폰트 장바구니를 서버 상품표로 다시 계산한다. 잘못된 항목·중복·상한 초과면 error. */
export function priceFontCart(raw: unknown, products: FontProduct[]): PricedCart | { error: string } {
  if (!Array.isArray(raw) || raw.length === 0) return { error: "EMPTY_CART" };
  if (raw.length > MAX_CART_ITEMS) return { error: "TOO_MANY_ITEMS" };
  const seen = new Set<string>();
  const items: PricedItem[] = [];
  for (const r of raw) {
    const product = products.find((p) => p.slug === r?.slug);
    const license: unknown = r?.license;
    if (!product || !isLicenseType(license)) return { error: "INVALID_ITEM" };
    const key = `${product.slug}:${license}`;
    if (seen.has(key)) return { error: "DUPLICATE_ITEM" };
    seen.add(key);
    items.push({ slug: product.slug, fontId: product.fontId, license, name: itemNameOf(product, license), price: product.prices[license], quantity: 1, taxFree: false });
  }
  return { items, shippingFee: 0, taxFreeAmount: 0, total: items.reduce((s, i) => s + i.price, 0) };
}

export const MAX_BOOK_QUANTITY = 10; // 한 주문에서 같은 책을 살 수 있는 최대 권수
// 국내 배송비. 팀이 정하기 전의 임시 값이다.
export const SHIPPING_FEE = 3000;

/** 책 장바구니를 계산한다. 배송비는 과세로 보고 면세 금액에 넣지 않는다 (세무사 확인 전). */
export function priceBookCart(raw: unknown, products: BookProduct[]): PricedCart | { error: string } {
  if (!Array.isArray(raw) || raw.length === 0) return { error: "EMPTY_CART" };
  if (raw.length > MAX_CART_ITEMS) return { error: "TOO_MANY_ITEMS" };
  const seen = new Set<string>();
  const items: PricedItem[] = [];
  for (const r of raw) {
    const product = products.find((p) => p.slug === r?.slug);
    const quantity: unknown = r?.quantity;
    if (!product) return { error: "INVALID_ITEM" };
    if (typeof quantity !== "number" || !Number.isInteger(quantity) || quantity < 1 || quantity > MAX_BOOK_QUANTITY) return { error: "INVALID_QUANTITY" };
    if (seen.has(product.slug)) return { error: "DUPLICATE_ITEM" };
    seen.add(product.slug);
    if (product.stock < quantity) return { error: "OUT_OF_STOCK" };
    items.push({ slug: product.slug, fontId: null, license: null, name: product.name, price: product.price, quantity, taxFree: product.taxFree });
  }
  const sum = (list: PricedItem[]) => list.reduce((s, i) => s + i.price * i.quantity, 0);
  return { items, shippingFee: SHIPPING_FEE, taxFreeAmount: sum(items.filter((i) => i.taxFree)), total: sum(items) + SHIPPING_FEE };
}

export type ShippingAddress = { recipient: string; phone: string; postcode: string; address1: string; address2: string; memo: string };

/** 국내 배송지만 받는다. 비었거나 형식이 틀리면 null. */
export function parseShipping(raw: unknown): ShippingAddress | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const text = (k: string) => (typeof r[k] === "string" ? r[k].trim() : "");
  const a = { recipient: text("recipient"), phone: text("phone").replace(/\D/g, ""), postcode: text("postcode"), address1: text("address1"), address2: text("address2"), memo: text("memo") };
  if (!a.recipient || a.recipient.length > 60 || !a.address1 || a.address1.length > 200 || a.address2.length > 200 || a.memo.length > 200) return null;
  if (!/^0\d{8,10}$/.test(a.phone) || !/^\d{5}$/.test(a.postcode)) return null;
  return a;
}

export function orderNameOf(items: { name: string }[]): string {
  // 토스 orderName 은 100자 이내
  const first = items[0].name;
  return (items.length > 1 ? `${first} 외 ${items.length - 1}건` : first).slice(0, 100);
}

/** 브라우저(장바구니 화면)에 넘겨도 되는 상품 정보만. 마스터 파일명·fontId 는 빼고 준다. */
export function publicCatalog(products: FontProduct[]) {
  return products.map((p) => ({ slug: p.slug, family: p.family, style: p.style, prices: p.prices }));
}
export type PublicProduct = ReturnType<typeof publicCatalog>[number];

/** 책 화면에 넘겨도 되는 정보. 정확한 재고 대신 한 번에 살 수 있는 수량만 준다 (0 이면 품절). */
export function publicBooks(products: BookProduct[]) {
  return products.map((p) => ({ slug: p.slug, name: p.name, price: p.price, max: Math.min(p.stock, MAX_BOOK_QUANTITY) }));
}
export type PublicBook = ReturnType<typeof publicBooks>[number];

export const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;

// 도메인 1개: 스킴·경로 없이 example.com 형태로 저장한다
export function normalizeDomain(raw: unknown): string | null {
  let d = String(raw ?? "").trim().toLowerCase();
  d = d.replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/^www\./, "");
  return /^(?=.{3,253}$)([a-z0-9가-힣](-*[a-z0-9가-힣])*\.)+[a-z가-힣]{2,}$/.test(d) ? d : null;
}
