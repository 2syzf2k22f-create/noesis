// What's on a given date, worked out in code: the right week (A or B), one-off changes, events, sessions, to-dos, homework and tests.
import { anchorOf, inWeek, onDate, todayUk, weekOf } from "./schoolWeek";
import type { Row, Store } from "./store";

const ukDate = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Europe/London" });
const ukTime = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit" });

export async function dayView(store: Store, date = todayUk()) {
  const list = (t: string, limit: number) => store.list(t, { limit }).catch(() => [] as Row[]);
  const [tt, ev, plan, todos, hw, tests, st] = await Promise.all([list("timetable", 1000), list("events", 3000), list("plan_items", 5000), list("todos", 2000), list("homework", 2000), list("upcoming_tests", 500), store.get("settings", "main").catch(() => null)]);
  const noon = new Date(`${date}T12:00:00Z`), week = weekOf(noon, anchorOf(st?.data)), dow = ((noon.getUTCDay() + 6) % 7) + 1;
  const by = <T extends { start: string | null }>(a: T, b: T) => String(a.start ?? "99").localeCompare(String(b.start ?? "99"));
  const terms = (st?.data?.school_terms ?? []) as { start: string; end: string }[];
  const inTerm = terms.length ? terms.some((t) => String(t.start).slice(0, 10) <= date && date <= String(t.end).slice(0, 10)) : null;
  return {
    date, weekday: noon.toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" }), timetable_week: week,
    school_term: inTerm === null ? "unknown: no term dates saved, so lessons are listed even in the holidays. If this date is a bank holiday or in the usual school holidays, say the lessons probably won't happen" : inTerm ? "yes" : "no: outside term, so lessons won't happen",
    timetable: tt.filter((r) => Number(r.day) === dow && inWeek(r, week) && onDate(r, date)).map((r) => ({ id: r.id, start: r.start, end: r.end, what: r.subject, room_or_details: r.room ?? null })).sort(by),
    events: ev.filter((e) => !e.deleted_at && e.at && (ukDate(e.at) === date || (e.end_at && ukDate(e.at) <= date && ukDate(e.end_at) >= date))).map((e) => ({ id: e.id, start: ukTime(e.at), end: e.end_at ? ukTime(e.end_at) : null, title: e.title, kind: e.kind, location: e.location ?? null })).sort(by),
    revision: plan.filter((p) => String(p.date).slice(0, 10) === date && p.status !== "proposed").map((p) => ({ id: p.id, start: p.start_time ?? null, minutes: p.minutes, subject: p.subject, topic: p.topic, status: p.status })).sort(by),
    todos: todos.filter((t) => !t.deleted_at && !t.done && t.date && String(t.date).slice(0, 10) <= date && String(t.end_date ?? t.date).slice(0, 10) >= date).map((t) => ({ id: t.id, title: t.title })),
    homework_due: hw.filter((h) => !h.deleted_at && h.status !== "done" && h.due_at && ukDate(h.due_at) === date).map((h) => ({ id: h.id, title: h.title, subject: h.subject })),
    tests: tests.filter((t) => !t.deleted_at && String(t.date).slice(0, 10) === date).map((t) => ({ id: t.id, title: t.title, subject: t.subject, start: t.start_time ?? null, room: t.room ?? null })),
  };
}
