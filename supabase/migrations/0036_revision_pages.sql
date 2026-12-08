-- Full revision pages per topic (School > Revision pages): sections in spec order, each with the statements it
-- covers, explanations, diagrams/graphs, worked examples, exam technique, practice questions with hidden mark
-- schemes and model answers. Written by Apollo (or Claude) and read on the site.
create table if not exists noesis.revision_pages (
  id uuid primary key default gen_random_uuid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  subject text not null, topic text not null, spec_code text, spec_codes text[] not null default '{}', summary text,
  sections jsonb not null default '[]', sources text, deleted_at timestamptz
);
alter table noesis.revision_pages enable row level security;
create index if not exists revision_pages_subject on noesis.revision_pages (subject, spec_code);
