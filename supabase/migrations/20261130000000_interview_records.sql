-- Live interviews and codebase assessments (and their candidate sessions), stored as
-- JSON. Server-only: the app reaches them with the secret key; nobody else can.
create table if not exists public.interview_records (
  kind text not null check (kind in ('live', 'assessment')),
  id text not null,
  data jsonb not null,
  created_at timestamptz not null default now(),
  primary key (kind, id)
);

create table if not exists public.interview_record_sessions (
  kind text not null check (kind in ('live', 'assessment')),
  parent_id text not null,
  id text not null,
  data jsonb not null,
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (kind, parent_id, id),
  foreign key (kind, parent_id) references public.interview_records (kind, id) on delete cascade
);

create index if not exists interview_record_sessions_parent_idx on public.interview_record_sessions (kind, parent_id, started_at);

alter table public.interview_records enable row level security;
alter table public.interview_record_sessions enable row level security;
revoke all on public.interview_records, public.interview_record_sessions from anon, authenticated;
grant all on public.interview_records, public.interview_record_sessions to service_role;
