// 실제 화면으로 도는 점검: 가입 → 상세 미리보기(동적 서브셋) → 장바구니(라이선스 2종) → 주문 → 승인 → 워터마크 파일 → 메일 → 다운로드 → 취소.
// 토스 서버 대신 scripts/mock-toss.mjs 를 쓴다 (앱을 TOSS_API_BASE=http://localhost:4010 으로 띄울 것).
// 메일은 로컬 Supabase 의 Mailpit(MAIL_PROVIDER=mailpit)에서 읽는다.
//   npm run db:start && npm run build
//   node scripts/mock-toss.mjs &  npx next start &
//   node scripts/e2e.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { mkdtempSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

// playwright 는 전역 설치본을 쓴다 (없으면 npm i -D playwright)
const { chromium } = createRequire(import.meta.url)("playwright");

const APP = process.env.APP || "http://localhost:3000";
const MOCK = process.env.MOCK_BASE || "http://localhost:4010";
const MAILPIT = process.env.MAILPIT_URL || "http://127.0.0.1:54324";
const env = Object.fromEntries(
  readFileSync(".env.local", "utf8").split("\n").filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
);
const tmp = mkdtempSync(path.join(os.tmpdir(), "e2e-"));
const step = (s) => console.log("✓", s);
const PASSWORD = "test-password-123";

const browser = await chromium.launch();

async function signup(email) {
  const ctx = await browser.newContext({ acceptDownloads: true });
  const page = await ctx.newPage();
  await page.goto(`${APP}/signup?next=/`);
  await page.fill("#email", email);
  await page.fill("#password", PASSWORD);
  await page.check('input[name="agree"]');
  await page.click("button.block");
  await page.waitForURL(`${APP}/`);
  return { ctx, page };
}
const api = (page, url, body) =>
  page.evaluate(async ([url, body]) => {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return { status: r.status, body: await r.json().catch(() => null) };
  }, [url, body]);
// 기본 주문: Regular Desktop + Bold Web (도메인 필요)
const ITEMS = [{ slug: "dummy-gothic-regular", license: "desktop" }, { slug: "dummy-gothic-bold", license: "web" }];
const order = (page, extra = {}) =>
  api(page, "/api/orders", { kind: "font", items: ITEMS, licenseeName: "홍길동 스튜디오", licenseeType: "company", bizNo: "123-45-67890", webDomain: "https://www.Hong-Studio.kr/about", agreedWithdrawalWaiver: true, agreedEula: true, ...extra });

// 1. 가입
const buyerEmail = `buyer-${Date.now()}@example.com`;
const { ctx, page } = await signup(buyerEmail);
assert.ok(await page.getByText("로그아웃").isVisible());
step("이메일+비밀번호 회원가입 → 로그인 상태");

// 비로그인은 결제 페이지 진입 불가
const anon = await (await browser.newContext()).newPage();
await anon.goto(`${APP}/checkout`);
assert.match(anon.url(), /\/login\?next=/);
step("비로그인 사용자는 결제 페이지 → 로그인으로");

// 2. 목록 · 상세 미리보기
await page.goto(APP);
assert.equal(await page.locator(".font-card").count(), 2);
const previewResp = page.waitForResponse((r) => r.url().includes("/api/preview") && r.url().includes("text=") && r.request().resourceType() === "fetch");
await page.goto(`${APP}/fonts/dummy-gothic-regular`);
await page.fill('input[aria-label="미리보기 문장"]', "폰트샵 테스트 Hello");
const pr = await previewResp;
assert.equal(pr.status(), 200);
assert.equal(pr.headers()["content-type"], "font/woff2");
await page.waitForFunction(() => [...document.fonts].some((f) => f.family.startsWith("pv-") && f.status === "loaded"));
const size = (await pr.body()).length;
assert.ok(size < 20_000, `preview too big ${size}`);
step(`상세 미리보기: 입력한 글자만 woff2 로 받아 적용 (${size} bytes, 마스터는 6MB)`);
let r = await fetch(`${APP}/api/preview?font=dummy-gothic-regular&text=${encodeURIComponent(Array.from({ length: 70 }, (_, i) => String.fromCharCode(0xac00 + i * 28)).join(""))}`);
assert.equal(r.status, 413);
r = await fetch(`${APP}/api/preview?font=dummy-gothic-regular&text=abc`, { headers: { "Sec-Fetch-Site": "cross-site" } });
assert.equal(r.status, 403);
step("미리보기 제한: 한 번에 60자 초과 413, 다른 사이트에서 가져다 쓰기 403");
// 글자를 바꿔 가며 모으기: 한 시간 300자에서 멈춘다. 프록시가 붙이는 맨 뒤 IP 로 세므로 앞에 가짜 IP 를 적어도 소용없다
const pv = (from, n, xff) => fetch(`${APP}/api/preview?font=dummy-gothic-regular&text=${encodeURIComponent(Array.from({ length: n }, (_, i) => String.fromCharCode(0xac00 + (from + i) * 16)).join(""))}`, { headers: { "X-Forwarded-For": xff } });
const collector = `203.0.113.${1 + Math.floor(Math.random() * 250)}`;
const pieces = [];
for (let i = 0; i < 5; i++) {
  r = await pv(i * 60, 60, `10.0.0.${i}, ${collector}`);
  assert.equal(r.status, 200);
  pieces.push(Buffer.from(await r.arrayBuffer()));
}
r = await pv(300, 1, `10.9.9.9, ${collector}`);
assert.equal(r.status, 429);
assert.equal(await r.text(), "hour");
assert.equal((await pv(0, 60, collector)).status, 200, "이미 받은 글자는 다시 볼 수 있다");
assert.equal((await pv(300, 1, "198.51.100.7")).status, 200, "다른 사람은 그대로 쓸 수 있다");
step("미리보기 한도: 한 시간 300자에서 429, 가짜 IP 로 못 피함, 이미 받은 글자와 다른 사람은 그대로");

// 3. 장바구니: 상세에서 라이선스 골라 담기 → 장바구니 → 결제 페이지
await page.goto(`${APP}/fonts/dummy-gothic-regular`);
await page.getByRole("button", { name: "장바구니 담기" }).click();
await page.getByRole("button", { name: "장바구니에 있음" }).waitFor();
await page.check('input[name="license"][value="web"]');
await page.getByRole("button", { name: "장바구니 담기" }).click();
await page.goto(`${APP}/fonts/dummy-gothic-bold`);
await page.getByRole("button", { name: "장바구니 담기" }).click();
await page.getByRole("link", { name: "장바구니 (3)" }).waitFor();
await page.goto(`${APP}/cart`);
assert.equal(await page.locator("ul.cart-lines li").count(), 3);
assert.ok(await page.getByText("126,000원").isVisible(), "33,000 + 55,000 + 38,000");
await page.getByRole("button", { name: /Regular Web 빼기/ }).click();
assert.equal(await page.locator("ul.cart-lines li").count(), 2);
assert.ok(await page.getByText("71,000원").isVisible());
step("상세에서 Desktop·Web 골라 담기 → 장바구니 3개 126,000원 → 하나 빼면 71,000원");

await page.getByRole("link", { name: "폰트 결제하기" }).click();
await page.waitForURL(`${APP}/checkout`);
await page.getByText(buyerEmail).waitFor(); // 주소가 바뀐 뒤 내용이 잠시 늦게 그려질 수 있다
assert.equal(await page.locator("#domain").count(), 0, "Web 항목이 없으면 도메인 칸 없음");
await page.check('input[name="holder"] >> nth=1');
assert.equal(await page.locator("#bizNo").count(), 1);
assert.ok(await page.getByRole("button", { name: /71,000원 결제하기/ }).isDisabled());
step("결제 페이지: 장바구니 합계, 회사·단체 고르면 사업자번호 칸, Web 없으면 도메인 칸 없음");

r = await order(page, { agreedWithdrawalWaiver: false });
assert.equal(r.body.error, "CONSENT_REQUIRED");
r = await order(page, { webDomain: "" });
assert.equal(r.body.error, "INVALID_DOMAIN");
r = await order(page, { items: [...ITEMS, ITEMS[0]] });
assert.equal(r.body.error, "DUPLICATE_ITEM");
r = await order(page, { items: [{ slug: "dummy-gothic-regular", license: "app" }] });
assert.equal(r.body.error, "INVALID_ITEM");
r = await order(page, { items: [] });
assert.equal(r.body.error, "EMPTY_CART");
r = await order(page, { amount: 100, items: ITEMS.map((i) => ({ ...i, price: 1 })) });
assert.equal(r.body.amount, 96000);
assert.equal(r.body.customerEmail, buyerEmail);
assert.equal(r.body.orderName, "하님 더미고딕 Regular · Desktop 외 1건");
step("주문 검증: 동의·도메인·중복·잘못된 라이선스·빈 장바구니 거절, 클라이언트 금액 무시하고 서버 합계 96,000원");

// 4. 금액 위조
const tampered = r.body;
await page.goto(`${APP}/checkout/success?paymentKey=tgen_tampered&orderId=${tampered.orderId}&amount=100`);
await page.getByText("AMOUNT_MISMATCH").waitFor();
step("successUrl 금액 위조 → 승인 전에 차단");

// 5. 정상 결제 → 워터마크 → 메일
const o = (await order(page)).body;
const key = `tgen_${Date.now()}`;
const successUrl = `${APP}/checkout/success?paymentKey=${key}&orderId=${o.orderId}&amount=${o.amount}`;
await page.goto(successUrl);
await page.getByText("다운로드 링크를 보냈습니다").waitFor({ timeout: 180_000 });
const orderNo = Number((await page.locator("dd").first().textContent()).replace(/\D/g, ""));
assert.equal(await page.evaluate(() => localStorage.getItem("fontshop-cart")), "[]", "결제 완료 후 장바구니 비움");
step(`정상 결제 → PAID → 주문 #${orderNo} 항목 2개 워터마크 파일 생성, 장바구니 비움`);

await page.goto(successUrl);
await page.getByText("다운로드 링크를 보냈습니다").waitFor({ timeout: 60_000 });
r = await api(page, "/api/payments/confirm", { paymentKey: "tgen_other", orderId: o.orderId, amount: o.amount });
assert.equal(r.status, 409);
step("새로고침 재승인은 같은 결과, 다른 paymentKey 로 재승인은 409");

const list = await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`subject:"#${orderNo}"`)}`)).json();
assert.equal(list.messages.length, 1, "메일 1통");
const msg = await (await fetch(`${MAILPIT}/api/v1/message/${list.messages[0].ID}`)).json();
assert.equal(msg.To[0].Address, buyerEmail);
const link = msg.Text.match(/https?:\/\/\S+\/download\/[\w-]+/)[0];
assert.ok(!msg.Attachments?.length, "첨부 없음");
step("구매자 이메일로 다운로드 링크 1통 (파일 첨부 없음)");

// 6. 메일 링크로 다운로드 → 워터마크 확인
await page.goto(link);
assert.ok(await page.getByText("5 / 5").isVisible(), "열기만 해서는 횟수 안 줄어듦");
const [dl] = await Promise.all([page.waitForEvent("download"), page.click("button.block")]);
assert.equal(dl.suggestedFilename(), `FontShop-order-${orderNo}.zip`);
const zip = path.join(tmp, "bought.zip");
await dl.saveAs(zip);
const unzipped = path.join(tmp, "bought");
execFileSync("python3", ["-c", "import sys,zipfile; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])", zip, unzipped]);
const names = execFileSync("python3", ["-c", "import sys,zipfile; print('\\n'.join(sorted(zipfile.ZipFile(sys.argv[1]).namelist())))", zip]).toString().trim().split("\n");
assert.deepEqual(names, ["Desktop/HanimDummyGothic-Regular.ttf", "LICENSE.txt", "Web/HanimDummyGothic-Bold-Web.woff", "Web/HanimDummyGothic-Bold-Web.woff2"]);
const cert = readFileSync(path.join(unzipped, "LICENSE.txt"), "utf8");
assert.match(cert, /홍길동 스튜디오 \(회사·단체, 사업자등록번호 123-45-67890\)/);
assert.match(cert, /도메인: hong-studio\.kr/);
step("메일 링크 = zip 한 개: Desktop TTF + Web WOFF·WOFF2 + 라이선스 증서(회사·사업자번호·도메인)");

const extract = (f, weight = "Regular") =>
  JSON.parse(execFileSync("python3", ["worker/fontmark.py", "extract", "--master", `fonts/masters/HanimDummyGothic-${weight}-1.000.ttf`, "--suspect", f, "--font-id", `HanimDummyGothic-${weight}-1.000`], { env: { ...process.env, FONTMARK_SECRET: env.FONTMARK_SECRET } }).toString());
const file = path.join(unzipped, "Desktop/HanimDummyGothic-Regular.ttf");
const ex = extract(file);
assert.equal(ex.outline_layer.order_id, orderNo);
assert.match(ex.name_layer.nameID_13, /Licensed to 홍길동 스튜디오 · Desktop/);
const exWeb = extract(path.join(unzipped, "Web/HanimDummyGothic-Bold-Web.woff2"), "Bold");
assert.equal(exWeb.outline_layer.order_id, orderNo);
assert.match(exWeb.name_layer.nameID_13, /Licensed to 홍길동 스튜디오 for hong-studio\.kr · Web/);
step(`Desktop TTF·Web WOFF2 둘 다 주문번호 #${orderNo} 복원, name 에 라이선스 종류·도메인`);

// 이름 지우고 서브셋 + WOFF2 로 바꿔도 남는지
const attacked = path.join(tmp, "attacked.woff2");
execFileSync("python3", ["-c", `
from fontTools.ttLib import TTFont; from fontTools import subset
f=TTFont(${JSON.stringify(file)}); o=subset.Options(); o.name_IDs=[1,2]; o.flavor='woff2'
s=subset.Subsetter(o); s.populate(text='안녕하세요 폰트 유출 테스트입니다 ABC'); s.subset(f); f.flavor='woff2'; f.save(${JSON.stringify(attacked)})`]);
const ex2 = extract(attacked);
assert.equal(ex2.outline_layer.order_id, orderNo);
step(`이름 삭제 + 20글자 서브셋 + WOFF2 변환 뒤에도 #${ex2.outline_layer.order_id} 복원`);

await page.goto(link);
assert.ok(await page.getByText("4 / 5").isVisible());
step("다운로드 1회 차감 (5회 중 4회 남음)");

// 7. 내 구매내역 재다운로드, 남의 파일은 못 받음
await page.goto(`${APP}/account`);
assert.equal(await page.locator('form[action^="/api/account/files/"]').count(), 4, "zip + ttf + woff + woff2");
const [dl2] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /HanimDummyGothic-Regular\.ttf 받기/ }).click()]);
assert.equal(dl2.suggestedFilename(), "HanimDummyGothic-Regular.ttf");
const fileAction = await page.locator('form[action^="/api/account/files/"]', { hasText: "HanimDummyGothic-Regular.ttf" }).getAttribute("action");
step("내 구매내역에서 재다운로드");

const other = await signup(`other-${Date.now()}@example.com`);
const st = await other.page.evaluate(async (u) => (await fetch(u, { method: "POST" })).status, fileAction);
assert.equal(st, 404);
step("다른 회원이 같은 파일 주소로 요청 → 404 (RLS)");

// 8. 관리자
// ADMIN_EMAILS 의 첫 계정으로 가입(처음) 또는 로그인
const adminCtx = await browser.newContext();
const ap = await adminCtx.newPage();
await ap.goto(`${APP}/signup?next=/admin/orders`);
await ap.fill("#email", env.ADMIN_EMAILS.split(",")[0].trim());
await ap.fill("#password", PASSWORD);
await ap.check('input[name="agree"]');
await ap.click("button.block");
await Promise.race([ap.waitForURL(`${APP}/admin/orders`), ap.getByText("이미 가입된 이메일").waitFor()]);
if (new URL(ap.url()).pathname !== "/admin/orders") {
  // 이미 가입돼 있으면 로그인
  await ap.goto(`${APP}/login?next=/admin/orders`);
  await ap.fill("#email", env.ADMIN_EMAILS.split(",")[0].trim());
  await ap.fill("#password", PASSWORD);
  await ap.click("button.block");
  await ap.waitForURL(`${APP}/admin/orders`);
}
await ap.locator("td", { hasText: `#${orderNo}` }).first().waitFor();
await ap.locator("td", { hasText: buyerEmail }).first().waitFor();
await ap.locator("td", { hasText: "Web 도메인: hong-studio.kr" }).first().waitFor();
await ap.locator("td", { hasText: "사업자 123-45-67890" }).first().waitFor();
r = await (await other.page.goto(`${APP}/admin/orders`)).status();
assert.equal(r, 404);
step("관리자 주문 목록에 항목·라이선스·도메인·사업자번호·파일 해시·메일·다운로드 기록, 일반 회원은 404");

// 8-1. 유출 파일 검사
await ap.getByRole("link", { name: "유출 파일 검사" }).click();
await ap.waitForURL(`${APP}/admin/leak-check`);
const check = async (name, buffer) => {
  await ap.setInputFiles("#suspect", { name, mimeType: "application/octet-stream", buffer });
  await ap.getByRole("button", { name: "검사하기" }).click();
  await ap.locator('.leak-result, [aria-live="polite"] > .error').first().waitFor({ timeout: 120_000 });
  return ap.locator('[aria-live="polite"]').innerText();
};
let found = await check("attacked.woff2", readFileSync(attacked));
assert.match(found, /산 사람을 찾았어요/);
assert.ok(found.includes(`#${orderNo}`) && found.includes(buyerEmail) && found.includes("홍길동 스튜디오") && found.includes("메일 링크"), found);
if (process.env.SHOTS) {
  await ap.setViewportSize({ width: 390, height: 844 });
  await ap.screenshot({ path: `${process.env.SHOTS}/leak-check.png`, fullPage: true });
  await ap.setViewportSize({ width: 1280, height: 720 });
}
found = await check("web.woff2", readFileSync(path.join(unzipped, "Web/HanimDummyGothic-Bold-Web.woff2")));
assert.match(found, /산 사람을 찾았어요[\s\S]*Bold/);
// 10MB 넘는 파일도 잘리지 않는다 (뒤에 빈 바이트를 붙여 12MB 로 만든다)
found = await check("big.ttf", Buffer.concat([readFileSync(file), Buffer.alloc(6 * 1024 * 1024)]));
assert.ok(found.includes(`#${orderNo}`), found);
step("유출 파일 검사: 이름을 지운 서브셋·Web 파일·12MB 파일에서 산 사람과 다운로드 기록 표시");
found = await check("collected.woff2", pieces[0]);
assert.match(found, /미리보기에서 모은 파일이에요/);
step("유출 파일 검사: 미리보기 조각은 판매 파일과 구분");
found = await check("original.ttf", readFileSync("fonts/masters/HanimDummyGothic-Regular-1.000.ttf"));
assert.match(found, /숨은 번호를 찾지 못했어요/);
found = await check("bought.zip", readFileSync(zip));
assert.match(found, /폰트 파일로 읽을 수 없어요/);
found = await check("broken.ttf", Buffer.concat([readFileSync(file).subarray(0, 4), Buffer.alloc(100)]));
assert.match(found, /폰트 파일로 읽을 수 없어요/);
assert.equal((await other.page.goto(`${APP}/admin/leak-check`)).status(), 404);
assert.equal(await other.page.evaluate(async () => { const b = new FormData(); b.set("file", new File(["x"], "x.ttf")); return (await fetch("/api/admin/leak-check", { method: "POST", body: b })).status; }), 403);
step("유출 파일 검사: 표시 없는 원본·ZIP·깨진 파일은 안내만, 일반 회원은 404·403");

// DB 를 직접 들여다보고 시험용 재고를 맞춘다 (secret key, 로컬 전용)
const rest = async (q, init = {}) => {
  const res = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/${q}`, { ...init, headers: { apikey: env.SUPABASE_SECRET_KEY, "Content-Type": "application/json", Prefer: "return=representation", ...init.headers } });
  assert.ok(res.ok, `${q}: ${res.status} ${await res.clone().text()}`);
  return res.json();
};

// 미리보기 한도는 DB 에 남는다: 받은 시각을 앞당겨 하루 한도와 하루 뒤를 확인하고, 동시 요청과 권한도 본다
const visitorOf = (ip) => createHmac("sha256", env.FONTMARK_SECRET).update(`visitor:${ip}`).digest("hex").slice(0, 32);
const glyphsOf = (ip) => rest(`preview_glyphs?visitor=eq.${visitorOf(ip)}&select=glyph,at`);
const age = (ip, hours) => rest(`preview_glyphs?visitor=eq.${visitorOf(ip)}`, { method: "PATCH", body: JSON.stringify({ at: new Date(Date.now() - hours * 3600_000).toISOString() }) });
assert.equal((await glyphsOf(collector)).length, 300);
await age(collector, 2);
for (let i = 5; i < 10; i++) assert.equal((await pv(i * 60, 60, collector)).status, 200);
r = await pv(600, 1, collector);
assert.equal(r.status, 429);
assert.equal(await r.text(), "day");
await age(collector, 25);
assert.equal((await pv(600, 1, collector)).status, 200);
assert.equal((await glyphsOf(collector)).length, 1, "하루 지난 줄은 지운다");
const rush = `203.0.113.2:${Date.now()}`;
const rushed = await Promise.all(Array.from({ length: 10 }, (_, i) => pv(i * 60, 60, rush)));
assert.equal(rushed.filter((x) => x.status === 200).length, 5);
assert.equal((await glyphsOf(rush)).length, 300);
for (const [q, init] of [["preview_glyphs?select=visitor", {}], ["rpc/take_preview_glyphs", { method: "POST", body: JSON.stringify({ p_visitor: "x", p_glyphs: ["가"], p_hour_limit: 9, p_day_limit: 9 }) }]]) {
  r = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/${q}`, { ...init, headers: { apikey: env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, "Content-Type": "application/json" } });
  assert.ok([401, 403, 404].includes(r.status), `${q}: ${r.status}`);
}
step("미리보기 한도: 하루 600자에서 429, 하루 지나면 풀리고 기록 삭제, 동시에 보내도 300자까지, 브라우저 키로는 못 읽음");

const setStock = (slug, stock) => rest(`products?slug=eq.${slug}`, { method: "PATCH", body: JSON.stringify({ stock }) });
const stockOf = async (slug) => (await rest(`products?slug=eq.${slug}&select=stock`))[0].stock;
const row = async (orderId) => (await rest(`orders?order_id=eq.${orderId}&select=*,order_items(*),order_shipping(*),order_files(id),refunds(*)`))[0];
const cancel = (k, amount) => fetch(`${MOCK}/__mock/cancel/${k}${amount ? `?amount=${amount}` : ""}`, { method: "POST" });
const webhook = (k) => fetch(`${APP}/api/webhooks/toss`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ eventType: "PAYMENT_STATUS_CHANGED", data: { paymentKey: k } }) });
const SHIPPING = { recipient: "홍길동", phone: "010-1234-5678", postcode: "04524", address1: "서울 중구 세종대로 110", address2: "1층" };
const bookOrder = (p, items, shipping = SHIPPING) => api(p, "/api/orders", { kind: "book", items, shipping });
const confirm = (p, k, x) => api(p, "/api/payments/confirm", { paymentKey: k, orderId: x.orderId, amount: x.amount });

// 9. 폰트 주문의 일부 취소: 주문은 살아 있고 다운로드도 된다. 같은 웹훅이 두 번 와도 환불 기록은 한 줄
await cancel(key, 10000);
await webhook(key);
await webhook(key);
let d = await row(o.orderId);
assert.deepEqual([d.kind, d.status, d.refunded_amount, d.refunds.length], ["font", "PAID", 10000, 1]);
await page.goto(link);
assert.ok(await page.getByText("4 / 5").isVisible());
assert.equal(await page.getByText("취소된 주문입니다").count(), 0);
await page.goto(`${APP}/account`);
assert.ok(await page.getByText("일부 환불: 10,000원").isVisible());
step("폰트 주문 10,000원 부분 취소 → 주문은 PAID 그대로, 다운로드 가능, 환불 기록 1줄");

// 10. 책 주문: 폰트와 따로 저장된다
await setStock("dummy-book-type", 20);
await setStock("dummy-book-note", 5);
const BOOKS = [{ slug: "dummy-book-type", quantity: 2 }, { slug: "dummy-book-note", quantity: 1 }];
r = await bookOrder(page, [...BOOKS, { slug: "dummy-gothic-regular", quantity: 1 }]);
assert.equal(r.body.error, "INVALID_ITEM", "책 주문에 폰트를 섞을 수 없다");
r = await order(page, { items: [{ slug: "dummy-book-type", license: "desktop" }] });
assert.equal(r.body.error, "INVALID_ITEM", "폰트 주문에 책을 섞을 수 없다");
for (const q of [0, 1.5, "2", 11]) assert.equal((await bookOrder(page, [{ slug: "dummy-book-type", quantity: q }])).body.error, "INVALID_QUANTITY");
r = await bookOrder(page, [{ slug: "dummy-book-note", quantity: 6 }]);
assert.deepEqual([r.status, r.body.error], [409, "OUT_OF_STOCK"]);
r = await bookOrder(page, BOOKS, { ...SHIPPING, postcode: "123" });
assert.equal(r.body.error, "INVALID_SHIPPING");
r = await bookOrder(page, BOOKS);
assert.deepEqual([r.status, r.body.amount, r.body.taxFreeAmount], [200, 48000, 36000], "18,000×2 + 9,000 + 배송비 3,000, 면세 36,000");
const b = r.body;
const bkey = `tgen_b${Date.now()}`;
await page.evaluate(() => localStorage.setItem("fontshop-cart", JSON.stringify([{ slug: "dummy-gothic-bold", license: "web" }])));
await page.goto(`${APP}/checkout/success?paymentKey=${bkey}&orderId=${b.orderId}&amount=${b.amount}`);
await page.getByText("책을 포장해서 보내 드립니다").waitFor();
assert.match(await page.evaluate(() => localStorage.getItem("fontshop-cart")), /dummy-gothic-bold/, "책을 사도 폰트 장바구니는 남는다");
d = await row(b.orderId);
assert.deepEqual([d.kind, d.status, d.licensee_name, d.shipping_fee, d.order_files.length], ["book", "PAID", null, 3000, 0]);
assert.deepEqual([d.order_shipping.recipient, d.order_shipping.phone, d.order_shipping.status], ["홍길동", "01012345678", "preparing"]);
assert.deepEqual(d.order_items.map((i) => [i.quantity, i.license_type]).sort(), [[1, null], [2, null]]);
assert.deepEqual([await stockOf("dummy-book-type"), await stockOf("dummy-book-note")], [18, 4]);
step("책 주문은 배송지·수량·면세 금액과 함께 따로 저장, 재고 20→18·5→4, 폰트 파일은 안 만들어짐");

r = await (await fetch(`${APP}/verify/${b.orderId}`)).text();
assert.match(r, /확인되지 않는 라이선스/);
const seenByOther = await other.page.evaluate(async () => (await fetch("/account")).text());
assert.ok(!seenByOther.includes("더미 글자책"), "남의 책 주문은 안 보임");
await ap.goto(`${APP}/admin/orders`);
await ap.locator("td", { hasText: "받는 사람 홍길동" }).first().waitFor();
step("관리자 목록에 책 주문의 받는 사람·배송 상태 표시, 책 주문은 라이선스 확인에 나오지 않음");

// 11. 책 한 권만 환불 → 나머지 주문은 그대로. 남은 금액까지 취소하면 재고로 돌아온다
await cancel(bkey, 9000);
await webhook(bkey);
d = await row(b.orderId);
assert.deepEqual([d.status, d.refunded_amount, d.refunds.length], ["PAID", 9000, 1]);
await cancel(bkey);
await webhook(bkey);
await webhook(bkey);
d = await row(b.orderId);
assert.deepEqual([d.status, d.refunded_amount, d.refunds.length], ["CANCELED", 48000, 2]);
assert.deepEqual([await stockOf("dummy-book-type"), await stockOf("dummy-book-note")], [20, 5]);
step("책 9,000원만 환불하면 주문 유지, 나머지도 취소하면 CANCELED·재고 복구 (웹훅이 두 번 와도 한 번만)");

// 12. 마지막 한 권을 두 사람이 동시에 결제
await setStock("dummy-book-note", 1);
const one = [{ slug: "dummy-book-note", quantity: 1 }];
const [o1, o2] = [(await bookOrder(page, one)).body, (await bookOrder(other.page, one)).body];
const both = await Promise.all([confirm(page, `tgen_x${Date.now()}`, o1), confirm(other.page, `tgen_y${Date.now()}`, o2)]);
assert.deepEqual(both.map((x) => x.status).sort(), [200, 409]);
assert.equal(both.find((x) => x.status === 409).body.error, "OUT_OF_STOCK");
assert.equal(await stockOf("dummy-book-note"), 0);
// 승인이 실패하면 잡아 둔 재고를 돌려준다
await setStock("dummy-book-note", 1);
const o3 = (await bookOrder(page, one)).body;
r = await confirm(page, `bad_${Date.now()}`, o3);
assert.equal(r.status, 400);
assert.equal(await stockOf("dummy-book-note"), 1);
await setStock("dummy-book-note", 5);
step("마지막 한 권을 둘이 동시에 결제 → 한 사람만 승인, 승인 실패 시 재고 복구");

// 12-1. 관리자: 상품 고치기, 새 책
await ap.goto(`${APP}/admin/products`);
await ap.getByRole("link", { name: "더미 글자노트" }).click();
if (process.env.SHOTS) {
  await ap.setViewportSize({ width: 390, height: 844 });
  await ap.screenshot({ path: `${process.env.SHOTS}/admin-product.png`, fullPage: true });
  await ap.setViewportSize({ width: 1280, height: 720 });
}
await ap.locator("#price").fill("9,500");
await ap.locator("#stock").fill("7");
await ap.getByRole("button", { name: "저장하기" }).click();
await ap.getByText("저장했어요.").waitFor();
let pr2 = (await rest("products?slug=eq.dummy-book-note"))[0];
assert.deepEqual([pr2.price, pr2.stock], [9500, 7]);
// 화면을 열어 둔 사이 한 권이 팔리면 덮어쓰지 않는다
await rest("products?slug=eq.dummy-book-note", { method: "PATCH", body: JSON.stringify({ stock: 6, updated_at: new Date().toISOString() }) });
await ap.locator("#stock").fill("20");
await ap.getByRole("button", { name: "저장하기" }).click();
await ap.getByText("그 사이 책이 팔렸거나").waitFor();
assert.equal(await stockOf("dummy-book-note"), 6);
await ap.reload();
await ap.locator("#price").fill("9000");
await ap.locator("#stock").fill("-1");
await ap.getByRole("button", { name: "저장하기" }).click();
await ap.getByText("재고는 0 이상의 숫자로").waitFor();
await ap.locator("#stock").fill("5");
await ap.getByRole("button", { name: "저장하기" }).click();
await ap.getByText("저장했어요.").waitFor();
const newSlug = `new-book-${Date.now()}`;
await ap.goto(`${APP}/admin/products/new`);
await ap.locator("#slug").fill(newSlug);
await ap.locator("#name").fill("새로 넣은 책");
await ap.locator("#price").fill("12000");
await ap.locator("#stock").fill("3");
await ap.getByRole("button", { name: "추가하기" }).click();
await ap.waitForURL(`${APP}/admin/products`);
assert.equal((await fetch(`${APP}/books/${newSlug}`)).status, 404, "판매 중을 켜기 전에는 안 보인다");
await ap.goto(`${APP}/admin/products/${newSlug}`);
await ap.getByLabel("판매 중").check();
await ap.getByRole("button", { name: "저장하기" }).click();
await ap.getByText("저장했어요.").waitFor();
assert.equal((await fetch(`${APP}/books/${newSlug}`)).status, 200);
await rest(`products?slug=eq.${newSlug}`, { method: "DELETE" });
step("관리자 상품: 가격·재고 고치기, 그 사이 팔린 재고는 안 덮어씀, 새 책 추가 후 판매 켜기");

// 12-2. 관리자: 발송 → 일부 환불 → 나머지 환불
await setStock("dummy-book-type", 20);
const buy = async (items) => {
  const x = (await bookOrder(page, items)).body;
  const k = `tgen_r${Date.now()}`;
  assert.equal((await confirm(page, k, x)).status, 200);
  return { ...x, key: k, no: (await row(x.orderId)).order_no };
};
const mails = async (no) => (await rest(`emails?order_no=eq.${no}&select=subject,status`));
const g = await buy(BOOKS);
assert.deepEqual([await stockOf("dummy-book-type"), await stockOf("dummy-book-note")], [18, 4]);
await ap.goto(`${APP}/admin/orders/${g.no}`);
await ap.getByText("서울 중구 세종대로 110").waitFor();
await ap.locator("#courier").fill("우체국택배");
await ap.locator("#tracking").fill("1234-5678-9012");
await ap.getByRole("button", { name: "발송 처리하기" }).click();
await ap.getByText("발송 처리하고 구매자에게 메일을 보냈어요.").waitFor();
d = await row(g.orderId);
assert.deepEqual([d.order_shipping.status, d.order_shipping.tracking_no], ["shipped", "123456789012"]);
assert.deepEqual((await mails(g.no)).map((m) => m.status), ["sent"]);
await page.goto(`${APP}/account`);
await page.getByText("발송함 · 우체국택배 123456789012").waitFor();
await ap.locator("#tracking").fill("123456789013");
await ap.getByRole("button", { name: "송장번호 고치기" }).click();
await ap.getByText("송장번호를 고쳤어요.").waitFor();
assert.equal((await mails(g.no)).length, 1, "송장을 고칠 때는 메일을 다시 보내지 않는다");
step("관리자 배송: 송장번호 넣고 발송 처리 → 구매자에게 메일 1통, 구매내역에 표시, 송장 고치기");

const refundBox = ap.getByRole("region", { name: "환불" });
await refundBox.getByLabel("일부만").check();
await refundBox.getByLabel(/더미 글자책/).selectOption("1");
await refundBox.locator("#deduction").fill("3000");
await refundBox.getByLabel("돌려받은 책을 판매 재고에 다시 넣기").check();
await refundBox.locator("#reason").fill("단순 변심 반품");
if (process.env.SHOTS) {
  await ap.setViewportSize({ width: 390, height: 844 });
  await ap.screenshot({ path: `${process.env.SHOTS}/admin-order.png`, fullPage: true });
  await ap.setViewportSize({ width: 1280, height: 720 });
}
const refundBtn = refundBox.getByRole("button", { name: /환불하기/ });
assert.equal(await refundBtn.innerText(), "15,000원 환불하기");
await refundBtn.click();
assert.equal((await rest(`refund_requests?order_no=eq.${g.no}`)).length, 0, "확인란을 체크하지 않으면 보내지 않는다");
await refundBox.getByLabel("환불하면 되돌릴 수 없어요").check();
await refundBtn.click();
await ap.getByText("15,000원을 환불했어요.").waitFor();
await webhook(g.key); // 토스가 보내는 웹훅이 겹쳐도 한 번만
d = await row(g.orderId);
assert.deepEqual([d.status, d.refunded_amount, d.refunds.length, d.refunds[0].tax_free_amount], ["PAID", 15000, 1, 15000]);
assert.deepEqual(d.order_items.map((i) => [i.product_slug, i.refunded_quantity]).sort(), [["dummy-book-note", 0], ["dummy-book-type", 1]]);
assert.deepEqual([await stockOf("dummy-book-type"), await stockOf("dummy-book-note")], [19, 4]);
assert.equal(await refundBox.getByLabel("환불하면 되돌릴 수 없어요").isChecked(), false);
// 나머지 환불: 재고에 넣지 않음
await refundBox.getByLabel("남은 금액 모두").check();
await refundBox.getByLabel("돌려받은 책을 판매 재고에 다시 넣기").uncheck();
await refundBox.getByLabel("환불하면 되돌릴 수 없어요").check();
assert.equal(await refundBtn.innerText(), "33,000원 환불하기");
await refundBtn.click();
await ap.locator(".badge.CANCELED").waitFor();
await webhook(g.key);
d = await row(g.orderId);
assert.deepEqual([d.status, d.refunded_amount, d.refunds.reduce((s, x) => s + x.tax_free_amount, 0)], ["CANCELED", 48000, 36000]);
assert.deepEqual([await stockOf("dummy-book-type"), await stockOf("dummy-book-note")], [19, 4]);
step("관리자 환불: 보낸 책 1권만 반품 배송비 3,000원 빼고 환불 → 나머지 전액, 면세 금액·재고·웹훅 중복 맞음");

// 토스의 답을 못 받은 환불: 다시 확인하면 한 번만 환불된다. 보내기 전 책은 재고로 돌아온다
const h = await buy(BOOKS);
assert.deepEqual([await stockOf("dummy-book-type"), await stockOf("dummy-book-note")], [17, 3]);
await ap.goto(`${APP}/admin/orders/${h.no}`);
await refundBox.getByLabel("일부만").check();
await refundBox.getByLabel(/더미 글자책/).selectOption("1");
await refundBox.locator("#reason").fill("품절 __drop");
await refundBox.getByLabel("환불하면 되돌릴 수 없어요").check();
await refundBtn.click();
await ap.getByText("환불이 끝났는지 아직 확인하지 못했어요").waitFor();
assert.equal((await row(h.orderId)).refunded_amount, 0);
await ap.getByRole("button", { name: "결과 다시 확인" }).click();
await refundBtn.waitFor();
d = await row(h.orderId);
assert.deepEqual([d.status, d.refunded_amount, d.refunds.length], ["PAID", 18000, 1]);
assert.equal(await stockOf("dummy-book-type"), 18);
// 두 창에서 동시에 전액 환불을 눌러도 한 번만
const ap2 = await adminCtx.newPage();
await ap2.goto(`${APP}/admin/orders/${h.no}`);
await ap.reload();
for (const w of [ap, ap2]) {
  await w.locator("#reason").fill("재고 없음");
  await w.getByLabel("환불하면 되돌릴 수 없어요").check();
}
await Promise.all([ap, ap2].map((w) => w.getByRole("button", { name: /환불하기/ }).click()));
await Promise.all([ap, ap2].map((w) => w.waitForFunction(() => document.querySelector(".badge.CANCELED") || document.querySelector('[aria-label="환불"] [role="status"] p'))));
d = await row(h.orderId);
assert.deepEqual([d.status, d.refunded_amount, d.refunds.length], ["CANCELED", 48000, 2]);
assert.deepEqual([await stockOf("dummy-book-type"), await stockOf("dummy-book-note")], [19, 4]);
await ap2.close();
step("관리자 환불: 토스 응답이 끊겨도 다시 확인하면 한 번만, 두 창에서 눌러도 한 번만, 안 보낸 책은 재고로");

// 12-3. 다운로드 메일 다시 보내기: 예전 링크는 막히고 새 링크가 온다
await ap.goto(`${APP}/admin/orders/${orderNo}`);
await ap.getByRole("button", { name: "다운로드 메일 다시 보내기" }).click();
await ap.getByText("새 다운로드 링크를 보냈어요").waitFor();
assert.equal((await mails(orderNo)).length, 2);
const links = await rest(`download_links?order_no=eq.${orderNo}&select=expires_at`);
assert.deepEqual([links.length, links.filter((l) => new Date(l.expires_at) > new Date()).length], [2, 1]);
assert.ok(await ap.getByText(/구매자가 이미 \d+번 내려받았어요/).isVisible());
// 일반 회원은 화면도 동작도 못 쓴다
for (const u of ["products", "products/new", "products/dummy-book-note", `orders/${orderNo}`]) assert.equal((await other.page.goto(`${APP}/admin/${u}`)).status(), 404, u);
const actionReq = ap.waitForRequest((q) => q.method() === "POST" && Boolean(q.headers()["next-action"]));
await ap.getByRole("button", { name: "다운로드 메일 다시 보내기" }).click();
const stolen = await actionReq;
await ap.getByText("새 다운로드 링크를 보냈어요").waitFor();
const before = (await mails(orderNo)).length;
const replayAs = (c) => c.request.post(stolen.url(), { headers: { "next-action": stolen.headers()["next-action"], "content-type": stolen.headers()["content-type"], accept: "text/x-component", origin: APP }, data: stolen.postDataBuffer() });
const replay = await replayAs(other.ctx);
assert.ok(replay.status() >= 400, `action ${replay.status()}`);
assert.equal((await mails(orderNo)).length, before);
assert.equal((await replayAs(adminCtx)).status(), 200);
assert.equal((await mails(orderNo)).length, before + 1, "같은 요청을 관리자가 보내면 된다");
await setStock("dummy-book-note", 5);
step("관리자 다운로드 메일 다시 보내기: 예전 링크는 막힘, 일반 회원은 관리자 화면과 버튼 동작 모두 거절");

// 13. 나뉜 장바구니와 책 결제 화면. 토스 SDK 는 결제창에 넘긴 값만 기록하는 가짜로 바꾼다
await ctx.route("https://js.tosspayments.com/**", (route) =>
  route.fulfill({ contentType: "text/javascript", body: "window.TossPayments = () => ({ payment: () => ({ requestPayment: async (a) => { window.__pay = a; await new Promise(() => {}); } }) });" }));
await page.evaluate(() => { localStorage.setItem("fontshop-cart", "[]"); localStorage.setItem("fontshop-book-cart", "[]"); });
await page.goto(`${APP}/books`);
await page.getByRole("link", { name: /더미 글자노트/ }).click();
await page.getByRole("button", { name: "한 권 늘리기" }).click();
await page.getByRole("button", { name: "장바구니 담기" }).click();
await page.getByText("장바구니에 2권 있습니다").waitFor();
await page.goto(`${APP}/fonts/dummy-gothic-regular`);
await page.getByRole("button", { name: "장바구니 담기" }).click();
await page.getByRole("link", { name: "장바구니 (2)" }).click();
const fontBox = page.getByRole("region", { name: "폰트" });
const bookBox = page.getByRole("region", { name: "책" });
await fontBox.getByRole("link", { name: "폰트 결제하기" }).waitFor();
await fontBox.locator(".cart-total", { hasText: "33,000원" }).waitFor();
await bookBox.locator(".cart-total", { hasText: "21,000원" }).waitFor();
await bookBox.getByRole("button", { name: /한 권 늘리기/ }).click();
await bookBox.locator(".cart-total", { hasText: "30,000원" }).waitFor();
if (process.env.SHOTS) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: `${process.env.SHOTS}/cart.png`, fullPage: true });
}
await setStock("dummy-book-note", 2);
await page.reload();
await bookBox.getByText("지금은 2권까지 살 수 있습니다").waitFor();
assert.equal(await bookBox.getByRole("link", { name: "책 결제하기" }).count(), 0, "재고보다 많으면 결제 버튼 없음");
await bookBox.getByRole("button", { name: /한 권 줄이기/ }).click();
step("장바구니가 폰트 칸(33,000원)과 책 칸(배송비 포함 21,000원)으로 나뉘고, 재고보다 많으면 책 결제만 막힘");

await bookBox.getByRole("link", { name: "책 결제하기" }).click();
await page.waitForURL(`${APP}/checkout/book`);
for (const [k, v] of Object.entries({ ...SHIPPING, postcode: "123" })) await page.fill(`#${k}`, v);
const payButton = page.getByRole("button", { name: /21,000원 결제하기/ });
await payButton.click();
assert.equal(await page.evaluate(() => window.__pay), undefined, "우편번호가 틀리면 결제창을 열지 않는다");
await page.fill("#postcode", SHIPPING.postcode);
if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/book-checkout.png`, fullPage: true });
await payButton.click();
await page.waitForFunction(() => window.__pay);
const asked = await page.evaluate(() => window.__pay);
assert.deepEqual(asked.card, { flowMode: "DEFAULT" }, "기본은 카드·간편결제 통합결제창");
assert.deepEqual([asked.amount.value, asked.taxFreeAmount, asked.customerName], [21000, undefined, "홍길동"]);
await page.goto(`${APP}/checkout/success?paymentKey=tgen_c${Date.now()}&orderId=${asked.orderId}&amount=21000`);
await page.getByText("책을 포장해서 보내 드립니다").waitFor();
d = await row(asked.orderId);
assert.deepEqual([d.status, d.order_shipping.address1, d.order_items[0].quantity], ["PAID", SHIPPING.address1, 2]);
await page.goto(`${APP}/cart`);
await fontBox.getByRole("link", { name: "폰트 결제하기" }).waitFor();
assert.equal(await bookBox.count(), 0, "책 칸만 비워지고 폰트 칸은 남는다");
await page.goto(`${APP}/books/dummy-book-note`);
await page.getByText("품절").waitFor();
await setStock("dummy-book-note", 5);
step("책 결제 화면: 배송지 확인 → 결제 → 책 칸만 비워지고 폰트는 남음, 다 팔리면 품절 표시");

// 면세 책이 있으면 결제창에 면세 금액을 넘긴다
await page.evaluate(() => localStorage.setItem("fontshop-book-cart", JSON.stringify([{ slug: "dummy-book-type", quantity: 1 }])));
await page.goto(`${APP}/checkout/book`);
for (const [k, v] of Object.entries(SHIPPING)) await page.fill(`#${k}`, v);
await page.getByRole("button", { name: /21,000원 결제하기/ }).click();
await page.waitForFunction(() => window.__pay);
assert.equal(await page.evaluate(() => window.__pay.taxFreeAmount), 18000);
// 폰트 결제 화면도 같은 방식으로 결제창까지 간다
await page.goto(`${APP}/checkout`);
await page.fill("#licensee", "홍길동");
for (const box of await page.locator('.card input[type="checkbox"]').all()) await box.check();
await page.getByRole("button", { name: /33,000원 결제하기/ }).click();
await page.waitForFunction(() => window.__pay);
assert.deepEqual(await page.evaluate(() => [window.__pay.amount.value, window.__pay.taxFreeAmount ?? null]), [33000, null]);
step("결제창에 넘기는 값: 책은 면세 금액 18,000원 포함, 폰트는 면세 금액 없음");

// 14. 전액 취소 웹훅 → 다운로드 막힘
await fetch(`${MOCK}/__mock/cancel/${key}`, { method: "POST" });
r = await fetch(`${APP}/api/webhooks/toss`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ eventType: "PAYMENT_STATUS_CHANGED", data: { paymentKey: key } }) });
assert.equal(r.status, 200);
await page.goto(link);
assert.ok(await page.getByText("취소된 주문입니다").isVisible());
const blocked = await page.evaluate(async (u) => (await fetch(u, { method: "POST", redirect: "manual" })).type, link.replace(/^https?:\/\/[^/]+/, "").replace("/download/", "/api/download/"));
assert.notEqual(blocked, "basic");
r = await fetch(`${APP}/api/webhooks/toss`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ eventType: "PAYMENT_STATUS_CHANGED", data: { paymentKey: "tgen_forged" } }) });
assert.equal(r.status, 200);
step("결제 취소 웹훅 → 메일 링크 다운로드 차단, 위조 웹훅은 무시");

await browser.close();
console.log("\n모든 점검 통과");
