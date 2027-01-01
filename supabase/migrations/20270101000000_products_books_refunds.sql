-- 상품·재고를 DB 로 옮기고, 책 주문·배송지·환불 기록을 담을 자리를 만든다.
-- 결제는 폰트와 책을 나눠서 한다. 그래서 주문마다 종류(kind)가 하나이고, 한 주문에 둘을 섞지 않는다.

create type product_kind as enum ('font', 'book');

create table public.products (
  slug          text primary key,
  kind          product_kind not null,
  name          text not null,                 -- 화면에 보이는 이름. 폰트는 패밀리 이름
  description   text not null default '',
  on_sale       boolean not null default false,
  sort          integer not null default 0,
  -- 폰트
  style         text,
  weight        integer,
  font_id       text unique,                   -- fontmark --font-id. 판매를 시작한 뒤에는 바꾸지 않는다
  master_file   text,                          -- masters 버킷의 파일명 (서버 전용)
  download_name text,
  sample        text,
  price_desktop integer check (price_desktop > 0),
  price_web     integer check (price_web > 0),
  -- 책
  price         integer check (price > 0),
  tax_free      boolean not null default false, -- 면세 도서인지. 세무사 확인 뒤에 켠다
  stock         integer check (stock >= 0),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint products_kind_fields check (
    case kind
      when 'font' then num_nulls(style, weight, font_id, master_file, download_name, sample, price_desktop, price_web) = 0
                   and num_nonnulls(price, stock) = 0 and not tax_free
      else num_nulls(price, stock) = 0
       and num_nonnulls(style, weight, font_id, master_file, download_name, sample, price_desktop, price_web) = 0
    end
  )
);
-- 정책을 두지 않는다. 마스터 파일명과 재고가 들어 있어 서버(secret key)만 읽고 쓴다.
alter table public.products enable row level security;

-- 주문: 종류, 면세 금액, 배송비, 환불 합계
alter table public.orders
  add column kind              product_kind not null default 'font',
  add column tax_free_amount   integer not null default 0,
  add column shipping_fee      integer not null default 0 check (shipping_fee >= 0),
  add column refunded_amount   integer not null default 0,
  add column stock_reserved_at timestamptz;    -- 재고를 잡아 둔 시각. 되돌리면 null
-- 기본값은 예전 주문을 채울 때만 쓴다. 새 주문은 종류를 꼭 적는다.
alter table public.orders alter column kind drop default;
alter table public.orders
  alter column licensee_name drop not null,
  alter column withdrawal_waiver_agreed_at drop not null,
  alter column eula_agreed_at drop not null,
  add constraint orders_tax_free_range check (tax_free_amount between 0 and amount),
  add constraint orders_refunded_range check (refunded_amount between 0 and amount),
  -- 폰트 주문에는 라이선스 사용자와 두 가지 동의가 반드시 있어야 한다
  add constraint orders_font_fields check (
    kind <> 'font' or num_nulls(licensee_name, withdrawal_waiver_agreed_at, eula_agreed_at) = 0
  );

-- 항목: 책은 라이선스가 없고 수량이 있다
alter table public.order_items
  alter column font_id drop not null,
  alter column license_type drop not null,
  add column quantity integer not null default 1 check (quantity between 1 and 99),
  add column tax_free boolean not null default false,
  add constraint order_items_kind_fields check (
    (license_type is null) = (font_id is null) and (license_type is null or quantity = 1)
  ),
  drop constraint order_items_order_no_product_slug_license_type_key,
  add constraint order_items_unique unique nulls not distinct (order_no, product_slug, license_type);

-- 배송지. 개인정보라서 주문과 나눠 두고, 보관 기간이 지나면 이 표만 지울 수 있게 한다.
create table public.order_shipping (
  order_no     bigint primary key references public.orders (order_no) on delete cascade,
  recipient    text not null,
  phone        text not null,
  postcode     text not null check (postcode ~ '^[0-9]{5}$'),
  address1     text not null,
  address2     text not null default '',
  memo         text not null default '',
  status       text not null default 'preparing' check (status in ('preparing', 'shipped', 'delivered')),
  courier      text,
  tracking_no  text,
  shipped_at   timestamptz,
  delivered_at timestamptz,
  created_at   timestamptz not null default now()
);
alter table public.order_shipping enable row level security;
create policy "own shipping" on public.order_shipping
  for select to authenticated using (
    exists (select 1 from public.orders o where o.order_no = order_shipping.order_no and o.user_id = (select auth.uid()))
  );

-- 환불 기록. 토스의 취소 거래 한 건이 한 줄이다.
create table public.refunds (
  id              uuid primary key default gen_random_uuid(),
  order_no        bigint not null references public.orders (order_no) on delete restrict,
  transaction_key text unique not null,        -- 웹훅이 여러 번 와도 한 번만 기록한다
  amount          integer not null check (amount > 0),
  tax_free_amount integer not null default 0 check (tax_free_amount >= 0),
  reason          text,
  canceled_at     timestamptz not null,
  created_at      timestamptz not null default now()
);
create index refunds_order_idx on public.refunds (order_no);
alter table public.refunds enable row level security;
create policy "own refunds" on public.refunds
  for select to authenticated using (
    exists (select 1 from public.orders o where o.order_no = refunds.order_no and o.user_id = (select auth.uid()))
  );

-- 재고 잡기: 결제를 승인하기 직전에 부른다. 모든 항목이 충분할 때만 한꺼번에 줄인다.
-- 이미 잡아 둔 주문이면 그대로 true. 상품을 slug 순서로 잠가 동시에 온 주문끼리 막히지 않게 한다.
create function public.reserve_stock(p_order_no bigint) returns boolean
language plpgsql security definer set search_path = public
as $$
begin
  perform 1 from orders where order_no = p_order_no and stock_reserved_at is null for update;
  if not found then
    return exists (select 1 from orders where order_no = p_order_no and stock_reserved_at is not null);
  end if;

  perform 1 from products p join order_items i on i.product_slug = p.slug
   where i.order_no = p_order_no and p.kind = 'book'
   order by p.slug for update of p;

  if exists (
    select 1 from order_items i left join products p on p.slug = i.product_slug and p.kind = 'book'
     where i.order_no = p_order_no and (p.slug is null or p.stock < i.quantity)
  ) then
    return false;
  end if;

  update products p set stock = p.stock - i.quantity, updated_at = now()
    from order_items i where i.order_no = p_order_no and i.product_slug = p.slug;
  update orders set stock_reserved_at = now() where order_no = p_order_no;
  return true;
end $$;

-- 재고 되돌리기: 결제가 실패했거나 보내기 전에 취소됐을 때. 두 번 불러도 한 번만 되돌린다.
create function public.release_stock(p_order_no bigint) returns boolean
language plpgsql security definer set search_path = public
as $$
begin
  update orders set stock_reserved_at = null where order_no = p_order_no and stock_reserved_at is not null;
  if not found then return false; end if;
  perform 1 from products p join order_items i on i.product_slug = p.slug
   where i.order_no = p_order_no order by p.slug for update of p;
  update products p set stock = p.stock + i.quantity, updated_at = now()
    from order_items i where i.order_no = p_order_no and i.product_slug = p.slug and p.kind = 'book';
  return true;
end $$;
revoke execute on function public.reserve_stock(bigint) from public, anon, authenticated;
revoke execute on function public.release_stock(bigint) from public, anon, authenticated;
