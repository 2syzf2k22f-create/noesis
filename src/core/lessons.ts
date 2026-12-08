// Chunked lessons: a topic becomes an ordered list of chunks (one per spec statement, in spec order, which is
// broadly the order things build on each other). Apollo teaches ONE chunk at a time, checks understanding,
// and only moves on when Reg shows he's got it. Revise mode asks first and only teaches the gaps; exam mode
// works through exam-style questions. Progress is saved, so a lesson resumes exactly where it stopped.
import { nowIso, type Row, type Store } from "./store";

export type ScopeItem = { skill: string; example?: string };
export type Chunk = { code: string | null; title: string; text: string; status: "todo" | "learning" | "understood" | "shaky" | "skipped"; checks: number; right: number; confidence?: number | null; scope?: ScopeItem[]; covered?: string[]; covered_at?: Record<string, string> };
export const MODES = ["teach", "revise", "exam", "teachback"] as const;
const natural = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });

/** Spec statements for a topic: by code prefix (e.g. "1.02") or by words in the topic/heading. */
export async function chunksFor(store: Store, subject: string, topic: string, codes: string[] = []): Promise<Chunk[]> {
  const pts = (await store.list("spec_points", { eq: { subject }, limit: 5000 }).catch(() => [] as Row[])).filter((p) => !p.deleted_at && !(p.optional && !p.chosen));
  const words = topic.toLowerCase().split(/[^a-z0-9.]+/).filter((w) => w.length > 2);
  const codeLike = /^\d+(\.\d+)*[a-z]?$/i.test(topic.trim()) ? [topic.trim()] : [];
  const want = [...codes, ...codeLike];
  let hits = want.length ? pts.filter((p) => want.some((c) => p.code === c || String(p.code).startsWith(c))) : [];
  if (!hits.length && words.length) {
    // a heading that matches the topic brings its whole section
    const heads = pts.filter((p) => p.level < 4 && words.every((w) => `${p.title ?? ""} ${p.text ?? ""}`.toLowerCase().includes(w)));
    if (heads.length) hits = pts.filter((p) => heads.some((h) => String(p.code).startsWith(String(h.code)) && p.code !== h.code));
    if (!hits.length) hits = pts.filter((p) => p.level === 4 && words.filter((w) => `${p.title ?? ""} ${p.text ?? ""}`.toLowerCase().includes(w)).length >= Math.min(2, words.length));
  }
  return hits.filter((p) => p.level === 4 || !pts.some((q) => q !== p && String(q.code).startsWith(String(p.code)) && q.level > p.level))
    .sort((a, b) => natural(String(a.code), String(b.code))).slice(0, 40)
    .map((p) => ({ code: p.code, title: p.title ?? p.code, text: String(p.text ?? p.title ?? "").slice(0, 900), status: "todo", checks: 0, right: 0, confidence: p.confidence ?? null, scope: Array.isArray(p.exam_scope) ? p.exam_scope : undefined, covered: [] }));
}

export async function createLesson(store: Store, b: { subject: string; topic: string; codes?: string[]; mode?: string; level?: string; plan_item_id?: string | null }) {
  const chunks = await chunksFor(store, b.subject, b.topic, b.codes ?? []);
  const mode = (MODES as readonly string[]).includes(String(b.mode)) ? String(b.mode) : "teach";
  // revise mode: weakest first; teach mode keeps spec order (prerequisites first)
  if (mode === "revise") chunks.sort((a, c) => (a.confidence ?? 3) - (c.confidence ?? 3));
  if (chunks[0]) chunks[0].status = "learning";
  return store.insert("lessons", { subject: b.subject, topic: b.topic, mode, level: b.level ?? "a-level", codes: b.codes ?? [], chunks, idx: 0, status: "active", minutes: 0, plan_item_id: b.plan_item_id ?? null, updated_at: nowIso() });
}

/** Move through a lesson. understood -> next chunk (+1 spec confidence after a clean check); shaky -> stays,
 *  marked for revisit; back/skip/goto for navigation. Returns the updated lesson. */
/** Match what Apollo says he covered to the saved exam-scope items: by number ("2"), exact text, or close wording. */
export function matchScope(scope: ScopeItem[], said: string[]): string[] {
  const n = (t: string) => t.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  const words = (t: string) => new Set(n(t).split(" ").filter((w) => w.length > 3));
  const out: string[] = [];
  for (const raw of said) {
    const t = raw.trim(); const num = /^#?(\d+)$/.exec(t);
    if (num) { const it = scope[Number(num[1]) - 1]; if (it) out.push(it.skill); continue; }
    const exact = scope.find((x) => n(x.skill) === n(t) || n(x.skill).startsWith(n(t)) || n(t).startsWith(n(x.skill)));
    if (exact) { out.push(exact.skill); continue; }
    // closest by shared key words (at least half of the shorter one's words)
    const w = words(t); let best: ScopeItem | null = null, score = 0;
    for (const x of scope) { const xw = words(x.skill); const common = [...w].filter((k) => xw.has(k)).length; const sc = common / Math.max(1, Math.min(w.size, xw.size)); if (sc > score) { score = sc; best = x; } }
    if (best && score >= 0.5) out.push(best.skill);
  }
  return out;
}
export async function stepLesson(store: Store, id: string, a: { action: "understood" | "shaky" | "back" | "skip" | "goto" | "check"; idx?: number; correct?: boolean; note?: string; chunks?: Chunk[]; covered?: string[]; force?: boolean }) {
  const L = await store.get("lessons", id);
  if (!L) throw new Error("lesson not found");
  const chunks: Chunk[] = a.chunks ?? (Array.isArray(L.chunks) ? L.chunks : []);
  let idx = Math.min(Number(L.idx ?? 0), Math.max(0, chunks.length - 1));
  const cur = chunks[idx];
  if (a.action === "check" && cur) { cur.checks++; if (a.correct) cur.right++; }
  const got = cur && a.covered?.length ? matchScope(cur.scope ?? [], a.covered) : [];
  if (cur && got.length) cur.covered = [...new Set([...(cur.covered ?? []), ...got])];
  if (cur && got.length) cur.covered_at = { ...(cur.covered_at ?? {}), ...Object.fromEntries(got.map((g) => [g, nowIso()])) };
  // log it: when each statement / exam-scope skill was last practised drives what comes back later
  if (cur?.code && (a.action === "check" || a.action === "understood" || got.length)) {
    const { logPractice } = await import("./practice");
    if (got.length) for (const sk of got) await logPractice(store, { subject: String(L.subject), code: cur.code, skill: sk, kind: "lesson", correct: a.correct ?? true });
    else await logPractice(store, { subject: String(L.subject), code: cur.code, kind: a.action === "check" ? "check" : "lesson", correct: a.correct ?? null });
  }
  // the exam scope must be covered before a chunk counts as understood (Reg's own "Understood" click forces it)
  const missing = cur?.scope?.filter((x) => !(cur.covered ?? []).includes(x.skill)) ?? [];
  if (a.action === "understood" && cur && missing.length && !a.force) {
    await store.update("lessons", id, { chunks, updated_at: nowIso() });
    return { ...L, chunks, idx, status: String(L.status), blocked: true, uncovered: missing.map((x) => x.skill) };
  }
  if (a.action === "understood" && cur) {
    cur.status = "understood";
    if (cur.code) {
      const p = (await store.list("spec_points", { eq: { subject: L.subject, code: cur.code }, limit: 1 }).catch(() => [] as Row[]))[0];
      if (p) await store.update("spec_points", p.id, { confidence: Math.min(5, Math.max(Number(p.confidence ?? 2) + (cur.right >= cur.checks ? 1 : 0), 3)), last_reviewed_at: nowIso() }).catch(() => null);
    }
    idx = chunks.findIndex((c, i) => i > idx && c.status !== "understood" && c.status !== "skipped");
    if (idx < 0) idx = chunks.findIndex((c) => c.status === "shaky");
  }
  if (a.action === "shaky" && cur) { cur.status = "shaky"; if (cur.code) { const p = (await store.list("spec_points", { eq: { subject: L.subject, code: cur.code }, limit: 1 }).catch(() => [] as Row[]))[0]; if (p && Number(p.confidence ?? 3) > 2) await store.update("spec_points", p.id, { confidence: 2 }).catch(() => null); } }
  if (a.action === "skip" && cur) { cur.status = "skipped"; idx = Math.min(chunks.length - 1, idx + 1); }
  // just looking at a chunk and leaving it (no checks, nothing covered) puts it back to "not started"
  if ((a.action === "back" || a.action === "goto") && cur && cur.status === "learning" && !cur.checks && !(cur.covered ?? []).length) cur.status = "todo";
  if (a.action === "back") idx = Math.max(0, idx - 1);
  if (a.action === "goto" && a.idx != null) idx = Math.max(0, Math.min(chunks.length - 1, a.idx));
  const done = idx < 0 || chunks.every((c) => c.status === "understood" || c.status === "skipped");
  if (!done && chunks[idx] && chunks[idx].status === "todo") chunks[idx].status = "learning";
  await store.update("lessons", id, { chunks, idx: done ? chunks.length : idx, status: done ? "done" : "active", updated_at: nowIso(), ...(a.note ? { summary: `${L.summary ? `${L.summary}\n` : ""}${a.note}`.slice(-4000) } : {}) });
  return { ...L, chunks, idx: done ? chunks.length : idx, status: done ? "done" : "active" };
}

/** The rules Apollo follows inside a lesson, plus exactly where Reg is. Sent as page context with each message. */
export function lessonContext(L: Row) {
  const chunks: Chunk[] = L.chunks ?? [];
  const i = Number(L.idx ?? 0), cur = chunks[i];
  const done = chunks.filter((c) => c.status === "understood").map((c) => c.code ?? c.title);
  const shaky = chunks.filter((c) => c.status === "shaky").map((c) => c.code ?? c.title);
  const mode = String(L.mode);
  const how = mode === "teachback"
    ? "TEACH-BACK mode: Reg explains the chunk to YOU (often by voice) as if teaching a classmate. Don't teach first. Grade his explanation against the exact wording AND every exam-scope item: what was right, what was missing or wrong, a score out of 10, then ask him to fix the gaps in one more go. When his explanation covers it, lesson_step understood (with covered)."
    : mode === "revise"
    ? "REVISE mode: retrieval first. Open the chunk with ONE recall question (no teaching yet). If he gets it right and can explain why, praise briefly and call lesson_step understood. If not, find the exact gap and teach only that, then check again."
    : mode === "exam"
      ? "EXAM mode: one exam-style question at a time on this chunk, with marks [n]. Mark his answer strictly like a mark scheme (say which marking points he got), show the model answer, then lesson_step understood if he scored at least 70%, else shaky and give a similar question."
      : "TEACH mode: teach ONLY this chunk in small steps: intuition first (an analogy or picture), then the key idea, then ONE worked example with a fresh context and fresh numbers you invent (not the textbook-standard one, and not one already used in this chat or his revision pages/videos) (use ```steps). Keep each message short (under ~180 words). End EVERY message with ONE check question for him to answer. Don't continue until he answers.";
  return [
    `LESSON ${L.id} · ${L.subject}: ${L.topic} · ${mode} mode · level ${L.level ?? "A-level"} · chunk ${Math.min(i + 1, chunks.length)} of ${chunks.length}`,
    cur ? `CURRENT CHUNK [${cur.code ?? "-"}] ${cur.title}\nExact spec wording: "${cur.text}"\n${cur.scope?.length ? `EXAM SCOPE (what exam questions on this actually ask; teach AND check every item). His checklist on screen ticks only when you call lesson_step, so THE MOMENT he answers a check on an item correctly (or explains it properly), call lesson_step with action "check", correct true and covered ["<item number>"] (e.g. covered ["3"]) in that same reply, before moving on to the next item. Never just say it's done without the call. Items: ${cur.scope.map((x, i) => `${i + 1}. ${(cur.covered ?? []).includes(x.skill) ? `✓ done${cur.covered_at?.[x.skill] ? ` ${cur.covered_at[x.skill].slice(0, 10)}` : ""}` : "☐"} ${x.skill}${x.example ? ` (e.g. ${x.example})` : ""}`).join("; ")}` : `No exam scope saved for this statement yet: FIRST list what exam questions on it typically ask, including things that follow from it but aren't in the wording (consequences, standard follow-on parts, common traps), save it with set_exam_scope, then teach and check each item.`}` : chunks.length ? "All chunks are done: give a short end-of-topic quiz (```quiz, 4 questions mixing all chunks), then a 5-line summary, then call lesson_step with action \"note\" to save the summary." : `No spec statements were found for this topic. First propose 5-10 chunks (small ideas in a sensible teaching order) and save them with lesson_set_chunks, then start chunk 1.`,
    done.length ? `Already understood: ${done.join(", ")}` : "",
    shaky.length ? `Shaky (come back to these): ${shaky.join(", ")}` : "",
    how,
    "CHECK QUESTIONS: never put the equation or method he needs in the question itself; add a \`\`\`hint block (hints from gentle to strong separated by ---, the last one may give the equation) so he only sees it if he's stuck.",
    "CHECK FORMATS: vary how you check (never only open questions): \`\`\`match (graphs to equations/features with \"plot: y = ...\", terms to definitions), \`\`\`order (method steps), \`\`\`cloze (key sentences/definitions), \`\`\`label (a real diagram via find_images), \`\`\`quiz, plus exam-style questions he answers in writing or with a photo of his working. Pick the format that fits the chunk (graphs -> match, processes -> order, definitions -> cloze, diagrams -> label).",
    "PREREQUISITES: if he struggles because of an earlier idea this chunk depends on (e.g. surds or index laws under quadratics), ASK him first (\"Want a 2-minute check on X first?\") and only do it if he says yes.",
    "Always: never dump the whole topic. When his answer shows he understands, call lesson_step(lesson_id, \"understood\") and then introduce the next chunk in one or two lines. If his answer shows a misconception, name it kindly, log it with the create tool on mistakes (subject, spec_code, what, fix), call lesson_step(\"shaky\"), and re-explain a different way (different analogy, a diagram via ```mermaid/```svg/```plot, or a simpler worked example). Use ```quiz for quick multiple-choice checks and ```plot / ```chart / ```mermaid / ```svg for visuals whenever a picture helps. If he sends a photo of his working, mark it line by line. When he asks, make flashcards for the chunk (create on flashcards with deck = subject, spec_code).",
  ].filter(Boolean).join("\n");
}

/** Queue Apollo to map the exam scope of statements that don't have one yet, in batches: statements on
 *  upcoming tests first (soonest first), then weakest. One batch at a time; returns how many were queued. */
export async function queueScopeMapping(store: Store, batch = 15) {
  const jobs = await store.list("jobs", { order: { col: "created_at", asc: false }, limit: 100 });
  if (jobs.some((j) => j.input?.scope_mapping && ["queued", "running"].includes(j.status))) return 0;
  const tests = (await store.list("upcoming_tests", { limit: 100 }).catch(() => [] as Row[])).filter((t) => !t.deleted_at && t.status === "upcoming");
  // the database returns at most 1000 rows a call: read test subjects first, then each subject, so nothing is cut off
  const subjects = [...new Set([...tests.map((t) => String(t.subject)), "Maths", "Further Maths", "Physics", "Economics"])];
  const pts: Row[] = [];
  for (const sj of subjects) pts.push(...(await store.list("spec_points", { eq: { subject: sj, level: 4 }, isNull: ["exam_scope"], limit: 1000 })).filter((p) => !p.deleted_at && !(p.optional && !p.chosen)));
  if (!pts.length) return 0;
  const topics = await store.list("upcoming_test_topics", { limit: 2000 }).catch(() => [] as Row[]);
  const soon = (p: Row) => { let best = 9e9; for (const t of tests) if (t.subject === p.subject) for (const tp of topics.filter((x) => x.test_id === t.id)) for (const c of tp.spec_codes ?? []) if (String(p.code).startsWith(c)) best = Math.min(best, Date.parse(String(t.date))); return best; };
  const pick = pts.sort((a, b) => soon(a) - soon(b) || Number(a.confidence ?? 3) - Number(b.confidence ?? 3) || String(a.code).localeCompare(String(b.code), undefined, { numeric: true })).slice(0, batch);
  const conv = await store.insert("conversations", { title: "Mapping exam scope", space: "study:scope", pinned: false, deleted_at: null, updated_at: nowIso() });
  await store.insert("jobs", { kind: "apollo_bg", status: "queued", ui_actions: [], output: null, conversation_id: conv.id, input: { conversation_id: conv.id, model_pref: "sonnet", mode: "chat", scope_mapping: true,
    text: `[Background task, not typed by Reg] For each spec statement below, work out what exam questions on it actually ask (his boards: Maths/Further Maths OCR, Physics AQA, Economics Pearson Edexcel), INCLUDING things that follow from it but aren't in the wording (standard follow-on parts, typical question types, traps), BUT only what that board's real exams ask about THIS statement: nothing from other statements, later topics, the other board or beyond A-level. If unsure an item is examined, leave it out. Example: completing the square -> write in (x+p)^2+q form; turning point and whether max or min; line of symmetry; range of the function; solving by completing the square. Where examiner reports (search the board's reports with WebSearch when you can) show common ways students lose marks on it, add those as items with trap: true. Save 3-8 items for each with set_exam_scope (one call per statement). No reply needed beyond one line.\n${pick.map((p) => `- ${p.subject} ${p.code}: ${String(p.text ?? p.title ?? "").slice(0, 300)}`).join("\n")}` } });
  return pick.length;
}
