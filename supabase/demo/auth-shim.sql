-- What Supabase provides, for running the migrations on plain PostgreSQL or PGlite:
-- the anon and authenticated roles, an auth.users table and auth.uid() reading the
-- request's JWT claims the way PostgREST sets them.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
end $$;
create schema if not exists auth;
create schema if not exists extensions;
grant usage on schema extensions to anon, authenticated;
set search_path to public, extensions;
do $$ begin
  -- As Supabase has it, for every connection after this one too.
  execute format('alter database %I set search_path to public, extensions', current_database());
end $$;
create table if not exists auth.users (id uuid primary key, email text unique);
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(coalesce(current_setting('request.jwt.claim.sub', true), nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'), '')::uuid
$$;
grant usage on schema auth, public to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
grant select on auth.users to authenticated;
