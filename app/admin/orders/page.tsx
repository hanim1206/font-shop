import Link from "next/link";
import { requireAdmin } from "@/lib/admin/auth";
import { listAllOrders } from "@/lib/orders";
import AdminNav from "../AdminNav";
import { eventLabel, ORDER_STATUS, SHIPPING_STATUS } from "../labels";

export const dynamic = "force-dynamic";

// 관리자 주문 조회. ADMIN_EMAILS 에 있는 계정으로 로그인해야 보인다.
export default async function AdminOrders() {
  await requireAdmin();
  const orders = await listAllOrders();
  const kst = (s: string | null) => (s ? new Date(s).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" }) : "-");
  return (
    <>
      <AdminNav />
      <h1>주문 {orders.length}건</h1>
      <div className="table-wrap">
        <table className="admin">
          <thead>
            <tr><th>주문</th><th>구매자</th><th>상품 · 금액</th><th>상태</th><th>파일 (워터마크)</th><th>메일 · 다운로드</th><th>이력</th></tr>
          </thead>
          <tbody>
            {orders.map((o) => (
              <tr key={o.order_no}>
                <td><Link href={`/admin/orders/${o.order_no}`}>#{o.order_no}</Link><br /><span className="muted">{kst(o.created_at)}</span></td>
                <td>
                  {o.kind === "font" ? <>{o.licensee_name} <span className="muted">({o.licensee_type === "company" ? "회사·단체" : "개인"})</span></> : <>받는 사람 {o.order_shipping?.recipient}</>}
                  {o.biz_no && <><br /><span className="muted">사업자 {o.biz_no}</span></>}
                  <br /><span className="muted">{o.customer_email}</span>
                </td>
                <td>
                  {o.order_items.map((i, k) => <div key={k}>{i.item_name}{i.quantity > 1 && ` × ${i.quantity}`} <span className="muted">{i.unit_price.toLocaleString("ko-KR")}원</span></div>)}
                  {o.web_domain && <div className="muted">Web 도메인: {o.web_domain}</div>}
                  {o.shipping_fee > 0 && <div className="muted">배송비 {o.shipping_fee.toLocaleString("ko-KR")}원</div>}
                  <strong>{o.amount.toLocaleString("ko-KR")}원</strong> {o.method && <span className="muted">· {o.method}</span>}
                </td>
                <td><span className={`badge ${o.status}`}>{ORDER_STATUS[o.status]}</span>{o.order_shipping && <><br /><span className="muted">배송 {SHIPPING_STATUS[o.order_shipping.status]}</span></>}{o.refunded_amount > 0 && <><br /><span className="muted">환불 {o.refunded_amount.toLocaleString("ko-KR")}원</span></>}{o.failure && <><br /><span className="error">{o.failure.code}</span></>}</td>
                <td>{o.order_files.map((f) => <div key={f.id}>{f.filename}<br /><span className="muted">sha256 {f.sha256.slice(0, 12)}…</span></div>)}</td>
                <td className="muted">
                  {o.emails.map((e, i) => <div key={i}>메일 {e.status} → {e.to_email}</div>)}
                  {o.downloads.length > 0 && <div>다운로드 {o.downloads.length}회 (최근 {kst(o.downloads.map((d) => d.at).sort().at(-1)!)})</div>}
                </td>
                <td className="muted">{[...o.order_events].sort((a, b) => a.at.localeCompare(b.at)).map((h, i) => <div key={i}>{eventLabel(h.event)}{h.detail && h.event !== "paid" ? ` · ${h.detail}` : ""}</div>)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted">청약철회 배제 동의 시각은 DB orders.withdrawal_waiver_agreed_at 에 저장됩니다.</p>
    </>
  );
}
