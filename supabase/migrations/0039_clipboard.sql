-- Clipboard history: text, links and images (with OCR text), captured by the PC helper or pasted on the page.
create table if not exists noesis.clipboard (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  copied_at timestamptz not null default now(),          -- last time it was copied (a re-copy moves it to the top)
  kind text not null check (kind in ('text','link','image')),
  text text,                                             -- text / link items (capped at 50 KB)
  url text, domain text,                                 -- link items
  ocr_text text, ocr_status text check (ocr_status in ('done','pending','failed','none')),
  image_path text, thumb_path text, mime text, width int, height int, bytes int,
  source_app text, origin text not null default 'pc' check (origin in ('pc','paste','drop')),
  hash text not null,
  pinned boolean not null default false
);
alter table noesis.clipboard enable row level security;
create index if not exists clipboard_recent on noesis.clipboard (copied_at desc);
create index if not exists clipboard_hash on noesis.clipboard (hash);
create index if not exists clipboard_pending on noesis.clipboard (ocr_status) where ocr_status = 'pending';
