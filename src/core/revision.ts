// The revision timetable: plans sessions into your free time and keeps the plan honest.
//  - Availability per weekday (your study windows), minus lessons, events, workouts and existing sessions.
//  - What to revise comes from the rest of School: spec confidence, upcoming tests (sooner = more), spaced
//    repetition due counts, unresolved mistakes, question scores, how long since you last touched it, homework.
//  - Methods follow confidence: learn it (lesson) -> practise questions -> exam/past-paper style; plus daily reviews.
//  - Adaptive: sessions you didn't do are marked missed and moved to the next free slot; sessions you've
//    effectively done already (study logged, lessons, questions on that topic) are ticked off automatically;
//    topics you've got ahead on are thinned out. Everything records WHY it's there.
import { nowIso, type Row, type Store } from "./store";
import { dowOf, ukTime } from "./tests";

export type Window = { start: string; end: string };
export type RevisionSettings = {
  availability: Record<string, Window[]>; // "1".."7" (Mon..Sun)
  session_min: number; break_min: number; max_per_day_min: number; rest_days: number[];
  strategy: "balanced" | "weakest" | "tests" | "interleaved"; subject_weights: Record<string, number>;
  methods: string[]; include_sr: boolean; include_homework: boolean; days_ahead: number; earliest: string; latest: string;
};
export const DEFAULT_REVISION: RevisionSettings = {
  availability: { "1": [{ start: "16:45", end: "18:15" }, { start: "19:15", end: "20:45" }], "2": [{ start: "17:30", end: "18:30" }, { start: "19:30", end: "20:45" }], "3": [{ start: "17:45", end: "19:15" }, { start: "19:45", end: "20:45" }], "4": [{ start: "17:30", end: "18:30" }, { start: "19:30", end: "20:45" }], "5": [{ start: "16:45", end: "18:00" }], "6": [{ start: "10:00", end: "12:30" }, { start: "15:00", end: "17:30" }], "7": [{ start: "10:30", end: "12:30" }, { start: "13:00", end: "15:00" }] },
  session_min: 45, break_min: 10, max_per_day_min: 180, rest_days: [], strategy: "balanced",
  subject_weights: { Maths: 1, "Further Maths": 1, Physics: 1, Economics: 1 },
  methods: ["lesson", "questions", "games", "exam", "flashcards", "blurt", "past paper"], include_sr: false, include_homework: true, days_ahead: 14, earliest: "07:00", latest: "21:30",
};
export async function revisionSettings(store: Store): Promise<RevisionSettings> {
  const d = (await store.get("settings", "main").catch(() => null))?.data ?? {};
  return { ...DEFAULT_REVISION, ...(d.revision ?? {}), subject_weights: { ...DEFAULT_REVISION.subject_weights, ...(d.revision?.subject_weights ?? {}) } };
}

const mins = (hm: string) => { const [h, m] = hm.split(":").map(Number); return h * 60 + (m || 0); };
const hm = (n: number) => `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const nowMin = () => mins(new Date().toLocaleTimeString("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit" }));

/** Busy intervals per date: lessons (Week A/B aware), events, workouts/recurring rules, existing sessions. */
async function busyMap(store: Store, from: string, to: string, exclude = new Set<string>()) {
  const [tt, ev, rr, plan, st] = await Promise.all([
    store.list("timetable", { limit: 500 }).catch(() => [] as Row[]), store.list("events", { limit: 1000 }).catch(() => [] as Row[]),
    store.list("recurring_reminders", { limit: 100 }).catch(() => [] as Row[]), store.list("plan_items", { limit: 3000 }).catch(() => [] as Row[]),
    store.get("settings", "main").catch(() => null),
  ]);
  const { anchorOf, weekOf, onDate } = await import("./schoolWeek");
  const anchor = anchorOf(st?.data);
  const busy = new Map<string, [number, number, string, Record<string, unknown>?][]>();
  const add = (d: string, a: number, b: number, why: string, meta?: Record<string, unknown>) => busy.set(d, [...(busy.get(d) ?? []), [a, b, why, meta]]);
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const wk = weekOf(new Date(`${d}T12:00:00Z`), anchor);
    for (const l of tt) if (Number(l.day) === dowOf(d) && (!l.week || l.week === wk) && onDate(l, d)) add(d, mins(l.start), mins(l.end), String(l.subject ?? "lesson"), { kind: "lesson", table: "timetable", id: l.id, subject: l.subject, room: l.room, day: l.day, week: l.week ?? null, only_date: l.only_date ?? null, skip_dates: l.skip_dates ?? [], free: /^free$/i.test(String(l.subject ?? "")) });
    for (const r of rr) if (r.active !== false && Number(r.weekday) === dowOf(d) && r.kind !== "study") add(d, mins(r.start), r.end_time ? mins(r.end_time) : mins(r.start) + 60, r.label, { kind: "reminder" });
  }
  for (const e of ev) {
    const d = new Date(e.at).toLocaleDateString("en-CA", { timeZone: "Europe/London" });
    if (d < from || d > to) continue;
    const a = mins(new Date(e.at).toLocaleTimeString("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit" }));
    const b = e.end_at ? mins(new Date(e.end_at).toLocaleTimeString("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit" })) : a + 60;
    add(d, a, Math.max(b, a + 30), e.title, { kind: e.kind ?? "event", table: "events", id: e.id, subject: e.subject, location: e.location, at: e.at, end_at: e.end_at ?? null });
  }
  for (const p of plan) if (!exclude.has(p.id) && p.start_time && String(p.date) >= from && String(p.date) <= to && !["missed", "skipped"].includes(p.status)) add(String(p.date).slice(0, 10), mins(p.start_time), p.end_time ? mins(p.end_time) : mins(p.start_time) + Number(p.minutes ?? 45), "session");
  return busy;
}
/** Free slots of `len` minutes on a date inside its study windows. */
function slotsOn(date: string, s: RevisionSettings, busy: [number, number, string, unknown?][], len: number) {
  if (s.rest_days.includes(dowOf(date))) return [];
  const out: [number, number][] = [];
  const floor = date === today() ? nowMin() + 10 : 0;
  for (const w of s.availability[String(dowOf(date))] ?? []) {
    let t = Math.max(mins(w.start), floor, mins(s.earliest));
    const end = Math.min(mins(w.end), mins(s.latest));
    while (t + len <= end) {
      const clash = busy.find(([a, b, , m]) => !(m as { free?: boolean } | undefined)?.free && t < b + 5 && t + len > a - 5);
      if (clash) { t = clash[1] + 5; continue; }
      out.push([t, t + len]); t += len + s.break_min;
    }
  }
  return out;
}

type Cand = { subject: string; code: string | null; topic: string; score: number; confidence: number | null; why: string[]; test?: { title: string; days: number } };
/** What deserves revision, scored from everything School knows. */
export async function candidates(store: Store, s: RevisionSettings) {
  const { specWithEvidence } = await import("./spec");
  const spec = (await specWithEvidence(store).catch(() => [] as Row[])) as Row[];
  const [tests, topics, mistakes, sess, sr] = await Promise.all([
    store.list("upcoming_tests", { limit: 100 }).catch(() => [] as Row[]), store.list("upcoming_test_topics", { limit: 2000 }).catch(() => [] as Row[]),
    store.list("mistakes", { limit: 2000 }).catch(() => [] as Row[]), store.list("study_sessions", { order: { col: "created_at", asc: false }, limit: 2000 }).catch(() => [] as Row[]),
    store.list("sr_items", { limit: 20000 }).catch(() => [] as Row[]),
  ]);
  const t0 = today();
  const live = tests.filter((t) => !t.deleted_at && t.status === "upcoming" && String(t.date).slice(0, 10) >= t0);
  const testOf = (subject: string, code: string) => {
    let best: { title: string; days: number } | undefined;
    for (const t of live) if (t.subject === subject) for (const tp of topics.filter((x) => x.test_id === t.id)) for (const c of tp.spec_codes ?? []) if (code === c || code.startsWith(c)) { const days = Math.round((Date.parse(String(t.date).slice(0, 10)) - Date.parse(t0)) / 864e5); if (!best || days < best.days) best = { title: t.title, days }; }
    return best;
  };
  // group level-4 statements under their level-3 heading (a session-sized chunk)
  const heads = new Map<string, Row[]>();
  for (const p of spec) {
    if (p.level !== 4 || (p.optional && !p.chosen) || !(s.subject_weights[p.subject] ?? 1)) continue;
    // not reached in class yet (once he's marked where a class is up to): leave it, unless it's on a test
    if (spec.some((x) => x.subject === p.subject && x.class_status) && !p.class_status && !testOf(p.subject, String(p.code))) continue;
    const parent = spec.filter((h) => h.subject === p.subject && h.level < 4 && String(p.code).startsWith(String(h.code))).sort((a, b) => b.level - a.level)[0];
    const k = `${p.subject}|${parent?.code ?? p.code}`;
    heads.set(k, [...(heads.get(k) ?? []), { ...p, _head: parent }]);
  }
  const out: Cand[] = [];
  for (const [k, ps] of heads) {
    const [subject, code] = k.split("|");
    const head = ps[0]._head;
    const conf = ps.map((p) => Number(p.confidence ?? 2)).reduce((a, b) => a + b, 0) / ps.length;
    const why: string[] = [];
    let score = (6 - conf) / 5; if (conf <= 2.5) why.push(`confidence ${conf.toFixed(1)}/5`);
    const test = ps.map((p) => testOf(subject, String(p.code))).filter(Boolean).sort((a, b) => a!.days - b!.days)[0];
    if (test) { score *= 1 + Math.max(0, (28 - test.days) / 28) * (s.strategy === "tests" ? 3 : 2); why.push(`on ${test.title} in ${test.days} day${test.days === 1 ? "" : "s"}`); }
    const miss = mistakes.filter((m) => !m.resolved && m.subject === subject && m.spec_code && String(m.spec_code).startsWith(code)).length;
    if (miss) { score += 0.15 * Math.min(4, miss); why.push(`${miss} unresolved mistake${miss > 1 ? "s" : ""}`); }
    const due = sr.filter((i) => i.deck === subject && i.spec_code && String(i.spec_code).startsWith(code) && i.due_at && Date.parse(i.due_at) < Date.now() + 864e5).length;
    if (due) { score += 0.05 * Math.min(10, due); why.push(`${due} review${due > 1 ? "s" : ""} due`); }
    const last = sess.find((x) => x.subject === subject && ((x.spec_code && String(x.spec_code).startsWith(code)) || (head?.title && String(x.topic ?? "").toLowerCase().includes(String(head.title).toLowerCase()))));
    // when this topic was last practised anywhere in School (lessons, flashcards, questions, quizzes, blurts, sessions)
    const lastAt = [last?.created_at, ...ps.map((p: Row) => p.evidence?.last_at)].filter(Boolean).map((x) => Date.parse(String(x))).sort((x, y) => y - x)[0];
    const stale = lastAt ? (Date.now() - lastAt) / 864e5 : 60;
    if (stale > 14) { score += Math.min(0.3, stale / 200); why.push(lastAt ? `not practised for ${Math.round(stale)} days` : "never practised"); }
    if (s.strategy === "weakest") score *= (6 - conf) / 3;
    score *= s.subject_weights[subject] ?? 1;
    out.push({ subject, code, topic: head?.title ?? ps[0].title ?? code, score, confidence: Math.round(conf * 10) / 10, why, test });
  }
  return out.sort((a, b) => b.score - a.score);
}
let gameTurn = 0;
const methodFor = (c: Cand, s: RevisionSettings) => {
  // every other practice session becomes practice games (matching, ordering, fill the gaps, labelling)
  if ((c.confidence ?? 3) > 2.2 && (c.confidence ?? 3) <= 3.5 && s.methods.includes("games") && gameTurn++ % 2 === 1) return "games";
  const m = (c.confidence ?? 2) <= 2.2 ? "lesson" : (c.confidence ?? 3) <= 3.5 ? "questions" : c.test && c.test.days <= 7 ? "exam" : "past paper";
  return s.methods.includes(m) ? m : s.methods[0] ?? "questions";
};

/** Build sessions from tomorrow (or later today) for `days_ahead` days. Manual and locked sessions stay. */
export async function generateRevision(store: Store, over: Partial<RevisionSettings> = {}, opts: { from?: string; replace?: boolean; proposed?: boolean } = {}) {
  const s = { ...(await revisionSettings(store)), ...over };
  const from = opts.from ?? today(), to = addDays(from, Math.max(1, s.days_ahead) - 1);
  const existing = await store.list("plan_items", { limit: 3000 });
  for (const p of existing) if (p.status === "proposed" && String(p.date) >= from) await store.remove("plan_items", p.id);
  if (opts.replace !== false && !opts.proposed) for (const p of existing) if (p.source === "generated" && !p.locked && p.status === "planned" && String(p.date) >= from) await store.remove("plan_items", p.id);
  // a proposal is planned as if the generated sessions it would replace weren't there
  const busy = await busyMap(store, from, to, opts.proposed ? new Set(existing.filter((p) => p.source === "generated" && !p.locked && p.status === "planned").map((p) => p.id)) : undefined);
  const cands = await candidates(store, s);
  const autoSw = (await store.get("settings", "main").catch(() => null))?.data?.auto_schoolwork === true; // homework goes in Schoolwork time instead
  const hw = s.include_homework && !autoSw ? (await store.list("homework", { limit: 300 }).catch(() => [] as Row[])).filter((h) => !h.deleted_at && h.status !== "done" && h.due_at && Date.parse(h.due_at) > Date.now()) : [];
  const used = new Map<string, number>(); // minutes per date
  for (const p of (await store.list("plan_items", { limit: 3000 })).filter((p) => String(p.date) >= from && p.status !== "missed" && !(opts.proposed && p.source === "generated" && !p.locked))) used.set(String(p.date).slice(0, 10), (used.get(String(p.date).slice(0, 10)) ?? 0) + Number(p.minutes ?? 0));
  const heat = new Map<string, number>(); // repeated picks cool down
  let created = 0, lastSubject = "";
  const rows: Record<string, unknown>[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    // daily spaced-repetition reviews first, short
    if (false && s.include_sr && !s.rest_days.includes(dowOf(d))) {
      const sl = slotsOn(d, s, busy.get(d) ?? [], 15)[0];
      if (sl && !existing.some((p) => String(p.date).slice(0, 10) === d && p.method === "reviews" && p.status !== "missed")) { rows.push({ date: d, start_time: hm(sl[0]), end_time: hm(sl[1]), minutes: 15, subject: null, topic: "Due reviews (all subjects)", method: "reviews", kind: "review", reason: "spaced repetition: keep the daily queue at zero", source: "generated", status: "planned", done: false }); busy.set(d, [...(busy.get(d) ?? []), [sl[0], sl[1], "reviews"]]); used.set(d, (used.get(d) ?? 0) + 15); }
    }
    // homework due in the next 2 days gets a slot before it's due
    for (const h of hw) {
      const due = new Date(h.due_at).toLocaleDateString("en-CA", { timeZone: "Europe/London" });
      if (due <= d || addDays(d, 2) < due || rows.some((r) => r.homework_id === h.id) || existing.some((p) => p.notes === `homework:${h.id}`)) continue;
      const sl = slotsOn(d, s, busy.get(d) ?? [], s.session_min)[0];
      if (!sl || (used.get(d) ?? 0) + s.session_min > s.max_per_day_min) continue;
      rows.push({ date: d, start_time: hm(sl[0]), end_time: hm(sl[1]), minutes: s.session_min, subject: h.subject ?? null, topic: `Homework: ${h.title}`, method: "homework", kind: "homework", reason: `due ${new Date(h.due_at).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}`, source: "generated", status: "planned", done: false, notes: `homework:${h.id}`, homework_id: h.id });
      busy.set(d, [...(busy.get(d) ?? []), [sl[0], sl[1], "homework"]]); used.set(d, (used.get(d) ?? 0) + s.session_min);
    }
    for (const sl of slotsOn(d, s, busy.get(d) ?? [], s.session_min)) {
      if ((used.get(d) ?? 0) + s.session_min > s.max_per_day_min) break;
      const ranked = cands.filter((c) => !c.test || c.test.days >= Math.round((Date.parse(d) - Date.parse(from)) / 864e5)) // nothing for a test after it's happened
        .map((c) => ({ c, v: c.score / (1 + (heat.get(`${c.subject}|${c.code}`) ?? 0)) * ((s.strategy === "interleaved" || s.strategy === "balanced") && c.subject === lastSubject ? 0.55 : 1) }))
        .sort((a, b) => b.v - a.v);
      const pick = ranked[0]?.c;
      if (!pick) break;
      heat.set(`${pick.subject}|${pick.code}`, (heat.get(`${pick.subject}|${pick.code}`) ?? 0) + 1.2);
      lastSubject = pick.subject;
      const meth = methodFor(pick, s);
      rows.push({ date: d, start_time: hm(sl[0]), end_time: hm(sl[1]), minutes: s.session_min, subject: pick.subject, topic: pick.topic, spec_code: pick.code, method: meth, kind: meth === "lesson" ? "learn" : "practice", priority: Math.round(pick.score * 100) / 100, reason: pick.why.join(" · ") || "keeps everything ticking over", source: "generated", status: "planned", done: false });
      busy.set(d, [...(busy.get(d) ?? []), [sl[0], sl[1], "session"]]);
      used.set(d, (used.get(d) ?? 0) + s.session_min);
    }
  }
  for (const r of rows) { const { homework_id: _h, ...row } = r; void _h; await store.insert("plan_items", opts.proposed ? { ...row, status: "proposed" } : row); created++; }
  const st = await store.get("settings", "main");
  await store.update("settings", "main", { data: { ...(st?.data ?? {}), revision: { ...s, ...(over ?? {}) }, revision_generated_at: nowIso() } });
  return { created, from, to, top: cands.slice(0, 8).map((c) => ({ subject: c.subject, topic: c.topic, code: c.code, why: c.why })) };
}

/** Keep the plan true to what happened: tick off what's done, move what's missed, thin out what you're ahead on. */
export async function rebalance(store: Store) {
  await resolveClashes(store).catch(() => null);
  const s = await revisionSettings(store);
  const t0 = today(), nm = nowMin();
  const [plan, sess, lessons, attempts] = await Promise.all([
    store.list("plan_items", { limit: 3000 }), store.list("study_sessions", { order: { col: "created_at", asc: false }, limit: 1000 }).catch(() => [] as Row[]),
    store.list("lessons", { limit: 500 }).catch(() => [] as Row[]), store.list("question_attempts", { order: { col: "created_at", asc: false }, limit: 2000 }).catch(() => [] as Row[]),
  ]);
  const dayOf = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Europe/London" });
  const workOn = (date: string, p: Row) => {
    const match = (subj?: string, code?: string | null, topic?: string | null) => subj === p.subject && (!p.spec_code || !code || String(code).startsWith(String(p.spec_code)) || String(p.spec_code).startsWith(String(code)) || (topic && p.topic && String(topic).toLowerCase().includes(String(p.topic).toLowerCase().slice(0, 12))));
    const m1 = sess.filter((x) => dayOf(x.created_at) === date && match(x.subject, x.spec_code, x.topic)).reduce((a, x) => a + Number(x.minutes ?? 0), 0);
    const m2 = lessons.filter((x) => dayOf(x.updated_at ?? x.created_at) === date && match(x.subject, (x.chunks ?? [])[0]?.code, x.topic)).reduce((a, x) => a + Math.max(10, Number(x.minutes ?? 0)), 0);
    const m3 = attempts.filter((x) => dayOf(x.created_at) === date && match(x.subject, x.spec_code, x.topic)).length * 4;
    return m1 + m2 + m3;
  };
  let ticked = 0, missed = 0, moved = 0, thinned = 0;
  for (const p of plan) {
    if (p.status !== "planned") continue;
    const d = String(p.date).slice(0, 10);
    const over = d < t0 || (d === t0 && p.end_time && mins(p.end_time) + 60 < nm);
    if (p.method === "reviews") {
      if (!over) continue;
      const n = (await store.list("sr_reviews", { order: { col: "reviewed_at", asc: false }, limit: 500 }).catch(() => [] as Row[])).filter((r) => dayOf(r.reviewed_at) === d).length;
      await store.update("plan_items", p.id, n >= 5 ? { status: "done", done: true, done_minutes: Math.round(n / 3), reason: `${n} reviews done` } : { status: "missed", reason: "no reviews that day" });
      if (n >= 5) ticked++; else missed++;
      continue;
    }
    const w = p.subject ? workOn(d, p) : 0;
    if (w >= Number(p.minutes ?? 45) * 0.6) { await store.update("plan_items", p.id, { status: "done", done: true, done_minutes: w, reason: `${p.reason ? `${p.reason} · ` : ""}done (${w} min logged)` }); ticked++; continue; }
    if (!over) continue;
    await store.update("plan_items", p.id, w > 0 ? { status: "partial", done_minutes: w } : { status: "missed" });
    missed++;
    if (w >= Number(p.minutes ?? 45) * 0.6 || p.method === "homework" && p.notes || p.source === "schoolwork") continue; // schoolwork is re-planned by the allocator
    // move it to the next free slot within a week
    const busy = await busyMap(store, t0, addDays(t0, 8));
    for (let dd = t0; dd <= addDays(t0, 7); dd = addDays(dd, 1)) {
      const usedMin = plan.filter((x) => String(x.date).slice(0, 10) === dd && x.status !== "missed").reduce((a, x) => a + Number(x.minutes ?? 0), 0);
      if (usedMin + Number(p.minutes ?? 45) > s.max_per_day_min + 30) continue;
      const sl = slotsOn(dd, s, busy.get(dd) ?? [], Number(p.minutes ?? s.session_min))[0];
      if (!sl) continue;
      await store.insert("plan_items", { date: dd, start_time: hm(sl[0]), end_time: hm(sl[1]), minutes: p.minutes, subject: p.subject, topic: p.topic, spec_code: p.spec_code, method: p.method, kind: p.kind, test_id: p.test_id ?? null, priority: Number(p.priority ?? 1) + 0.2, reason: `moved from ${new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })} (${w > 0 ? "only partly done" : "missed"})`, moved_from: d, source: "generated", status: "planned", done: false });
      moved++; plan.push({ id: "", date: dd, minutes: p.minutes, status: "planned" } as Row);
      break;
    }
  }
  // ahead: a topic you've done today/yesterday beyond the plan thins its next generated session this week
  const recent = sess.filter((x) => Date.now() - Date.parse(x.created_at) < 2 * 864e5 && x.subject);
  for (const p of plan.filter((x) => x.status === "planned" && x.source === "generated" && !x.locked && String(x.date) > t0 && String(x.date) <= addDays(t0, 7))) {
    const done = recent.filter((x) => x.subject === p.subject && ((x.spec_code && p.spec_code && String(x.spec_code).startsWith(String(p.spec_code))) || (x.topic && p.topic && String(x.topic).toLowerCase() === String(p.topic).toLowerCase()))).reduce((a, x) => a + Number(x.minutes ?? 0), 0);
    if (done >= Number(p.minutes ?? 45) && !String(p.reason ?? "").includes("ahead")) { await store.update("plan_items", p.id, { minutes: 20, end_time: p.start_time ? hm(mins(p.start_time) + 20) : p.end_time, method: "questions", reason: `you're ahead: ${done} min on this already, so this is a 20-min check` }); thinned++; }
  }
  await import("./schoolwork").then((m) => m.closeFinishedHomework(store)).catch(() => 0);
  const st = await store.get("settings", "main");
  await store.update("settings", "main", { data: { ...(st?.data ?? {}), revision_rebalanced_at: nowIso() } });
  const schoolwork = await import("./schoolwork").then((m) => m.ensureSchoolwork(store)).catch(() => null);
  return { ticked, missed, moved, thinned, schoolwork };
}

/** Week view data: sessions, lessons, busy blocks, tests, homework, stats. */
export async function revisionWeek(store: Store, from: string) {
  const to = addDays(from, 6);
  const [plan, tests, hw, busy, s] = await Promise.all([
    store.list("plan_items", { limit: 3000 }), store.list("upcoming_tests", { limit: 100 }).catch(() => [] as Row[]),
    store.list("homework", { limit: 300 }).catch(() => [] as Row[]), busyMap(store, from, to, new Set((await store.list("plan_items", { limit: 3000 })).map((p) => p.id))),
    revisionSettings(store),
  ]);
  const inWeek = plan.filter((p) => String(p.date).slice(0, 10) >= from && String(p.date).slice(0, 10) <= to);
  const sum = (rows: Row[], f: (r: Row) => number) => rows.reduce((a, r) => a + f(r), 0);
  const bySubject: Record<string, { planned: number; done: number }> = {};
  for (const p of inWeek) { const k = p.subject ?? "Reviews"; bySubject[k] ??= { planned: 0, done: 0 }; bySubject[k].planned += Number(p.minutes ?? 0); if (p.status === "done") bySubject[k].done += Number(p.done_minutes ?? p.minutes ?? 0); }
  const past = inWeek.filter((p) => String(p.date) < today() || p.status !== "planned");
  const todoRows = await store.list("todos", { limit: 2000 }).catch(() => [] as Row[]);
  const todos = todoRows.filter((t) => !t.deleted_at && t.date && String(t.date).slice(0, 10) <= to && String(t.end_date ?? t.date).slice(0, 10) >= from)
    .map((t) => ({ id: t.id, title: t.title, subject: t.subject ?? null, priority: Number(t.priority ?? 0), done: !!t.done, date: String(t.date).slice(0, 10), end_date: t.end_date ? String(t.end_date).slice(0, 10) : null }))
    .sort((a, b) => a.date.localeCompare(b.date) || Number(a.done) - Number(b.done));
  return {
    from, to, settings: s,
    sessions: inWeek.sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.start_time ?? "").localeCompare(String(b.start_time ?? ""))),
    busy: Object.fromEntries([...busy.entries()].map(([d, v]) => [d, v.map(([a, b, why, meta]) => ({ start: hm(a), end: hm(b), why, ...(meta ?? {}) }))])),
    tests: tests.filter((t) => !t.deleted_at && String(t.date).slice(0, 10) >= from && String(t.date).slice(0, 10) <= to).map((t) => ({ id: t.id, title: t.title, date: String(t.date).slice(0, 10), start: t.start_time })),
    todos,
    homework: hw.filter((h) => !h.deleted_at && h.due_at && h.status !== "done").map((h) => ({ id: h.id, title: h.title, subject: h.subject, due: new Date(h.due_at).toLocaleDateString("en-CA", { timeZone: "Europe/London" }) })).filter((h) => h.due >= from && h.due <= to),
    stats: { planned_min: sum(inWeek, (p) => Number(p.minutes ?? 0)), done_min: sum(inWeek.filter((p) => p.status === "done"), (p) => Number(p.done_minutes ?? p.minutes ?? 0)), completion: past.length ? Math.round((past.filter((p) => p.status === "done").length / past.length) * 100) : null, missed: inWeek.filter((p) => p.status === "missed").length, by_subject: bySubject },
  };
}
export const revisionHelpers = { addDays, today, mins, hm };
export { ukTime };

/** Morning briefing (inbox + phone push if on): today's sessions, tests in the next 3 days, reviews due. */
export async function dailyBrief(store: Store) {
  // off unless switched on (settings.data.revision.daily_brief = true): urgent things only in the inbox
  if ((await store.get("settings", "main").catch(() => null))?.data?.revision?.daily_brief !== true) return 0;
  const d = today();
  const id = `brief:${d}`;
  if ((await store.list("inbox_items", { eq: { external_id: id }, limit: 1 })).length) return 0;
  const plan = (await store.list("plan_items", { limit: 3000 })).filter((p) => String(p.date).slice(0, 10) === d && p.status === "planned").sort((a, b) => String(a.start_time ?? "").localeCompare(String(b.start_time ?? "")));
  const tests = (await store.list("upcoming_tests", { limit: 100 }).catch(() => [] as Row[])).filter((t) => !t.deleted_at && t.status === "upcoming" && String(t.date).slice(0, 10) >= d && String(t.date).slice(0, 10) <= addDays(d, 3));
  const due = (await store.list("sr_items", { limit: 20000 }).catch(() => [] as Row[])).filter((i) => !i.suspended && i.state !== "new" && i.due_at && Date.parse(i.due_at) < Date.now() + 18 * 3600e3).length;
  if (!plan.length && !tests.length && !due) return 0;
  const st = (await store.get("settings", "main").catch(() => null))?.data ?? {};
  const at = ukTime(d, st.revision?.brief_time ?? st.sr?.nudge_time ?? "07:30");
  const mins = plan.reduce((a, p) => a + Number(p.minutes ?? 0), 0);
  await store.insert("inbox_items", {
    external_id: id, source: "Apollo", link: "/s/school/timetable", deliver_at: new Date(Math.max(Date.now(), at.getTime())).toISOString(), read_at: null, deleted_at: null,
    title: `Today: ${plan.length} session${plan.length === 1 ? "" : "s"}${mins ? ` (${Math.round(mins / 6) / 10} h)` : ""}${tests.length ? ` · ${tests.length} test${tests.length > 1 ? "s" : ""} soon` : ""}${due ? ` · ${due} reviews` : ""}`,
    body: [...plan.map((p) => `${p.start_time ?? "any time"} ${p.subject ? `${p.subject}: ` : ""}${p.topic} (${p.method ?? "revise"}, ${p.minutes} min)`), ...tests.map((t) => `📝 ${t.title} on ${new Date(`${String(t.date).slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long" })}${t.start_time ? ` at ${t.start_time}` : ""}`), ""].filter(Boolean).join("\n"),
  });
  return 1;
}

/** Accept or throw away Apollo's proposed sessions (from the Thursday/Sunday review). */
export async function decideProposal(store: Store, accept: boolean) {
  const all = await store.list("plan_items", { limit: 3000 });
  const prop = all.filter((p) => p.status === "proposed");
  if (accept && prop.length) {
    const from = prop.map((p) => String(p.date)).sort()[0];
    for (const p of all) if (p.status === "planned" && p.source === "generated" && !p.locked && String(p.date) >= from) await store.remove("plan_items", p.id);
    for (const p of prop) await store.update("plan_items", p.id, { status: "planned" });
  } else for (const p of prop) await store.remove("plan_items", p.id);
  return { [accept ? "accepted" : "discarded"]: prop.length };
}

/** Thursday and Sunday evenings: how the last days went vs the plan, and a proposed plan for the next 7 days to approve. */
export async function weeklyReview(store: Store) {
  const now = new Date(new Date().toLocaleString("en-US", { timeZone: "Europe/London" }));
  if (![0, 4].includes(now.getDay()) || now.getHours() < 18) return 0;
  const d = today(), id = `review:${d}`;
  if ((await store.list("inbox_items", { eq: { external_id: id }, limit: 1 })).length) return 0;
  await rebalance(store).catch(() => null);
  const since = addDays(d, now.getDay() === 0 ? -3 : -4);
  const past = (await store.list("plan_items", { limit: 3000 })).filter((p) => String(p.date) >= since && String(p.date) <= d && p.status !== "proposed");
  const done = past.filter((p) => p.status === "done"), missed = past.filter((p) => p.status === "missed");
  const mins = (r: Row[]) => r.reduce((a, p) => a + Number(p.done_minutes ?? p.minutes ?? 0), 0);
  const subj: Record<string, [number, number]> = {};
  for (const p of past) { const k = p.subject ?? "Reviews"; subj[k] ??= [0, 0]; subj[k][1] += Number(p.minutes ?? 0); if (p.status === "done") subj[k][0] += Number(p.done_minutes ?? p.minutes ?? 0); }
  const r = { created: 0 }; // no auto-proposed plan any more: Reg plans his own sessions
  await store.insert("inbox_items", { external_id: id, source: "Apollo", link: "/s/school/timetable", deliver_at: nowIso(), read_at: null, deleted_at: null,
    title: `${now.getDay() === 0 ? "Sunday" : "Thursday"} review: ${done.length}/${past.length} sessions done${r.created ? ` · next week proposed (${r.created})` : ""}`,
    body: [`Done ${Math.round(mins(done) / 6) / 10} h of ${Math.round(past.reduce((a, p) => a + Number(p.minutes ?? 0), 0) / 6) / 10} h planned; ${missed.length} missed (moved).`, ...Object.entries(subj).map(([k, [a, b]]) => `${k}: ${a}/${b} min`), "Fill in tonight's daily form so the plan reflects what you actually did."].join("\n") });
  return 1;
}

/** Optional (on by default; settings.data.revision.exam_eve = false turns it off): 18:00 the day before a test, a recap
 *  of the weakest statements and their exam-scope items on it. */
export async function examEve(store: Store) {
  const st = (await store.get("settings", "main").catch(() => null))?.data ?? {};
  if (st.revision?.exam_eve === false) return 0;
  const now = new Date(new Date().toLocaleString("en-US", { timeZone: "Europe/London" }));
  if (now.getHours() < 18) return 0;
  const tomorrow = addDays(today(), 1);
  let n = 0;
  for (const t of (await store.list("upcoming_tests", { limit: 100 }).catch(() => [] as Row[])).filter((x) => !x.deleted_at && x.status === "upcoming" && String(x.date).slice(0, 10) === tomorrow)) {
    const id = `eve:${t.id}`;
    if ((await store.list("inbox_items", { eq: { external_id: id }, limit: 1 })).length) continue;
    const codes = (await store.list("upcoming_test_topics", { eq: { test_id: t.id }, limit: 200 }).catch(() => [] as Row[])).flatMap((x) => x.spec_codes ?? []);
    const pts = (await store.list("spec_points", { eq: { subject: t.subject, level: 4 }, limit: 1000 })).filter((p) => codes.some((c: string) => String(p.code).startsWith(c))).sort((a, b) => Number(a.confidence ?? 3) - Number(b.confidence ?? 3)).slice(0, 6);
    await store.insert("inbox_items", { external_id: id, source: "Apollo", link: `/s/school/tests/${t.id}`, deliver_at: nowIso(), read_at: null, deleted_at: null,
      title: `Tomorrow: ${t.title}. 20-minute recap`,
      body: [`Weakest on this test (do these, then sleep):`, ...pts.map((p) => `• ${p.code} ${String(p.title ?? p.text ?? "").slice(0, 80)}${Array.isArray(p.exam_scope) ? `: ${p.exam_scope.slice(0, 3).map((x: { skill: string }) => x.skill).join("; ")}` : ""}`), `Open the test page for a quick revise lesson and the formula sheet. Aim for bed by 22:30.`].join("\n") });
    n++;
  }
  return n;
}

/** "I've got N minutes": the single best thing to do right now. */
export async function whatNow(store: Store, minutes: number) {
  const due = (await store.list("sr_items", { limit: 20000 }).catch(() => [] as Row[])).filter((i) => !i.suspended && i.state !== "new" && i.due_at && Date.parse(i.due_at) < Date.now()).length;
  const d = today();
  const next = (await store.list("plan_items", { limit: 3000 })).filter((p) => String(p.date).slice(0, 10) === d && p.status === "planned" && Number(p.minutes ?? 45) <= minutes + 10).sort((a, b) => String(a.start_time ?? "").localeCompare(String(b.start_time ?? "")))[0];
  if (minutes <= 15 || (due >= 30 && minutes <= 30)) return { kind: "reviews", label: `${due} reviews due: clear the oldest`, why: "short gap: reviews give the most per minute", href: "/s/review?review=all" };
  if (next) return { kind: "session", label: `${next.subject ? `${next.subject}: ` : ""}${next.topic} (${next.method})`, why: `already in today's plan${next.reason ? ` · ${next.reason}` : ""}`, href: "/s/school/timetable", id: next.id };
  const c = (await candidates(store, await revisionSettings(store)))[0];
  if (!c) return { kind: "reviews", label: "Due reviews", why: "nothing else stands out", href: "/s/review?review=all" };
  return { kind: "lesson", label: `${c.subject}: ${c.topic}`, why: c.why.join(" · ") || "highest priority", href: `/s/school/tutor?new=${encodeURIComponent(`${c.subject}|${c.code ?? c.topic}|${(c.confidence ?? 3) <= 2.2 ? "teach" : "revise"}`)}` };
}

/** Knock-on effects: planned sessions that now clash with something (a new event, a meeting, a changed lesson or
 *  workout) move to the next free slot. Returns what moved, so Apollo can say so in one line. */
export async function resolveClashes(store: Store) {
  const s = await revisionSettings(store);
  const t0 = today(), to = addDays(t0, 14);
  const plan = (await store.list("plan_items", { limit: 3000 })).filter((p) => p.status === "planned" && p.start_time && String(p.date) >= t0 && String(p.date) <= to);
  const moved: string[] = [];
  for (const p of plan) {
    const busy = await busyMap(store, String(p.date).slice(0, 10), String(p.date).slice(0, 10), new Set([p.id]));
    const a = mins(p.start_time), b = p.end_time ? mins(p.end_time) : a + Number(p.minutes ?? 45);
    // a schoolwork session belongs inside the Schoolwork block it was put in
    const own = (m: unknown) => p.source === "schoolwork" && (m as { kind?: string } | undefined)?.kind === "lesson" && /school ?work|homework|^other$/i.test(String((m as { subject?: string }).subject ?? ""));
    const clash = (busy.get(String(p.date).slice(0, 10)) ?? []).find(([x, y, why, m]) => why !== "session" && !(m as { free?: boolean } | undefined)?.free && !own(m) && a < y && b > x);
    if (!clash) continue;
    const all = await busyMap(store, t0, to, new Set([p.id]));
    let done = false;
    for (let d = String(p.date).slice(0, 10); d <= to && !done; d = addDays(d, 1)) {
      const sl = slotsOn(d, s, all.get(d) ?? [], Number(p.minutes ?? s.session_min))[0];
      if (!sl) continue;
      await store.update("plan_items", p.id, { date: d, start_time: hm(sl[0]), end_time: hm(sl[1]), moved_from: String(p.date).slice(0, 10), reason: `moved: clashed with ${clash[2]}` });
      moved.push(`${p.subject ?? ""} ${p.topic} → ${d} ${hm(sl[0])} (clashed with ${clash[2]})`.trim());
      done = true;
    }
  }
  return moved;
}

/** The Schoolwork parts of a date's timetable: each "Schoolwork" block split into its sub-steps
 *  (room text like "Return home 16:30 · schoolwork 16:50 · break 17:50"), keeping only the work parts. */
export async function schoolworkSegments(store: Store, date: string, opts: { homework?: boolean; study?: boolean } = {}) {
  const [tt, st] = await Promise.all([store.list("timetable", { limit: 500 }).catch(() => [] as Row[]), store.get("settings", "main").catch(() => null)]);
  const { anchorOf, weekOf, onDate } = await import("./schoolWeek");
  const wk = weekOf(new Date(`${date}T12:00:00Z`), anchorOf(st?.data));
  const segs: { start: number; end: number; label: string; lesson_id: string }[] = [];
  for (const l of tt) {
    if (Number(l.day) !== dowOf(date) || (l.week && l.week !== wk) || !onDate(l, date)) continue;
    const subj = String(l.subject ?? ""), room = String(l.room ?? "");
    const isWork = /school ?work|homework/i.test(subj) || (opts.study !== false && /study/i.test(room) && /^other$/i.test(subj));
    if (!isWork) continue;
    const a = mins(l.start), b = mins(l.end);
    const steps = [...room.matchAll(/([^·]*?)\s*(\d{1,2}:\d{2})/g)].map((m) => ({ label: m[1].trim() || subj, at: mins(m[2]) })).filter((x) => x.at >= a && x.at < b).sort((x, y) => x.at - y.at);
    const parts = steps.length ? steps.map((x, i) => ({ label: x.label, start: x.at, end: steps[i + 1]?.at ?? b })) : [{ label: room || subj, start: a, end: b }];
    if (steps.length && steps[0].at > a) parts.unshift({ label: subj, start: a, end: steps[0].at });
    for (const p of parts) {
      if (p.end - p.start < 15 || (/break|return|home|dinner|relax|travel|walk/i.test(p.label) && !/school ?work|homework|study/i.test(p.label))) continue;
      if (/homework/i.test(p.label) && !opts.homework) continue;
      segs.push({ start: p.start, end: p.end, label: p.label, lesson_id: l.id });
    }
  }
  return segs.sort((x, y) => x.start - y.start);
}

/** Point a day's Schoolwork at one thing: an upcoming test, a subject, a topic or spec codes. Replaces any
 *  unlocked sessions sitting in those slots, and fills each slot with sessions on that focus (topics rotate,
 *  methods rotate: learn → questions → exam practice). `clear: true` gives the slots back to general schoolwork. */
export async function fillSchoolwork(store: Store, o: { dates: string[]; test?: string; subject?: string; topic?: string; spec_codes?: string[]; method?: string; session_min?: number; homework?: boolean; clear?: boolean }) {
  const s = await revisionSettings(store);
  const t0 = today();
  // which test?
  let test: Row | undefined, others: string[] = [];
  if (o.test) {
    const q = o.test.toLowerCase();
    const tests = (await store.list("upcoming_tests", { limit: 200 }).catch(() => [] as Row[])).filter((t) => !t.deleted_at && t.status !== "done" && String(t.date).slice(0, 10) >= t0);
    const hits = tests.filter((t) => t.id === o.test || `${t.title} ${t.subject}`.toLowerCase().includes(q) || q.split(/\W+/).filter((w) => w.length > 2).every((w) => `${t.title} ${t.subject}`.toLowerCase().includes(w.slice(0, 4))))
      .sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.start_time ?? "").localeCompare(String(b.start_time ?? "")));
    test = hits.find((t) => t.id === o.test) ?? hits[0];
    others = hits.filter((t) => t !== test).map((t) => `${t.title} (${String(t.date).slice(0, 10)})`);
    if (!test) return { error: `no upcoming test matches "${o.test}"`, tests: tests.map((t) => ({ id: t.id, title: t.title, subject: t.subject, date: t.date })) };
  }
  const subject = o.subject ?? test?.subject ?? null;
  let codes = o.spec_codes ?? [];
  if (test && !codes.length) codes = (await store.list("upcoming_test_topics", { limit: 2000 }).catch(() => [] as Row[])).filter((x) => x.test_id === test!.id).flatMap((x) => x.spec_codes ?? []);
  // what to work on, best first
  let pool: { subject: string | null; topic: string; code: string | null; confidence: number | null; why: string }[] = [];
  if (o.topic) pool = [{ subject, topic: o.topic, code: codes[0] ?? null, confidence: null, why: "" }];
  else if (subject || codes.length) {
    const cands = (await candidates(store, { ...s, subject_weights: { ...s.subject_weights, ...(subject ? { [subject]: 1 } : {}) } })).filter((c) => (!subject || c.subject === subject) && (!codes.length || codes.some((k) => c.code === k || String(c.code).startsWith(k) || k.startsWith(String(c.code)))));
    pool = cands.map((c) => ({ subject: c.subject, topic: c.topic, code: c.code, confidence: c.confidence, why: c.why.join(" · ") }));
    if (!pool.length && subject) pool = [{ subject, topic: test ? test.title : `${subject} revision`, code: null, confidence: null, why: "" }];
  }
  if (!o.clear && !pool.length) return { error: "say what the schoolwork is for: a test, subject, topic or spec codes" };
  const focus = test ? `${test.title} (${String(test.date).slice(0, 10)})` : o.topic ?? subject ?? codes.join(", ");
  const methods = o.method ? [o.method] : ["lesson", "questions", "exam", "blurt", "questions"];
  const len = Math.max(20, Math.min(120, o.session_min ?? 40));
  const existing = await store.list("plan_items", { limit: 3000 });
  const out: { date: string; sessions: string[]; replaced: number; note?: string }[] = [];
  let k = 0;
  for (const date of o.dates.map((d) => String(d).slice(0, 10))) {
    if (test && !o.clear && date > String(test.date).slice(0, 10)) { out.push({ date, sessions: [], replaced: 0, note: `after ${test.title}, left as it was` }); continue; }
    let segs = await schoolworkSegments(store, date, { homework: o.homework });
    let note: string | undefined;
    if (!segs.length && !o.homework) { segs = await schoolworkSegments(store, date, { homework: true }); if (segs.length) note = "only a Homework block that day, so used that"; }
    let replaced = 0;
    for (const p of existing) {
      if (String(p.date).slice(0, 10) !== date || !p.start_time || !["planned", "proposed"].includes(p.status)) continue;
      const a = mins(p.start_time), b = p.end_time ? mins(p.end_time) : a + Number(p.minutes ?? 45);
      if (!segs.some((g) => a < g.end && b > g.start)) continue;
      if (p.source === "schoolwork" || (!p.locked && p.source === "generated")) { await store.remove("plan_items", p.id); replaced++; }
    }
    if (!segs.length) { out.push({ date, sessions: [], replaced, note: "no schoolwork on this day" }); continue; }
    if (o.clear) { out.push({ date, sessions: [], replaced }); continue; }
    const made: string[] = [];
    for (const g of segs) {
      const n = Math.max(1, Math.round((g.end - g.start) / len));
      const step = Math.floor((g.end - g.start) / n);
      for (let i = 0; i < n; i++) {
        const c = pool[k % pool.length];
        let m = methods[k % methods.length];
        if (!o.method && c.confidence != null && c.confidence <= 2.2 && m === "exam") m = "lesson";
        k++;
        const a = g.start + i * step, b = i === n - 1 ? g.end : a + step;
        await store.insert("plan_items", { date, start_time: hm(a), end_time: hm(b), minutes: b - a, subject: c.subject, topic: c.topic, spec_code: c.code, test_id: test?.id ?? null, method: m, kind: m === "lesson" ? "learn" : "practice", source: "schoolwork", locked: true, status: "planned", done: false, reason: `Schoolwork → ${focus}${c.why ? ` · ${c.why}` : ""}`, notes: `schoolwork:${g.lesson_id}` });
        made.push(`${hm(a)}–${hm(b)} ${c.subject ?? ""} ${c.topic} (${m})`.trim());
      }
    }
    out.push({ date, sessions: made, replaced, ...(note ? { note } : {}) });
  }
  return { focus: o.clear ? "general schoolwork" : focus, days: out, ...(others.length ? { also_matched: others, hint: "picked the soonest; say which if you meant another" } : {}) };
}

// ---------------------------------------------------------------------------------------------
// Clashes and free slots. Everything on the calendar is one of:
//   hard        lessons, events, gym, reading, routines: can't be double-booked
//   schoolwork  a Schoolwork/Homework block: the right place for study, a clash for anything else
//   free_time   a Free time block: free, but it's his free time, so ask before using it
//   (gaps)      nothing planned at all
export type SlotKind = "free" | "schoolwork" | "free_time" | "free_period";
type Seg = { a: number; b: number; why: string; type: "hard" | "schoolwork" | "free_time" | "free_period" | "session"; id?: string };
const segType = (why: string, m?: Record<string, unknown>): Seg["type"] => {
  if (why === "session") return "session";
  const t = `${m?.subject ?? why} ${m?.room ?? ""}`;
  if (/free time/i.test(t)) return "free_time";
  if (m?.free) return "free_period";
  if (m?.table === "timetable" && /school ?work|homework|^study/i.test(t)) return "schoolwork";
  return "hard";
};
async function segmentsFor(store: Store, from: string, to: string, exclude = new Set<string>()) {
  const busy = await busyMap(store, from, to, exclude);
  const out = new Map<string, Seg[]>();
  for (const [d, v] of busy) out.set(d, v.filter(([, , , m]) => !(m as { id?: string } | undefined)?.id || !exclude.has(String((m as { id?: string }).id))).filter(([, , , m]) => (m as { kind?: string } | undefined)?.kind !== "reminder").map(([a, b, why, m]) => ({ a, b, why: String(m?.subject ?? why), type: segType(why, m), id: m?.id as string | undefined })));
  return out;
}
/** What a new block from `start` to `end` on `date` would clash with. purpose "study" = homework/revision (fine
 *  inside Schoolwork blocks and free periods), "event" = anything else. */
export async function clashCheck(store: Store, o: { date: string; start: string; end: string; purpose?: "study" | "event"; exclude?: string[] }) {
  const a = mins(o.start), b = mins(o.end), study = (o.purpose ?? "event") === "study";
  const segs = (await segmentsFor(store, o.date, o.date, new Set(o.exclude ?? []))).get(o.date) ?? [];
  const clashes = segs.filter((x) => x.a < b && x.b > a).filter((x) => !(study && (x.type === "schoolwork" || x.type === "free_period")))
    .map((x) => ({ what: x.why, start: hm(x.a), end: hm(x.b), type: x.type === "free_time" ? "free_time" : "hard" as "free_time" | "hard" }));
  const slots = clashes.length ? await freeSlots(store, { from: o.date, days: 7, minutes: b - a, purpose: o.purpose, exclude: o.exclude }) : null;
  return { clashes, ok: !clashes.length, only_free_time: clashes.length > 0 && clashes.every((c) => c.type === "free_time"), slots };
}
/** Slots of at least `minutes` from `from` for `days` days (or until `before`, exclusive): the next few that fit
 *  plus the biggest one, each marked free / schoolwork / free_time (free time is offered last and labelled). */
export async function freeSlots(store: Store, o: { from?: string; days?: number; before?: string; minutes: number; purpose?: "study" | "event"; exclude?: string[] }) {
  const from = o.from ?? today(), to = o.before ? addDays(o.before, -1) : addDays(from, (o.days ?? 7) - 1);
  if (to < from) return { next: [], biggest: null, free_time: [] };
  const segMap = await segmentsFor(store, from, to, new Set(o.exclude ?? []));
  const study = (o.purpose ?? "study") === "study";
  const found: { date: string; start: string; end: string; minutes: number; kind: SlotKind }[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const segs = segMap.get(d) ?? [];
    const lo = d === today() ? Math.max(7 * 60, Math.ceil((nowMin() + 5) / 15) * 15) : 7 * 60, hi = 23 * 60;
    // walk the day in 5-minute steps and label each step by what's there
    const label = (t: number): SlotKind | "busy" => {
      const here = segs.filter((x) => x.a <= t && x.b > t);
      if (here.some((x) => x.type === "hard" || x.type === "session")) return "busy";
      if (here.some((x) => x.type === "schoolwork")) return study ? "schoolwork" : "busy";
      if (here.some((x) => x.type === "free_period")) return study ? "free_period" : "busy";
      if (here.some((x) => x.type === "free_time")) return "free_time";
      if (dowOf(d) <= 5 && t < 16 * 60 + 30) return "busy"; // school day: gaps before 16:30 are travel/between lessons, not free
      return "free";
    };
    let t = lo;
    while (t < hi) {
      const k = label(t); if (k === "busy") { t += 5; continue; }
      let e = t; while (e < hi && label(e) === k) e += 5;
      if (e - t >= o.minutes) found.push({ date: d, start: hm(t), end: hm(e), minutes: e - t, kind: k });
      t = e;
    }
  }
  const real = found.filter((x) => x.kind !== "free_time");
  return {
    next: real.slice(0, 3),
    biggest: [...real].sort((x, y) => y.minutes - x.minutes)[0] ?? null,
    free_time: found.filter((x) => x.kind === "free_time").slice(0, 3),
  };
}
