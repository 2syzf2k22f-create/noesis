-- Every time Reg practises, learns or reviews a spec statement or one of its exam-scope skills (lesson checks,
-- flashcards, questions, quizzes, blurts, teach-backs...), one row. "Last practised" per statement and per scope
-- skill comes from here (plus the older evidence tables), and drives what comes back for practice everywhere.
create table if not exists noesis.practice_log (
  id uuid primary key default gen_random_uuid(), created_at timestamptz not null default now(),
  subject text not null, spec_code text not null, skill text, kind text not null, correct boolean, note text
);
alter table noesis.practice_log enable row level security;
create index if not exists practice_log_code on noesis.practice_log (subject, spec_code, created_at desc);
