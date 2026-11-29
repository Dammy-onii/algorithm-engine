-- Multiple-choice test results on each candidate attempt (see lib/kits/repository.ts).
alter table public.kit_attempts add column if not exists question_results jsonb not null default '[]';
