// When Reg last practised / learnt / reviewed each spec statement and each exam-scope skill, from every part of
// School: lesson checks, flashcards and other spaced reviews, questions and past-paper attempts, blurts, study
// sessions, confidence reviews, and anything Apollo logs (quizzes and teach-backs in chat). Used to bring back what
// hasn't been practised for a while, everywhere (revision priorities, flashcards, lessons, plans, Apollo).
import { nowIso, type Row, type Store } from "./store";

export type PracticeKind = "lesson" | "check" | "flashcard" | "question" | "quiz" | "blurt" | "teach_back" | "study" | "rating" | "notes" | "test" | "other";

export async function logPractice(store: Store, p: { subject: string; code: string; skill?: string | null; kind: PracticeKind; correct?: boolean | null; note?: string | null }) {
  if (!p.subject || !p.code) return;
  await store.insert("practice_log", { subject: p.subject, spec_code: p.code, skill: p.skill ?? null, kind: p.kind, correct: p.correct ?? null, note: p.note?.slice(0, 500) ?? null, created_at: nowIso() }).catch(() => null);
  // the statement itself counts as reviewed too
  const pt = (await store.list("spec_points", { eq: { subject: p.subject, code: p.code }, limit: 1 }).catch(() => [] as Row[]))[0];
  if (pt) await store.update("spec_points", pt.id, { last_reviewed_at: nowIso() }).catch(() => null);
}

export type Last = { at: string; kind: string };
/** Latest practice per "subject|code" and per "subject|code|skill". */
export async function lastPractice(store: Store, subject?: string) {
  const eq = subject ? { eq: { subject } } : {};
  const [log, att, blurts, sess, sr, cards, pts] = await Promise.all([
    store.list("practice_log", { ...eq, limit: 20000 }).catch(() => [] as Row[]),
    store.list("question_attempts", { ...eq, limit: 10000 }).catch(() => [] as Row[]),
    store.list("blurts", { ...eq, limit: 5000 }).catch(() => [] as Row[]),
    store.list("study_sessions", { ...eq, limit: 5000 }).catch(() => [] as Row[]),
    store.list("sr_items", { limit: 20000 }).catch(() => [] as Row[]),
    store.list("flashcards", { ...(subject ? { eq: { deck: subject } } : {}), limit: 20000 }).catch(() => [] as Row[]),
    store.list("spec_points", { ...eq, limit: 10000 }).catch(() => [] as Row[]),
  ]);
  const byCode = new Map<string, Last>(), bySkill = new Map<string, Last>();
  const put = (m: Map<string, Last>, k: string, at: unknown, kind: string) => { if (!at) return; const t = String(at); const cur = m.get(k); if (!cur || cur.at < t) m.set(k, { at: t, kind }); };
  const subjOf = new Map<string, string[]>(); // code -> subjects (for rows that carry no subject)
  for (const p of pts) subjOf.set(p.code, [...(subjOf.get(p.code) ?? []), p.subject]);
  for (const r of log) { put(byCode, `${r.subject}|${r.spec_code}`, r.created_at, r.kind); if (r.skill) put(bySkill, `${r.subject}|${r.spec_code}|${r.skill}`, r.created_at, r.kind); }
  for (const r of att) if (r.spec_code) put(byCode, `${r.subject}|${r.spec_code}`, r.created_at, "question");
  for (const r of blurts) if (r.spec_code) put(byCode, `${r.subject}|${r.spec_code}`, r.created_at, "blurt");
  for (const r of sess) if (r.spec_code) put(byCode, `${r.subject}|${r.spec_code}`, r.created_at, "study");
  for (const r of cards) if (r.spec_code && Number(r.reps ?? 0) > 0) put(byCode, `${r.deck}|${r.spec_code}`, r.updated_at, "flashcard");
  for (const r of sr) if (r.spec_code && r.last_reviewed_at) for (const s of subjOf.get(r.spec_code) ?? []) if (!subject || s === subject) put(byCode, `${s}|${r.spec_code}`, r.last_reviewed_at, "review");
  for (const p of pts) if (p.last_reviewed_at) put(byCode, `${p.subject}|${p.code}`, p.last_reviewed_at, "review");
  return { byCode, bySkill };
}

export const daysSince = (at?: string | null) => (at ? Math.floor((Date.now() - Date.parse(at)) / 864e5) : null);
export const ago = (at?: string | null) => { const d = daysSince(at); return d == null ? "never" : d === 0 ? "today" : d === 1 ? "yesterday" : `${d} days ago`; };
