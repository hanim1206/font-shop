import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/admin/auth";
import { refundContext } from "@/lib/admin/refunds";
import { COURIERS } from "@/lib/admin/shipping";
import { won } from "@/lib/catalog";
import { getOrderByNo, getOrderDetail } from "@/lib/orders";
import AdminNav from "../../AdminNav";
import ActionForm from "../../ActionForm";
import { moveShippingAction, resendAction, retryRefundAction, shipAction } from "../../actions";
import { eventLabel, ORDER_STATUS, SHIPPING_STATUS } from "../../labels";
import RefundForm from "./RefundForm";

export const dynamic = "force-dynamic";
export const maxDuration = 300; // 다시 보내기가 파일부터 만들 수 있다
export const metadata = { title: "주문 상세" };

const kst = (s: string | null) => (s ? new Date(s).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" }) : "-");

export default async function AdminOrder({ params }: { params: Promise<{ orderNo: string }> }) {
  await requireAdmin();
  const no = (await params).orderNo;
  const order = /^\d{1,12}$/.test(no) ? await getOrderByNo(Number(no)) : null;
  if (!order) notFound();
  const [d, refund] = await Promise.all([getOrderDetail(order.order_no), refundContext(order)]);
  const ship = d.order_shipping;
  const paid = order.status === "PAID";
  const hidden = <input type="hidden" name="orderNo" value={order.order_no} />;

  return (
    <div className="narrow">
      <AdminNav />
      <p className="muted"><Link href="/admin/orders">← 주문</Link></p>
      <div className="row"><h1>주문 #{order.order_no}</h1><span className={`badge ${order.status}`}>{ORDER_STATUS[order.status]}</span></div>
      <p className="muted">{kst(order.created_at)} · {order.method ?? "결제 전"}</p>

      <ul className="cart-lines">
        {d.order_items.map((i) => (
          <li key={i.id} className="row">
            <div>{i.item_name}{i.quantity > 1 && ` × ${i.quantity}`}{i.refunded_quantity > 0 && <div className="muted">{i.refunded_quantity}개 환불함</div>}</div>
            <span>{won(i.unit_price * i.quantity)}</span>
          </li>
        ))}
        {order.shipping_fee > 0 && <li className="row"><span>배송비</span><span>{won(order.shipping_fee)}</span></li>}
      </ul>
      <div className="row cart-total"><strong>합계</strong><strong>{won(order.amount)}</strong></div>
      {order.refunded_amount > 0 && <div className="row"><span>환불</span><span>-{won(order.refunded_amount)}</span></div>}

      <h2>구매자</h2>
      <dl className="kv">
        <dt>이메일</dt><dd>{order.customer_email}</dd>
        {order.kind === "font" && <><dt>라이선스</dt><dd>{order.licensee_name} ({order.licensee_type === "company" ? "회사·단체" : "개인"})</dd></>}
        {order.biz_no && <><dt>사업자번호</dt><dd>{order.biz_no}</dd></>}
        {order.web_domain && <><dt>Web 도메인</dt><dd>{order.web_domain}</dd></>}
      </dl>

      {ship && (
        <section aria-label="배송">
          <h2>배송 <span className="badge">{SHIPPING_STATUS[ship.status]}</span></h2>
          <dl className="kv">
            <dt>받는 사람</dt><dd>{ship.recipient} · {ship.phone}</dd>
            <dt>주소</dt><dd>({ship.postcode}) {ship.address1} {ship.address2}</dd>
            {ship.memo && <><dt>메모</dt><dd>{ship.memo}</dd></>}
            {ship.tracking_no && <><dt>송장</dt><dd>{ship.courier} {ship.tracking_no}</dd></>}
          </dl>
          {paid && ship.status !== "delivered" && (
            <ActionForm action={shipAction} submit={ship.status === "preparing" ? "발송 처리하기" : "송장번호 고치기"} ghost={ship.status !== "preparing"}>
              {hidden}
              <label htmlFor="courier">택배사</label>
              <input id="courier" name="courier" type="text" required maxLength={40} list="couriers" defaultValue={ship.courier ?? ""} />
              <datalist id="couriers">{COURIERS.map((c) => <option key={c} value={c} />)}</datalist>
              <label htmlFor="tracking">송장번호</label>
              <input id="tracking" name="tracking" type="text" required inputMode="numeric" defaultValue={ship.tracking_no ?? ""} />
            </ActionForm>
          )}
          {paid && ship.status === "shipped" && (
            <>
              <ActionForm action={moveShippingAction} submit="배송 완료로 바꾸기">{hidden}<input type="hidden" name="to" value="delivered" /></ActionForm>
              <ActionForm action={moveShippingAction} submit="잘못 눌렀어요. 발송 전으로 되돌리기" ghost>{hidden}<input type="hidden" name="to" value="preparing" /></ActionForm>
            </>
          )}
        </section>
      )}

      {order.kind === "font" && paid && (
        <section aria-label="다운로드">
          <h2>다운로드</h2>
          <p className="muted">지금까지 {refund.downloads}번 내려받았어요.{!order.fulfilled_at && " 아직 파일이 만들어지지 않았어요."}</p>
          <ActionForm action={resendAction} submit={order.fulfilled_at ? "다운로드 메일 다시 보내기" : "파일 만들고 메일 보내기"} ghost>{hidden}</ActionForm>
        </section>
      )}

      {(paid || refund.pending || d.refunds.length > 0) && (
        <section aria-label="환불">
          <h2>환불</h2>
          {d.refunds.map((r) => <p key={r.id} className="muted">{kst(r.canceled_at)} · {won(r.amount)} · {r.reason ?? "사유 없음"}</p>)}
          {refund.pending ? (
            <>
              <p className="error">{won(refund.pending.amount)} 환불이 끝났는지 아직 확인하지 못했어요.</p>
              <ActionForm action={retryRefundAction} submit="결과 다시 확인">{hidden}</ActionForm>
            </>
          ) : paid && (
            <RefundForm orderNo={order.order_no} order={refund.order} items={refund.items} shipped={Boolean(ship && ship.status !== "preparing")} downloads={refund.downloads} />
          )}
        </section>
      )}

      <h2>이력</h2>
      <ul className="muted">{d.order_events.map((e) => <li key={e.id}>{kst(e.at)} · {eventLabel(e.event)}{e.detail && ` · ${e.detail}`}</li>)}</ul>
    </div>
  );
}
