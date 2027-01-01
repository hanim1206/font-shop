// Next 16 의 proxy(구 middleware). 매 요청마다 Supabase 세션 쿠키를 갱신한다.
import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const sb = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        list.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });
  await sb.auth.getUser();
  return response;
}

export const config = {
  // 정적 파일·미리보기 폰트·웹훅은 건너뛴다. 유출 검사는 proxy 를 거치면 10MB 에서 잘리므로 뺀다 (권한은 라우트가 확인)
  matcher: ["/((?!_next/static|_next/image|favicon.ico|api/preview|api/webhooks|api/admin/leak-check).*)"],
};
