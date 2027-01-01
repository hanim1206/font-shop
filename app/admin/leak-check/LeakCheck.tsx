"use client";

import { useState, type FormEvent } from "react";
import type { LeakOrder, LeakReport } from "@/lib/leak-check";

const MAX_BYTES = 30 * 1024 * 1024; // lib/leak-check.ts MAX_LEAK_BYTES 와 같게
const kst = (s: string) => new Date(s).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" });
const ERRORS: Record<string, string> = {
  too_large: "파일이 30MB보다 커서 검사할 수 없어요.",
  no_file: "검사할 파일을 골라 주세요.",
  not_font: "폰트 파일로 읽을 수 없어요. ZIP이면 압축을 풀고 안에 든 TTF, OTF, WOFF, WOFF2 파일을 올려 주세요.",
  forbidden: "관리자 계정으로 다시 로그인해 주세요.",
};

export default function LeakCheck() {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [report, setReport] = useState<LeakReport | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setReport(null);
    setError("");
    if (!file) return setError(ERRORS.no_file);
    if (file.size > MAX_BYTES) return setError(ERRORS.too_large);
    setBusy(true);
    try {
      const body = new FormData();
      body.set("file", file);
      const res = await fetch("/api/admin/leak-check", { method: "POST", body });
      const json = await res.json().catch(() => null);
      if (res.ok) setReport(json);
      else setError(ERRORS[json?.error] ?? "검사하지 못했어요. 잠시 뒤 다시 해 보세요.");
    } catch {
      setError("서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <form onSubmit={submit} className="narrow">
        <label htmlFor="suspect">폰트 파일 (TTF, OTF, WOFF, WOFF2)</label>
        <input id="suspect" type="file" accept=".ttf,.otf,.woff,.woff2" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setReport(null); setError(""); }} />
        <button className="block" type="submit" disabled={busy || !file}>{busy ? "검사하는 중… 1분쯤 걸릴 수 있어요" : "검사하기"}</button>
      </form>
      <div aria-live="polite">
        {error && <p className="error">{error}</p>}
        {report && <Result r={report} />}
      </div>
    </>
  );
}

const TITLES: Record<LeakReport["verdict"], string> = {
  order: "산 사람을 찾았어요",
  order_unsure: "확실하지 않아요",
  preview: "미리보기에서 모은 파일이에요",
  unknown_order: "주문 기록에 없는 번호예요",
  none: "숨은 번호를 찾지 못했어요",
};

function Result({ r }: { r: LeakReport }) {
  return (
    <section className="card leak-result">
      <h2>{TITLES[r.verdict]}</h2>
      {r.verdict === "order" && <p>{r.fontName} 파일에서 주문번호 #{r.number}을 읽었어요.</p>}
      {r.verdict === "order_unsure" && <p>{UNSURE[r.unsure ?? "weak"]} 주문번호 #{r.number}의 기록을 비교한 뒤에 연락하세요.</p>}
      {r.verdict === "preview" && <p>{r.fontName}의 미리보기 글자 조각을 모아 만든 파일이에요. 판 파일이 아니라서 산 사람은 없어요.</p>}
      {r.verdict === "unknown_order" && <p>{r.fontName} 파일에서 #{r.number}을 읽었지만 그 주문이 없어요. 시험할 때 만든 파일일 수 있어요.</p>}
      {r.verdict === "none" && <p>우리 폰트가 아니거나, 남은 글자가 너무 적거나, 윤곽을 다시 저장한 파일일 수 있어요.</p>}
      {r.order && <OrderInfo o={r.order} />}
      {r.nameMismatch && <p className="error">파일의 이름 정보에는 다른 주문번호(#{r.nameMismatch})가 적혀 있어요. 누가 이름 정보를 고쳤을 수 있으니 숨은 번호를 믿으세요.</p>}
      {r.skipped.length > 0 && <p className="error">원본을 읽지 못해 비교하지 못한 폰트가 있어요: {r.skipped.join(", ")}</p>}
      <p className="muted">{r.filename} · 비교한 폰트 {r.checked}개</p>
    </section>
  );
}

const UNSURE = {
  weak: "남은 글자가 적어서 번호를 확실하게 읽지 못했어요.",
  name_only: "숨은 번호는 없고, 누구나 고칠 수 있는 이름 정보에만 번호가 있어요.",
  other_font: "번호는 읽었지만 그 주문에는 이 폰트가 없어요.",
};

function OrderInfo({ o }: { o: LeakOrder }) {
  return (
    <dl className="kv">
      <dt>산 사람</dt><dd>{o.licensee ?? "-"} ({o.licenseeType === "company" ? "회사·단체" : "개인"})</dd>
      <dt>이메일</dt><dd>{o.email}</dd>
      <dt>산 날짜</dt><dd>{kst(o.createdAt)}</dd>
      <dt>주문 상태</dt><dd><span className={`badge ${o.status}`}>{o.status}</span></dd>
      <dt>라이선스</dt><dd>{o.items.map((i) => <div key={i}>{i}</div>)}{o.webDomain && <div>Web 도메인: {o.webDomain}</div>}</dd>
      <dt>다운로드</dt>
      <dd>{o.downloads.length === 0 ? "기록 없음" : o.downloads.map((d, i) => <div key={i}>{kst(d.at)} · {d.via === "account" ? "구매내역" : "메일 링크"}{d.ip && ` · ${d.ip}`}</div>)}</dd>
    </dl>
  );
}
