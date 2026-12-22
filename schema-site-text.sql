-- TzuSpark only. Run this in the TzuSpark SQL editor.
-- Only a super admin can insert, update, or delete site text.

drop policy if exists "super admin writes site content" on public.site_content;
create policy "super admin writes site content" on public.site_content
  for all to authenticated
  using ((select private.tz_role()) = 'super_admin')
  with check ((select private.tz_role()) = 'super_admin');
