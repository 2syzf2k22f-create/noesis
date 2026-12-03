-- Confidence ratings history: each time Reg rates a statement (e.g. when he finishes a topic), a row is kept so a
-- month later he can re-check that day's ratings (an inbox item links to the batch).
create table if not exists noesis.spec_ratings (
  id uuid primary key default gen_random_uuid(), created_at timestamptz not null default now(),
  point_id uuid not null, subject text not null, spec_code text not null, confidence int not null,
  rated_on date not null, reviewed_at timestamptz, review_of uuid
);
alter table noesis.spec_ratings enable row level security;
create index if not exists spec_ratings_day on noesis.spec_ratings (rated_on);
