-- TzuSpark shop records and read-only KPI access.
-- Run this in the TzuSpark Supabase SQL editor after schema.sql and schema-admin.sql.

create table if not exists public.shop_products (
  id text primary key,
  sku text not null default '',
  name_zh text not null default '',
  name_en text not null default '',
  category text not null default 'soda' check (category in ('soda', 'gift')),
  price integer not null default 0 check (price >= 0),
  stock integer not null default 0 check (stock >= 0),
  sold integer not null default 0 check (sold >= 0),
  desc_zh text not null default '',
  desc_en text not null default '',
  tone text not null default 'ginger',
  status text not null default 'active' check (status in ('active', 'hidden')),
  seller text not null default 'TzuSpark',
  updated_at timestamptz not null default now()
);

create table if not exists public.shop_orders (
  id text primary key,
  buyer_id uuid not null references public.profiles (id),
  buyer_name text not null default '',
  buyer_email text not null default '',
  status text not null default 'placed' check (status in ('placed', 'paid', 'ready', 'shipped', 'arrived', 'completed', 'cancelled')),
  fee integer not null default 10 check (fee >= 0),
  shipping integer not null default 0 check (shipping >= 0),
  ship_method text not null default 'pickup' check (ship_method in ('pickup', 'delivery')),
  receiver jsonb,
  items jsonb not null default '[]'::jsonb,
  history jsonb not null default '[]'::jsonb,
  ship_date text,
  arrival_date text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists shop_orders_created_idx on public.shop_orders (created_at desc);
create index if not exists shop_orders_status_idx on public.shop_orders (status, created_at desc);
create index if not exists shop_orders_buyer_idx on public.shop_orders (buyer_id, created_at desc);
create index if not exists shop_products_status_idx on public.shop_products (status, stock);

alter table public.shop_products enable row level security;
alter table public.shop_orders enable row level security;

grant select on public.shop_products to anon, authenticated;
grant insert, update, delete on public.shop_products to authenticated;
grant select, insert, update on public.shop_orders to authenticated;

drop policy if exists "public reads shop products" on public.shop_products;
create policy "public reads shop products" on public.shop_products
  for select to anon, authenticated
  using (true);

drop policy if exists "staff writes shop products" on public.shop_products;
create policy "staff writes shop products" on public.shop_products
  for all to authenticated
  using ((select private.tz_role()) in ('admin', 'super_admin'))
  with check ((select private.tz_role()) in ('admin', 'super_admin'));

drop policy if exists "buyers read own shop orders" on public.shop_orders;
create policy "buyers read own shop orders" on public.shop_orders
  for select to authenticated
  using (buyer_id = (select auth.uid()));

drop policy if exists "staff reads shop orders" on public.shop_orders;
create policy "staff reads shop orders" on public.shop_orders
  for select to authenticated
  using ((select private.tz_role()) in ('admin', 'super_admin'));

drop policy if exists "staff updates shop orders" on public.shop_orders;
create policy "staff updates shop orders" on public.shop_orders
  for update to authenticated
  using ((select private.tz_role()) in ('admin', 'super_admin'))
  with check ((select private.tz_role()) in ('admin', 'super_admin'));

drop policy if exists "staff inserts shop orders" on public.shop_orders;
create policy "staff inserts shop orders" on public.shop_orders
  for insert to authenticated
  with check ((select private.tz_role()) in ('admin', 'super_admin'));

create or replace function public.place_shop_order(payload jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  role_name text;
  item jsonb;
  product_id text;
  qty integer;
begin
  if uid is null then
    raise exception 'Sign in to place an order.';
  end if;
  select role into role_name from public.profiles where id = uid;
  if role_name is null or role_name not in ('company', 'consumer', 'admin', 'super_admin') then
    raise exception 'This account cannot place an order.';
  end if;
  if (payload ->> 'buyerId')::uuid is distinct from uid then
    raise exception 'The order buyer must be the signed-in account.';
  end if;
  if coalesce(payload ->> 'id', '') = '' or jsonb_typeof(payload -> 'items') is distinct from 'array' then
    raise exception 'The order is missing an id or items.';
  end if;
  if exists (select 1 from public.shop_orders where id = payload ->> 'id') then
    return;
  end if;

  insert into public.shop_orders (
    id, buyer_id, buyer_name, buyer_email, status, fee, shipping, ship_method,
    receiver, items, history, ship_date, arrival_date, created_at, updated_at
  ) values (
    payload ->> 'id',
    uid,
    coalesce(payload ->> 'buyerName', ''),
    coalesce(payload ->> 'buyerEmail', ''),
    coalesce(payload ->> 'status', 'placed'),
    coalesce((payload ->> 'fee')::integer, 10),
    coalesce((payload ->> 'shipping')::integer, 0),
    coalesce(payload ->> 'shipMethod', 'pickup'),
    payload -> 'receiver',
    coalesce(payload -> 'items', '[]'::jsonb),
    coalesce(payload -> 'history', '[]'::jsonb),
    payload ->> 'shipDate',
    payload ->> 'arrivalDate',
    coalesce((payload ->> 'createdAt')::timestamptz, now()),
    now()
  );

  for item in select value from jsonb_array_elements(payload -> 'items')
  loop
    product_id := item ->> 'id';
    qty := greatest(coalesce((item ->> 'qty')::integer, 0), 0);
    if product_id is null or qty = 0 then
      continue;
    end if;
    update public.shop_products
      set stock = greatest(stock - qty, 0),
          sold = sold + qty,
          updated_at = now()
      where id = product_id;
  end loop;
end;
$$;

revoke all on function public.place_shop_order(jsonb) from public, anon;
grant execute on function public.place_shop_order(jsonb) to authenticated;
