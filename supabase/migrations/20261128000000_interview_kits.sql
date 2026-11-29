-- CTRL: accounts, saved company profiles, interview kits and candidate attempts.
-- Safe to run more than once: only creates what is missing.
-- Apply with `node scripts/supabase-migrate.mjs`, `supabase db push`, or the SQL editor.

-- Hiring team members. Filled from sign-up details by the trigger below.
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '',
  email text not null default '',
  company text not null default '',
  position text not null default '',
  company_size text not null default '',
  company_website text not null default '',
  phone text not null default '',
  hiring_for text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
drop policy if exists "Members read their own profile" on public.profiles;
create policy "Members read their own profile" on public.profiles for select using (auth.uid() = id);
drop policy if exists "Members update their own profile" on public.profiles;
create policy "Members update their own profile" on public.profiles for update using (auth.uid() = id);
drop policy if exists "Members create their own profile" on public.profiles;
create policy "Members create their own profile" on public.profiles for insert with check (auth.uid() = id);

-- Copy the sign-up form (sent as user metadata) into profiles, even when email
-- confirmation means there is no session yet.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email, full_name, company, position, company_size, company_website, phone, hiring_for)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    coalesce(new.raw_user_meta_data ->> 'company', ''),
    coalesce(new.raw_user_meta_data ->> 'position', ''),
    coalesce(new.raw_user_meta_data ->> 'company_size', ''),
    coalesce(new.raw_user_meta_data ->> 'company_website', ''),
    coalesce(new.raw_user_meta_data ->> 'phone', ''),
    coalesce(new.raw_user_meta_data ->> 'hiring_for', '')
  );
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- What Claude learned about a company on the quick setup page.
create table if not exists public.company_profiles (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  source jsonb not null default '{}',
  profile jsonb not null,
  backstory text not null default '',
  created_at timestamptz not null default now()
);

alter table public.company_profiles enable row level security;
drop policy if exists "Owners manage their company profiles" on public.company_profiles;
create policy "Owners manage their company profiles" on public.company_profiles
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

-- One candidate link that runs several interviews in order.
create table if not exists public.interview_kits (
  id text primary key,
  owner_id uuid not null references auth.users (id) on delete cascade,
  company_profile_id uuid references public.company_profiles (id) on delete set null,
  title text not null,
  company text not null,
  stages jsonb not null,
  created_at timestamptz not null default now()
);

create index if not exists interview_kits_owner_idx on public.interview_kits (owner_id, created_at desc);
alter table public.interview_kits enable row level security;
drop policy if exists "Owners read their kits" on public.interview_kits;
create policy "Owners read their kits" on public.interview_kits for select using (auth.uid() = owner_id);
drop policy if exists "Owners create their kits" on public.interview_kits;
create policy "Owners create their kits" on public.interview_kits for insert with check (auth.uid() = owner_id);
drop policy if exists "Owners delete their kits" on public.interview_kits;
create policy "Owners delete their kits" on public.interview_kits for delete using (auth.uid() = owner_id);

-- A candidate working through a kit. Written by the server (secret key) because
-- candidates don't sign in; kit owners can read them.
create table if not exists public.kit_attempts (
  id text primary key,
  kit_id text not null references public.interview_kits (id) on delete cascade,
  candidate_name text not null,
  candidate_email text not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  simulation_results jsonb not null default '[]'
);

create index if not exists kit_attempts_kit_idx on public.kit_attempts (kit_id, started_at desc);
alter table public.kit_attempts enable row level security;
drop policy if exists "Kit owners read attempts" on public.kit_attempts;
create policy "Kit owners read attempts" on public.kit_attempts for select using (
  exists (select 1 from public.interview_kits k where k.id = kit_id and k.owner_id = auth.uid())
);

-- Table privileges. Some projects don't grant these on new tables automatically.
-- Row-level security above still decides which rows a member can see.
-- Signed-out visitors (anon) get nothing: candidates go through the server.
revoke all on public.profiles, public.company_profiles, public.interview_kits, public.kit_attempts from anon;
grant select, insert, update on public.profiles to authenticated;
grant select, insert, update, delete on public.company_profiles to authenticated;
grant select, insert, delete on public.interview_kits to authenticated;
grant select on public.kit_attempts to authenticated;
grant all on public.profiles, public.company_profiles, public.interview_kits, public.kit_attempts to service_role;
