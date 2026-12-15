-- Run this once in the TzuSpark Supabase SQL Editor.
-- It lets new accounts register as company or consumer.

alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('visitor', 'pending', 'rejected', 'admin', 'super_admin', 'company', 'consumer'));

create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  assigned text;
  requested text;
begin
  requested := coalesce(new.raw_user_meta_data ->> 'account_kind', '');
  if not exists (select 1 from public.profiles where role = 'super_admin') then
    assigned := 'super_admin';
  elsif requested in ('company', 'consumer') then
    assigned := requested;
  else
    assigned := 'pending';
  end if;
  insert into public.profiles (id, email, display_name, role)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'display_name', split_part(coalesce(new.email, ''), '@', 1)),
    assigned
  );
  return new;
end;
$$;

drop policy if exists "super admin updates profiles" on public.profiles;
create policy "super admin updates profiles" on public.profiles
  for update to authenticated
  using ((select private.tz_role()) = 'super_admin')
  with check ((select private.tz_role()) = 'super_admin' and role in ('visitor', 'pending', 'rejected', 'admin', 'super_admin', 'company', 'consumer'));

drop policy if exists "admin updates other accounts" on public.profiles;
create policy "admin updates other accounts" on public.profiles
  for update to authenticated
  using ((select private.tz_role()) = 'admin' and role <> 'super_admin')
  with check ((select private.tz_role()) = 'admin' and role in ('visitor', 'pending', 'rejected', 'admin', 'company', 'consumer'));
