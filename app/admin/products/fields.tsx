import type { ProductRow } from "@/lib/admin/products";

// 상품 입력 칸. 새로 만들 때는 p 가 없다.
export default function ProductFields({ kind, p }: { kind: "font" | "book"; p?: ProductRow }) {
  const num = (name: keyof ProductRow, label: string, hint?: string) => (
    <>
      <label htmlFor={name}>{label} {hint && <span className="muted">({hint})</span>}</label>
      <input id={name} name={name} type="text" inputMode="numeric" required defaultValue={(p?.[name] as number | null | undefined) ?? (name === "sort" ? 0 : "")} />
    </>
  );
  return (
    <>
      <label htmlFor="name">이름</label>
      <input id="name" name="name" type="text" required maxLength={60} defaultValue={p?.name} />
      {kind === "font" ? (
        <>
          {num("price_desktop", "Desktop 가격", "원")}
          {num("price_web", "Web 가격", "원")}
          <label htmlFor="sample">견본 문장</label>
          <input id="sample" name="sample" type="text" required defaultValue={p?.sample ?? ""} />
        </>
      ) : (
        <>
          {num("price", "가격", "원")}
          {num("stock", "재고", "권")}
          <label className="check"><input type="checkbox" name="tax_free" defaultChecked={p?.tax_free} /><span>면세 도서예요 (세무사에게 확인한 뒤에 켜 주세요)</span></label>
        </>
      )}
      <label htmlFor="description">설명</label>
      <textarea id="description" name="description" rows={4} maxLength={2000} defaultValue={p?.description} />
      {num("sort", "목록 순서", "작을수록 앞")}
      <label className="check"><input type="checkbox" name="on_sale" defaultChecked={p?.on_sale} /><span>판매 중 (끄면 사이트에서 숨겨요)</span></label>
    </>
  );
}
