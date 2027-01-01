-- 관리자 환불. 어느 상품을 몇 개 환불했고 몇 권을 재고로 돌렸는지 항목마다 적는다.
alter table public.order_items
  add column refunded_quantity  integer not null default 0,
  add column restocked_quantity integer not null default 0,
  add constraint order_items_refunded_range check (refunded_quantity between 0 and quantity),
  add constraint order_items_restocked_range check (restocked_quantity between 0 and quantity);
-- 이미 재고를 되돌린 예전 책 주문은 모두 되돌린 것으로 적는다
update public.order_items i set restocked_quantity = i.quantity
  from public.orders o where o.order_no = i.order_no and o.kind = 'book' and o.status in ('FAILED', 'CANCELED') and o.stock_reserved_at is null;

-- 관리자가 누른 환불 한 번이 한 줄. 토스에 보내기 전에 적어 두어, 응답을 못 받아도 같은 요청으로 다시 확인할 수 있다.
create table public.refund_requests (
  id               uuid primary key default gen_random_uuid(),   -- 토스 Idempotency-Key 로도 쓴다
  order_no         bigint not null references public.orders (order_no) on delete restrict,
  amount           integer not null check (amount > 0),
  tax_free_amount  integer not null default 0 check (tax_free_amount between 0 and amount),
  items            jsonb not null default '{}',                  -- {"order_items.id": 환불할 수량}
  include_shipping boolean not null default false,
  deduction        integer not null default 0 check (deduction >= 0),   -- 구매자가 내는 반품 배송비
  restock          boolean not null default false,
  reason           text not null,
  requested_by     text not null,
  status           text not null default 'pending' check (status in ('pending', 'done', 'failed')),
  error            text,
  created_at       timestamptz not null default now(),
  finished_at      timestamptz
);
-- 한 주문의 환불은 한 번에 하나만 진행한다 (두 번 눌러도 돈이 두 번 나가지 않게)
create unique index refund_requests_one_pending on public.refund_requests (order_no) where status = 'pending';
create index refund_requests_order_idx on public.refund_requests (order_no);
alter table public.refund_requests enable row level security;   -- 정책 없음: 서버만 쓴다

-- 토스가 취소를 마친 환불을 항목과 재고에 반영한다. 두 번 불러도 한 번만 반영한다.
create function public.finish_refund(p_id uuid) returns boolean
language plpgsql security definer set search_path = public
as $$
declare
  r refund_requests;
  i record;
  v_back integer;
begin
  select * into r from refund_requests where id = p_id;
  if not found then return false; end if;
  -- 웹훅의 release_stock 과 같은 순서(주문 → 상품)로 잠근다
  perform 1 from orders where order_no = r.order_no for update;
  update refund_requests set status = 'done', error = null, finished_at = now() where id = p_id and status <> 'done';
  if not found then return false; end if;

  for i in
    select oi.id, oi.product_slug, oi.quantity, oi.refunded_quantity, oi.restocked_quantity, (r.items ->> oi.id::text)::integer as n
      from order_items oi where oi.order_no = r.order_no and r.items ? oi.id::text order by oi.product_slug
  loop
    v_back := case when r.restock then least(i.n, i.quantity - i.restocked_quantity) else 0 end;
    update order_items set refunded_quantity = least(quantity, refunded_quantity + i.n), restocked_quantity = restocked_quantity + v_back where id = i.id;
    if v_back > 0 then
      update products set stock = stock + v_back, updated_at = now() where slug = i.product_slug and kind = 'book';
    end if;
  end loop;
  return true;
end $$;

-- 이미 재고로 돌린 권수는 빼고 되돌린다
create or replace function public.release_stock(p_order_no bigint) returns boolean
language plpgsql security definer set search_path = public
as $$
begin
  update orders set stock_reserved_at = null where order_no = p_order_no and stock_reserved_at is not null;
  if not found then return false; end if;
  perform 1 from products p join order_items i on i.product_slug = p.slug
   where i.order_no = p_order_no order by p.slug for update of p;
  update products p set stock = p.stock + i.quantity - i.restocked_quantity, updated_at = now()
    from order_items i where i.order_no = p_order_no and i.product_slug = p.slug and p.kind = 'book' and i.quantity > i.restocked_quantity;
  update order_items set restocked_quantity = quantity where order_no = p_order_no;
  return true;
end $$;
revoke execute on function public.finish_refund(uuid) from public, anon, authenticated;
revoke execute on function public.release_stock(bigint) from public, anon, authenticated;
grant execute on function public.finish_refund(uuid) to service_role;
