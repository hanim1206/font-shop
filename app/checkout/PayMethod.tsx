"use client";

import { PAY_METHODS, type PayMethodId } from "@/lib/toss-client";

// 결제수단 고르기. 폰트 결제와 책 결제가 함께 쓴다.
export default function PayMethod({ value, onChange }: { value: PayMethodId; onChange: (v: PayMethodId) => void }) {
  return (
    <>
      <h2>결제수단</h2>
      <div className="seg" role="radiogroup" aria-label="결제수단">
        {(Object.keys(PAY_METHODS) as PayMethodId[]).map((id) => (
          <label key={id} className="check"><input type="radio" name="payMethod" checked={value === id} onChange={() => onChange(id)} /><span>{PAY_METHODS[id].label}</span></label>
        ))}
      </div>
    </>
  );
}
