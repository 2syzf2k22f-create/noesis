// The daily form: Reg's own account of the day, so the plan runs on facts rather than Apollo's guesses.
// Sections: what got done (and how long it really took), new homework (estimate + topics), test prep estimates,
// what was covered in class, screen time, reading, gym, and anything else. Each section can be marked
// "not relevant / nothing"; a section left blank on a submitted form comes back on the next day's form under
// "From <day>'s form" until it's answered or marked. Submitting writes the answers into the real tables.
import { nowIso, type Row, type Store } from "./store";
import { anchorOf, onDate, weekOf } from "./schoolWeek";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Rec = Record<string, any>;
export const SECTIONS = ["done", "homework", "tests", "class", "screentime", "reading", "gym", "notes"] as const;
export type SectionKey = (typeof SECTIONS)[number];
export const SECTION_TITLE: Record<SectionKey, string> = {
  done: "What you got done", homework: "New homework", tests: "Test revision estimates", class: "What you covered in class",
  screentime: "Screen time", reading: "Reading", gym: "Gym", notes: "Anything else Apollo should know",
};
const SCHOOL = ["Maths", "Further Maths", "Physics", "Economics"];
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const dow = (d: string) => ((new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
const dayOf = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Europe/London" });

/** Is a section answered (anything filled in)? */
const answered = (k: SectionKey, a: Rec | undefined) => {
  if (!a) return false;
  switch (k) {
    case "done": return (Object.values(a.items ?? {}) as Rec[]).some((x) => x?.status);
    case "homework": return (a.rows ?? []).some((r: Rec) => String(r.title ?? "").trim());
    case "tests": return Object.values(a.minutes ?? {}).some((x) => x !== "" && x != null);
    case "class": return Object.values(a.topics ?? {}).some((x) => x);
    case "screentime": return a.minutes !== "" && a.minutes != null;
    case "reading": return a.did === false || (a.pages !== "" && a.pages != null) || (a.page_now !== "" && a.page_now != null);
    case "gym": return a.did === false || (a.sets ?? []).some((s: Rec) => String(s.exercise ?? "").trim());
    case "notes": return !!String(a.text ?? "").trim();
  }
};

/** The context each section needs for a given day. */
async function contextFor(store: Store, day: string, full = false) {
  const [plan, hw, tests, tt, st, books, spec] = await Promise.all([
    store.list("plan_items", { limit: 3000 }).catch(() => [] as Row[]),
    store.list("homework", { limit: 400 }).catch(() => [] as Row[]),
    store.list("upcoming_tests", { limit: 100 }).catch(() => [] as Row[]),
    store.list("timetable", { limit: 500 }).catch(() => [] as Row[]),
    store.get("settings", "main").catch(() => null),
    store.list("books", { limit: 100 }).catch(() => [] as Row[]),
    store.list("spec_points", { limit: 10000 }).catch(() => [] as Row[]),
  ]);
  const wk = weekOf(new Date(`${day}T12:00:00Z`), anchorOf(st?.data));
  const lessons = tt.filter((l) => Number(l.day) === dow(day) && (!l.week || l.week === wk) && onDate(l, day));
  const items = plan.filter((p) => String(p.date).slice(0, 10) === day && !["proposed"].includes(p.status))
    .sort((a, b) => String(a.start_time ?? "").localeCompare(String(b.start_time ?? "")))
    .map((p) => ({ id: p.id, label: `${p.start_time ? `${p.start_time} ` : ""}${p.subject ? `${p.subject}: ` : ""}${p.topic ?? ""}`, minutes: p.minutes, status: p.status, kind: "plan" as const }));
  const hwOpen = hw.filter((h) => !h.deleted_at && h.status !== "done" && h.due_at && dayOf(h.due_at) >= addDays(day, -1) && dayOf(h.due_at) <= addDays(day, 10))
    .map((h) => ({ id: h.id, label: `📚 ${h.title}${h.subject ? ` (${h.subject})` : ""} · due ${new Date(h.due_at).toLocaleDateString("en-GB", { timeZone: "Europe/London", weekday: "short", day: "numeric", month: "short" })}`, minutes: h.my_minutes ?? h.est_minutes, status: h.status, kind: "homework" as const }));
  const testsNeed = tests.filter((t) => !t.deleted_at && t.status === "upcoming" && String(t.date).slice(0, 10) >= day)
    .map((t) => ({ id: t.id, title: t.title, subject: t.subject, date: String(t.date).slice(0, 10), prep_minutes: t.prep_minutes ?? null }));
  const classSubjects = [...new Set(lessons.map((l) => String(l.subject ?? "")).filter((s) => SCHOOL.includes(s)))];
  // the whole spec per subject in number order (headings, subtopics, statements), so he can drill down to exactly where the class is
  const cmp = (a: string, b: string) => String(a).localeCompare(String(b), undefined, { numeric: true });
  const headings: Record<string, { code: string; title: string; level: number; status: string | null }[]> = {};
  for (const s of classSubjects) {
    headings[s] = spec.filter((p) => p.subject === s && !p.deleted_at && Number(p.level) >= 2 && (!p.optional || p.chosen))
      .sort((a, b) => cmp(a.code, b.code))
      .map((p) => ({ code: String(p.code), title: String(p.title || p.text || "").replace(/\s+/g, " ").slice(0, 140), level: Number(p.level), status: p.class_status ?? null }));
  }
  const gym = lessons.some((l) => /gym|workout/i.test(String(l.subject ?? ""))) || (await store.list("recurring_reminders", { limit: 100 }).catch(() => [] as Row[])).some((r) => r.active !== false && r.kind === "workout" && Number(r.weekday) === dow(day));
  const reading = books.filter((b) => !b.deleted_at && b.status !== "read").map((b) => ({ id: b.id, title: b.title, pages: b.pages, current_page: b.current_page ?? null, status: b.status }));
  const readingSlot = lessons.some((l) => /read/i.test(String(l.subject ?? "")));
  // where every open homework stands (for the New homework section)
  const hwNow = !full ? [] : await import("./schoolwork").then((m) => m.schoolworkSummary(store)).then((x) => x.homework).catch(() => []);
  return { day, items: [...items, ...hwOpen], tests: testsNeed, classSubjects, headings, gym, reading, readingSlot, hwNow };
}

/** Which sections apply on a day (the rest are hidden, not carried). */
const applies = (k: SectionKey, c: Awaited<ReturnType<typeof contextFor>>) =>
  k === "done" ? c.items.length > 0 : k === "tests" ? c.tests.some((t) => t.prep_minutes == null) : k === "class" ? c.classSubjects.length > 0 : k === "gym" ? c.gym : true;

/** Today's form plus whatever is carried over from earlier submitted forms (up to a week back). */
export async function getForm(store: Store, day = today()) {
  const forms = await store.list("daily_forms", { limit: 60 }).catch(() => [] as Row[]);
  const mine = forms.find((f) => String(f.day).slice(0, 10) === day) ?? null;
  const ctx = await contextFor(store, day, true);
  const sections = SECTIONS.filter((k) => applies(k, ctx));
  const carried: { day: string; key: SectionKey; ctx: Rec }[] = [];
  const back = (d: string) => forms.find((x) => String(x.day).slice(0, 10) === d);
  const days = new Set<string>();
  for (const f of forms) { const d = String(f.day).slice(0, 10); if (d < day && d >= addDays(day, -7) && f.submitted_at) days.add(d); }
  for (let i = 1; i <= 3; i++) days.add(addDays(day, -i)); // the last few days count even if their form was never opened or sent
  for (const d of [...days].sort()) {
    const f = back(d);
    const fc = await contextFor(store, d);
    for (const k of SECTIONS) {
      if (k === "notes" || k === "homework" || k === "tests" || k === "screentime") continue; // nothing to chase: blank means none
      if (!applies(k, fc) || f?.skipped?.[k] || answered(k, f?.answers?.[k])) continue;
      if (k === "done" && fc.items.every((it) => it.kind === "plan" && it.status !== "planned")) continue; // already ticked off elsewhere
      carried.push({ day: d, key: k, ctx: fc });
    }
  }
  const lastSubmitted = forms.filter((f) => f.submitted_at).map((f) => String(f.day).slice(0, 10)).sort().pop() ?? null;
  const missedYesterday = !forms.some((f) => String(f.day).slice(0, 10) === addDays(day, -1) && f.submitted_at);
  return { day, form: mine, ctx, sections, carried, titles: SECTION_TITLE, last_submitted: lastSubmitted, missed_yesterday: missedYesterday };
}

/** Save (draft) or submit a day's answers; on submit, write them into the real tables (once per section). */
export async function saveForm(store: Store, o: { day: string; answers: Rec; skipped?: Rec; submit?: boolean; carried?: { day: string; key: SectionKey; answer?: Rec; skip?: string }[] }) {
  const day = o.day || today();
  const forms = await store.list("daily_forms", { limit: 60 }).catch(() => [] as Row[]);
  const cur = forms.find((f) => String(f.day).slice(0, 10) === day);
  const applied: string[] = [...(cur?.answers?._applied ?? [])];
  const results: string[] = [];
  const slots: Rec[] = [];
  if (o.submit) {
    for (const k of SECTIONS) {
      const a = o.answers?.[k];
      if (o.skipped?.[k] || !answered(k, a)) continue;
      const sig = `${k}:${JSON.stringify(a).length}:${JSON.stringify(a).slice(0, 200)}`;
      if (applied.includes(sig)) continue;
      results.push(...await apply(store, day, k, a, slots));
      applied.push(sig);
    }
    // answers to sections carried over from earlier forms: apply them and store them on that day's form
    for (const c of o.carried ?? []) {
      const f = forms.find((x) => String(x.day).slice(0, 10) === c.day) ?? await store.insert("daily_forms", { day: c.day, answers: {}, skipped: {}, updated_at: nowIso() });
      if (c.skip) await store.update("daily_forms", f.id, { skipped: { ...(f.skipped ?? {}), [c.key]: c.skip }, updated_at: nowIso() });
      else if (c.answer && answered(c.key, c.answer)) { results.push(...await apply(store, c.day, c.key, c.answer, slots)); await store.update("daily_forms", f.id, { answers: { ...(f.answers ?? {}), [c.key]: c.answer }, updated_at: nowIso() }); }
    }
  }
  const data = { day, answers: { ...(o.answers ?? {}), _applied: applied }, skipped: o.skipped ?? {}, updated_at: nowIso(), ...(o.submit ? { submitted_at: nowIso() } : {}) };
  const row = cur ? await store.update("daily_forms", cur.id, data) : await store.insert("daily_forms", data);
  return { ok: true, id: row?.id, results, slots };
}

async function apply(store: Store, day: string, k: SectionKey, a: Rec, slots: Rec[]): Promise<string[]> {
  const out: string[] = [];
  const n = (x: unknown) => (x === "" || x == null || Number.isNaN(Number(x)) ? null : Number(x));
  if (k === "done") {
    for (const [id, v] of Object.entries(a.items ?? {}) as [string, Rec][]) {
      if (!v?.status) continue;
      const took = n(v.minutes);
      if (v.kind === "homework") {
        if (v.status === "done") { await store.update("homework", id, { status: "done", updated_at: nowIso() }).catch(() => null); out.push("homework marked done"); }
        continue;
      }
      const patch: Rec = v.status === "done" ? { status: "done", done: true } : v.status === "partial" ? { status: "partial" } : { status: "missed" };
      if (took != null) patch.done_minutes = took; else if (v.status === "done") patch.done_minutes = null;
      patch.reason = `daily form: ${v.status}${took != null ? `, took ${took} min` : ""}`;
      await store.update("plan_items", id, patch).catch(() => null);
    }
    const closed = await import("./schoolwork").then((m) => m.closeFinishedHomework(store)).catch(() => 0);
    out.push("plan updated from what you did");
    if (closed) out.push(`${closed} homework marked done`);
  }
  if (k === "homework") {
    const { addHomework } = await import("./schoolwork");
    const { freeSlots } = await import("./revision");
    for (const r of (a.rows ?? []) as Rec[]) {
      if (!String(r.title ?? "").trim()) continue;
      const due = r.due ? new Date(`${r.due}T${r.due_time || "09:00"}:00`).toISOString() : null;
      const res = await addHomework(store, { title: String(r.title).trim(), subject: r.subject || null, due_at: due, my_minutes: n(r.minutes), topics: r.topics || null, source: "daily form" });
      out.push(`${res.duplicate ? "updated" : "added"} homework: ${res.row.title}`);
      const need = n(r.minutes) ?? Number(res.row.est_minutes ?? 45);
      if (r.due) {
        const fs = await freeSlots(store, { from: today(), before: r.due, minutes: Math.min(need, 90), purpose: "study" }).catch(() => null);
        if (fs) slots.push({ homework_id: res.row.id, title: res.row.title, subject: res.row.subject, minutes: Math.min(need, 90), due: r.due, ...fs });
      }
    }
  }
  if (k === "tests") for (const [id, m] of Object.entries(a.minutes ?? {})) { if (n(m) != null) { await store.update("upcoming_tests", id, { prep_minutes: n(m), updated_at: nowIso() }).catch(() => null); out.push("test revision estimate saved"); } }
  if (k === "class") {
    const { setClassProgress } = await import("./classProgress");
    for (const [subject, code] of Object.entries(a.topics ?? {}) as [string, string][]) if (code) { await setClassProgress(store, { subject, code, status: "current", upto: true }); out.push(`${subject}: up to ${code}`); }
  }
  if (k === "screentime" && n(a.minutes) != null) {
    const ex = (await store.list("screentime_days", { eq: { day }, limit: 5 }).catch(() => [] as Row[]))[0];
    if (ex) await store.update("screentime_days", ex.id, { minutes: n(a.minutes), source: "daily form" }); else await store.insert("screentime_days", { day, minutes: n(a.minutes), source: "daily form" });
    out.push("screen time saved");
  }
  if (k === "reading" && a.did !== false) {
    const books = await store.list("books", { limit: 100 }).catch(() => [] as Row[]);
    const b = books.find((x) => x.id === a.book_id) ?? books.find((x) => x.status === "reading") ?? null;
    let pages = n(a.pages); const now = n(a.page_now);
    if (pages == null && now != null && b?.current_page != null) pages = Math.max(0, now - Number(b.current_page));
    await store.insert("reading_logs", { book: b?.title ?? a.book ?? null, book_id: b?.id ?? null, pages: pages ?? 0, page_now: now, takeaways: a.takeaways || null });
    if (b) await store.update("books", b.id, { ...(now != null ? { current_page: now } : pages != null && b.current_page != null ? { current_page: Number(b.current_page) + pages } : {}), ...(b.status === "to read" ? { status: "reading" } : {}), updated_at: nowIso() });
    out.push(`reading logged${pages != null ? `: ${pages} pages` : ""}`);
  }
  if (k === "gym" && a.did !== false) {
    const sets = ((a.sets ?? []) as Rec[]).filter((s) => String(s.exercise ?? "").trim());
    const w = await store.insert("workouts", { routine: a.routine || "Gym", notes: a.notes || null, deleted_at: null, duration_min: n(a.minutes), finished_at: new Date(`${day}T20:00:00Z`).toISOString(), created_at: new Date(`${day}T17:00:00Z`).toISOString() });
    let vol = 0;
    for (const s of sets) for (let i = 0; i < Math.max(1, Number(s.sets ?? 1)); i++) { const kg = n(s.weight) ?? 0, reps = n(s.reps) ?? 0; vol += kg * reps; await store.insert("sets", { workout_id: w.id, routine: a.routine || "Gym", exercise: String(s.exercise).trim().slice(0, 120), weight_kg: kg, reps, volume: kg * reps }); }
    await store.update("workouts", w.id, { volume: vol });
    out.push(`gym logged: ${sets.length} exercises`);
  }
  if (k === "notes" && String(a.text ?? "").trim()) out.push("note saved for Apollo");
  return out;
}

/** For Apollo: the last week of forms, compact. */
export async function formDigest(store: Store, days = 7) {
  const forms = (await store.list("daily_forms", { limit: 60 }).catch(() => [] as Row[])).filter((f) => String(f.day).slice(0, 10) >= addDays(today(), -days)).sort((a, b) => String(a.day).localeCompare(String(b.day)));
  return forms.map((f) => ({ day: String(f.day).slice(0, 10), submitted: !!f.submitted_at, skipped: f.skipped, answers: Object.fromEntries(Object.entries(f.answers ?? {}).filter(([k]) => k !== "_applied")) }));
}

/** Evening nudge in the inbox (21:30 by default; settings.data.daily_form_time) if today's form isn't in yet. */
export async function formNudge(store: Store) {
  const st = (await store.get("settings", "main").catch(() => null))?.data ?? {};
  if (st.daily_form_nudge === false) return 0;
  const t = String(st.daily_form_time ?? "21:30");
  const now = new Date().toLocaleTimeString("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit" });
  if (now < t) return 0;
  const d = today(), id = `dailyform:${d}`;
  if ((await store.list("inbox_items", { eq: { external_id: id }, limit: 1 })).length) return 0;
  if ((await store.list("daily_forms", { eq: { day: d }, limit: 1 }).catch(() => [] as Row[])).some((f) => f.submitted_at)) return 0;
  await store.insert("inbox_items", { external_id: id, source: "Apollo reminder", title: "📝 Fill in today's daily form", body: "What you got done, new homework and how long it'll take, reading, gym, screen time. Two minutes, and the plan stops guessing.", link: "/s/school/form", deliver_at: nowIso(), read_at: null, deleted_at: null });
  return 1;
}
