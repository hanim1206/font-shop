-- 미리보기 한도: 방문자마다 하루 안에 새로 받은 글자. 서버가 꺼졌다 켜져도 남도록 DB 에 둔다.
-- 방문자는 IP 그대로가 아니라 서버 비밀키로 바꾼 값(HMAC)이고, 하루가 지난 줄은 지운다.
create table public.preview_glyphs (
  visitor text not null,
  glyph   text not null,
  at      timestamptz not null default now(),   -- 처음 받은 시각
  primary key (visitor, glyph)
);
create index preview_glyphs_at_idx on public.preview_glyphs (at);
alter table public.preview_glyphs enable row level security;   -- 정책 없음: 서버(secret key)만 쓴다
revoke all on public.preview_glyphs from anon, authenticated;

-- 이번에 받을 글자를 센다. 'ok' 면 기록하고, 'hour' 나 'day' 면 한도를 넘어 아무것도 기록하지 않는다.
-- 하루 안에 이미 받은 글자는 세지 않는다.
create function public.take_preview_glyphs(p_visitor text, p_glyphs text[], p_hour_limit integer, p_day_limit integer) returns text
language plpgsql security definer set search_path = public
as $$
declare
  v_fresh text[];
  v_hour  integer;
  v_day   integer;
begin
  -- 같은 방문자의 요청은 한 줄로 세운다 (동시에 보내 한도를 넘기지 못하게)
  perform pg_advisory_xact_lock(hashtextextended('preview:' || p_visitor, 0));

  delete from preview_glyphs where visitor = p_visitor and at <= now() - interval '1 day';
  -- 다시 오지 않는 방문자의 줄도 조금씩 치운다. 다른 요청이 쓰는 줄은 건너뛴다
  delete from preview_glyphs where (visitor, glyph) in (
    select visitor, glyph from preview_glyphs where at <= now() - interval '1 day' order by at limit 500 for update skip locked
  );

  select coalesce(array_agg(distinct g), '{}') into v_fresh
    from unnest(p_glyphs) g
   where not exists (select 1 from preview_glyphs s where s.visitor = p_visitor and s.glyph = g);
  if cardinality(v_fresh) = 0 then return 'ok'; end if;

  select count(*), count(*) filter (where at > now() - interval '1 hour') into v_day, v_hour
    from preview_glyphs where visitor = p_visitor;
  if v_day + cardinality(v_fresh) > p_day_limit then return 'day'; end if;
  if v_hour + cardinality(v_fresh) > p_hour_limit then return 'hour'; end if;

  insert into preview_glyphs (visitor, glyph) select p_visitor, unnest(v_fresh);
  return 'ok';
end $$;
revoke execute on function public.take_preview_glyphs(text, text[], integer, integer) from public, anon, authenticated;
grant execute on function public.take_preview_glyphs(text, text[], integer, integer) to service_role;
