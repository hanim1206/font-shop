// 유출 의심 파일 검사. POST multipart(file). ADMIN_EMAILS 계정만.
import { NextResponse } from "next/server";
import { isAdminEmail } from "@/lib/env";
import { checkLeak, MAX_LEAK_BYTES } from "@/lib/leak-check";
import { currentUser } from "@/lib/supabase/server";

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

export async function POST(req: Request) {
  const user = await currentUser();
  if (!isAdminEmail(user?.email)) return fail("forbidden", 403);
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return fail("forbidden", 403);

  // 본문을 읽기 전에 크기부터 본다 (multipart 머리글 몫으로 조금 더 받는다)
  if (Number(req.headers.get("content-length") ?? 0) > MAX_LEAK_BYTES + 64 * 1024) return fail("too_large", 413);
  const file = (await req.formData().catch(() => null))?.get("file");
  if (!(file instanceof File) || file.size === 0) return fail("no_file", 400);
  if (file.size > MAX_LEAK_BYTES) return fail("too_large", 413);

  const report = await checkLeak(Buffer.from(await file.arrayBuffer()), file.name);
  if (!report) return fail("not_font", 422);
  return NextResponse.json(report, { headers: { "Cache-Control": "no-store" } });
}
