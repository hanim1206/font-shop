// 산돌 상세페이지식 동적 서브셋: 미리보기에 입력한 글자만 잘라 작은 woff2 로 내려준다.
// 브라우저에는 전체 폰트가 가지 않는다. 대신 글자를 계속 바꿔 넣으면 조금씩 모을 수는 있으므로
// IP 별로 한 시간과 하루에 새로 받을 수 있는 글자 수를 제한한다. 센 것은 DB(preview_glyphs)에 둔다.
import "server-only";
import { createHmac } from "node:crypto";
import subsetFont from "subset-font";
import type { FontProduct } from "./catalog";
import { required } from "./env";
import { readPreviewMaster } from "./preview-master";
import { supabaseAdmin } from "./supabase/admin";

export const MAX_CHARS_PER_REQUEST = 60; // 서로 다른 글자 기준
export const MAX_GLYPHS_PER_HOUR = Number(process.env.PREVIEW_GLYPHS_PER_HOUR || 300);
export const MAX_GLYPHS_PER_DAY = Number(process.env.PREVIEW_GLYPHS_PER_DAY || 600);

const masters = new Map<string, Promise<Buffer>>();
const cache = new Map<string, Buffer>(); // 같은 글자 조합은 다시 자르지 않는다 (작은 LRU)

export function uniqueChars(text: string): string[] {
  return [...new Set([...text.normalize("NFC")].filter((c) => c.trim() !== "" || c === " "))].sort();
}

/** 이번 글자를 센다. 하루 안에 이미 받은 글자는 세지 않고, 한도를 넘으면 어느 한도인지 돌려준다. */
export async function takeGlyphs(ip: string, chars: string[]): Promise<"ok" | "hour" | "day"> {
  // IP 는 그대로 저장하지 않는다
  const visitor = createHmac("sha256", required("FONTMARK_SECRET")).update(`visitor:${ip}`).digest("hex").slice(0, 32);
  const { data, error } = await supabaseAdmin().rpc("take_preview_glyphs", {
    p_visitor: visitor,
    p_glyphs: chars,
    p_hour_limit: MAX_GLYPHS_PER_HOUR,
    p_day_limit: MAX_GLYPHS_PER_DAY,
  });
  if (error) throw new Error(`take_preview_glyphs: ${error.message}`);
  return data as "ok" | "hour" | "day";
}

export async function previewWoff2(product: FontProduct, chars: string[]): Promise<Buffer> {
  const key = `${product.fontId}:${chars.join("")}`;
  const hit = cache.get(key);
  if (hit) return hit;
  let m = masters.get(product.fontId);
  if (!m) {
    m = readPreviewMaster(product);
    masters.set(product.fontId, m);
    m.catch(() => masters.delete(product.fontId)); // 실패를 기억하지 않고 다음 요청에서 다시 해 본다
  }
  const out = await subsetFont(await m, chars.join(""), {
    targetFormat: "woff2",
    preserveNameIds: [1, 2], // 패밀리·스타일 이름만 남긴다
  });
  if (cache.size > 500) cache.delete(cache.keys().next().value!);
  cache.set(key, out);
  return out;
}

export function previewUrl(slug: string, text: string) {
  return `/api/preview?font=${encodeURIComponent(slug)}&text=${encodeURIComponent(uniqueChars(text).join(""))}`;
}
