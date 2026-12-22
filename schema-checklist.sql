-- TzuSpark checklist items. Run in the TzuSpark SQL editor after schema.sql, schema-admin.sql, and schema-kpi.sql.

alter table public.change_logs add column if not exists before_zh text not null default '';
alter table public.change_logs add column if not exists before_en text not null default '';
alter table public.change_logs add column if not exists after_zh text not null default '';
alter table public.change_logs add column if not exists after_en text not null default '';

alter table public.shop_products add column if not exists image_url text not null default '';

create table if not exists public.admin_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  email text not null default '',
  display_name text not null default '',
  reason text not null default '',
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references public.profiles (id)
);

create index if not exists admin_applications_status_idx on public.admin_applications (status, created_at desc);
alter table public.admin_applications enable row level security;
grant select, insert on public.admin_applications to authenticated;
grant update on public.admin_applications to authenticated;

drop policy if exists "members apply for admin" on public.admin_applications;
create policy "members apply for admin" on public.admin_applications
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and status = 'pending'
    and (select private.tz_role()) in ('company', 'consumer')
  );

drop policy if exists "members read own admin application" on public.admin_applications;
create policy "members read own admin application" on public.admin_applications
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "super admin reads admin applications" on public.admin_applications;
create policy "super admin reads admin applications" on public.admin_applications
  for select to authenticated
  using ((select private.tz_role()) = 'super_admin');

drop policy if exists "super admin reviews admin applications" on public.admin_applications;
create policy "super admin reviews admin applications" on public.admin_applications
  for update to authenticated
  using ((select private.tz_role()) = 'super_admin')
  with check ((select private.tz_role()) = 'super_admin' and status in ('approved', 'rejected'));

create table if not exists public.shop_notices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  order_id text not null default '',
  body_zh text not null default '',
  body_en text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists shop_notices_user_idx on public.shop_notices (user_id, created_at desc);
alter table public.shop_notices enable row level security;
grant select, insert on public.shop_notices to authenticated;

drop policy if exists "members read own shop notices" on public.shop_notices;
create policy "members read own shop notices" on public.shop_notices
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "staff reads shop notices" on public.shop_notices;
create policy "staff reads shop notices" on public.shop_notices
  for select to authenticated
  using ((select private.tz_role()) in ('admin', 'super_admin'));

drop policy if exists "staff writes shop notices" on public.shop_notices;
create policy "staff writes shop notices" on public.shop_notices
  for insert to authenticated
  with check ((select private.tz_role()) in ('admin', 'super_admin'));

drop policy if exists "admin updates other accounts" on public.profiles;
create policy "admin updates other accounts" on public.profiles
  for update to authenticated
  using (
    (select private.tz_role()) = 'admin'
    and id <> (select auth.uid())
    and role <> 'super_admin'
  )
  with check (
    (select private.tz_role()) = 'admin'
    and id <> (select auth.uid())
    and role in ('visitor', 'pending', 'rejected', 'admin', 'company', 'consumer')
  );

drop policy if exists "staff updates news" on public.news;
create policy "staff updates news" on public.news
  for update to authenticated
  using ((select private.tz_role()) in ('admin', 'super_admin'))
  with check ((select private.tz_role()) in ('admin', 'super_admin'));

drop policy if exists "staff deletes news" on public.news;
create policy "staff deletes news" on public.news
  for delete to authenticated
  using ((select private.tz_role()) in ('admin', 'super_admin'));

drop policy if exists "staff deletes shop products" on public.shop_products;
create policy "staff deletes shop products" on public.shop_products
  for delete to authenticated
  using ((select private.tz_role()) in ('admin', 'super_admin'));

insert into storage.buckets (id, name, public)
values ('shop-images', 'shop-images', true)
on conflict (id) do nothing;

drop policy if exists "public reads shop images" on storage.objects;
create policy "public reads shop images" on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'shop-images');

drop policy if exists "staff uploads shop images" on storage.objects;
create policy "staff uploads shop images" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'shop-images'
    and (select private.tz_role()) in ('admin', 'super_admin')
  );

drop policy if exists "staff updates shop images" on storage.objects;
create policy "staff updates shop images" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'shop-images'
    and (select private.tz_role()) in ('admin', 'super_admin')
  )
  with check (
    bucket_id = 'shop-images'
    and (select private.tz_role()) in ('admin', 'super_admin')
  );
