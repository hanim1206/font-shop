-- 로컬 개발용 가짜 상품. `supabase db reset` 이 마이그레이션 뒤에 넣는다.
insert into public.products (slug, kind, name, style, weight, font_id, master_file, download_name, price_desktop, price_web, sample, description, on_sale, sort) values
  ('dummy-gothic-regular', 'font', '하님 더미고딕', 'Regular', 400, 'HanimDummyGothic-Regular-1.000', 'HanimDummyGothic-Regular-1.000.ttf', 'HanimDummyGothic-Regular.ttf', 33000, 55000, '다람쥐 헌 쳇바퀴에 타고파', '테스트용 더미 폰트입니다. 본문용 고딕 Regular.', true, 1),
  ('dummy-gothic-bold', 'font', '하님 더미고딕', 'Bold', 700, 'HanimDummyGothic-Bold-1.000', 'HanimDummyGothic-Bold-1.000.ttf', 'HanimDummyGothic-Bold.ttf', 38000, 63000, '다람쥐 헌 쳇바퀴에 타고파', '테스트용 더미 폰트입니다. 제목용 고딕 Bold.', true, 2)
on conflict (slug) do nothing;
insert into public.products (slug, kind, name, price, tax_free, stock, description, on_sale, sort) values
  ('dummy-book-type', 'book', '더미 글자책', 18000, true, 20, '테스트용 가짜 책입니다. 면세 도서로 가정했습니다.', true, 1),
  ('dummy-book-note', 'book', '더미 글자노트', 9000, false, 5, '테스트용 가짜 노트입니다. 과세 상품입니다.', true, 2)
on conflict (slug) do nothing;
