alter table public.profiles add column if not exists access_ends_at timestamptz;
create or replace function public.my_access_active() returns boolean language sql stable security definer set search_path to 'public' as $$
  select coalesce((select access_ends_at is null or access_ends_at > now() from public.profiles where id = auth.uid()), true); $$;
create or replace function public.my_role() returns app_role language sql stable security definer set search_path to 'public' as $$
  select case when p.role <> 'admin' and p.access_ends_at is not null and p.access_ends_at <= now() then 'pending'::app_role else p.role end
  from public.profiles p where p.id = auth.uid(); $$;
create or replace function public.my_student_ids() returns setof uuid language sql stable security definer set search_path to 'public' as $$
  select student_id from public.profiles where id = auth.uid() and student_id is not null and public.my_access_active()
  union select student_id from public.parent_links where profile_id = auth.uid() and public.my_access_active(); $$;
create or replace function public.my_student_id() returns uuid language sql stable security definer set search_path to 'public' as $$
  select student_id from public.profiles where id = auth.uid() and public.my_access_active(); $$;
create or replace function public.can_edit_store() returns boolean language sql stable security definer set search_path to 'public' as $$
  select public.is_admin() or (public.my_access_active() and exists (select 1 from public.store_editors e where e.profile_id = auth.uid() and e.expires_at > now())); $$;
create or replace function public.feed_profile_names() returns table(id uuid, full_name text) language sql security definer set search_path to 'public' as $$
  select p.id, coalesce(nullif(p.full_name, ''), split_part(p.email, '@', 1)) from public.profiles p where p.role <> 'pending' and public.my_access_active(); $$;
create or replace function public.profiles_guard() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    if new.role is distinct from old.role or new.student_id is distinct from old.student_id or new.access_ends_at is distinct from old.access_ends_at then
      raise exception 'only the teacher can change this'; end if; end if;
  return new; end $$;
drop trigger if exists profiles_guard on public.profiles;
create trigger profiles_guard before update on public.profiles for each row execute function public.profiles_guard();
create or replace function public.keen_end_access() returns integer language plpgsql security definer set search_path to 'public', 'auth' as $$
declare n integer; begin
  update auth.users u set banned_until = now() + interval '100 years' from public.profiles p
  where p.id = u.id and p.role <> 'admin' and p.access_ends_at is not null and p.access_ends_at <= now()
    and (u.banned_until is null or u.banned_until < now() + interval '50 years');
  get diagnostics n = row_count; return n; end $$;
revoke all on function public.keen_end_access() from public, anon, authenticated;
select cron.schedule('keen-access-end', '0 19 * * *', 'select public.keen_end_access()');
update public.profiles set access_ends_at = '2026-12-31 19:00:00+00' where id in (
 'ec280f8d-caf9-4c3b-8fea-0e025c106b8f','8f0df6ec-1f34-4079-8676-5a650bcd8c19','2db4ab15-5b0b-4598-a378-283bcacafbc6',
 'bdc2561c-0a97-4b26-bef4-3477b223a058','78fcd027-d4ab-45d4-bd5f-06cdd481ac33','2f8bc1e3-3da9-46e1-b201-86c236035282');
