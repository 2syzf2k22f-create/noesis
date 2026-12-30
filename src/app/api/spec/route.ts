import { connection, type NextRequest } from "next/server";
import { storeOr503 } from "@/core/api";
import { nowIso } from "@/core/store";
import { priority, reviewDue, specWithEvidence } from "@/core/spec";

/** School > Spec: statements (with evidence) for a subject, or the top priorities across subjects. */
export async function GET(req: NextRequest) {
  await connection();
  const s = storeOr503();
  if (s instanceof Response) return s;
  const subject = req.nextUrl.searchParams.get("subject") ?? undefined;
  if (req.nextUrl.searchParams.get("view") === "scope" && subject) { // one statement's exam scope (loaded when opened)
    const code = req.nextUrl.searchParams.get("code") ?? "";
    const p = (await s.list("spec_points", { eq: { subject, code }, limit: 1 }))[0];
    const logs = await s.list("practice_log", { eq: { subject, spec_code: code }, limit: 2000 }).catch(() => [] as Record<string, unknown>[]);
    const lastFor = (sk: string) => logs.filter((l) => l.skill === sk).map((l) => String(l.created_at)).sort().pop() ?? null;
    return Response.json({ scope: Array.isArray(p?.exam_scope) ? p.exam_scope.map((x: { skill: string }) => ({ ...x, last_at: lastFor(x.skill) })) : [], title: p?.title ?? null, text: p?.text ?? null, notes: p?.notes ?? null, parent: p?.parent_code ? (await s.list("spec_points", { eq: { subject, code: p.parent_code }, limit: 1 }))[0]?.title ?? null : null });
  }
  if (req.nextUrl.searchParams.get("view") === "notes" && subject) {
    const code = req.nextUrl.searchParams.get("code") ?? "";
    const links = (await s.list("note_links", { eq: { subject }, limit: 3000 }).catch(() => [])).filter((l) => l.spec_code !== "GENERAL" && code.startsWith(String(l.spec_code))).slice(0, 40).sort((a, b) => (b.source === "teacher" ? 1 : 0) - (a.source === "teacher" ? 1 : 0));
    const titles = new Map<string, string>();
    for (const id of new Set(links.map((l) => l.note_id))) { const n = await s.get("notes", id).catch(() => null); if (n) titles.set(id, n.title); }
    return Response.json({ links: links.map((l) => ({ ...l, title: titles.get(l.note_id) ?? null })) });
  }
  if (req.nextUrl.searchParams.get("view") === "meta") {
    // the topic he's on in each subject, and (for ?review=YYYY-MM-DD) the ratings he made that day to re-check
    const st = await s.get("settings", "main").catch(() => null);
    const day = req.nextUrl.searchParams.get("review");
    const batch = day ? (await s.list("spec_ratings", { eq: { rated_on: day }, limit: 1000 }).catch(() => [])).filter((x) => !x.reviewed_at) : [];
    return Response.json({ current: st?.data?.current_topics ?? {}, review: batch });
  }
  const rows = await specWithEvidence(s, subject);
  const view = req.nextUrl.searchParams.get("view");
  if (view === "weak") {
    const live = rows.filter((r) => r.level === 4 && !(r.optional && !r.chosen));
    return Response.json({ weak: live.sort((a, b) => priority(b) - priority(a)).slice(0, Number(req.nextUrl.searchParams.get("limit") ?? 12)),
      due: live.filter((r) => r.confidence != null && reviewDue(r) <= Date.now()).sort((a, b) => reviewDue(a) - reviewDue(b)).slice(0, 30) });
  }
  // the page doesn't show the exam-scope lists: send only how many items each has (keeps the response small)
  return Response.json({ rows: rows.map(({ exam_scope, embedding: _e, ...r }) => { void _e; return { ...r, scope_items: Array.isArray(exam_scope) ? exam_scope.length : 0 }; }) });
}

/** POST {id, confidence?, reviewed?} or {subject, code, chosen} (applies to that option's whole subtree). */
export async function POST(req: Request) {
  const s = storeOr503();
  if (s instanceof Response) return s;
  const b = await req.json().catch(() => ({}));
  if (b.current && b.current.subject) { // set (or clear with code null) the topic he's currently on
    const st = await s.get("settings", "main").catch(() => null);
    const cur = { ...(st?.data?.current_topics ?? {}) };
    if (b.current.code) cur[b.current.subject] = { code: b.current.code, since: nowIso() }; else delete cur[b.current.subject];
    await s.update("settings", "main", { data: { ...(st?.data ?? {}), current_topics: cur } });
    return Response.json({ ok: true, current: cur });
  }
  if (typeof b.chosen === "boolean" && b.subject && b.code) {
    const rows = await s.list("spec_points", { eq: { subject: b.subject }, limit: 10000 });
    for (const r of rows) if (r.code === b.code || String(r.code).startsWith(`${b.code}.`) || String(r.code).startsWith(b.code)) await s.update("spec_points", r.id, { chosen: b.chosen });
    return Response.json({ ok: true });
  }
  if (!b.id) return Response.json({ error: "id needed" }, { status: 400 });
  const patch: Record<string, unknown> = {};
  if (b.confidence === null || (Number.isInteger(b.confidence) && b.confidence >= 1 && b.confidence <= 5)) patch.confidence = b.confidence;
  if (b.reviewed || "confidence" in patch) patch.last_reviewed_at = nowIso();
  await s.update("spec_points", b.id, patch);
  if (typeof patch.confidence === "number") { // keep the rating so it can be re-checked in a month
    const p = await s.get("spec_points", b.id);
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
    if (p) {
      // re-rating the same statement on the same day replaces that day's rating
      for (const o of await s.list("spec_ratings", { eq: { point_id: b.id, rated_on: today }, limit: 20 }).catch(() => [])) await s.remove("spec_ratings", o.id);
      await s.insert("spec_ratings", { point_id: b.id, subject: p.subject, spec_code: p.code, confidence: patch.confidence, rated_on: today, reviewed_at: null, review_of: b.review_of ?? null }).catch(() => null);
    }
    if (b.review_of) await s.update("spec_ratings", b.review_of, { reviewed_at: nowIso() }).catch(() => null);
  }
  if (b.keep_rating_of) await s.update("spec_ratings", b.keep_rating_of, { reviewed_at: nowIso() }).catch(() => null);
  return Response.json({ ok: true });
}
