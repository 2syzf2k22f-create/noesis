-- Apollo's voice: one row per thing it said, so Stats > Apollo voice can show characters used against the free
-- Azure allowance. The speaker sends its own id, so a retry after a dropped connection never counts twice.
create table if not exists noesis.voice_usage (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),         -- when it was said
  engine text not null check (engine in ('hd', 'neural', 'backup')),  -- backup = the free voice on the Pi, not counted
  voice text,
  chars int not null check (chars >= 0),
  seconds real,
  source text not null default 'pi' check (source in ('pi', 'site')),
  preview text                                           -- first few words, for "longest replies"
);
alter table noesis.voice_usage enable row level security;
create index if not exists voice_usage_created on noesis.voice_usage (created_at);

-- Totals per UK day and voice type (added up in the database: a month can be thousands of rows).
create or replace function noesis.voice_usage_daily(from_ts timestamptz)
returns table (day date, engine text, chars bigint, seconds double precision, replies bigint)
language sql stable set search_path to 'noesis' as $$
  select (created_at at time zone 'Europe/London')::date, engine, sum(chars)::bigint, coalesce(sum(seconds), 0)::double precision, count(*)
  from noesis.voice_usage where created_at >= from_ts group by 1, 2 order by 1;
$$;
revoke execute on function noesis.voice_usage_daily(timestamptz) from public, anon, authenticated;
grant execute on function noesis.voice_usage_daily(timestamptz) to service_role;
