"use client";

import { startTransition, useActionState, useState, type ReactNode } from "react";
import type { ActionState } from "./actions";

/** 관리자 폼 공통: 누르는 동안 잠그고 결과를 보여 준다. 오류가 나도 적은 내용은 남는다. */
export default function ActionForm({ action, submit, ghost, confirm, children }: {
  action: (s: ActionState, f: FormData) => Promise<ActionState>;
  submit: string;
  ghost?: boolean;
  /** 되돌릴 수 없는 일이면 체크해야 누를 수 있는 확인 문구 */
  confirm?: string;
  children?: ReactNode;
}) {
  const [state, run, pending] = useActionState(action, {});
  const [sure, setSure] = useState(false); // 한 번 보낼 때마다 다시 확인받는다
  return (
    <form
      className="action-form"
      onSubmit={(e) => {
        e.preventDefault(); // action 속성으로 보내면 React 가 입력을 비운다
        const data = new FormData(e.currentTarget);
        setSure(false);
        startTransition(() => run(data));
      }}
    >
      {children}
      {confirm && <label className="check"><input type="checkbox" name="confirmed" required checked={sure} onChange={(e) => setSure(e.target.checked)} /><span>{confirm}</span></label>}
      <button type="submit" className={ghost ? "ghost" : undefined} disabled={pending}>{pending ? "처리하는 중…" : submit}</button>
      <div role="status">
        {!pending && state.error && <p className="error">{state.error}</p>}
        {!pending && state.info && <p className="ok">{state.info}</p>}
      </div>
    </form>
  );
}
