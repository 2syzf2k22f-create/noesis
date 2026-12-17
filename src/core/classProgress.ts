// Where each class is up to. Topics are marked "done" (covered in class) or "current" (being taught now) on the
// spec; revision, weak-topic picks and Apollo leave alone anything not reached yet (unless it's on a test).
import { nowIso, type Row, type Store } from "./store";

const SCHOOL = ["Maths", "Further Maths", "Physics", "Economics"];
// spec order is code order (3.2 before 3.10, 1.1.1 before 1.1.1a), whatever order the points were imported in
export const codeCmp = (a: string, b: string) => String(a).localeCompare(String(b), undefined, { numeric: true });
const order = (a: Row, b: Row) => codeCmp(a.code, b.code);
/** Is `a` a heading that contains `c` (3.4 contains 3.4.1 and 3.4.1a, but not 3.40)? */
export const contains = (a: string, c: string) => c.length > a.length && c.startsWith(a) && !/\d/.test(c[a.length]);

/** Per subject: the topic headings (level 3 where the spec has it, else level 2) with their class status. */
export async function classProgress(store: Store) {
  const spec = (await store.list("spec_points", { limit: 10000 }).catch(() => [] as Row[])).filter((p) => !p.deleted_at && (!p.optional || p.chosen));
  return SCHOOL.map((subject) => {
    const pts = spec.filter((p) => p.subject === subject);
    const lvl = pts.some((p) => p.level === 3) ? 3 : 2;
    const heads = pts.filter((p) => p.level === lvl).sort(order).map((p) => ({ code: String(p.code), title: String(p.title ?? ""), status: (p.class_status as string | null) ?? null, parent: String(pts.find((h) => h.level === lvl - 1 && String(p.code).startsWith(String(h.code)))?.title ?? "") }));
    const current = heads.filter((h) => h.status === "current").map((h) => h.code);
    return { subject, level: lvl, heads, current, done: heads.filter((h) => h.status === "done").length, started: heads.some((h) => h.status) };
  });
}

/** Set a topic's status (and everything under it). The code can be at any depth (a heading, a subtopic or one
 *  statement). upto: everything earlier in the spec is marked done and the headings it sits in become current. */
export async function setClassProgress(store: Store, o: { subject: string; code: string; status: "done" | "current" | null; upto?: boolean }) {
  const spec = (await store.list("spec_points", { eq: { subject: o.subject }, limit: 5000 }).catch(() => [] as Row[])).filter((p) => !p.deleted_at && Number(p.level) >= 2);
  const code = String(o.code);
  const want = new Map<string, string | null>(); // id -> status
  for (const p of spec) {
    const c = String(p.code);
    if (c === code || contains(code, c)) want.set(p.id, o.status);
    else if (o.upto && o.status === "current" && contains(c, code)) want.set(p.id, "current");
    else if (o.upto && o.status === "current" && codeCmp(c, code) < 0) want.set(p.id, "done");
    else if (o.upto && o.status === "current" && p.class_status === "current") want.set(p.id, null); // only one place "current" per subject
  }
  for (const p of spec) {
    const st = want.has(p.id) ? want.get(p.id)! : undefined;
    if (st === undefined || (p.class_status ?? null) === st) continue;
    await store.update("spec_points", p.id, { class_status: st, class_at: st ? nowIso() : null });
  }
  return { ok: true };
}

/** Codes covered (done or current) per subject, or null for a subject where nothing has been marked yet. */
export async function taughtCodes(store: Store) {
  const spec = (await store.list("spec_points", { limit: 10000 }).catch(() => [] as Row[])).filter((p) => !p.deleted_at);
  const out: Record<string, Set<string> | null> = {};
  for (const s of SCHOOL) { const t = spec.filter((p) => p.subject === s && p.class_status); out[s] = t.length ? new Set(t.map((p) => String(p.code))) : null; }
  return out;
}
