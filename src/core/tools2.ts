// Apollo's newer powers: chunked lessons, the revision timetable, documents with real pictures, picture
// search, running code for exact answers, timers. Kept separate from tools.ts (which spreads these in).
import { z } from "zod";
import { nowIso, type Row, type Store } from "./store";
import { coverage } from "./searchTerms";

type Ctx = { store: Store; jobId?: string | null; actor?: string };
type Def = { name: string; description: string; input: z.ZodRawShape; run: (ctx: Ctx, a: any) => Promise<unknown> }; // eslint-disable-line @typescript-eslint/no-explicit-any
async function ui(ctx: Ctx, action: object) {
  if (!ctx.jobId) return;
  const job = await ctx.store.get("jobs", ctx.jobId);
  if (job) await ctx.store.update("jobs", ctx.jobId, { ui_actions: [...(job.ui_actions ?? []), action] });
}
const logIt = (ctx: Ctx, tool: string, table: string | null, id: string | null, after: object | null) => ctx.store.insert("action_log", { job_id: ctx.jobId ?? null, actor: ctx.actor ?? "apollo", tool, table_name: table, row_id: id, before: null, after, undone_at: null }).catch(() => null);

const figure = z.object({ query: z.string().max(200).optional().describe("search words for a real picture/diagram"), url: z.string().max(2000).optional(), caption: z.string().max(300).optional(), credit: z.string().max(300).optional(), width: z.enum(["small", "medium", "full"]).optional(), side: z.enum(["left", "right", "center"]).optional() });
const section = z.object({ heading: z.string().max(200).optional(), body: z.string().max(20000).optional().describe("Markdown: lists, tables, $maths$, ```mermaid/```chart/```plot diagrams"), figure: figure.nullable().optional(), layout: z.enum(["text", "two-column", "figure-left", "figure-right", "callout"]).optional(), notes: z.string().max(4000).optional().describe("slides: narration read aloud in Play as video"), level: z.number().int().min(1).max(3).optional(), page_break: z.boolean().optional() });

export const TOOLS2: Def[] = [
  {
    name: "save_revision_page",
    description: "Create or replace a full revision page for a topic (School > Revision pages). Cover EVERY spec statement in the topic and every exam-scope item (get_spec first), in spec order, one section per subtopic. Each section body is Markdown and should have: clear explanation, definitions (```definition), diagrams/graphs (```svg with labelled axes, ```plot, ```mermaid), equations in LaTeX, worked examples, ```exam technique / ```tip, ```mistake, and 1-3 exam-style practice questions each followed by ```answer (mark scheme as marking points with [1] each + a model answer). Ground it in his teachers' pages and the board's mark-scheme language.",
    input: { subject: z.enum(["Maths", "Further Maths", "Physics", "Economics"]), topic: z.string().max(200), spec_code: z.string().max(30).optional(), summary: z.string().max(600).optional(), sections: z.array(z.object({ heading: z.string().max(200), codes: z.array(z.string().max(30)).max(20).optional(), body: z.string().max(60000) })).min(1).max(40), id: z.string().optional().describe("to replace an existing page") },
    async run(ctx, a) {
      const codes = [...new Set(a.sections.flatMap((x: { codes?: string[] }) => x.codes ?? []))];
      const row = { subject: a.subject, topic: a.topic, spec_code: a.spec_code ?? null, summary: a.summary ?? null, sections: a.sections, spec_codes: codes, updated_at: nowIso(), deleted_at: null };
      const ex = a.id ? await ctx.store.get("revision_pages", a.id) : (await ctx.store.list("revision_pages", { eq: { subject: a.subject }, limit: 500 }).catch(() => [] as Row[])).find((p) => !p.deleted_at && (a.spec_code ? p.spec_code === a.spec_code : p.topic === a.topic));
      const saved = ex ? await ctx.store.update("revision_pages", ex.id, row) : await ctx.store.insert("revision_pages", row);
      return { id: saved?.id, sections: a.sections.length, statements: codes.length, link: `/s/school/revisionpages?page=${saved?.id}` };
    },
  },
  {
    name: "search_past_papers",
    description: "Search REAL past papers for all his subjects: AQA Physics (7408/7407), OCR A Maths (H240), OCR A Further Maths (Y540-Y545) and Pearson Edexcel A Economics (9EC0), specimen to 2025. Each result is a real question with its official mark scheme and the examiners' comments on how students answered. Use it whenever you teach, test, mark, write questions, flashcards or revision material, or prepare him for a test in any of these subjects: to show how a topic is actually examined, to mark his answers against real mark-scheme wording, and to warn him about the mistakes examiners report. Filter by spec code prefix (e.g. '3.4.1'), topic words, or paper/year. Always pass subject. Cite as e.g. 'AQA June 2019 7408/1 Q03' or 'OCR June 2023 H240/02 Q5'.",
    input: { subject: z.enum(["Physics", "Maths", "Further Maths", "Economics"]).optional(), query: z.string().max(300).optional().describe("words to find in the question / mark scheme"), spec_code: z.string().max(30).optional().describe("spec code or prefix, e.g. 3.5.1"), paper: z.string().max(60).optional().describe("e.g. 7408/1, H240/03, Y542, 9EC0/01"), year: z.string().max(30).optional().describe("e.g. June 2019"), limit: z.number().int().min(1).max(12).optional(), with_answers: z.boolean().optional().describe("include mark scheme + examiner comments (default true); set false when giving him the question to attempt") },
    async run(ctx, a) {
      const rows = (await ctx.store.list("questions", { eq: { source: "past paper" }, limit: 5000 }).catch(() => [] as Row[])).filter((q) => !q.deleted_at);
      const query = (a.query ?? "").trim();
      const hit = rows.map((q) => {
        if (a.subject && String(q.subject ?? "Physics") !== a.subject) return null;
        if (a.spec_code && !String(q.spec_code ?? "").startsWith(a.spec_code.replace(/[a-z]$/, "").split(".").slice(0, 3).join("."))) return null;
        if (a.paper && !String(q.paper ?? "").includes(a.paper)) return null;
        if (a.year && !String(q.year ?? "").toLowerCase().includes(a.year.toLowerCase())) return null;
        // Abbreviations and same-meaning wording count ("XED" finds "cross elasticity of demand").
        const score = query ? coverage(`${q.question} ${q.mark_scheme ?? ""} ${q.topic ?? ""}`, query) : 1;
        return score >= (query ? 0.5 : 0) ? { q, score: score + (Number(q.marks) || 0) / 100 } : null;
      }).filter(Boolean) as { q: Row; score: number }[];
      hit.sort((x, y) => y.score - x.score);
      const show = a.with_answers !== false;
      return { found: hit.length, results: hit.slice(0, a.limit ?? 5).map(({ q }) => ({ ref: `${q.board ?? "AQA"} ${q.year} ${q.paper} Q${q.number}`, marks: q.marks, topic: q.topic, spec_code: q.spec_code, question: String(q.question).slice(0, 4000), ...(show ? { mark_scheme: String(q.mark_scheme ?? "").slice(0, 4000), examiners_comments: String(q.examiner_report ?? "").slice(0, 2000) } : {}) })) };
    },
  },
  {
    name: "log_practice",
    description: "Record that Reg just practised / was tested on / learnt a spec statement (and optionally one exam-scope skill of it): a quiz or check question in chat, a teach-back, explaining it to him, a worked question. Call it EVERY time he answers something about a statement outside a lesson (lessons log themselves via lesson_step). This is what 'last practised' and bringing back stale topics run on.",
    input: { items: z.array(z.object({ subject: z.enum(["Maths", "Further Maths", "Physics", "Economics"]), code: z.string().max(30), skill: z.string().max(400).optional().describe("exam-scope item text, if it was one"), kind: z.enum(["quiz", "check", "teach_back", "question", "notes", "other"]), correct: z.boolean().optional() })).min(1).max(30) },
    async run(ctx, a) {
      const { logPractice } = await import("./practice");
      const { matchScope } = await import("./lessons");
      for (const it of a.items) {
        let skill = it.skill ?? null;
        if (skill) { const p = (await ctx.store.list("spec_points", { eq: { subject: it.subject, code: it.code }, limit: 1 }).catch(() => [] as Row[]))[0]; skill = matchScope(Array.isArray(p?.exam_scope) ? p.exam_scope : [], [skill])[0] ?? skill; }
        await logPractice(ctx.store, { subject: it.subject, code: it.code, skill, kind: it.kind, correct: it.correct ?? null });
      }
      return { logged: a.items.length };
    },
  },
  {
    name: "lesson_step",
    description: "Move Reg's open lesson on: understood (he showed he gets the current chunk -> next chunk), shaky (misconception: stay and re-teach), check (record a check answer: correct true/false), back, skip, note (save a summary line).",
    input: { lesson_id: z.string(), action: z.enum(["understood", "shaky", "check", "back", "skip", "note"]), correct: z.boolean().optional(), note: z.string().max(1000).optional(), covered: z.array(z.string()).max(30).optional().describe("exam-scope items he has now shown he can do: their numbers from the checklist (e.g. [\"2\",\"4\"]) or their text. Call with action check as soon as he gets each one, so his on-screen checklist ticks") },
    async run(ctx, a) {
      const { stepLesson } = await import("./lessons");
      const L = await stepLesson(ctx.store, a.lesson_id, { action: a.action === "note" ? "check" : a.action, correct: a.correct, note: a.note, covered: a.covered });
      if ((L as { blocked?: boolean }).blocked) return { blocked: true, still_to_cover: (L as { uncovered?: string[] }).uncovered, note: "Not moved on: teach and check these exam-scope items first." };
      const cur = (L.chunks ?? [])[L.idx];
      const left = (cur?.scope ?? []).map((x: { skill: string }, i: number) => ((cur.covered ?? []).includes(x.skill) ? null : `${i + 1}. ${x.skill}`)).filter(Boolean);
      return { scope_left: left, idx: L.idx, of: (L.chunks ?? []).length, status: L.status, next_chunk: cur ? { code: cur.code, title: cur.title, text: cur.text } : null };
    },
  },
  {
    name: "set_exam_scope",
    description: "Save what exam questions on a spec statement actually ask, beyond its wording: standard follow-on parts, consequences, typical question types, traps (e.g. completing the square -> vertex form, turning point and max/min, line of symmetry, range, solving). 3-8 items, each {skill, example?}. Used by lessons, questions, flashcards and test revision so nothing commonly examined is missed. Stay within this statement on his board's exams: no content from other statements, later topics or beyond A-level.",
    input: { subject: z.string(), code: z.string(), items: z.array(z.object({ skill: z.string().max(200), example: z.string().max(300).optional(), trap: z.boolean().optional().describe("a common way students lose marks (examiner reports)") })).min(1).max(12) },
    async run(ctx, a) {
      const p = (await ctx.store.list("spec_points", { eq: { subject: a.subject, code: a.code }, limit: 1 }))[0];
      if (!p) return { error: "no such statement" };
      await ctx.store.update("spec_points", p.id, { exam_scope: a.items, exam_scope_at: nowIso() });
      // open lessons on this statement pick it up straight away
      for (const L of await ctx.store.list("lessons", { eq: { subject: a.subject, status: "active" }, limit: 50 })) {
        const ch = (L.chunks ?? []) as { code: string; scope?: unknown }[]; let hit = false;
        for (const c of ch) if (c.code === a.code) { c.scope = a.items; hit = true; }
        if (hit) await ctx.store.update("lessons", L.id, { chunks: ch, updated_at: nowIso() });
      }
      return { saved: a.items.length };
    },
  },
  {
    name: "apply_knock_on",
    description: "After ANY change to Reg's schedule or life (a new event or meeting, a cancelled lesson, illness, a trip, a moved workout, a new test or deadline), run this: it moves revision sessions that now clash, then you handle the rest yourself (reminders, workouts, meals, homework, test revision) where it helps him. Returns what moved.",
    input: {},
    async run(ctx) { const { resolveClashes } = await import("./revision"); const moved = await resolveClashes(ctx.store); if (moved.length) await ui(ctx, { type: "reload" }); return { moved }; },
  },
  {
    name: "add_to_note",
    description: "Add something to one of Reg's note pages (OneNote-style): a box of Markdown that can contain a diagram (```svg drawn by you: clean, labelled axes and curves, equilibrium points marked unless told otherwise), a graph (```plot), a chart, a mermaid diagram, a table, a worked example, or a picture (image_url, e.g. from find_images). Placed below what's there unless x,y are given (page is 1100 wide).",
    input: { note_id: z.string(), content: z.string().max(40000).optional(), image_url: z.string().max(3000).optional(), x: z.number().min(0).max(1100).optional(), y: z.number().min(0).optional(), width: z.number().min(80).max(1100).optional() },
    async run(ctx, a) {
      const n = await ctx.store.get("notes", a.note_id);
      if (!n) return { error: "no such note" };
      const { canvasText, emptyCanvas } = await import("../ui/noteCanvasModel");
      const cv = (n.canvas as { elements: { id: string; type: string; x: number; y: number; w: number; h?: number; content?: string; src?: string }[]; strokes: { pts: [number, number][] }[]; height: number }) ?? emptyCanvas(n.body ?? "");
      const bottom = Math.max(40, ...cv.elements.map((e) => e.y + (e.h ?? Math.max(64, String(e.content ?? "").split("\n").length * 32))), ...cv.strokes.flatMap((s) => s.pts.map((p) => p[1]))) + 30;
      const el = a.image_url ? { id: Math.random().toString(36).slice(2, 10), type: "image", x: a.x ?? 40, y: a.y ?? bottom, w: a.width ?? 600, h: Math.round((a.width ?? 600) * 0.66), src: a.image_url } : { id: Math.random().toString(36).slice(2, 10), type: "text", x: a.x ?? 40, y: a.y ?? bottom, w: a.width ?? 760, content: a.content ?? "" };
      const next = { ...cv, elements: [...cv.elements, el], height: Math.max(cv.height, (a.y ?? bottom) + 900) };
      await ctx.store.update("notes", a.note_id, { canvas: next, body: canvasText(next as never), updated_at: nowIso() });
      await ui(ctx, { type: "reload" });
      return { added: true, at: { x: el.x, y: el.y } };
    },
  },
  {
    name: "propose_note_allocation",
    description: "Propose where the parts of one of Reg's notes belong: items [{excerpt (clean, self-contained), codes [{subject, code}] (one or more spec statements), reason}]. Shown to him to confirm; nothing is filed until he does.",
    input: { note_id: z.string(), items: z.array(z.object({ excerpt: z.string().max(6000), codes: z.array(z.object({ subject: z.string(), code: z.string() })).min(1).max(6), reason: z.string().max(300).optional(), confidence: z.enum(["high", "medium", "low"]).optional() })).max(30), general: z.array(z.object({ excerpt: z.string().max(6000), about: z.string().max(200) })).max(20).optional().describe("Parts not about any one statement (general info, course admin, exam technique, unrelated): kept in a separate General bucket for the subject"),
      checks: z.array(z.object({ quote: z.string().max(600).describe("The exact words from his note that are wrong or misleading, copied character for character so they can be found and replaced"), issue: z.string().max(400).describe("What's wrong, in one or two sentences"), fix: z.string().max(800).describe("Replacement wording for `quote` (same style, just corrected)"), source: z.string().max(200).optional().describe("What you checked it against: spec statement code, teacher's page, mark scheme, textbook fact") })).max(20).optional()
        .describe("Fact-check of HIS note before filing: anything that contradicts the spec, his teachers' pages or established fact (wrong definitions, formulas, units, diagram labels, cause and effect the wrong way round, wrong numbers). Only real errors, not style. He accepts, rejects or edits each fix before anything is filed.") },
    async run(ctx, a) {
      const cur = await ctx.store.get("notes", a.note_id);
      if (cur?.source === "onenote") {
        // teachers' pages are filed straight away (sure matches); only unsure parts wait for him to confirm
        for (const l of await ctx.store.list("note_links", { eq: { note_id: a.note_id }, limit: 500 }).catch(() => [] as Row[])) if (l.source === "teacher") await ctx.store.remove("note_links", l.id);
        type It = { excerpt: string; codes: { subject: string; code: string }[]; confidence?: string };
        const sure = (a.items as It[]).filter((i) => i.confidence !== "low"), unsure = (a.items as It[]).filter((i) => i.confidence === "low");
        for (const it of sure) for (const c of it.codes) await ctx.store.insert("note_links", { note_id: a.note_id, subject: c.subject, spec_code: c.code, excerpt: it.excerpt.slice(0, 6000), source: "teacher" });
        for (const g of (a.general ?? []) as { excerpt: string; about: string }[]) await ctx.store.insert("note_links", { note_id: a.note_id, subject: cur.subject ?? "General", spec_code: "GENERAL", excerpt: `${g.about}: ${g.excerpt}`.slice(0, 6000), source: "teacher" });
        await ctx.store.update("notes", a.note_id, { allocation: unsure.length ? { status: "proposed", items: unsure, at: nowIso(), auto_filed: sure.length } : { status: "filed", filed_at: nowIso(), auto_filed: sure.length }, analysed_at: nowIso() });
        return { filed: sure.length, to_confirm: unsure.length };
      }
      await ctx.store.update("notes", a.note_id, { allocation: { finished_at: cur?.allocation?.finished_at, status: "proposed", items: a.items, checks: (a.checks ?? []).map((c: Row, i: number) => ({ ...c, id: `c${i}`, state: "open" })), at: nowIso() }, analysed_at: nowIso() });
      return { proposed: a.items.length, checks: a.checks?.length ?? 0 };
    },
  },
  {
    name: "onenote_known_pages",
    description: "The OneNote pages already pulled into his notes (notebook / section / page, when last pulled, a fingerprint of the text). Call before a OneNote pull so you can skip pages you've already got.",
    input: { notebook: z.string().max(200).optional() },
    async run(ctx, a) {
      const rows = (await ctx.store.list("notes", { limit: 3000 })).filter((n) => String(n.external_id ?? "").startsWith("onenote-screen:") && !n.deleted_at && (!a.notebook || String(n.external_id).includes(`:${a.notebook}/`)));
      const st = await ctx.store.get("settings", "main").catch(() => null);
      const fps: Record<string, string> = st?.data?.onenote_fp ?? {};
      // fp = the cheap fingerprint saved last time: if a page's fingerprint now is the same, skip it (no screenshot)
      return { pages: rows.map((n) => ({ key: String(n.external_id).slice(15), title: n.title, pulled: n.updated_at ?? n.created_at, fp: fps[String(n.external_id).slice(15)] ?? null })) };
    },
  },
  {
    name: "save_onenote_page",
    description: "Save one OneNote page (e.g. from his class notebook's Content Library) into his notes: notebook, section, page title, the full text you read (keep headings, lists and maths; LaTeX for maths). Put everything VISUAL in `visual`: each picture, diagram, graph, handwriting and drawing on the page, transcribed (text in images, handwritten working, maths in LaTeX) and described fully (axes, labels, curves, arrows, what it shows) so the page is understood without seeing it. Only updates when something changed; returns new | changed | unchanged.",
    input: { notebook: z.string().max(200), section: z.string().max(200), page: z.string().max(300), text: z.string().min(1).max(200000), visual: z.string().max(60000).optional(), fp: z.string().max(300).optional(), subject: z.string().max(60).optional() },
    async run(ctx, a) {
      const key = `onenote-screen:${a.notebook}/${a.section}/${a.page}`.slice(0, 500);
      if (a.fp) { const st = await ctx.store.get("settings", "main").catch(() => null); await ctx.store.update("settings", "main", { data: { ...(st?.data ?? {}), onenote_fp: { ...(st?.data?.onenote_fp ?? {}), [key.slice(15)]: a.fp } } }).catch(() => null); }
      const norm = (t: string) => t.replace(/\s+/g, " ").trim();
      const cur = (await ctx.store.list("notes", { eq: { external_id: key }, limit: 1 }))[0];
      const body = a.visual?.trim() ? `${a.text}\n\n## Pictures, diagrams and handwriting on this page\n${a.visual.trim()}` : a.text;
      if (cur && !cur.deleted_at && norm(String(cur.body)) === norm(body)) return { status: "unchanged" };
      // a re-scan that only adds the visual part still counts as a change
      const row = { deleted_at: null, title: a.page.slice(0, 200), body, subject: a.subject ?? cur?.subject ?? null, topic: a.section, kind: "topic", source: "onenote", link: null, external_id: key, updated_at: nowIso() };
      if (cur) { await ctx.store.update("notes", cur.id, { ...row, versions: [...(Array.isArray(cur.versions) ? cur.versions : []), { at: nowIso(), title: cur.title, body: cur.body }].slice(-10) }); await fileTeacherPage(ctx.store, cur.id, "changed"); return { status: "changed", id: cur.id }; }
      const n = await ctx.store.insert("notes", { ...row, tags: ["onenote", a.notebook.slice(0, 40)], links: [], versions: [] });
      await fileTeacherPage(ctx.store, n.id);
      return { status: "new", id: n.id };
    },
  },
  {
    name: "onenote_start_scan",
    description: "Start a OneNote Content Library scan of his 4 subject notebooks, split into one run per section (how: scan = new/changed pages, full = every section checked, reread = every page re-read). Use for the scheduled pulls or when he asks.",
    input: { how: z.enum(["scan", "full", "reread"]).optional() },
    async run(ctx, a) { const { queueOneNotePull } = await import("./onenote"); return queueOneNotePull(ctx.store, a.how ?? "scan"); },
  },
  {
    name: "onenote_scan_section",
    description: "Re-scan ONE OneNote Content Library section now (e.g. 'rescan my electricity pages'): notebook and section names as in onenote_known_pages keys (notebook/section/page). reread=true (default) reads every page again; false = only new/changed/badly captured.",
    input: { notebook: z.string().max(200), section: z.string().max(200), reread: z.boolean().optional() },
    async run(ctx, a) { const { queueOneNoteOneSection } = await import("./onenote"); return queueOneNoteOneSection(ctx.store, a.notebook, a.section, a.reread ?? true); },
  },
  {
    name: "onenote_next_section",
    description: "OneNote scans run ONE Content Library section per run. When you've finished the section you were given (or, on the first run, after listing the sections), call this with the sections still to do, in order (most urgent first, e.g. a section with a test coming up). It starts the next run automatically in a fresh context. Pass an empty list when everything's done.",
    input: { how: z.enum(["scan", "full", "reread"]), remaining: z.array(z.object({ notebook: z.string().max(200), section: z.string().max(200) })).max(200), done_note: z.string().max(300).optional() },
    async run(ctx, a) {
      const { queueOneNoteSection } = await import("./onenote");
      if (!a.remaining.length) return { finished: true };
      await queueOneNoteSection(ctx.store, a.how, a.remaining);
      return { queued_next: `${a.remaining[0].notebook} › ${a.remaining[0].section}`, left: a.remaining.length };
    },
  },
  {
    name: "lesson_set_chunks",
    description: "Set the chunks of a lesson (when the spec had none, or to re-order/split): ordered small ideas, each {title, text (what he must know/do), code?}.",
    input: { lesson_id: z.string(), chunks: z.array(z.object({ title: z.string().max(200), text: z.string().max(1500), code: z.string().max(30).optional() })).min(1).max(40) },
    async run(ctx, a) {
      const chunks = a.chunks.map((c: { title: string; text: string; code?: string }, i: number) => ({ code: c.code ?? null, title: c.title, text: c.text, status: i === 0 ? "learning" : "todo", checks: 0, right: 0 }));
      await ctx.store.update("lessons", a.lesson_id, { chunks, idx: 0, updated_at: nowIso() });
      return { ok: true, chunks: chunks.length };
    },
  },
  {
    name: "start_lesson",
    description: "Start a chunk-by-chunk lesson for Reg and open it on screen (School › Tutor): subject, topic or spec code, mode teach|revise|exam. Use when he asks to learn/revise a topic properly.",
    input: { subject: z.string(), topic: z.string(), mode: z.enum(["teach", "revise", "exam"]).optional(), codes: z.array(z.string()).max(40).optional() },
    async run(ctx, a) {
      const { createLesson } = await import("./lessons");
      const L = await createLesson(ctx.store, a);
      await ui(ctx, { type: "go", path: `/s/school/tutor?lesson=${L.id}` });
      return { lesson_id: L.id, chunks: (L.chunks ?? []).map((c: { code: string; title: string }) => `${c.code ?? ""} ${c.title}`), note: "Opened on his screen. Tell him to press Start there (that's where the lesson runs, chunk by chunk)." };
    },
  },
  {
    name: "get_day",
    description: "Everything on a date, worked out for you: which timetable week it is (A or B), that day's lessons and blocks with one-off changes applied, events, revision sessions, to-dos, homework due and tests. ALWAYS use this for 'what's on my timetable today/tomorrow/on Friday' instead of listing the timetable yourself. date YYYY-MM-DD (default today); days = how many days in a row (max 7).",
    input: { date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), days: z.number().int().min(1).max(7).optional() },
    async run(ctx, a) {
      const { dayView } = await import("./day");
      const { todayUk } = await import("./schoolWeek");
      const first = Date.parse(`${a.date ?? todayUk()}T12:00:00Z`);
      if (Number.isNaN(first)) return { error: "that isn't a real date" };
      const dates = Array.from({ length: a.days ?? 1 }, (_, i) => new Date(first + i * 864e5).toISOString().slice(0, 10));
      return { days: await Promise.all(dates.map((d) => dayView(ctx.store, d))) };
    },
  },
  {
    name: "get_voice_usage",
    description: "How much of Apollo's free monthly voice allowance is used: characters and hours used and left, above or below target, forecast, and the date it would run out. Use for 'how much voice have I got left', 'am I over on voice'. Page: /s/stats/voice.",
    input: {},
    async run(ctx) {
      const { getVoiceStats } = await import("./voiceUsage");
      const v = await getVoiceStats(ctx.store, 1);
      return { month: v.month, used_chars: v.used, cutoff_chars: v.limit, left_chars: v.left, percent_used: v.pct, hours_of_talking_left: Math.round(v.hoursLeft * 10) / 10, target_by_end_of_today: v.target, versus_target: v.diff > 0 ? `${v.diff} above` : `${-v.diff} below`, forecast_for_month: v.forecast ?? "too early to say", reaches_cutoff_on: v.hitsLimitOn, at_cutoff: "Apollo switches to its backup voice until next month" };
    },
  },
  {
    name: "get_revision_week",
    description: "Reg's revision timetable for a week (sessions with times, method, why each is there, status; busy blocks; tests; homework; planned vs done).",
    input: { from: z.string().optional().describe("any date in the week, YYYY-MM-DD; default this week") },
    async run(ctx, a) {
      const { revisionWeek, revisionHelpers } = await import("./revision");
      const d = new Date(`${a.from ?? revisionHelpers.today()}T12:00:00Z`);
      const r = await revisionWeek(ctx.store, new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 864e5).toISOString().slice(0, 10));
      return { ...r, settings: undefined, busy: undefined, sessions: r.sessions.map((p) => ({ id: p.id, date: p.date, start: p.start_time, minutes: p.minutes, subject: p.subject, topic: p.topic, spec_code: p.spec_code, method: p.method, status: p.status, why: p.reason, locked: p.locked })) };
    },
  },
  {
    name: "plan_revision",
    description: "Change Reg's revision timetable. generate (fills his study windows from today using spec confidence, tests, mistakes, due reviews; settings overrides optional: days_ahead, session_min, max_per_day_min, strategy balanced|weakest|tests|interleaved, subject_weights, rest_days 1-7, availability {\"1\":[{start,end}]}), rebalance (tick off done work, move missed, thin out what he's ahead on), add (date, start_time, minutes, subject, topic, spec_code, method), move (id, date, start_time), status (id, status done|missed|partial|skipped), delete (id), clear (generated future sessions), schoolwork (point the Schoolwork blocks in his timetable at one focus: dates [YYYY-MM-DD, work out thursday etc. yourself] + test (title words or id, e.g. econ) or subject/topic/spec_codes; optional method, session_min, homework true to also use Homework blocks, clear true to hand the slots back to general schoolwork; these pin the slots), allocate (re-plan ALL his Schoolwork blocks now from what needs doing: every open homework gets its minutes before it's due, every upcoming test its prep minutes, earliest deadline first; spare time goes to nearest-test revision, then weak topics; returns anything that won't fit as short). Only allocate/generate when he asks: nothing re-plans on its own. clash (date, start_time, minutes, purpose study|event: what it would overlap, free-time-only flag, and free slots), slots (minutes, from date, before date, purpose: next free slots, the biggest gap, and free-time options), timetable_once (id of a timetable row, date, remove true or patch {start,end,subject,room}: change one date only), class_progress (subject, spec_code of a topic heading, class_status done|current|none, upto).  Time estimates live on homework.my_minutes (Reg's own, wins) and homework.est_minutes (yours): set with update_record; a test's revision time: action prep (id = upcoming test id, minutes). Pinned schoolwork sessions are locked, rotate the test's weakest topics and methods, and replace generated sessions in those slots.",
    input: { action: z.enum(["generate", "rebalance", "add", "move", "status", "delete", "clear", "schoolwork", "allocate", "prep", "clash", "slots", "timetable_once", "class_progress"]), purpose: z.enum(["study", "event"]).optional(), before: z.string().optional(), remove: z.boolean().optional(), patch: z.record(z.string(), z.unknown()).optional(), upto: z.boolean().optional(), class_status: z.enum(["done", "current", "none"]).optional(), dates: z.array(z.string()).max(31).optional(), test: z.string().optional(), spec_codes: z.array(z.string()).optional(), session_min: z.number().int().min(20).max(120).optional(), homework: z.boolean().optional(), clear: z.boolean().optional(), settings: z.record(z.string(), z.unknown()).optional(), id: z.string().optional(), date: z.string().optional(), start_time: z.string().optional(), minutes: z.number().int().min(10).max(1200).optional(), subject: z.string().optional(), topic: z.string().optional(), spec_code: z.string().optional(), method: z.string().optional(), status: z.enum(["done", "missed", "partial", "skipped", "planned"]).optional() },
    async run(ctx, a) {
      const R = await import("./revision");
      let out: unknown;
      if (a.action === "clash") out = await R.clashCheck(ctx.store, { date: a.date ?? R.revisionHelpers.today(), start: a.start_time ?? "17:00", end: R.revisionHelpers.hm(R.revisionHelpers.mins(a.start_time ?? "17:00") + (a.minutes ?? 45)), purpose: a.purpose ?? "study" });
      else if (a.action === "slots") out = await R.freeSlots(ctx.store, { from: a.date, before: a.before, days: 7, minutes: a.minutes ?? 45, purpose: a.purpose ?? "study" });
      else if (a.action === "timetable_once") {
        const row = a.id ? await ctx.store.get("timetable", a.id) : null; if (!row || !a.date) return { error: "needs a timetable row id and a date" };
        if (row.only_date) { if (a.remove) await ctx.store.remove("timetable", a.id!); else await ctx.store.update("timetable", a.id!, { ...(a.patch ?? {}) }); }
        else { await ctx.store.update("timetable", a.id!, { skip_dates: [...new Set([...((row.skip_dates ?? []) as string[]).map((x) => String(x).slice(0, 10)), a.date])] }); if (!a.remove) await ctx.store.insert("timetable", { day: row.day, start: row.start, end: row.end, subject: row.subject, room: row.room, week: null, source: row.source ?? null, ...(a.patch ?? {}), only_date: a.date, skip_dates: [] }); }
        out = { ok: true };
      }
      else if (a.action === "class_progress") { if (!a.subject || !a.spec_code) return { error: "needs subject and spec_code (a topic heading code)" }; out = await (await import("./classProgress")).setClassProgress(ctx.store, { subject: a.subject, code: a.spec_code, status: a.class_status === "none" ? null : (a.class_status ?? "current"), upto: a.upto ?? a.class_status !== "done" }); }
      else if (a.action === "generate") out = await R.generateRevision(ctx.store, (a.settings ?? {}) as never);
      else if (a.action === "rebalance") out = await R.rebalance(ctx.store);
      else if (a.action === "prep") { await ctx.store.update("upcoming_tests", a.id, { prep_minutes: a.minutes ?? null }); out = await (await import("./schoolwork")).allocateSchoolwork(ctx.store); }
      else if (a.action === "allocate") out = await (await import("./schoolwork")).allocateSchoolwork(ctx.store);
      else if (a.action === "schoolwork") out = await R.fillSchoolwork(ctx.store, { dates: a.dates ?? (a.date ? [a.date] : [R.revisionHelpers.today()]), test: a.test, subject: a.subject, topic: a.topic, spec_codes: a.spec_codes, method: a.method, session_min: a.session_min, homework: a.homework, clear: a.clear });
      else if (a.action === "add") { const m = a.minutes ?? 45; out = await ctx.store.insert("plan_items", { date: a.date, start_time: a.start_time ?? null, end_time: a.start_time ? R.revisionHelpers.hm(R.revisionHelpers.mins(a.start_time) + m) : null, minutes: m, subject: a.subject ?? null, topic: a.topic ?? a.subject ?? "Revision", spec_code: a.spec_code ?? null, method: a.method ?? "questions", source: "apollo", status: "planned", done: false, reason: "added by Apollo" }); }
      else if (a.action === "move") { const cur = await ctx.store.get("plan_items", a.id); const st = a.start_time ?? cur?.start_time; await ctx.store.update("plan_items", a.id, { date: a.date ?? cur?.date, start_time: st, end_time: st ? R.revisionHelpers.hm(R.revisionHelpers.mins(st) + Number(a.minutes ?? cur?.minutes ?? 45)) : null, minutes: a.minutes ?? cur?.minutes, reason: "moved by Apollo" }); out = { ok: true }; }
      else if (a.action === "status") { await ctx.store.update("plan_items", a.id, { status: a.status, done: a.status === "done" }); out = { ok: true }; }
      else if (a.action === "delete") { await ctx.store.remove("plan_items", a.id); out = { ok: true }; }
      else { let n = 0; for (const p of await ctx.store.list("plan_items", { limit: 3000 })) if (p.status === "planned" && p.source === "generated" && !p.locked && String(p.date) >= R.revisionHelpers.today()) { await ctx.store.remove("plan_items", p.id); n++; } out = { removed: n }; }
      await logIt(ctx, "plan_revision", "plan_items", a.id ?? null, { action: a.action });
      await ui(ctx, { type: "reload" });
      return out;
    },
  },
  {
    name: "make_document",
    description: "Make a finished, real-looking document and open it: kind report|project|cv|essay|letter|poster|revision|slides|worksheet|article, theme modern|classic|academic|minimal|bold. Sections are Markdown (tables, $maths$, ```mermaid/```chart/```plot diagrams) with optional figure {query: search words -> a real openly-licensed picture is found and credited, or url}, layout text|two-column|figure-left|figure-right|callout. CV: put contact/skills/languages in sidebar [{heading, body}]. Research facts first (WebSearch/web_read) and list sources in references. It saves to Library › Documents and exports to PDF and Word.",
    input: { kind: z.enum(["report", "project", "cv", "essay", "letter", "poster", "revision", "slides", "worksheet", "article"]), title: z.string().max(200), subtitle: z.string().max(300).optional(), author: z.string().max(100).optional(), theme: z.enum(["modern", "classic", "academic", "minimal", "bold"]).optional(), accent: z.string().max(20).optional(), cover: z.boolean().optional(), contents: z.boolean().optional(), numbered: z.boolean().optional(), sections: z.array(section).min(1).max(60), sidebar: z.array(z.object({ heading: z.string().max(100), body: z.string().max(3000) })).max(10).optional(), references: z.array(z.string().max(500)).max(60).optional() },
    async run(ctx, a) {
      const { saveDocument } = await import("./docs");
      const r = await saveDocument(ctx.store, a);
      await logIt(ctx, "make_document", "files", r.id, { title: a.title, kind: a.kind });
      await ui(ctx, { type: "go", path: `/doc/${r.id}` });
      return { document_id: r.id, opened: `/doc/${r.id}`, figures: a.sections.filter((s: { figure?: { url?: string } }) => s.figure?.url).length };
    },
  },
  {
    name: "update_document",
    description: "Change a document: set any top-level field (title, subtitle, theme, kind...), replace sections, edit some (edits [{index, heading?, body?, figure?, layout?}]), insert (insert [{at, section}]), remove (indices). Figures with a query get a real picture found.",
    input: { document_id: z.string(), title: z.string().optional(), subtitle: z.string().optional(), theme: z.string().optional(), kind: z.string().optional(), accent: z.string().optional(), sections: z.array(section).optional(), edits: z.array(section.extend({ index: z.number().int().min(0) })).optional(), insert: z.array(z.object({ at: z.number().int().min(0), section })).optional(), remove: z.array(z.number().int().min(0)).optional(), references: z.array(z.string()).optional(), sidebar: z.array(z.object({ heading: z.string(), body: z.string() })).optional() },
    async run(ctx, a) {
      const f = await ctx.store.get("files", a.document_id);
      if (!f) return { error: "no such document" };
      const d = JSON.parse(String(f.content));
      for (const k of ["title", "subtitle", "theme", "kind", "accent", "references", "sidebar"]) if (a[k] !== undefined) d[k] = a[k];
      if (a.sections) d.sections = a.sections;
      for (const e of a.edits ?? []) { const { index, ...rest } = e; if (d.sections[index]) d.sections[index] = { ...d.sections[index], ...Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined)) }; }
      for (const ins of [...(a.insert ?? [])].sort((x, y) => y.at - x.at)) d.sections.splice(ins.at, 0, ins.section);
      if (a.remove?.length) d.sections = d.sections.filter((_: unknown, i: number) => !a.remove.includes(i));
      const { saveDocument } = await import("./docs");
      await saveDocument(ctx.store, d, a.document_id);
      await ui(ctx, { type: "reload" });
      return { ok: true, sections: d.sections.length };
    },
  },
  {
    name: "find_images",
    description: "Find real, openly licensed pictures and diagrams (Wikimedia Commons, Openverse) with credits: returns url, title, credit, source. Use for documents, or show one in chat as ![caption](url).",
    input: { query: z.string().min(2).max(200), n: z.number().int().min(1).max(12).optional() },
    async run(_ctx, a) { const { findImages } = await import("./docs"); return { images: await findImages(a.query, a.n ?? 6) }; },
  },
  {
    name: "run_code",
    description: "Run JavaScript for an exact answer (calculations, statistics, simulations, checking algebra numerically, generating data for a ```chart). Sandboxed: no network or files; 3 s limit. console.log output and the last expression's value are returned.",
    input: { code: z.string().min(1).max(20000) },
    async run(_ctx, a) {
      const vm = await import("node:vm");
      const out: string[] = [];
      const fmt = (v: unknown) => (typeof v === "string" ? v : (() => { try { return JSON.stringify(v); } catch { return String(v); } })());
      const sandbox = { console: { log: (...x: unknown[]) => { if (out.length < 400) out.push(x.map(fmt).join(" ")); } }, Math, JSON, Number, String, Array, Object, Date, BigInt, Set, Map };
      try {
        const value = vm.runInNewContext(a.code, sandbox, { timeout: 3000 });
        return { output: out.join("\n").slice(0, 20000), value: value === undefined ? undefined : fmt(value).slice(0, 5000) };
      } catch (e) { return { error: String((e as Error).message ?? e), output: out.join("\n").slice(0, 5000) }; }
    },
  },
  {
    name: "set_timer",
    description: "A timer or quick reminder: Reg gets an inbox notice (and phone push if on) after `minutes` with the label. E.g. 'timer 25 minutes', 'remind me in an hour to stretch'.",
    input: { minutes: z.number().min(1).max(1440), label: z.string().max(200) },
    async run(ctx, a) {
      const at = new Date(Date.now() + a.minutes * 60000).toISOString();
      const r = await ctx.store.insert("inbox_items", { source: "Apollo timer", title: `⏰ ${a.label}`, body: `Your ${a.minutes}-minute timer is up.`, deliver_at: at, read_at: null, deleted_at: null });
      return { set: true, at, id: r.id };
    },
  },
];

/** Queue filing of a teacher's OneNote page under the spec (runs in the background lane; one job per page). */
async function fileTeacherPage(store: Store, noteId: string, what: "new" | "changed" = "new") {
  // one inbox item per day listing what your teachers added or changed (updated as pages come in)
  try {
    const n0 = await store.get("notes", noteId); const day = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
    const ext = `onenote-digest:${day}`, line = `• ${what === "new" ? "New" : "Updated"}: ${n0?.subject ?? ""} › ${n0?.topic ?? ""} › ${n0?.title ?? ""}`;
    const cur = (await store.list("inbox_items", { eq: { external_id: ext }, limit: 1 }))[0];
    if (cur) { if (!String(cur.body).includes(line)) await store.update("inbox_items", cur.id, { body: `${cur.body}\n${line}`.slice(0, 4000), title: `📘 Teacher OneNote: ${String(cur.body).split("\n").length + 1} pages new or updated today`, read_at: null }); }
    else await store.insert("inbox_items", { external_id: ext, source: "OneNote", title: "📘 Teacher OneNote: 1 page new or updated today", body: line, link: "/s/school/notes", deliver_at: nowIso(), read_at: null, deleted_at: null });
  } catch { /* the digest is optional */ }
  const busy = (await store.list("jobs", { order: { col: "created_at", asc: false }, limit: 80 }).catch(() => [] as Row[])).some((j) => j.input?.analyse_note === noteId && ["queued", "running"].includes(j.status));
  if (busy) return;
  const n = await store.get("notes", noteId); if (!n) return;
  const conv = await store.insert("conversations", { title: `Filing OneNote: ${n.title}`, space: "study:filing", pinned: false, deleted_at: null, updated_at: nowIso() });
  await store.insert("jobs", { kind: "apollo_bg", status: "queued", ui_actions: [], output: null, conversation_id: conv.id, input: { conversation_id: conv.id, model_pref: "sonnet", mode: "chat", analyse_note: noteId,
    text: `[Background task] File his TEACHER'S OneNote page ${noteId} ("${n.title}", ${n.subject ?? "subject unknown"}, section ${n.topic ?? "?"}) under the spec. Page (text, then the written-out pictures/handwriting):\n<page>\n${String(n.body ?? "").slice(0, 14000)}\n</page>\nThis is reference material for YOU (Apollo) to draw on later, so HARVEST EVERYTHING USEFUL for his courses (A-level Maths, Further Maths, Physics, Economics), generously:
- Useful = any definition, key term, formula, method, worked example, diagram (in words: axes, curves, shifts, areas), evaluation point, real-world example, data, exam tip, common mistake, or the teacher's notation. Knowledge organisers and revision sheets are the MOST useful pages: extract every definition and diagram on them.
- Only drop things that carry no course content at all: admin ("hand in by Friday"), dates, blank templates, decorative images, exact duplicates. When unsure, KEEP it. "Nothing useful" is only for a page that is genuinely empty or pure admin.
- If the page text says something like "too small to read" or is just a vague overview, don't invent content: file what is there and add a "general" item about: "NEEDS RE-READ (text wasn't captured)" so it gets re-scanned.
- Split by idea into clean, self-contained excerpts (LaTeX for maths); one excerpt per definition/diagram/method is fine, and there can be many (up to 30). Keep the actual wording of definitions.
- Tag ROUGHLY so the right stuff is easy to find: topic-level codes (e.g. "1.05" or "3.4.2") when it's about a topic broadly, a statement code when it clearly is about that statement, several codes whenever relevant (overlap is good). Use get_spec with a code filter to get the codes right.
- Confidence: high/medium when the tag is reasonable, low only if you really can't tell. Useful bits that fit no topic go in "general" with a short "about" label.
Call propose_note_allocation ONCE. Reply with one line only.` } });
}
