import { connection } from "next/server";
import { storeOr503, relayOnline } from "@/core/api";
import type { Row } from "@/core/store";
import { revisionHelpers, revisionWeek } from "@/core/revision";
import { shapeTodo, sortTodos } from "@/core/todos";

const { addDays, today } = revisionHelpers;
const ukDay = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Europe/London" });
const live = (r: Row) => !r.deleted_at;

/** Everything the Command dashboard shows, in one call. */
export async function GET() {
  await connection();
  const s = storeOr503();
  if (s instanceof Response) return s;
  const d = today();
  const dow = (new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7;
  const monday = addDays(d, -dow);
  const since = addDays(d, -29);
  const safe = <T,>(p: Promise<T>, f: T) => p.catch(() => f);

  const [week, study, plan, tests, homework, spec, sleep, form, relay] = await Promise.all([
    revisionWeek(s, monday),
    safe(s.list("study_sessions", { limit: 3000, order: { col: "created_at", asc: false } }), [] as Row[]),
    safe(s.list("plan_items", { limit: 3000 }), [] as Row[]),
    safe(s.list("upcoming_tests", { limit: 100 }), [] as Row[]),
    safe(s.list("homework", { limit: 400 }), [] as Row[]),
    safe(s.list("spec_points", { limit: 10000 }), [] as Row[]),
    safe(s.list("sleep_logs", { limit: 30, order: { col: "created_at", asc: false } }), [] as Row[]),
    import("@/core/dailyForm").then((m) => m.getForm(s)).catch(() => null),
    relayOnline(s).then((r) => r.online).catch(() => false),
  ]);
  const settings = await s.get("settings", "main").catch(() => null);
  // to-dos: open ones, most pressing first (the card shows overdue, today, periods running now, then the rest)
  const todos = sortTodos((await safe(s.list("todos", { limit: 2000 }), [] as Row[])).filter((t) => live(t) && !t.done).map((t) => shapeTodo(t, d)));
  const term = ((settings?.data?.school_terms ?? []) as { start: string; end: string; next_back: string | null }[]).find((t) => t.end >= d) ?? null;

  // study minutes per day for 30 days, against what was planned
  const days = Array.from({ length: 30 }, (_, i) => addDays(since, i));
  const done: Record<string, number> = {}, planned: Record<string, number> = {}, bySubj: Record<string, Record<string, number>> = {};
  for (const r of study) {
    const k = r.created_at ? ukDay(r.created_at) : "";
    if (k < since) continue;
    const m = Number(r.minutes ?? 0), sj = String(r.subject ?? "Other") || "Other";
    done[k] = (done[k] ?? 0) + m;
    (bySubj[k] ??= {})[sj] = (bySubj[k][sj] ?? 0) + m;
  }
  for (const p of plan) { const k = String(p.date ?? "").slice(0, 10); if (k >= since && k <= d && p.status !== "proposed") planned[k] = (planned[k] ?? 0) + Number(p.minutes ?? 0); }
  const study30 = days.map((k) => ({ date: k, minutes: done[k] ?? 0, planned: planned[k] ?? 0, subjects: bySubj[k] ?? {} }));
  const sum = (from: string, to: string) => study30.filter((x) => x.date >= from && x.date <= to).reduce((a, x) => a + x.minutes, 0);
  const thisWeek = sum(monday, d), lastWeek = sum(addDays(monday, -7), addDays(d, -7));

  const upcoming = tests.filter((t) => live(t) && t.status !== "done" && String(t.date).slice(0, 10) >= d)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)))
    .slice(0, 4)
    .map((t) => ({ id: t.id, title: t.title, subject: t.subject ?? null, date: String(t.date).slice(0, 10), days: Math.round((Date.parse(`${String(t.date).slice(0, 10)}T12:00:00Z`) - Date.parse(`${d}T12:00:00Z`)) / 864e5) }));

  const openHw = homework.filter((h) => live(h) && h.status !== "done")
    .map((h) => {
      const due = h.due_at ? ukDay(h.due_at) : null;
      const booked = plan.some((p) => p.status !== "missed" && String(p.date).slice(0, 10) >= d && (p.homework_id === h.id || (p.topic && h.title && String(p.topic).toLowerCase().includes(String(h.title).toLowerCase().slice(0, 18)))));
      return { id: h.id, title: h.title, subject: h.subject ?? null, due, est: h.est_minutes ?? h.minutes ?? null, booked };
    })
    .sort((a, b) => String(a.due ?? "9999").localeCompare(String(b.due ?? "9999")));

  // spec confidence for the subject with the nearest test (else the most-rated subject)
  const pts = spec.filter((p) => live(p) && (!p.optional || p.chosen));
  const rated = (subj: string) => pts.filter((p) => p.subject === subj && p.confidence != null).length;
  const subjects = [...new Set(pts.map((p) => String(p.subject)))];
  const subject = upcoming.find((t) => t.subject && subjects.includes(t.subject))?.subject ?? subjects.sort((a, b) => rated(b) - rated(a))[0] ?? null;
  const groups = new Map<string, Row[]>();
  for (const p of pts.filter((x) => x.subject === subject && x.code)) {
    const k = String(p.code).split(".").slice(0, 2).join(".");
    if (String(p.code).split(".").length < 2) continue;
    groups.set(k, [...(groups.get(k) ?? []), p]);
  }
  const mastery = [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
    .map(([code, ps]) => {
      const head = ps.find((p) => String(p.code) === code);
      const leaves = ps.filter((p) => String(p.code) !== code).sort((a, b) => String(a.code).localeCompare(String(b.code), undefined, { numeric: true }));
      const cells = (leaves.length ? leaves : ps).slice(0, 14).map((p) => (p.confidence == null ? null : Number(p.confidence)));
      const r = cells.filter((c): c is number => c != null);
      const reached = ps.some((p) => p.class_status);
      return { code, name: String(head?.title ?? head?.name ?? head?.statement ?? code).slice(0, 40), cells, avg: r.length ? Math.round((r.reduce((a, b) => a + b, 0) / r.length / 5) * 100) : null, reached };
    })
    .slice(0, 10);

  const hours = sleep.map((r) => Number(r.hours)).filter((h) => h > 0);
  const sleepAvg = hours.length ? hours.slice(0, 7).reduce((a, b) => a + b, 0) / Math.min(7, hours.length) : null;

  const sections = form?.sections ?? [];
  const answers = (form?.form?.answers ?? {}) as Record<string, unknown>;
  const skipped = (form?.form?.skipped ?? {}) as Record<string, unknown>;
  const formDone = sections.filter((k) => skipped[k] || (answers[k] != null && JSON.stringify(answers[k]) !== "{}" && JSON.stringify(answers[k]) !== "[]")).length;

  return Response.json({
    today: d, monday, now: new Date().toISOString(),
    week, study30, thisWeek, lastWeek,
    tests: upcoming, homework: openHw.slice(0, 8),
    todos: todos.slice(0, 30), todoCounts: { open: todos.length, overdue: todos.filter((t) => t.status === "overdue").length, today: todos.filter((t) => t.status === "today" || t.status === "active").length },
    mastery: { subject, rows: mastery },
    sleepAvg, sleep7: hours.slice(0, 7).reverse(),
    form: { total: sections.length, done: formDone, submitted: !!form?.form?.submitted_at, carried: form?.carried?.length ?? 0 },
    relay, term, arbor: settings?.data?.arbor ?? null,
    // Apollo's suggested sessions waiting for a yes/no
    proposals: plan.filter((p) => p.status === "proposed" && String(p.date ?? "").slice(0, 10) >= d)
      .sort((a, b) => `${a.date}${a.start_time}`.localeCompare(`${b.date}${b.start_time}`)).slice(0, 12)
      .map((p) => ({ id: p.id, date: String(p.date).slice(0, 10), start: p.start_time ? String(p.start_time).slice(0, 5) : null, minutes: Number(p.minutes ?? 0), subject: p.subject ?? null, topic: p.topic ?? null, method: p.method ?? null })),
  });
}
