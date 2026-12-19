// To-dos: general (no date), on a day, or over a period. Shared by the API, the dashboard, the timetables and the UI.
import type { Row } from "./store";

export type TodoKind = "general" | "day" | "range";
export type TodoStatus = "done" | "overdue" | "today" | "active" | "upcoming" | "general";
export type Todo = {
  id: string; title: string; notes: string | null; kind: TodoKind; date: string | null; end_date: string | null;
  subject: string | null; priority: number; minutes: number | null; done: boolean; done_at: string | null; created_at: string;
  status: TodoStatus; days_left: number | null;
};

const day = (v: unknown) => (v ? String(v).slice(0, 10) : null);
const diff = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 864e5);
export const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
export const ukToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });

/** Where a to-do stands today. A period that covers today is "active"; a day to-do for today is "today". */
export function todoStatus(t: { kind?: string | null; date?: unknown; end_date?: unknown; done?: unknown }, today: string): TodoStatus {
  if (t.done) return "done";
  const a = day(t.date), b = day(t.end_date) ?? a;
  if (!a) return "general";
  if (b! < today) return "overdue";
  if (a > today) return "upcoming";
  return t.kind === "range" && a !== b ? "active" : "today";
}

/** Does the to-do sit on this day (its day, or inside its period)? */
export function onDay(t: { date?: unknown; end_date?: unknown }, d: string) {
  const a = day(t.date), b = day(t.end_date) ?? a;
  return !!a && a <= d && d <= b!;
}

export function shapeTodo(r: Row, today: string): Todo {
  const date = day(r.date), end = day(r.end_date);
  const kind: TodoKind = date ? (end && end !== date ? "range" : "day") : "general";
  const status = todoStatus({ kind, date, end_date: end, done: r.done }, today);
  return {
    id: r.id, title: String(r.title ?? ""), notes: r.notes ?? null, kind, date, end_date: kind === "range" ? end : null,
    subject: r.subject ?? null, priority: Number(r.priority ?? 0), minutes: r.minutes != null ? Number(r.minutes) : null,
    done: !!r.done, done_at: r.done_at ?? null, created_at: r.created_at,
    status, days_left: date ? diff(today, (kind === "range" ? end : date)!) : null,
  };
}

const RANK: Record<TodoStatus, number> = { overdue: 0, today: 1, active: 2, upcoming: 3, general: 4, done: 5 };
/** Most pressing first: overdue, today, periods running now (soonest end), upcoming, general (starred, newest). */
export function sortTodos(list: Todo[]) {
  return [...list].sort((a, b) => RANK[a.status] - RANK[b.status] || b.priority - a.priority
    || (a.days_left ?? 1e6) - (b.days_left ?? 1e6) || String(b.created_at).localeCompare(String(a.created_at)));
}

const WD = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const WDS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const wdIndex = (w: string) => { const i = WD.indexOf(w); return i >= 0 ? i : WDS.indexOf(w.slice(0, 3)); };
const dow = (d: string) => (new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7;
/** The next date that falls on weekday i (today counts unless `after`). */
const nextWd = (today: string, i: number, after = false) => { let n = (i - dow(today) + 7) % 7; if (after && n === 0) n = 7; return addDays(today, n); };
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
function dateWord(w: string, today: string): string | null {
  w = w.trim().toLowerCase();
  if (w === "today" || w === "tonight") return today;
  if (w === "tomorrow" || w === "tmr" || w === "tmrw") return addDays(today, 1);
  if (wdIndex(w) >= 0 && /^[a-z]+$/.test(w)) return nextWd(today, wdIndex(w));
  const a = /^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3})[a-z]*$/.exec(w), b = /^([a-z]{3})[a-z]*\s+(\d{1,2})(?:st|nd|rd|th)?$/.exec(w);
  const dd = a ? Number(a[1]) : b ? Number(b[2]) : 0, mon = MONTHS.indexOf(a ? a[2] : b ? b[1] : "");
  if (mon >= 0 && dd >= 1 && dd <= 31) {
    let iso = `${today.slice(0, 4)}-${String(mon + 1).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
    if (iso < today) iso = `${Number(today.slice(0, 4)) + 1}${iso.slice(4)}`;
    return iso;
  }
  const n = /^(\d{1,2})\/(\d{1,2})$/.exec(w);
  if (n) { let iso = `${today.slice(0, 4)}-${n[2].padStart(2, "0")}-${n[1].padStart(2, "0")}`; if (iso < today) iso = `${Number(today.slice(0, 4)) + 1}${iso.slice(4)}`; return iso; }
  return null;
}

/**
 * Quick add: "revise vectors tomorrow", "finish essay by friday", "read ch.3 this week", "tidy room on sat",
 * "plan trip 22 dec – 27 dec". Returns the title without the date words, and the dates it found.
 */
export function parseQuick(text: string, today: string): { title: string; date: string | null; end_date: string | null } {
  let t = ` ${text.trim()} `;
  const take = (re: RegExp) => { const m = re.exec(t); if (m) t = t.replace(m[0], " "); return m; };
  const DW = "(today|tonight|tomorrow|tmrw?|mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:rs|rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?|\\d{1,2}(?:st|nd|rd|th)?\\s+[a-z]{3,9}|[a-z]{3,9}\\s+\\d{1,2}(?:st|nd|rd|th)?|\\d{1,2}/\\d{1,2})";
  let m = take(new RegExp(`\\s(?:from\\s+)?${DW}\\s*(?:-|–|to|until|till)\\s*${DW}(?=\\s)`, "i"));
  if (m) { const a = dateWord(m[1], today), b = dateWord(m[2], today); if (a && b) return { title: t.replace(/\s+/g, " ").trim(), date: a <= b ? a : b, end_date: a <= b ? b : a }; }
  m = take(/\s(this|next)\s+week(?=\s)/i);
  if (m) { const mon = m[1].toLowerCase() === "next" ? nextWd(today, 0, true) : today; return { title: t.replace(/\s+/g, " ").trim(), date: mon, end_date: nextWd(m[1].toLowerCase() === "next" ? mon : today, 6) }; }
  m = take(/\s(this|next)?\s*weekend(?=\s)/i);
  if (m) { const sat = m[1]?.toLowerCase() === "next" ? addDays(nextWd(today, 5, true), 7) : nextWd(today, 5); return { title: t.replace(/\s+/g, " ").trim(), date: dow(today) === 6 && m[1]?.toLowerCase() !== "next" ? today : sat, end_date: addDays(sat, 1) }; }
  m = take(new RegExp(`\\s(?:by|before|due)\\s+${DW}(?=\\s)`, "i"));
  if (m) { const b = dateWord(m[1], today); if (b) return { title: t.replace(/\s+/g, " ").trim(), date: today <= b ? today : b, end_date: b > today ? b : null }; }
  m = take(new RegExp(`\\s(?:on\\s+)?${DW}(?=\\s)\\s*$`, "i")) ?? take(new RegExp(`\\son\\s+${DW}(?=\\s)`, "i"));
  if (m) { const a = dateWord(m[1], today); if (a) return { title: t.replace(/\s+/g, " ").trim(), date: a, end_date: null }; }
  return { title: text.trim(), date: null, end_date: null };
}

/** "Today", "Tomorrow", "Tue 22 Dec", "Mon 21 – Fri 25 Dec", "No date". */
export function whenLabel(t: Pick<Todo, "kind" | "date" | "end_date">, today: string) {
  const f = (d: string) => (!today ? new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })
    : d === today ? "Today" : d === addDays(today, 1) ? "Tomorrow" : d === addDays(today, -1) ? "Yesterday"
    : new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }));
  if (!t.date) return "No date";
  if (t.kind !== "range" || !t.end_date) return f(t.date);
  return `${f(t.date)} – ${f(t.end_date)}`;
}
