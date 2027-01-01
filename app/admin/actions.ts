"use server";
// 관리자 화면의 버튼들. 권한을 확인하고 입력을 꺼내 lib/admin 에 넘긴다.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/admin/auth";
import { createBook, saveProduct, type ProductInput } from "@/lib/admin/products";
import { refundOrder, retryRefund, type RefundResult } from "@/lib/admin/refunds";
import { moveShipping, shipOrder } from "@/lib/admin/shipping";
import { won } from "@/lib/catalog";
import { resendDownload } from "@/lib/fulfill";
import { getOrderByNo } from "@/lib/orders";
import type { RefundChoice } from "@/lib/refund";

export type ActionState = { error?: string; info?: string };

const text = (f: FormData, k: string) => String(f.get(k) ?? "");
const on = (f: FormData, k: string) => f.get(k) === "on";
const orderNoOf = (f: FormData) => {
  const n = Number(text(f, "orderNo"));
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
};
const productInput = (f: FormData): ProductInput => ({
  name: text(f, "name"), description: text(f, "description"), sort: text(f, "sort"), sample: text(f, "sample"),
  price_desktop: text(f, "price_desktop"), price_web: text(f, "price_web"), price: text(f, "price"), stock: text(f, "stock"),
  on_sale: on(f, "on_sale"), tax_free: on(f, "tax_free"),
});

export async function saveProductAction(_: ActionState, f: FormData): Promise<ActionState> {
  await requireAdmin();
  const r = await saveProduct(text(f, "slug"), text(f, "version"), productInput(f));
  if (!r.ok) return { error: r.error };
  revalidatePath("/", "layout");
  return { info: "저장했어요." };
}

export async function createBookAction(_: ActionState, f: FormData): Promise<ActionState> {
  await requireAdmin();
  const r = await createBook(text(f, "slug"), productInput(f));
  if (!r.ok) return { error: r.error };
  revalidatePath("/", "layout");
  redirect("/admin/products");
}

const refreshOrder = (n: number) => revalidatePath(`/admin/orders/${n}`);

export async function shipAction(_: ActionState, f: FormData): Promise<ActionState> {
  const by = await requireAdmin();
  const n = orderNoOf(f);
  const r = await shipOrder(n, text(f, "courier"), text(f, "tracking"), by);
  if (r.error) return { error: r.error };
  refreshOrder(n);
  if (r.ok === "updated") return { info: "송장번호를 고쳤어요. 메일은 다시 보내지 않았어요." };
  return r.mail === "failed" ? { error: "발송 처리는 했지만 구매자에게 메일을 보내지 못했어요." } : { info: "발송 처리하고 구매자에게 메일을 보냈어요." };
}

export async function moveShippingAction(_: ActionState, f: FormData): Promise<ActionState> {
  const by = await requireAdmin();
  const n = orderNoOf(f);
  const to = text(f, "to") === "delivered" ? "delivered" : "preparing";
  const moved = await moveShipping(n, to, by);
  refreshOrder(n);
  if (!moved) return { error: "이미 다른 상태로 바뀌었어요." };
  return { info: to === "delivered" ? "배송 완료로 바꿨어요." : "발송 전으로 되돌렸어요." };
}

export async function resendAction(_: ActionState, f: FormData): Promise<ActionState> {
  await requireAdmin();
  const n = orderNoOf(f);
  const order = await getOrderByNo(n);
  const r = order ? await resendDownload(order) : "not_allowed";
  refreshOrder(n);
  if (r === "sent") return { info: `${order!.customer_email}로 새 다운로드 링크를 보냈어요. 예전 링크는 더 쓸 수 없어요.` };
  if (r === "busy") return { error: "지금 파일을 만드는 중이에요. 잠시 뒤 다시 눌러 주세요." };
  if (r === "failed") return { error: "보내지 못했어요. 아래 이력에서 이유를 확인해 주세요." };
  return { error: "결제가 끝난 폰트 주문에만 보낼 수 있어요." };
}

const refundState = (n: number, r: RefundResult): ActionState => {
  refreshOrder(n);
  return r.ok ? { info: `${won(r.amount)}을 환불했어요.` } : { error: r.error };
};

export async function refundAction(_: ActionState, f: FormData): Promise<ActionState> {
  const by = await requireAdmin();
  const n = orderNoOf(f);
  const choice: RefundChoice = text(f, "mode") === "items"
    ? {
        mode: "items",
        quantities: Object.fromEntries([...f.entries()].filter(([k]) => k.startsWith("qty:")).map(([k, v]) => [k.slice(4), Number(v)])),
        includeShipping: on(f, "includeShipping"),
        deduction: Number(text(f, "deduction") || 0),
      }
    : { mode: "all" };
  return refundState(n, await refundOrder({
    orderNo: n, choice, reason: text(f, "reason"), restock: on(f, "restock"),
    seenRefunded: Number(text(f, "seenRefunded")), downloadedOk: on(f, "downloadedOk"), by,
  }));
}

export async function retryRefundAction(_: ActionState, f: FormData): Promise<ActionState> {
  await requireAdmin();
  const n = orderNoOf(f);
  return refundState(n, await retryRefund(n));
}
