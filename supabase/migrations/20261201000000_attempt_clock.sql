-- The interview's clock lives on the server: each candidate attempt has a deadline
-- (when they entered their details + the interview's total minutes). The candidate
-- summary the hiring team can generate is kept with the attempt.
alter table public.kit_attempts add column if not exists deadline_at timestamptz;
alter table public.kit_attempts add column if not exists summary jsonb;
create index if not exists kit_attempts_email_idx on public.kit_attempts (kit_id, lower(candidate_email));
