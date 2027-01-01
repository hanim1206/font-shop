import Link from "next/link";
import { redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const SHIPPING_LABEL: Record<string, string> = { preparing: "배송 준비 중", shipped: "발송함", delivered: "배송 완료" };

// 내 구매내역. RLS 로 본인 주문만 조회된다.
export default async function AccountPage() {
  const sb = await supabaseServer();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) redirect("/login?next=/account");
  const { data: orders } = await sb
    .from("orders")
    .select("order_no, kind, refunded_amount, order_shipping(status, courier, tracking_no), order_name, amount, status, approved_at, created_at, licensee_name, web_domain, fulfilled_at, order_items(id, item_name, license_type), order_files(id, item_id, filename, format, bytes)")
    .in("status", ["PAID", "CANCELED"])
    .order("created_at", { ascending: false });

  return (
    <>
      <h1>내 구매내역</h1>
      <p className="muted">{auth.user.email} · <Link href="/account/password">비밀번호 변경</Link></p>
      {!orders?.length && <p>아직 구매한 상품이 없습니다.</p>}
      {orders?.map((o) => (
        <div className="card" key={o.order_no} style={{ marginBottom: 12 }}>
          <div className="row">
            <strong>{o.order_name}</strong>
            <span className={`badge ${o.status}`}>{o.status === "PAID" ? "결제 완료" : "취소됨"}</span>
          </div>
          <p className="muted">주문 #{o.order_no} · {o.amount.toLocaleString("ko-KR")}원 · {new Date(o.approved_at ?? o.created_at).toLocaleDateString("ko-KR")}{o.licensee_name && ` · 라이선스: ${o.licensee_name}`}</p>
          {o.status === "PAID" && o.refunded_amount > 0 && <p className="muted">일부 환불: {o.refunded_amount.toLocaleString("ko-KR")}원</p>}
          {o.status === "PAID" && o.order_shipping && <p>{SHIPPING_LABEL[o.order_shipping.status]}{o.order_shipping.tracking_no && ` · ${o.order_shipping.courier ?? ""} ${o.order_shipping.tracking_no}`}</p>}
          {o.web_domain && <p className="muted">Web 라이선스 도메인: {o.web_domain}</p>}
          {o.status === "PAID" && o.kind === "font" && (o.order_files.length ? (
            <div className="files">
              {[...o.order_files].sort((a, b) => (a.format === "zip" ? -1 : b.format === "zip" ? 1 : a.filename.localeCompare(b.filename))).map((f) => (
                <form key={f.id} method="post" action={`/api/account/files/${f.id}`}>
                  <button className={f.format === "zip" ? "" : "ghost"} type="submit">
                    {f.format === "zip" ? "전체 받기 (zip, 라이선스 증서 포함)" : `${f.filename} 받기`} ({(f.bytes / 1024 / 1024).toFixed(1)}MB)
                  </button>
                </form>
              ))}
            </div>
          ) : (
            <p className="muted">파일을 준비하고 있습니다.</p>
          ))}
        </div>
      ))}
    </>
  );
}
