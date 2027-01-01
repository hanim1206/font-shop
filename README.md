# Font Shop (테스트)

개인 폰트 판매 사이트 연습용 프로젝트. 회원가입 → 상세페이지 미리보기 → 토스 결제 → 주문번호 워터마크를 넣은 구매자 전용 파일 → 이메일 다운로드 링크까지 한 흐름으로 동작한다.
판매 정보·폰트는 전부 더미다 (Noto Sans KR 을 이름만 바꾼 `하님 더미고딕`).

| 페이지 | 경로 | 하는 일 |
|---|---|---|
| 목록 | `/` | 폰트 카드. 견본 문장도 동적 서브셋으로 그 글자만 받아 그림 |
| 상세 | `/fonts/[slug]` | 입력한 문장을 실시간 미리보기 (산돌식 동적 서브셋), 라이선스(Desktop/Web) 골라 장바구니 담기 |
| 장바구니 | `/cart` | 폰트 칸과 책 칸이 나뉘고 결제 버튼도 따로 있다. 브라우저 localStorage 에 칸마다 저장 |
| 결제 | `/checkout` | 로그인 필요. 장바구니 전체를 한 주문으로. 개인/회사(사업자번호), Web 이면 도메인 1개, EULA·청약철회 배제 동의 + 토스페이 결제창(테스트) |
| 책 목록 · 상세 | `/books` `/books/[slug]` | 수량을 골라 담기. 재고가 없으면 품절 표시 |
| 책 결제 | `/checkout/book` | 로그인 필요. 배송지를 받고 배송비를 더해 결제 |
| 결제완료 | `/checkout/success` | 서버 승인 → 워터마크 파일 생성 → 메일 발송 결과 |
| 회원가입 / 로그인 | `/signup` `/login` | 이메일(필수) + 비밀번호 8자 이상 |
| 내 구매내역 | `/account` | 내 주문, 재다운로드 |
| 메일 링크 | `/download/[token]` | 7일·5회. 열어 보기만 해서는 횟수가 줄지 않음 (버튼 = POST) |
| 라이선스 확인 | `/verify/[주문ID]` | 폰트 파일 name 테이블에 적힌 주소. 이름은 가려서 보여줌 |
| 관리자 | `/admin/orders` | `ADMIN_EMAILS` 계정만. 주문·구매자·파일 해시·메일·다운로드·이력 |
| 주문 상세 | `/admin/orders/[orderNo]` | 송장번호와 발송 처리, 전액·일부 환불, 다운로드 메일 다시 보내기 |
| 상품 관리 | `/admin/products` | 이름·가격·재고·판매 여부 고치기, 새 책 추가. 새 폰트는 원본과 워터마크 설정이 필요해 DB 에서 추가 |
| 유출 파일 검사 | `/admin/leak-check` | `ADMIN_EMAILS` 계정만. 발견한 폰트 파일을 올리면 숨은 주문번호로 산 사람·라이선스·다운로드 기록을 찾음 |

## 흐름

```
상세페이지 ── GET /api/preview?font=&text=  → 입력한 글자만 담은 woff2 (수 KB)
   │
결제 페이지 (로그인) ── POST /api/orders     items=[{slug, license}] → 금액은 서버 카탈로그로 합산, order_items 저장, 동의 시각 저장, 메일 = 가입 이메일
   │  토스 결제창 requestPayment() (카드·간편결제 통합결제창 또는 토스페이 직행)
   ▼
/checkout/success ── POST /api/payments/confirm
   │  ① 본인 주문인지  ② 저장 금액 = amount  ③ READY→CONFIRMING 잠금  ④ 토스 승인 API  ⑤ 응답 재확인 → PAID
   ▼
fulfillOrder()  (lib/fulfill.ts, 주문당 한 번만)
   │  항목마다 worker/fontmark.py embed --order-id <주문번호> --license-type desktop|web [--domain]
   │    Desktop → TTF(OTF)   Web → WOFF + WOFF2   (안 보이는 층의 번호는 주문번호 하나로 같다)
   │  worker/bundle.py → 전부 + LICENSE.txt(라이선스 증서)를 zip 하나로 (메일 링크는 이 zip)
   │  Supabase Storage deliveries 버킷(비공개)에 랜덤 경로로 저장, sha256 기록
   │  다운로드 링크 토큰 발급 (DB엔 해시만)
   ▼  메일 (Resend / 로컬 Mailpit): 링크만, 파일 첨부 없음
/download/[token] → POST /api/download/[token]  DB 함수 use_download_link 가 만료·횟수·PAID 를 한 번에 확인
POST /api/webhooks/toss  본문을 믿지 않고 paymentKey 로 재조회. DONE(승인 응답 유실 복구) / CANCELED(→ 다운로드 차단)
```

## 상품과 주문

- 상품, 가격, 재고는 DB `products` 표에 있다. 로컬에는 `supabase/seed.sql` 이 가짜 폰트 2개와 가짜 책 2개를 넣는다.
- 폰트와 책은 따로 결제한다. 주문마다 `orders.kind`(`font` 또는 `book`)가 하나이고, 한 주문에 섞으면 거절한다.
- 책 주문에는 배송지(`order_shipping`), 수량, 면세 금액(`tax_free_amount`)이 있고 워터마크 파일은 만들지 않는다.
- 재고는 결제 승인 직전에 줄인다(`reserve_stock`). 승인이 실패하거나 보내기 전에 전액 취소되면 되돌린다(`release_stock`). 토스 상점관리자에서 일부만 취소하면 어느 책인지 알 수 없어 재고를 직접 맞춰야 하므로, 일부 환불은 관리자 화면에서 한다.
- 일부만 취소하면 주문은 `PAID` 로 남고 `refunds` 와 `refunded_amount` 에 기록한다. 전액 취소일 때만 `CANCELED` 가 되어 다운로드가 막힌다.
- 관리자 환불(`lib/admin/refunds.ts`)은 `refund_requests` 에 먼저 적고 그 id 를 토스 `Idempotency-Key` 로 보낸다. 응답을 못 받으면 `pending` 으로 남고, "결과 다시 확인"이 같은 키로 다시 보내므로 두 번 환불되지 않는다 (토스가 키를 기억하는 15일 안에서).
- 반품 배송비를 빼고 환불할 때의 면세 금액 계산(`lib/refund.ts`)은 세무사 확인 전의 임시 규칙이다.
- 기능은 `lib/`(관리자는 `lib/admin/`)에, 화면은 `app/` 에 둔다. 디자인을 바꿀 때는 `app/` 의 tsx 와 `globals.css` 만 고친다.
- 배송비 3,000원(`SHIPPING_FEE`)과 책의 면세 여부는 임시 값이다.

## 보안 포인트

- **동적 서브셋 미리보기** (`lib/preview.ts`): 브라우저엔 입력한 글자만 든 작은 woff2 가 간다. 전체 폰트는 절대 안 내려감. 한 번에 서로 다른 글자 60자, IP 당 새로 받는 글자 한 시간 300자·하루 600자 상한(글자를 바꿔 가며 모으는 것 방지, 이미 받은 글자는 안 셈). 센 것은 DB `preview_glyphs` 에 두어 서버가 다시 켜져도 남는다. IP 는 비밀키로 바꾼 값만 저장하고 하루가 지나면 다음 미리보기 요청 때 지운다, 다른 사이트에서 `@font-face` 로 끌어다 쓰면 403 (`Sec-Fetch-Site`). 마스터 파일은 `fonts/masters/`(공개 폴더 아님, git 제외).
- **미리보기 조각의 표시** (`lib/preview-master.ts`): 미리보기는 원본 대신 번호 1(`PREVIEW_MARK`)을 심은 마스터에서 자른다. 주문번호는 10001부터라 겹치지 않고, 조각을 모아 만든 파일은 유출 검사에서 "미리보기에서 모은 파일"로 나온다. 처음 한 번 만들어 비공개 버킷 `masters/preview/` 에 둔다.
- **접속 IP** (`lib/client-ip.ts`): `X-Forwarded-For` 의 맨 뒤 값을 쓴다. 앞쪽은 보내는 사람이 꾸밀 수 있다. Cloud Run 앞에 Cloudflare Worker 를 두면 `TRUSTED_PROXY_HOPS=2` 로 바꾼다. 이때 Cloud Run 주소로 바로 들어오면 IP 를 꾸밀 수 있으므로 직접 접속도 막아야 한다.
- **주문번호 워터마크** (`worker/fontmark.py`): 두 겹.
  - 보이는 층: name 테이블에 `Licensed to <이름> · <주문ID> · order #<번호>` + 확인 주소. 쉽게 지워지지만 "모르고 공유"를 막는다.
  - 안 보이는 층: 주문번호 32bit + CRC-16 을 글리프 좌표 홀짝(±1 unit, 눈으로 구분 불가)에 넣는다. 위치는 `FONTMARK_SECRET` 으로 정해져서 비밀키 없이는 못 찾는다. 이름을 지우고 일부 글자만 남겨 WOFF2 로 바꿔도 남는다.
- **결제**: 금액은 서버가 계산, 승인 전에 금액 대조, 조건부 UPDATE 로 중복 승인 방지, 웹훅은 재조회로만 반영. 토스 시크릿 키는 서버 전용 파일(`server-only`).
- **DB 권한**: 모든 테이블 RLS. 브라우저는 자기 주문·파일 목록 읽기만, 쓰기는 서버(secret key)만. 남의 파일 id 로 요청하면 404.
- **법**: 디지털콘텐츠 청약철회 배제 동의를 별도 체크박스로 받고 시각을 `orders.withdrawal_waiver_agreed_at` 에 저장.

### 워터마크 실측 (Noto Sans KR 기반 더미, 2026-11-02)

구매 파일에서 이름을 지우고 문장 일부만 남겨 서브셋한 뒤 복원:

| 남긴 글자 | 결과 |
|---|---|
| 한국어 단어 2개 이상 (예: `가을 전시회에`) | 45/45 복원, 오답 0 |
| 한국어 단어 1개 | 38/45 복원, 오답 0 |
| `Hello World` | 복원 |
| `가나`, `Hi` 처럼 두 글자 | 복원 안 됨 (정보량 부족) |
| 워터마크 없는 원본 | 미검출 (오탐 없음) |

한 주문 생성에 약 5초(첫 주문은 위치 계산 캐시를 만드느라 20초 정도). 한계: Glyphs 등에서 외곽선을 다시 export 하거나 의도적으로 모든 점을 흔들면 사라진다. 그 수준은 고의 유출이라 파일 비교·디자이너 판단의 영역.

## 로컬 실행

필요: Node 22+, Python 3.10+, Docker(로컬 Supabase).

```bash
npm install
pip install -r worker/requirements.txt
npm run fonts:dummy             # Noto Sans KR 을 받아 fonts/masters/ 에 더미 마스터 2개 생성
npm run db:start                # 로컬 Supabase (처음엔 이미지 받느라 몇 분)
npx supabase db reset           # supabase/migrations 적용
cp .env.example .env.local      # supabase status 의 키, FONTMARK_SECRET(openssl rand -hex 32), 내 이메일 채우기
npm run dev                     # http://localhost:3000
```

- 가입 인증 메일과 다운로드 메일은 로컬 Mailpit(http://127.0.0.1:54324) 에서 본다 (`MAIL_PROVIDER=mailpit`).
- 진짜 메일로 받으려면 [Resend](https://resend.com) 가입 → API 키 → `MAIL_PROVIDER=resend`, `RESEND_API_KEY`, `MAIL_TO_OVERRIDE=내 메일`. 도메인 인증 전 테스트 모드는 가입한 본인 메일로만 보낼 수 있다.
- 토스 테스트 결제창에서는 아무 카드나 골라 진행하면 실제 출금 없이 승인된다.
- 관리자 화면: `.env.local` 의 `ADMIN_EMAILS` 에 넣은 이메일로 가입하면 상단에 "관리자" 메뉴가 생긴다.

### 자동 점검 (토스 서버 없이)

```bash
npm run build
node scripts/mock-toss.mjs &                                    # 토스 API 목 서버 :4010
TOSS_API_BASE=http://localhost:4010 npx next start &           # .env.local 의 MAIL_PROVIDER=mailpit
node scripts/e2e.mjs                                            # Playwright 로 실제 화면을 돌린다
```

`supabase db reset` 을 하면 주문번호가 처음부터 다시 시작하므로 Mailpit 의 예전 메일도 지운다 (`curl -X DELETE http://127.0.0.1:54324/api/v1/messages`).
2027-01-01 에는 책 주문, 부분 취소, 동시 결제, 나뉜 장바구니와 책 결제 화면, 미리보기 한도, 유출 파일 검사, 관리자 상품·배송·환불을 더한 37개가 모두 통과했다.

2026-11-02 결과 (모두 통과):

```
✓ 이메일+비밀번호 회원가입 → 로그인 상태
✓ 비로그인 사용자는 결제 페이지 → 로그인으로
✓ 상세 미리보기: 입력한 글자만 woff2 로 받아 적용 (1972 bytes, 마스터는 6MB)
✓ 미리보기 제한: 한 번에 60자 초과 413, 다른 사이트에서 가져다 쓰기 403
✓ 주문: 동의 없으면 거절, 클라이언트 금액 무시하고 서버 가격 33,000원, 메일은 가입 이메일
✓ successUrl 금액 위조 → 승인 전에 차단
✓ 정상 결제 → PAID → 주문 #10004 워터마크 파일 생성
✓ 새로고침 재승인은 같은 결과, 다른 paymentKey 로 재승인은 409
✓ 구매자 이메일로 다운로드 링크 1통 (파일 첨부 없음)
✓ 받은 파일에서 주문번호 #10004 복원 (안 보이는 층), name 에 구매자 이름
✓ 이름 삭제 + 20글자 서브셋 + WOFF2 변환 뒤에도 #10004 복원
✓ 다운로드 1회 차감 (5회 중 4회 남음)
✓ 내 구매내역에서 재다운로드
✓ 다른 회원이 같은 파일 주소로 요청 → 404 (RLS)
✓ 관리자 주문 목록에 주문·구매자·파일 해시·메일·다운로드 기록, 일반 회원은 404
✓ 결제 취소 웹훅 → 메일 링크 다운로드 차단, 위조 웹훅은 무시
```

**아직 확인 못 한 것**: Resend 실제 메일 발송. 토스페이 결제창 진입은 샌드박스에서 확인했고, 승인 API·워터마크 전달은 위젯 결제로 한 번 통과했다. 토스페이 결제창으로 끝까지 결제하는 흐름은 로컬에서 `npm run dev` 로 한 번 해 보면 확인된다.

## 실제 폰트로 바꾸기

1. 폰트 파일을 `fonts/masters/` 에 넣는다 (레포에 올리지 않음).
2. `products` 표의 `font_id`·`master_file`·`download_name`·가격을 고친다.
3. `fontId` 와 `FONTMARK_SECRET`, `worker/fontmark.py` 의 `PLAN_VERSION` 은 판매를 시작한 뒤 바꾸지 않는다. 바꾸면 이미 판 파일에서 주문번호를 못 읽는다.

## Cloud Run 배포

Docker 없이 Cloud Build 로 이미지를 만든다 (`cloudbuild.yaml`, `scripts/deploy-cloudrun.sh`). 서울 리전, 인스턴스 0~1개, 메모리 1Gi.

1. Google Cloud 프로젝트와 결제 계정을 만들고 예산 알림을 건다.
2. `gcloud auth login` 후 `gcloud config set project <프로젝트 ID>`.
3. `scripts/deploy-cloudrun.sh` 로 첫 배포를 한다. 값은 `.env.local` 에서 읽는다.
4. 끝에 나오는 안내대로 `SITE_URL` 을 배포 주소로 넣는다.
5. Supabase Auth 의 Site URL 과 Redirect URL(`<주소>/auth/callback`)을 배포 주소로 바꾼다.

`.env.cloudrun.yaml` 에는 시크릿이 들어가므로 커밋하지 않는다.

## 배포할 때

`Dockerfile` 로 웹과 워터마크를 한 컨테이너에 담는다. `NEXT_PUBLIC_` 값은 빌드 때 코드에 들어가므로 `--build-arg` 로 넘기고, 서버 코드도 읽으므로 실행 환경변수에도 똑같이 넣는다.
폰트 원본은 이미지에 넣지 않는다. 비공개 버킷 `masters` 에 `products.master_file` 이름으로 올려 두면 처음 쓸 때 내려받는다.

- **DB 와 앱을 함께 바꾼다**: `20270101000000_products_books_refunds` 를 적용하면 예전 코드는 주문을 만들지 못한다(`orders.kind` 필수). 마이그레이션 직후 새 코드를 배포하고, `products` 표에 상품을 넣어야 목록이 보인다.
- Supabase 클라우드 프로젝트 생성 → `npx supabase link` → `npx supabase db push`. Auth 설정에서 **이메일 인증(Confirm email)을 켠다** (로컬은 꺼져 있음). Site URL·Redirect URL 에 배포 주소 + `/auth/callback`.
- 워터마크는 Python 이 필요하다. Vercel 같은 서버리스에선 Python 을 같이 못 돌리므로, 웹은 Vercel 에 두고 `fontmark` 를 작은 워커(Fly.io, Railway 등)로 떼어 큐로 연결하거나, 둘 다 Python 이 깔린 컨테이너 하나(Render, Fly)에 올린다.
- 미리보기 한도는 `20270101010000_preview_limit` 의 함수로 센다. 이 마이그레이션 없이 새 코드만 배포하면 미리보기가 나오지 않는다.
- 라이브 결제: 사업자등록 + 통신판매업 신고 → 토스페이먼츠 계약 → 라이브 키는 배포 환경 변수에만. 하단 사업자 정보(`lib/catalog.ts` 의 `SELLER`)를 실제 정보로.

## 파일

| 파일 | 역할 |
|---|---|
| `lib/products.ts` | `products` 표에서 상품·가격·재고 읽기 |
| `lib/catalog.ts` | 상품 타입, 장바구니 금액 계산, 배송지 검사, 판매자 정보 |
| `lib/preview.ts`, `app/api/preview` | 동적 서브셋 미리보기 (harfbuzz wasm, `subset-font`) |
| `lib/leak-check.ts`, `app/admin/leak-check` | 유출 의심 파일을 폰트마다 대 보고 주문 기록과 맞추기 |
| `lib/orders.ts` | 주문 저장·조건부 상태 전이 |
| `lib/toss.ts` | 토스 승인·조회 API |
| `lib/fulfill.ts`, `lib/fontmark.ts` | 결제 후 워터마크 파일 생성 → 저장 → 링크 → 메일 |
| `lib/mail.ts` | Resend / Mailpit / 기록만 |
| `worker/fontmark.py` | 워터마크 삽입·추출 (`extract` 로 유출 파일 검사) |
| `worker/make_dummy_fonts.py` | 더미 마스터 생성 |
| `supabase/migrations/` | 테이블, RLS, 다운로드 링크 함수, 비공개 버킷 |
| `scripts/mock-toss.mjs`, `scripts/e2e.mjs` | 목 서버와 화면 점검 |

유출 의심 파일은 관리자 화면에서 검사한다. 명령어로 할 때:

```bash
FONTMARK_SECRET=... python3 worker/fontmark.py extract \
  --master fonts/masters/HanimDummyGothic-Regular-1.000.ttf \
  --font-id HanimDummyGothic-Regular-1.000 --suspect leaked.woff2
# → outline_layer.order_id 가 주문번호. confidence 가 low 면 주문 DB 와 대조
```
