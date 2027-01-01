// 관리자가 상품을 고친다. 폰트의 원본 파일과 font_id 는 워터마크와 묶여 있어 여기서 바꾸지 않는다.
import "server-only";
import { supabaseAdmin } from "../supabase/admin";
import type { Tables } from "../supabase/database.types";

export type ProductRow = Tables<"products">;
type Result = { ok: true; slug: string } | { ok: false; error: string };

export async function listProducts(): Promise<ProductRow[]> {
  const { data, error } = await supabaseAdmin().from("products").select().order("kind").order("sort").order("slug");
  if (error) throw new Error(`products: ${error.message}`);
  return data;
}

export async function getProduct(slug: string): Promise<ProductRow | null> {
  const { data, error } = await supabaseAdmin().from("products").select().eq("slug", slug).maybeSingle();
  if (error) throw new Error(`products: ${error.message}`);
  return data;
}

const MAX_PRICE = 100_000_000;
const whole = (v: string, min: number, max: number) => {
  const n = Number(v.replace(/[,\s]/g, ""));
  return v.trim() !== "" && Number.isInteger(n) && n >= min && n <= max ? n : null;
};

export type ProductInput = Record<"name" | "description" | "sort" | "sample" | "price_desktop" | "price_web" | "price" | "stock", string> & { on_sale: boolean; tax_free: boolean };

function parse(kind: "font" | "book", f: ProductInput) {
  const name = f.name.trim();
  if (!name || name.length > 60) return { error: "이름을 60자 안으로 적어 주세요." };
  const description = f.description.trim();
  if (description.length > 2000) return { error: "설명은 2,000자까지 적을 수 있어요." };
  const sort = whole(f.sort, 0, 9999);
  if (sort === null) return { error: "순서는 0부터 9999까지의 숫자예요." };
  const base = { name, description, sort, on_sale: f.on_sale };
  if (kind === "font") {
    const [price_desktop, price_web] = [whole(f.price_desktop, 1, MAX_PRICE), whole(f.price_web, 1, MAX_PRICE)];
    if (!price_desktop || !price_web) return { error: "가격은 1원 이상의 숫자로 적어 주세요." };
    const sample = f.sample.trim();
    if (!sample || [...new Set(sample)].length > 50) return { error: "견본 문장은 서로 다른 글자 50자 안으로 적어 주세요." };
    return { patch: { ...base, price_desktop, price_web, sample } };
  }
  const price = whole(f.price, 1, MAX_PRICE);
  if (!price) return { error: "가격은 1원 이상의 숫자로 적어 주세요." };
  const stock = whole(f.stock, 0, 100_000);
  if (stock === null) return { error: "재고는 0 이상의 숫자로 적어 주세요." };
  return { patch: { ...base, price, stock, tax_free: f.tax_free } };
}

/** version: 화면을 열었을 때의 updated_at. 그 사이 책이 팔렸거나 다른 사람이 고쳤으면 덮어쓰지 않는다. */
export async function saveProduct(slug: string, version: string, input: ProductInput): Promise<Result> {
  const cur = await getProduct(slug);
  if (!cur) return { ok: false, error: "상품을 찾지 못했어요." };
  const p = parse(cur.kind, input);
  if (!p.patch) return { ok: false, error: p.error };
  const { data, error } = await supabaseAdmin().from("products").update({ ...p.patch, updated_at: new Date().toISOString() })
    .eq("slug", slug).eq("updated_at", version).select("slug").maybeSingle();
  if (error) throw new Error(`products: ${error.message}`);
  if (!data) return { ok: false, error: "그 사이 책이 팔렸거나 다른 사람이 고쳤어요. 새로고침해서 지금 재고를 보고 다시 고쳐 주세요." };
  return { ok: true, slug };
}

export async function createBook(slugRaw: string, input: ProductInput): Promise<Result> {
  const slug = slugRaw.trim();
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || slug.length > 60) return { ok: false, error: "주소 이름은 영문 소문자, 숫자, 붙임표(-)로 적어 주세요. 예: letter-book" };
  const p = parse("book", input);
  if (!p.patch) return { ok: false, error: p.error };
  const { error } = await supabaseAdmin().from("products").insert({ ...p.patch, slug, kind: "book" });
  if (error?.code === "23505") return { ok: false, error: "이미 쓰는 주소 이름이에요." };
  if (error) throw new Error(`products: ${error.message}`);
  return { ok: true, slug };
}
