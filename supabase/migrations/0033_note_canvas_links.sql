-- OneNote-style note pages (canvas), Apollo's proposed allocation of note excerpts to spec statements,
-- confirmed note links (an excerpt can sit under several statements), and clearing review nudges from the inbox.
alter table noesis.notes add column if not exists canvas jsonb;
alter table noesis.notes add column if not exists allocation jsonb;
alter table noesis.notes add column if not exists analysed_at timestamptz;
create table if not exists noesis.note_links (
  id uuid primary key default gen_random_uuid(), created_at timestamptz not null default now(),
  note_id uuid not null, subject text not null, spec_code text not null, excerpt text not null, source text not null default 'confirmed'
);
alter table noesis.note_links enable row level security;
create index if not exists note_links_code on noesis.note_links (subject, spec_code);
