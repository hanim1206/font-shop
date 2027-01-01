// 유출 의심 파일 검사. 파일에 숨은 번호를 읽어 주문 기록과 맞춰 본다 (관리자 화면 /admin/leak-check).
import "server-only";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { FontProduct } from "./catalog";
import { extractWatermark } from "./fontmark";
import { PREVIEW_MARK } from "./preview-master";
import { listAllFonts } from "./products";
import { supabaseAdmin } from "./supabase/admin";

export const MAX_LEAK_BYTES = 30 * 1024 * 1024; // Cloud Run 이 요청 하나를 32MB 까지 받는다

export type LeakOrder = {
  licensee: string | null;
  licenseeType: string;
  email: string;
  createdAt: string;
  status: string;
  webDomain: string | null;
  items: string[];
  downloads: { at: string; via: string; ip: string | null }[];
};
export type LeakReport = {
  filename: string;
  verdict: "order" | "order_unsure" | "preview" | "unknown_order" | "none";
  unsure?: "weak" | "name_only" | "other_font";
  number?: number;
  fontName?: string;
  order?: LeakOrder;
  /** 이름 정보에 적힌 번호가 숨은 번호와 다를 때 그 번호 */
  nameMismatch?: number;
  checked: number;
  skipped: string[];
};

/** 확장자를 믿지 않고 파일 앞 4바이트로 본다 */
export function looksLikeFont(body: Buffer): boolean {
  const tag = body.subarray(0, 4).toString("latin1");
  return ["\0\x01\0\0", "OTTO", "true", "wOFF", "wOF2"].includes(tag);
}

async function findOrder(orderNo: number) {
  const { data, error } = await supabaseAdmin()
    .from("orders")
    .select("licensee_name, licensee_type, customer_email, created_at, status, web_domain, order_items(item_name, license_type, font_id), downloads(via, ip, at)")
    .eq("kind", "font")
    .eq("order_no", orderNo)
    .maybeSingle();
  if (error) throw new Error(`orders: ${error.message}`);
  return data;
}

const toLeakOrder = (o: NonNullable<Awaited<ReturnType<typeof findOrder>>>): LeakOrder => ({
  licensee: o.licensee_name,
  licenseeType: o.licensee_type,
  email: o.customer_email,
  createdAt: o.created_at,
  status: o.status,
  webDomain: o.web_domain,
  items: o.order_items.map((i) => i.item_name),
  downloads: [...o.downloads].sort((a, b) => a.at.localeCompare(b.at)),
});

type Found = { font: FontProduct; number: number; strong: boolean };

/** 폰트로 읽을 수 없으면 null */
export async function checkLeak(body: Buffer, filename: string): Promise<LeakReport | null> {
  if (!looksLikeFont(body)) return null;
  const dir = await mkdtemp(path.join(os.tmpdir(), "leak-"));
  try {
    const suspect = path.join(dir, "suspect");
    await writeFile(suspect, body);

    // 어느 폰트인지 모르므로 마스터를 하나씩 대 본다. 확실한 번호가 나오면 멈춘다.
    const queue = await listAllFonts();
    const skipped: string[] = [];
    const weak: Found[] = [];
    let strong: Found | null = null;
    let named: { fontId?: string; number: number } | null = null;
    let checked = 0;
    while (queue.length && !strong) {
      const font = queue.shift()!;
      let out;
      try {
        out = await extractWatermark(font.masterFile, font.fontId, suspect);
      } catch (e) {
        console.error(`leak check: ${font.fontId}`, e);
        skipped.push(`${font.family} ${font.style}`);
        continue;
      }
      if (out.error) return null;
      checked++;
      const layer = out.outline_layer;
      if (layer.found) {
        const hit = { font, number: Number(layer.order_id), strong: layer.confidence === "high" };
        if (hit.strong) strong = hit;
        else weak.push(hit);
      }
      // 이름 정보에 폰트 이름이 남아 있으면 그 폰트를 다음 차례로 당긴다
      if (!named && /^\d{1,10}$/.test(out.name_layer.order ?? "")) named = { fontId: out.name_layer.font, number: Number(out.name_layer.order) };
      const next = queue.findIndex((f) => f.fontId === named?.fontId);
      if (next > 0) queue.unshift(...queue.splice(next, 1));
    }

    const base = { filename, checked, skipped };
    const label = (f: FontProduct) => `${f.family} ${f.style}`;
    if (strong) {
      const hit = { ...base, number: strong.number, fontName: label(strong.font), ...(named && named.number !== strong.number && { nameMismatch: named.number }) };
      if (strong.number === PREVIEW_MARK) return { ...hit, verdict: "preview" };
      const order = await findOrder(strong.number);
      if (!order) return { ...hit, verdict: "unknown_order" };
      const bought = order.order_items.some((i) => i.font_id === strong.font.fontId);
      return { ...hit, verdict: bought ? "order" : "order_unsure", ...(!bought && { unsure: "other_font" as const }), order: toLeakOrder(order) };
    }
    // 약한 결과는 우연히 맞은 번호일 수 있다. 그 폰트를 산 주문이 실제로 있을 때만 보여 준다.
    for (const w of weak) {
      if (w.number === PREVIEW_MARK) continue;
      const order = await findOrder(w.number);
      if (order?.order_items.some((i) => i.font_id === w.font.fontId))
        return { ...base, verdict: "order_unsure", unsure: "weak", number: w.number, fontName: label(w.font), order: toLeakOrder(order) };
    }
    if (named) {
      const order = await findOrder(named.number);
      if (order) return { ...base, verdict: "order_unsure", unsure: "name_only", number: named.number, order: toLeakOrder(order) };
    }
    return { ...base, verdict: "none" };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
