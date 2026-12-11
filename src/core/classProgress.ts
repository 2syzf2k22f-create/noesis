// Where each class is up to. Topics are marked "done" (covered in class) or "current" (being taught now) on the
// spec; revision, weak-topic picks and Apollo leave alone anything not reached yet (unless it's on a test).
import { nowIso, type Row, type Store } from "./store";

const SCHOOL = ["Maths", "Further Maths", "Physics", "Economics"];
const order = (a: Row, b: Row) => Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0) || String(a.code).localeCompare(String(b.code), undefined, { numeric: true });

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

/** Set a topic's status (and everything under it). upto: also mark every earlier topic in that subject done. */
export async function setClassProgress(store: Store, o: { subject: string; code: string; status: "done" | "current" | null; upto?: boolean }) {
  const spec = (await store.list("spec_points", { eq: { subject: o.subject }, limit: 5000 }).catch(() => [] as Row[])).filter((p) => !p.deleted_at);
  const lvl = spec.some((p) => p.level === 3) ? 3 : 2;
  const heads = spec.filter((p) => p.level === lvl).sort(order);
  const idx = heads.findIndex((h) => h.code === o.code);
  const under = (code: string) => spec.filter((p) => String(p.code) === code || String(p.code).startsWith(code) && !/\d/.test(String(p.code)[code.length] ?? "") && Number(p.level) > lvl);
  const set = async (code: string, status: string | null) => { for (const p of under(code)) if ((p.class_status ?? null) !== status) await store.update("spec_points", p.id, { class_status: status, class_at: status ? nowIso() : null }); };
  if (o.upto && idx >= 0) {
    for (const h of heads.slice(0, idx)) if (h.class_status !== "done") await set(String(h.code), "done");
    for (const h of heads) if (h.class_status === "current" && h.code !== o.code) await set(String(h.code), "done"); // only one "current" per subject
  }
  await set(o.code, o.status);
  return { ok: true };
}

/** Codes covered (done or current) per subject, or null for a subject where nothing has been marked yet. */
export async function taughtCodes(store: Store) {
  const spec = (await store.list("spec_points", { limit: 10000 }).catch(() => [] as Row[])).filter((p) => !p.deleted_at);
  const out: Record<string, Set<string> | null> = {};
  for (const s of SCHOOL) { const t = spec.filter((p) => p.subject === s && p.class_status); out[s] = t.length ? new Set(t.map((p) => String(p.code))) : null; }
  return out;
}
