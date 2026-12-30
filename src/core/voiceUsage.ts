// How much of the free Azure voice allowance Apollo has used this month, and whether that's above or below an even pace.
import { nowIso, type Row, type Store } from "./store";
import { todayUk } from "./schoolWeek";

export const FREE_CHARS = 500_000;      // Azure F0, per month
export const DEFAULT_LIMIT = 490_000;   // Apollo switches to the backup voice here
const CHARS_PER_HOUR = FREE_CHARS / 9;  // about 9 hours of speech in the free allowance
export type Engine = "hd" | "neural" | "backup";
export type DayRow = { day: string; engine: Engine; chars: number; seconds: number; replies: number };

const ukDay = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Europe/London" });
const daysIn = (ym: string) => new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).getUTCDate();
export const hoursOf = (chars: number) => chars / CHARS_PER_HOUR;
export const cleanLimit = (n: unknown) => { const v = Math.round(Number(n)); return Number.isFinite(v) && v >= 1000 && v <= FREE_CHARS ? v : null; };

/** Pure sums, so they can be tested with any date. */
export function voiceStats(rows: DayRow[], limit: number, today: string) {
  const ym = today.slice(0, 7), dim = daysIn(ym), dom = +today.slice(8, 10);
  const mine = rows.filter((r) => r.day.startsWith(ym));
  const sum = (rs: DayRow[], k: "chars" | "seconds" | "replies") => rs.reduce((n, r) => n + Number(r[k]), 0);
  const azure = mine.filter((r) => r.engine !== "backup");
  const used = sum(azure, "chars"), left = Math.max(0, limit - used);
  const target = Math.round((limit * dom) / dim);
  // the average starts from the first day it spoke this month, so starting part-way through doesn't look like quiet days
  const first = azure.map((r) => r.day).sort()[0];
  const active = first ? dom - +first.slice(8, 10) + 1 : 0;
  const perDay = active ? used / active : 0;
  const forecast = Math.round(used + perDay * (dim - dom));
  const daysToLimit = perDay ? Math.ceil(left / perDay) : Infinity;
  const hits = used >= limit ? today : dom + daysToLimit <= dim ? `${ym}-${String(dom + daysToLimit).padStart(2, "0")}` : null;
  const engines = (["hd", "neural", "backup"] as Engine[]).map((e) => { const rs = mine.filter((r) => r.engine === e); return { engine: e, chars: sum(rs, "chars"), replies: sum(rs, "replies") }; });
  const of = (day: string, e: Engine) => sum(mine.filter((r) => r.day === day && r.engine === e), "chars");
  const days = Array.from({ length: dim }, (_, i) => { const day = `${ym}-${String(i + 1).padStart(2, "0")}`; return { day, hd: of(day, "hd"), neural: of(day, "neural") }; });
  const past = [...new Set(rows.map((r) => r.day.slice(0, 7)))].filter((m) => m !== ym).sort().reverse()
    .map((month) => ({ month, chars: sum(rows.filter((r) => r.day.startsWith(month) && r.engine !== "backup"), "chars") }));
  return {
    month: ym, today, limit, free: FREE_CHARS, used, left, pct: Math.round((used / limit) * 1000) / 10,
    hoursUsed: hoursOf(used), hoursLeft: hoursOf(left),
    target, diff: used - target, dailyTarget: Math.round(limit / dim), perDay: Math.round(perDay),
    /** Null until there's enough to go on. */
    forecast: active >= 3 ? forecast : null, hitsLimitOn: active >= 3 || used >= limit ? hits : null,
    replies: sum(azure, "replies"), engines, days, past,
  };
}
export type VoiceStats = ReturnType<typeof voiceStats>;

export async function voiceLimit(s: Store) {
  const st = await s.get("settings", "main").catch(() => null);
  return cleanLimit(st?.data?.voice_limit) ?? DEFAULT_LIMIT;
}
export async function setVoiceLimit(s: Store, n: unknown) {
  const v = cleanLimit(n);
  if (!v) return null;
  const st = await s.get("settings", "main");
  const data = { ...(st?.data ?? {}), voice_limit: v };
  if (st) await s.update("settings", "main", { data, updated_at: nowIso() }); else await s.insert("settings", { id: "main", data });
  return v;
}

async function daily(s: Store, fromDay: string): Promise<DayRow[]> {
  const iso = new Date(Date.parse(`${fromDay}T00:00:00Z`) - 2 * 36e5).toISOString(); // covers summer time; trimmed below
  if (s.rpc && s.kind === "supabase") return ((await s.rpc("voice_usage_daily", { from_ts: iso })) as DayRow[]).filter((r) => r.day >= fromDay);
  const m = new Map<string, DayRow>();
  for (const r of await s.list("voice_usage", { since: { col: "created_at", iso } })) {
    const day = ukDay(r.created_at), k = `${day}|${r.engine}`, x = m.get(k) ?? { day, engine: r.engine, chars: 0, seconds: 0, replies: 0 };
    x.chars += r.chars; x.seconds += r.seconds ?? 0; x.replies++; m.set(k, x);
  }
  return [...m.values()].filter((r) => r.day >= fromDay);
}

export async function getVoiceStats(s: Store, months = 6) {
  const today = todayUk(), d = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - (months - 1));
  const [rows, limit] = await Promise.all([daily(s, d.toISOString().slice(0, 10)), voiceLimit(s)]);
  return voiceStats(rows, limit, today);
}
export async function longestReplies(s: Store) {
  const from = `${todayUk().slice(0, 7)}-01`;
  const rows = await s.list("voice_usage", { since: { col: "created_at", iso: `${from}T00:00:00Z` }, order: { col: "chars", asc: false }, limit: 30 });
  return rows.filter((r) => r.engine !== "backup").slice(0, 5).map((r: Row) => ({ id: r.id, at: r.created_at, chars: r.chars, preview: r.preview ?? "", source: r.source }));
}

export type Spoken = { id?: string; at?: string; engine: Engine; voice?: string; chars: number; seconds?: number; source?: "pi" | "site"; preview?: string };
/** Record one thing Apollo said. Sends one inbox note a month, at 80% of the cutoff. */
export async function logVoice(s: Store, v: Spoken) {
  const at = v.at && Date.parse(v.at) <= Date.now() + 60_000 ? new Date(v.at).toISOString() : nowIso();
  await s.insert("voice_usage", {
    ...(v.id ? { id: v.id } : {}), created_at: at, engine: v.engine, voice: v.voice?.slice(0, 80) ?? null, chars: Math.max(0, Math.round(v.chars)),
    seconds: v.seconds ?? null, source: v.source ?? "pi", preview: v.preview?.replace(/\s+/g, " ").trim().slice(0, 120) || null,
  });
  if (v.engine === "backup") return;
  const st = await getVoiceStats(s, 1);
  if (st.pct < 80) return;
  const ext = `voice-80-${st.month}`;
  if ((await s.list("inbox_items", { eq: { external_id: ext }, limit: 1 })).length) return;
  await s.insert("inbox_items", { external_id: ext, source: "Apollo", title: `🔊 ${Math.round(st.pct)}% of this month's voice used`, body: `${st.left.toLocaleString("en-GB")} characters left, about ${st.hoursLeft.toFixed(1)} hours of talking. At the cutoff Apollo switches to its backup voice until next month.`, link: "/s/stats/voice", deliver_at: nowIso(), read_at: null, deleted_at: null });
}
