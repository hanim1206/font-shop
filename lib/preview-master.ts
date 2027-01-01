// 미리보기에 쓰는 마스터. 판매용과 다른 번호(PREVIEW_MARK)를 심어 두어, 조각을 모아 만든 파일도 검사에서 구분된다.
// 처음 한 번 만들어 비공개 버킷 masters/preview/ 에 두고, 그 뒤에는 내려받아 쓴다.
import "server-only";
import { createHmac } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { required, siteUrl } from "./env";
import { embedWatermark } from "./fontmark";
import { cachedMaster, storeMaster } from "./masters";

/** 주문번호는 10001 부터 시작하므로 겹치지 않는다. 공개한 뒤에는 바꾸지 않는다. */
export const PREVIEW_MARK = 1;

const pending = new Map<string, Promise<Buffer>>();

export function readPreviewMaster(font: { fontId: string; masterFile: string }): Promise<Buffer> {
  // 비밀키나 폰트 버전이 바뀌면 이름도 바뀌어 예전 파일을 쓰지 않는다
  const tag = createHmac("sha256", required("FONTMARK_SECRET")).update(`preview:${font.fontId}:${PREVIEW_MARK}`).digest("hex").slice(0, 12);
  const key = `preview/${font.masterFile}.${tag}`;
  let job = pending.get(key);
  if (!job) {
    job = load(key, font).finally(() => pending.delete(key));
    pending.set(key, job);
  }
  return job;
}

async function load(key: string, font: { fontId: string; masterFile: string }): Promise<Buffer> {
  const hit = await cachedMaster(key);
  if (hit) return readFile(hit);
  const tmp = await mkdtemp(path.join(os.tmpdir(), "preview-"));
  try {
    const made = await embedWatermark({
      masterFile: font.masterFile,
      fontId: font.fontId,
      orderNo: PREVIEW_MARK,
      orderId: "PREVIEW",
      licensee: "Preview",
      site: siteUrl(),
      outDir: tmp,
      basename: "preview",
      formats: ["otf"], // 마스터와 같은 형식
    });
    const body = await readFile(made.files[0].path);
    await storeMaster(key, body);
    return body;
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}
