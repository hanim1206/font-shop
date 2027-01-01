// 상품표(products) 읽기. 마스터 파일명과 재고가 들어 있으므로 서버에서만 읽는다.
import "server-only";
import type { BookProduct, FontProduct } from "./catalog";
import { supabaseAdmin } from "./supabase/admin";
import type { Tables } from "./supabase/database.types";

type Row = Tables<"products">;

// 종류마다 필요한 값이 비어 있지 않은 것은 DB 제약(products_kind_fields)이 보장한다
const toFont = (r: Row): FontProduct => ({
  kind: "font",
  slug: r.slug,
  family: r.name,
  style: r.style!,
  weight: r.weight!,
  fontId: r.font_id!,
  masterFile: r.master_file!,
  downloadName: r.download_name!,
  prices: { desktop: r.price_desktop!, web: r.price_web! },
  sample: r.sample!,
  description: r.description,
});
const toBook = (r: Row): BookProduct => ({
  kind: "book",
  slug: r.slug,
  name: r.name,
  price: r.price!,
  taxFree: r.tax_free,
  stock: r.stock!,
  description: r.description,
});

async function listOnSale(kind: "font" | "book"): Promise<Row[]> {
  const { data, error } = await supabaseAdmin().from("products").select().eq("kind", kind).eq("on_sale", true).order("sort").order("slug");
  if (error) throw new Error(`products: ${error.message}`);
  return data;
}
export const listFonts = async () => (await listOnSale("font")).map(toFont);
export const listBooks = async () => (await listOnSale("book")).map(toBook);

export async function findBook(slug: string): Promise<BookProduct | null> {
  const { data, error } = await supabaseAdmin().from("products").select().eq("kind", "book").eq("slug", slug).eq("on_sale", true).maybeSingle();
  if (error) throw new Error(`products: ${error.message}`);
  return data && toBook(data);
}

/** 유출 검사용. 판매를 멈춘 폰트도 이미 팔렸을 수 있으므로 모두 읽는다. */
export async function listAllFonts(): Promise<FontProduct[]> {
  const { data, error } = await supabaseAdmin().from("products").select().eq("kind", "font").order("sort").order("slug");
  if (error) throw new Error(`products: ${error.message}`);
  return data.map(toFont);
}

/** 폰트 하나. 이미 산 주문의 파일을 만들 때는 판매를 멈춘 폰트도 찾아야 한다 (includeHidden). */
export async function findFont(slug: string, { includeHidden = false } = {}): Promise<FontProduct | null> {
  let q = supabaseAdmin().from("products").select().eq("kind", "font").eq("slug", slug);
  if (!includeHidden) q = q.eq("on_sale", true);
  const { data, error } = await q.maybeSingle();
  if (error) throw new Error(`products: ${error.message}`);
  return data && toFont(data);
}
