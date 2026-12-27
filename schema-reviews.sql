-- TzuSpark product reviews, ratings, and review points.
-- Run this in the TzuSpark Supabase SQL editor after schema-kpi.sql.

create table if not exists public.shop_reviews (
  id uuid primary key default gen_random_uuid(),
  order_id text not null references public.shop_orders (id) on delete cascade,
  product_id text not null references public.shop_products (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  reviewer_name text not null default '',
  product_stars smallint not null check (product_stars between 1 and 5),
  service_stars smallint not null check (service_stars between 1 and 5),
  seller_stars smallint not null check (seller_stars between 1 and 5),
  comment text not null default '',
  created_at timestamptz not null default now(),
  unique (order_id, product_id, user_id)
);

create index if not exists shop_reviews_product_idx on public.shop_reviews (product_id, created_at desc);
create index if not exists shop_reviews_user_idx on public.shop_reviews (user_id, created_at desc);
create index if not exists shop_reviews_order_idx on public.shop_reviews (order_id);

create table if not exists public.review_points (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  points integer not null default 0 check (points >= 0),
  updated_at timestamptz not null default now()
);

alter table public.shop_reviews enable row level security;
alter table public.review_points enable row level security;

grant select on public.shop_reviews to anon, authenticated;
grant select on public.review_points to authenticated;

drop policy if exists "public reads shop reviews" on public.shop_reviews;
create policy "public reads shop reviews" on public.shop_reviews
  for select to anon, authenticated
  using (true);

drop policy if exists "members read own review points" on public.review_points;
create policy "members read own review points" on public.review_points
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "staff reads review points" on public.review_points;
create policy "staff reads review points" on public.review_points
  for select to authenticated
  using ((select private.tz_role()) in ('admin', 'super_admin'));

create or replace function public.submit_shop_review(
  p_order_id text,
  p_product_id text,
  p_product_stars integer,
  p_service_stars integer,
  p_seller_stars integer,
  p_comment text
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  role_name text;
  buyer uuid;
  order_status text;
  order_items jsonb;
  found boolean := false;
  item jsonb;
  new_points integer;
begin
  if uid is null then
    raise exception 'Sign in to leave a review.';
  end if;
  select role into role_name from public.profiles where id = uid;
  if role_name is null or role_name not in ('company', 'consumer') then
    raise exception 'Only a company or a customer can leave a review.';
  end if;
  if p_product_stars not between 1 and 5
     or p_service_stars not between 1 and 5
     or p_seller_stars not between 1 and 5 then
    raise exception 'Each rating must be from 1 to 5 stars.';
  end if;
  select o.buyer_id, o.status, o.items
    into buyer, order_status, order_items
    from public.shop_orders as o
   where o.id = p_order_id;
  if buyer is distinct from uid then
    raise exception 'This order does not belong to the signed-in account.';
  end if;
  if order_status is distinct from 'completed' then
    raise exception 'Reviews open after the order is completed.';
  end if;
  if jsonb_typeof(order_items) is distinct from 'array' then
    raise exception 'This order has no products to review.';
  end if;
  for item in select value from jsonb_array_elements(order_items)
  loop
    if item ->> 'id' = p_product_id then
      found := true;
    end if;
  end loop;
  if not found then
    raise exception 'This product is not in the completed order.';
  end if;
  if exists (
    select 1 from public.shop_reviews
     where order_id = p_order_id and product_id = p_product_id and user_id = uid
  ) then
    raise exception 'This product has already been reviewed.';
  end if;

  insert into public.shop_reviews (
    order_id, product_id, user_id, reviewer_name,
    product_stars, service_stars, seller_stars, comment
  ) values (
    p_order_id,
    p_product_id,
    uid,
    coalesce((select display_name from public.profiles where id = uid), ''),
    p_product_stars,
    p_service_stars,
    p_seller_stars,
    left(coalesce(p_comment, ''), 500)
  );

  insert into public.review_points (user_id, points, updated_at)
  values (uid, 1, now())
  on conflict (user_id) do update
    set points = public.review_points.points + 1,
        updated_at = now()
  returning points into new_points;

  return new_points;
end;
$$;

revoke all on function public.submit_shop_review(text, text, integer, integer, integer, text) from public;
grant execute on function public.submit_shop_review(text, text, integer, integer, integer, text) to authenticated;
