// Auto-allocated Schoolwork: the Schoolwork blocks in the timetable are filled from what actually needs doing.
//  1. Every open homework gets the time it needs (your estimate, else Apollo's) before it's due.
//  2. Every upcoming test gets its prep time before it starts.
//     Both are placed earliest-deadline-first, so if it can all fit, it does; anything that can't is reported.
//  3. Whatever Schoolwork time is left goes to revision for the nearest tests, then to weak spec topics.
// Sessions are plan_items with source "schoolwork" (locked=false). Ones you pin yourself (locked) are left alone.
import { createHash } from "node:crypto";
import { nowIso, type Row, type Store } from "./store";
import { candidates, revisionHelpers, revisionSettings, schoolworkSegments } from "./revision";

const { addDays, today, mins, hm } = revisionHelpers;
const nowMin = () => mins(new Date().toLocaleTimeString("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit" }));
const london = (iso: string) => {
  const d = new Date(iso);
  return { date: d.toLocaleDateString("en-CA", { timeZone: "Europe/London" }), min: mins(d.toLocaleTimeString("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit" })) };
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Rec = Record<string, any>; // a row that may not have been saved yet
const live = (r: Rec) => !r.deleted_at;

/* ---------- estimates ---------- */

/** Apollo's guess at how long a homework takes, from its title, subject and instructions. */
export function estimateHomework(h: Rec): number {
  const t = `${h.title ?? ""} ${h.instructions ?? ""}`.toLowerCase();
  if (/revise|prepare for|revision|assessment|test/.test(String(h.title ?? "").toLowerCase())) return 90;
  if (/essay|write.?up|report|extended/.test(t)) return 75;
  if (/practical|required practical|investigation|lab/.test(t)) return 50;
  if (/exam questions|past paper|paper\b/.test(t)) return 60;
  if (/chapter|ch \d|exercise|questions|worksheet|problems/.test(t)) return 45;
  if (/notes|read|review|consolidat|finish|complete/.test(t)) return 30;
  if (/club|form|choose|choosing|survey/.test(t)) return 10;
  return 40;
}
/** How much revision a test needs, if you haven't said. */
export function estimateTestPrep(t: Rec): number {
  const s = `${t.title ?? ""} ${t.notes ?? ""}`.toLowerCase();
  if (/mock|exam|paper 1|paper 2|end of year/.test(s)) return 300;
  if (/progress|unit|topic|assessment|test/.test(s)) return t.total_marks && Number(t.total_marks) <= 30 ? 120 : 150;
  return 120;
}
export const homeworkMinutes = (h: Rec) => Number(h.my_minutes ?? h.est_minutes ?? estimateHomework(h));
export const testMinutes = (t: Rec) => Number(t.prep_minutes ?? estimateTestPrep(t));

/* ---------- homework without duplicates ---------- */

const norm = (s: unknown) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const dueDay = (iso: unknown) => (iso ? london(String(iso)).date : "");
const uid = (s: string) => { const h = createHash("sha1").update(s).digest("hex"); return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`; };

/** The homework already saved that this one is a copy of: same title and same due day (or no due date on either). */
export async function findHomework(store: Store, data: Rec) {
  const all = (await store.list("homework", { limit: 1000 })).filter(live);
  return all.find((h) => norm(h.title) === norm(data.title) && dueDay(h.due_at) === dueDay(data.due_at))
    ?? (data.external_id ? all.find((h) => h.external_id === data.external_id) : undefined);
}

/** Add homework safely: a copy of one already saved updates it instead of adding it twice (two scheduled checks of
 *  Teams running at once used to each add the same new assignment). New homework gets Apollo's time estimate, and a
 *  question in the inbox asking how long you think it'll take. */
export async function addHomework(store: Store, data: Rec): Promise<{ row: Row; duplicate: boolean; ask?: string }> {
  const { id: _i, ...clean } = data; void _i;
  const dup = await findHomework(store, clean);
  if (dup) {
    const patch: Rec = { updated_at: nowIso() };
    for (const [k, v] of Object.entries(clean)) if (v != null && v !== "" && (dup[k] == null || dup[k] === "" || ["status", "instructions", "link", "grade", "points"].includes(k))) patch[k] = v;
    if (dup.status === "done" && clean.status !== "done") delete patch.status; // never un-finish homework
    return { row: (await store.update("homework", dup.id, patch)) ?? dup, duplicate: true };
  }
  const est = clean.est_minutes ?? estimateHomework(clean);
  const row = { status: "to do", ...clean, est_minutes: est, id: uid(`homework:${norm(clean.title)}|${dueDay(clean.due_at)}`) };
  let saved: Row;
  try { saved = await store.insert("homework", row); }
  catch { // the same homework was added a moment ago by something else running at the same time
    const again = await findHomework(store, clean) ?? await store.get("homework", row.id);
    if (again && !again.deleted_at) return { row: again, duplicate: true };
    saved = await store.insert("homework", { ...row, id: undefined });
  }
  const ask = `How long do you think "${saved.title}" will take? Apollo guesses ${est} min.`;
  if (saved.status !== "done" && !saved.my_minutes) await store.insert("inbox_items", { source: "Apollo", title: `⏱ ${ask}`, body: "Put your estimate in tonight's daily form (or tell Apollo).", link: "/s/school/homework", due_at: saved.due_at ?? null }).catch(() => null);
  return { row: saved, duplicate: false, ask: saved.my_minutes ? undefined : ask };
}

/* ---------- the allocator ---------- */

type Piece = { date: string; start: number; end: number };
type Task = { kind: "homework" | "test"; id: string; title: string; subject: string | null; need: number; deadline: { date: string; min: number }; test?: Rec; hw?: Rec };

const before = (p: Piece, d: { date: string; min: number }) => p.date < d.date || (p.date === d.date && p.end <= d.min);

async function inputs(store: Store) {
  const [hw, tests, plan, st, tt] = await Promise.all([
    store.list("homework", { limit: 1000 }), store.list("upcoming_tests", { limit: 200 }).catch(() => [] as Row[]),
    store.list("plan_items", { limit: 4000 }), store.get("settings", "main").catch(() => null), store.list("timetable", { limit: 500 }).catch(() => [] as Row[]),
  ]);
  const now = Date.now();
  const openHw = hw.filter((h) => live(h) && h.status !== "done" && h.due_at && Date.parse(h.due_at) > now);
  const openTests = tests.filter((t) => live(t) && t.status === "upcoming" && t.date && Date.parse(`${String(t.date).slice(0, 10)}T${t.start_time ?? "09:00"}:00`) > now);
  return { openHw, openTests, plan, st, tt };
}
/** Homework that IS revision for a test ("Revise for…", "Prepare for…", or linked by test_id) counts towards that
 *  test's prep instead of being extra time on top. Returns test id -> homework minutes. */
function prepLinks(hw: Rec[], tests: Rec[]) {
  const words = (x: unknown) => new Set(norm(x).split(" ").filter((w) => w.length > 3 && !["test", "revise", "prepare", "homework", "essay"].includes(w)));
  const out = new Map<string, number>();
  for (const h of hw) {
    let t = h.test_id ? tests.find((x) => x.id === h.test_id) : undefined;
    if (!t && /revise|revision|prepare|prep\b/i.test(String(h.title))) {
      const hwW = words(h.title);
      t = tests.filter((x) => (!h.subject || x.subject === h.subject) && String(x.date).slice(0, 10) >= addDays(dueDay(h.due_at), -1)) // a test on or after it's due
        .map((x) => ({ x, score: [...words(`${x.title} ${x.subject}`)].filter((w) => hwW.has(w)).length }))
        .filter((c) => c.score > 0).sort((a, b) => b.score - a.score)[0]?.x;
    }
    if (t) out.set(t.id, (out.get(t.id) ?? 0) + homeworkMinutes(h));
  }
  return out;
}
const doneFor = (plan: Row[], key: string, testId?: string) => plan
  .filter((p) => ["done", "partial"].includes(p.status) && (p.notes === key || (testId && p.test_id === testId)))
  .reduce((a, p) => a + Number(p.done_minutes ?? p.minutes ?? 0), 0);

/** Homework whose sessions are finished (some done, nothing still planned, and either all of them done or most of
 *  the time it needs) is marked done, so it leaves To do instead of sitting there with "done" on every session. */
export async function closeFinishedHomework(store: Store) {
  const [hw, plan] = await Promise.all([
    store.list("homework", { limit: 400 }).catch(() => [] as Row[]),
    store.list("plan_items", { limit: 3000 }).catch(() => [] as Row[]),
  ]);
  let n = 0;
  for (const h of hw.filter((x) => !x.deleted_at && x.status !== "done")) {
    const key = `homework:${h.id}`;
    const mine = plan.filter((p) => p.notes === key && p.status !== "proposed");
    if (!mine.length || mine.some((p) => p.status === "planned")) continue;
    const done = mine.filter((p) => p.status === "done");
    if (!done.length) continue;
    if (done.length === mine.length || doneFor(plan, key) >= homeworkMinutes(h) * 0.8) {
      await store.update("homework", h.id, { status: "done", updated_at: nowIso() }).catch(() => null);
      n++;
    }
  }
  return n;
}

/** Fill the coming weeks' Schoolwork blocks from what needs doing. Returns what got placed and anything that won't fit. */
export async function allocateSchoolwork(store: Store, o: { days?: number } = {}) {
  const t0 = today(), nm = nowMin();
  const { openHw, openTests, plan, st } = await inputs(store);
  const lastDeadline = [...openHw.map((h) => dueDay(h.due_at)), ...openTests.map((t) => String(t.date).slice(0, 10))].sort().pop() ?? t0;
  const horizon = Math.min(42, Math.max(o.days ?? 14, Math.round((Date.parse(lastDeadline) - Date.parse(t0)) / 864e5) + 1));
  const isFuture = (p: Row) => String(p.date).slice(0, 10) > t0 || (String(p.date).slice(0, 10) === t0 && !!p.start_time && mins(p.start_time) >= nm);

  // 1. clear the auto sessions still to come (they're re-made below)
  for (const p of plan) if (p.source === "schoolwork" && !p.locked && p.status === "planned" && isFuture(p)) await store.remove("plan_items", p.id);
  const kept = plan.filter((p) => !(p.source === "schoolwork" && !p.locked && p.status === "planned" && isFuture(p)));

  // 2. free Schoolwork time: the work parts of each block, minus anything already planned there or any event
  const pieces: Piece[] = [];
  const evs = (await store.list("events", { limit: 1000 }).catch(() => [] as Row[])).filter((e) => live(e) && e.kind !== "lesson");
  for (let i = 0; i < horizon; i++) {
    const d = addDays(t0, i);
    const taken: [number, number][] = [
      ...kept.filter((p) => String(p.date).slice(0, 10) === d && p.start_time && !["missed", "skipped"].includes(p.status)).map((p) => [mins(p.start_time), p.end_time ? mins(p.end_time) : mins(p.start_time) + Number(p.minutes ?? 45)] as [number, number]),
      ...evs.filter((e) => london(e.at).date === d).map((e) => [london(e.at).min, e.end_at ? london(e.end_at).min : london(e.at).min + 60] as [number, number]),
    ];
    for (const g of await schoolworkSegments(store, d, { homework: true })) {
      let parts: [number, number][] = [[d === t0 ? Math.max(g.start, nm + 5) : g.start, g.end]];
      for (const [a, b] of taken) parts = parts.flatMap(([x, y]) => (a < y && b > x ? [[x, a], [b, y]] as [number, number][] : [[x, y]] as [number, number][]));
      for (const [x, y] of parts) if (y - x >= 15) pieces.push({ date: d, start: x, end: y });
    }
  }
  pieces.sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);
  const totalFree = pieces.reduce((a, p) => a + p.end - p.start, 0);

  // 3. what needs time, and by when
  const tasks: Task[] = [];
  for (const h of openHw) {
    const key = `homework:${h.id}`;
    const pinned = kept.filter((p) => p.notes === key && p.status === "planned").reduce((a, p) => a + Number(p.minutes ?? 0), 0);
    const need = homeworkMinutes(h) - doneFor(plan, key) - pinned;
    if (need >= 10) tasks.push({ kind: "homework", id: h.id, title: String(h.title), subject: h.subject ?? null, need, deadline: london(h.due_at), hw: h });
  }
  const links = prepLinks(openHw, openTests);
  for (const t of openTests) {
    const key = `test:${t.id}`;
    const pinned = kept.filter((p) => (p.notes === key || p.test_id === t.id) && p.status === "planned").reduce((a, p) => a + Number(p.minutes ?? 0), 0);
    const need = testMinutes(t) - doneFor(plan, key, t.id) - pinned - (links.get(t.id) ?? 0);
    if (need >= 10) tasks.push({ kind: "test", id: t.id, title: String(t.title), subject: t.subject ?? null, need, deadline: { date: String(t.date).slice(0, 10), min: mins(t.start_time ?? "09:00") }, test: t });
  }
  tasks.sort((a, b) => a.deadline.date.localeCompare(b.deadline.date) || a.deadline.min - b.deadline.min || (a.kind === "homework" ? -1 : 1));

  // topics to revise per test / subject, weakest and most test-relevant first
  const s = await revisionSettings(store);
  const cands = await candidates(store, s).catch(() => []);
  const testTopics = await store.list("upcoming_test_topics", { limit: 2000 }).catch(() => [] as Row[]);
  const topicsFor = (subject: string | null, testId?: string) => {
    const codes = testId ? testTopics.filter((x) => x.test_id === testId).flatMap((x) => x.spec_codes ?? []) : [];
    const c = cands.filter((x) => (!subject || x.subject === subject) && (!codes.length || codes.some((k: string) => String(x.code).startsWith(k) || k.startsWith(String(x.code)))));
    return c.length ? c : cands.filter((x) => !subject || x.subject === subject);
  };
  const turn = new Map<string, number>();
  const nextTopic = (k: string, list: ReturnType<typeof topicsFor>) => { const i = turn.get(k) ?? 0; turn.set(k, i + 1); return list.length ? list[i % list.length] : undefined; };
  const METHODS = ["lesson", "questions", "exam", "blurt"];

  const rows: Rec[] = [];
  const perDay = new Map<string, number>(); // test minutes per test per day, so revision spreads out
  const place = (t: Task, cap: boolean) => {
    for (const p of pieces) {
      if (t.need < 10) break;
      if (!before({ ...p, end: p.start + Math.min(20, p.end - p.start) }, t.deadline)) break;
      const room = Math.min(p.end, p.date === t.deadline.date ? t.deadline.min : p.end) - p.start;
      if (room < 15) continue;
      const dk = `${t.id}|${p.date}`;
      const left = cap && t.kind === "test" ? 90 - (perDay.get(dk) ?? 0) : 999;
      let take = Math.min(t.need, 60, room, left);
      if (take < 15) continue;
      if (room - take < 15 && room <= 75 && t.need >= room) take = room; // don't leave a useless sliver
      if (t.need - take < 10 && t.need - take > 0 && room >= t.need) take = t.need;
      const a = p.start, b = p.start + take;
      p.start = b;
      if (t.kind === "test") perDay.set(dk, (perDay.get(dk) ?? 0) + take);
      t.need -= take;
      if (t.kind === "homework") rows.push({ date: p.date, start_time: hm(a), end_time: hm(b), minutes: take, subject: t.subject, topic: `Homework: ${t.title}`, method: "homework", kind: "homework", notes: `homework:${t.id}`, reason: `Schoolwork → homework due ${new Date(String(t.hw!.due_at)).toLocaleDateString("en-GB", { timeZone: "Europe/London", weekday: "short", day: "numeric", month: "short" })}` });
      else {
        const c = nextTopic(t.id, topicsFor(t.subject, t.id));
        const m = METHODS[(turn.get(t.id) ?? 1) % METHODS.length];
        rows.push({ date: p.date, start_time: hm(a), end_time: hm(b), minutes: take, subject: t.subject, topic: c?.topic ?? t.title, spec_code: c?.code ?? null, test_id: t.id, method: c && (c.confidence ?? 3) <= 2.2 && m === "exam" ? "lesson" : m, kind: "practice", notes: `test:${t.id}`, reason: `Schoolwork → ${t.title} (${t.deadline.date})${c?.why?.length ? ` · ${c.why.join(" · ")}` : ""}` });
      }
    }
  };
  for (const t of tasks) place(t, true);
  for (const t of tasks) if (t.need >= 10) place(t, false); // spreading didn't fit it all: use whatever's left before the deadline
  const short = tasks.filter((t) => t.need >= 10).map((t) => ({ kind: t.kind, id: t.id, title: t.title, missing_min: Math.round(t.need), due: t.deadline.date }));

  // 4. spare time: nearest tests first, then weak topics
  const soon = openTests.filter((t) => Date.parse(String(t.date).slice(0, 10)) - Date.parse(t0) <= 21 * 864e5).sort((a, b) => String(a.date).localeCompare(String(b.date)));
  let spareMin = 0;
  for (const p of pieces) {
    while (p.end - p.start >= 20) {
      const len = p.end - p.start <= 70 ? p.end - p.start : 45; // one session, or 45-min chunks of a long block
      const a = p.start, b = p.start + len; p.start = b; spareMin += len;
      const t = soon.find((x) => String(x.date).slice(0, 10) > p.date || (String(x.date).slice(0, 10) === p.date && mins(x.start_time ?? "09:00") >= b));
      if (t) {
        const c = nextTopic(t.id, topicsFor(t.subject, t.id));
        rows.push({ date: p.date, start_time: hm(a), end_time: hm(b), minutes: len, subject: t.subject, topic: c?.topic ?? t.title, spec_code: c?.code ?? null, test_id: t.id, method: (turn.get(t.id) ?? 0) % 2 ? "questions" : "blurt", kind: "practice", notes: "spare", reason: `Spare schoolwork → extra revision for ${t.title} (${String(t.date).slice(0, 10)})${c?.why?.length ? ` · ${c.why.join(" · ")}` : ""}` });
      } else {
        const c = nextTopic("weak", cands);
        rows.push({ date: p.date, start_time: hm(a), end_time: hm(b), minutes: len, subject: c?.subject ?? null, topic: c?.topic ?? "Due reviews (all subjects)", spec_code: c?.code ?? null, method: c ? ((c.confidence ?? 3) <= 2.2 ? "lesson" : "questions") : "reviews", kind: "practice", notes: "spare", reason: `Spare schoolwork → weak topic review${c?.why?.length ? ` · ${c.why.join(" · ")}` : ""}` });
      }
    }
  }

  for (const r of rows) await store.insert("plan_items", { ...r, source: "schoolwork", locked: false, status: "planned", done: false });
  const summary = { at: nowIso(), days: horizon, free_min: totalFree, sessions: rows.length, homework_min: rows.filter((r) => r.method === "homework").reduce((a, r) => a + Number(r.minutes), 0), test_min: rows.filter((r) => String(r.notes).startsWith("test:")).reduce((a, r) => a + Number(r.minutes), 0), spare_min: spareMin, short };
  const cur = (await store.get("settings", "main").catch(() => null))?.data ?? st?.data ?? {};
  await store.update("settings", "main", { data: { ...cur, schoolwork_last: summary, schoolwork_sig: await signature(store) } });
  if (short.length) await store.insert("inbox_items", { source: "Apollo", title: `⚠️ Not enough Schoolwork time for ${short.map((x) => x.title).join(", ")}`, body: short.map((x) => `${x.title}: ${x.missing_min} min short before ${x.due}`).join("\n"), link: "/s/school/timetable", due_at: null }).catch(() => null);
  return summary;
}

/** What the plan depends on. When it changes (new homework, an estimate, a test, a timetable change, a new day, work
 *  done or missed) the Schoolwork is re-planned. */
async function signature(store: Store) {
  const { openHw, openTests, plan, tt } = await inputs(store);
  const parts = [today(),
    openHw.map((h) => `${h.id}:${h.status}:${h.due_at}:${h.my_minutes ?? h.est_minutes ?? ""}`).sort().join(","),
    openTests.map((t) => `${t.id}:${t.date}:${t.start_time}:${t.prep_minutes ?? ""}`).sort().join(","),
    tt.filter((l) => /school ?work|homework|study/i.test(`${l.subject} ${l.room}`)).map((l) => `${l.id}:${l.day}:${l.start}:${l.end}:${l.room}:${l.week}:${l.only_date ?? ""}:${(l.skip_dates ?? []).join("|")}`).sort().join(","),
    plan.filter((p) => p.source !== "schoolwork" || p.locked || p.status !== "planned").map((p) => `${p.id}:${p.status}:${p.date}:${p.start_time}`).sort().join(","),
  ];
  return createHash("sha1").update(parts.join("|")).digest("hex").slice(0, 16);
}

/** Re-plan only when something it depends on has changed (cheap to call often). */
export async function ensureSchoolwork(store: Store, force = false) {
  const st = (await store.get("settings", "main").catch(() => null))?.data ?? {};
  if (st.auto_schoolwork !== true) return null; // off unless Reg turns it back on (he asked for no auto-allocation)
  if (!force && st.schoolwork_sig && st.schoolwork_sig === (await signature(store))) return null;
  return allocateSchoolwork(store);
}

/** Homework + tests with what they need, what's done, what's planned and when next. */
export async function schoolworkSummary(store: Store) {
  const { openHw, openTests, plan, st } = await inputs(store);
  const future = plan.filter((p) => p.status === "planned" && String(p.date).slice(0, 10) >= today());
  const next = (pred: (p: Row) => boolean) => future.filter(pred).sort((a, b) => `${a.date}${a.start_time}`.localeCompare(`${b.date}${b.start_time}`))[0];
  const hw = openHw.sort((a, b) => String(a.due_at).localeCompare(String(b.due_at))).map((h) => {
    const key = `homework:${h.id}`; const n = next((p) => p.notes === key);
    return { id: h.id, title: h.title, subject: h.subject, due_at: h.due_at, est_minutes: h.est_minutes ?? estimateHomework(h), my_minutes: h.my_minutes ?? null, need: homeworkMinutes(h), done: doneFor(plan, key), planned: future.filter((p) => p.notes === key).reduce((a, p) => a + Number(p.minutes ?? 0), 0), next: n ? `${n.date} ${n.start_time}` : null };
  });
  const links = prepLinks(openHw, openTests);
  const tests = openTests.sort((a, b) => String(a.date).localeCompare(String(b.date))).map((t) => {
    const n = next((p) => p.test_id === t.id);
    return { id: t.id, title: t.title, subject: t.subject, date: t.date, start_time: t.start_time, prep_minutes: t.prep_minutes ?? null, est: estimateTestPrep(t), via_homework: links.get(t.id) ?? 0, need: Math.max(0, testMinutes(t) - (links.get(t.id) ?? 0)), done: doneFor(plan, `test:${t.id}`, t.id), planned: future.filter((p) => p.test_id === t.id).reduce((a, p) => a + Number(p.minutes ?? 0), 0), next: n ? `${n.date} ${n.start_time}` : null };
  });
  return { homework: hw, tests, last: st?.data?.schoolwork_last ?? null, auto: st?.data?.auto_schoolwork === true };
}
