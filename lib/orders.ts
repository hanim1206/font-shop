// 주문 저장소 (Supabase Postgres, service role). 상태 전이는 전부 "조건부 UPDATE" 로 해서
// 승인 응답과 웹훅이 동시에 와도 한 번만 반영된다.
import "server-only";
import { randomBytes } from "node:crypto";
import type { LicenseType, OrderKind, PricedItem, ShippingAddress } from "./catalog";
import { supabaseAdmin } from "./supabase/admin";
import type { TablesInsert } from "./supabase/database.types";
import type { TossPayment } from "./toss";

export type OrderStatus = "READY" | "CONFIRMING" | "PAID" | "FAILED" | "CANCELED";

export type Order = {
  order_no: number;
  order_id: string;
  kind: OrderKind;
  user_id: string;
  product_slug: string | null; // 예전 단건 주문 기록용. 상품은 order_items 에 있다
  font_id: string | null;
  order_name: string;
  amount: number; // 배송비를 더한 결제 금액
  tax_free_amount: number;
  shipping_fee: number;
  refunded_amount: number; // 지금까지 환불한 합계. 일부만 환불하면 status 는 PAID 로 남는다
  stock_reserved_at: string | null;
  customer_email: string;
  licensee_name: string | null; // 폰트 주문에는 반드시 있다 (DB 제약)
  licensee_type: "personal" | "company";
  biz_no: string | null;
  web_domain: string | null;
  status: OrderStatus;
  withdrawal_waiver_agreed_at: string | null;
  eula_agreed_at: string | null;
  payment_key: string | null;
  method: string | null;
  approved_at: string | null;
  receipt_url: string | null;
  failure: { code: string; message: string } | null;
  fulfill_started_at: string | null;
  fulfilled_at: string | null;
  created_at: string;
  updated_at: string;
};

const db = () => supabaseAdmin();

export function newOrderId(): string {
  // 토스 orderId 규칙: 6~64자, 영문·숫자·-·_. 추측하기 어렵게 랜덤.
  const d = new Date().toISOString().slice(0, 10).replaceAll("-", "");
  return `ORD-${d}-${randomBytes(8).toString("hex")}`;
}

export type OrderItem = {
  id: string;
  order_no: number;
  product_slug: string;
  font_id: string | null; // 책이면 null
  license_type: LicenseType | null; // 책이면 null
  item_name: string;
  unit_price: number;
  quantity: number;
  tax_free: boolean;
  refunded_quantity: number;
};

type NewOrderBase = Pick<Order, "order_id" | "user_id" | "order_name" | "amount" | "tax_free_amount" | "shipping_fee" | "customer_email">;
export type NewOrder = NewOrderBase &
  (
    | { kind: "font"; licensee_name: string; licensee_type: "personal" | "company"; biz_no: string | null; web_domain: string | null; withdrawal_waiver_agreed_at: string; eula_agreed_at: string }
    | { kind: "book" }
  );

/** 주문과 항목을 저장한다. 책 주문이면 배송지도 함께 저장한다. */
export async function insertOrder(row: NewOrder, items: PricedItem[], shipping?: ShippingAddress): Promise<Order> {
  if ((row.kind === "book") !== Boolean(shipping)) throw new Error("insertOrder: 배송지는 책 주문에만 있어야 한다");
  const { data, error } = await db().from("orders").insert(row as TablesInsert<"orders">).select().single();
  if (error) throw new Error(`insertOrder: ${error.message}`);
  const { error: ie } = await db().from("order_items").insert(
    items.map((i) => ({
      order_no: data.order_no,
      product_slug: i.slug,
      font_id: i.fontId,
      license_type: i.license,
      item_name: i.name,
      unit_price: i.price,
      quantity: i.quantity,
      tax_free: i.taxFree,
    })),
  );
  const { error: se } = !ie && shipping ? await db().from("order_shipping").insert({ order_no: data.order_no, ...shipping }) : { error: null };
  const failed = ie ?? se;
  if (failed) {
    // 항목이나 배송지 없는 주문이 남지 않게 지운다 (아직 결제 전이라 안전)
    await db().from("orders").delete().eq("order_no", data.order_no);
    throw new Error(`insertOrder items: ${failed.message}`);
  }
  await logEvent(data.order_no, "created", `${items.length} items`);
  return data as Order;
}

/** 결제 승인 직전에 책 재고를 잡는다. 하나라도 모자라면 아무것도 줄이지 않고 false. */
export async function reserveStock(orderNo: number): Promise<boolean> {
  const { data, error } = await db().rpc("reserve_stock", { p_order_no: orderNo });
  if (error) throw new Error(`reserve_stock: ${error.message}`);
  await logEvent(orderNo, data ? "stock_reserved" : "stock_short");
  return data;
}

/** 잡아 둔 재고를 되돌린다. 잡은 적이 없거나 이미 되돌렸으면 아무 일도 하지 않는다. */
export async function releaseStock(orderNo: number) {
  const { data, error } = await db().rpc("release_stock", { p_order_no: orderNo });
  if (error) throw new Error(`release_stock: ${error.message}`);
  if (data) await logEvent(orderNo, "stock_released");
}

export async function shippingStatus(orderNo: number): Promise<string | null> {
  const { data, error } = await db().from("order_shipping").select("status").eq("order_no", orderNo).maybeSingle();
  if (error) throw new Error(`order_shipping: ${error.message}`);
  return data?.status ?? null;
}

/** 토스에서 다시 조회한 결제의 취소 내역을 환불 기록으로 남긴다. 여러 번 불러도 결과가 같다. */
export async function recordRefunds(order: Order, payment: TossPayment) {
  const rows = (payment.cancels ?? [])
    .filter((c) => c.cancelStatus === "DONE")
    .map((c) => ({
      order_no: order.order_no,
      transaction_key: c.transactionKey,
      amount: c.cancelAmount,
      tax_free_amount: c.taxFreeAmount ?? 0,
      reason: c.cancelReason ?? null,
      canceled_at: c.canceledAt,
    }));
  if (rows.length) {
    const { error } = await db().from("refunds").upsert(rows, { onConflict: "transaction_key", ignoreDuplicates: true });
    if (error) throw new Error(`refunds: ${error.message}`);
  }
  const refunded = payment.totalAmount - payment.balanceAmount;
  // 늦게 온 예전 조회 결과가 합계를 줄이지 못하게 늘어날 때만 바꾼다
  const { data, error } = await db().from("orders")
    .update({ refunded_amount: refunded, updated_at: new Date().toISOString() })
    .eq("order_no", order.order_no).lt("refunded_amount", refunded).select("order_no").maybeSingle();
  if (error) throw new Error(`refunded_amount: ${error.message}`);
  if (data) await logEvent(order.order_no, "refunded", `${refunded} / ${order.amount}`);
}

export async function getOrderItems(orderNo: number): Promise<OrderItem[]> {
  const { data, error } = await db().from("order_items").select().eq("order_no", orderNo).order("created_at").order("id");
  if (error) throw new Error(`getOrderItems: ${error.message}`);
  return data as OrderItem[];
}

export async function getOrder(orderId: string): Promise<Order | null> {
  const { data, error } = await db().from("orders").select().eq("order_id", orderId).maybeSingle();
  if (error) throw new Error(`getOrder: ${error.message}`);
  return data as Order | null;
}

export async function getOrderByNo(orderNo: number): Promise<Order | null> {
  const { data } = await db().from("orders").select().eq("order_no", orderNo).maybeSingle();
  return data as Order | null;
}

/** expect 상태일 때만 patch 를 적용한다. 바뀌었으면 새 행, 아니면 null. */
export async function transition(
  orderId: string,
  expect: OrderStatus[] | null,
  patch: Partial<Omit<Order, "order_no" | "order_id" | "user_id">>,
  event: string,
  detail?: string,
): Promise<Order | null> {
  let q = db().from("orders").update({ ...patch, updated_at: new Date().toISOString() }).eq("order_id", orderId);
  if (expect) q = q.in("status", expect);
  const { data, error } = await q.select().maybeSingle();
  if (error) throw new Error(`transition: ${error.message}`);
  if (data) await logEvent(data.order_no, event, detail);
  return data as Order | null;
}

export async function logEvent(orderNo: number, event: string, detail?: string) {
  await db().from("order_events").insert({ order_no: orderNo, event, detail: detail ?? null });
}

/** 관리자 주문 상세에 필요한 나머지 기록 */
export async function getOrderDetail(orderNo: number) {
  const { data, error } = await db().from("orders")
    .select("order_items(id, item_name, unit_price, quantity, refunded_quantity), order_shipping(*), refunds(id, amount, reason, canceled_at), order_events(id, event, detail, at)")
    .eq("order_no", orderNo).order("at", { referencedTable: "order_events" }).order("canceled_at", { referencedTable: "refunds" }).single();
  if (error) throw new Error(`getOrderDetail: ${error.message}`);
  return data;
}

export async function listAllOrders(limit = 200) {
  const { data, error } = await db()
    .from("orders")
    .select("*, order_items(item_name, license_type, unit_price, quantity), order_shipping(recipient, status), order_events(event, detail, at), order_files(id, filename, sha256), downloads(via, ip, at), emails(status, to_email, created_at)")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  return data as (Order & {
    order_items: { item_name: string; license_type: LicenseType | null; unit_price: number; quantity: number }[];
    order_shipping: { recipient: string; status: string } | null;
    order_events: { event: string; detail: string | null; at: string }[];
    order_files: { id: string; filename: string; sha256: string }[];
    downloads: { via: string; ip: string | null; at: string }[];
    emails: { status: string; to_email: string; created_at: string }[];
  })[];
}
