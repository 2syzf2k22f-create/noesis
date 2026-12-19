-- To-do list. Three kinds:
--   general: no date, stays on the list until done
--   day:     to be done on `date` (shows on that day in the timetables; overdue after it)
--   range:   to be done some time between `date` and `end_date` (shows across those days; overdue after end_date)
-- Shown on the To-do page, the dashboard, the dashboard week and School timetable, the agenda and in search;
-- Apollo can add, tick off and move them.
create table if not exists noesis.todos (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  title text not null,
  notes text,
  kind text not null default 'general' check (kind in ('general', 'day', 'range')),
  date date,
  end_date date,
  subject text,
  priority smallint not null default 0,
  minutes int,
  done boolean not null default false,
  done_at timestamptz,
  deleted_at timestamptz
);
alter table noesis.todos enable row level security;
create index if not exists todos_open on noesis.todos (done, date) where deleted_at is null;
