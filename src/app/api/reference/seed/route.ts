// Loads the bundled past papers (AQA Physics, OCR Maths + Further Maths incl. AS, Edexcel Economics A-level/AS/International; public/refdata) into reference material, one paper per call:
// a source + one searchable chunk per question (question, mark scheme, examiners' comments) + a questions row.
// Idempotent: a paper whose ref_key is already in sources is skipped.
import { connection, type NextRequest } from "next/server";
import type { Row } from "@/core/store";
import { storeOr503 } from "@/core/api";

type Q = { number: string; question: string; mark_scheme: string; examiner: string; marks: number | null; spec_code: string | null; topic: string | null };
type Paper = { subject?: string; board?: string; source?: string; key: string; title: string; level: string; paper: string; ref: string; series: string; code: string; general_report: string; questions: Q[] };

// The site is password-locked: fetching our own /refdata files must carry the caller's login, or the lock answers
// with the login page and nothing ever loads.
const auth = (req: NextRequest): RequestInit => ({ headers: { cookie: req.headers.get("cookie") ?? "" }, cache: "no-store" });

async function loaded(s: Exclude<ReturnType<typeof storeOr503>, Response>) {
  const rows = await s.list("sources", { eq: { kind: "past paper" }, limit: 2000 }).catch(() => [] as Row[]);
  return new Set(rows.map((r) => String(r.ref_key ?? "")).filter(Boolean));
}

export async function GET(req: NextRequest) {
  await connection();
  const s = storeOr503();
  if (s instanceof Response) return s;
  const index = (await fetch(new URL("/refdata/index.json", req.url), auth(req)).then((r) => r.json()).catch(() => [])) as { key: string; title: string }[];
  const have = await loaded(s);
  return Response.json({ total: index.length, done: index.filter((p) => have.has(p.key)).length, todo: index.filter((p) => !have.has(p.key)).map((p) => p.key) });
}

export async function POST(req: NextRequest) {
  const s = storeOr503();
  if (s instanceof Response) return s;
  const { key } = await req.json().catch(() => ({}));
  if (typeof key !== "string" || !/^(aqa-physics|ocr-maths|ocr-fm|edexcel-econ)-[0-9A-Za-z]+-[A-Za-z0-9]+$/.test(key)) return Response.json({ error: "bad key" }, { status: 400 });
  if ((await loaded(s)).has(key)) return Response.json({ ok: true, skipped: true });
  const p = (await fetch(new URL(`/refdata/${key}.json`, req.url), auth(req)).then((r) => r.json()).catch(() => null)) as Paper | null;
  if (!p) return Response.json({ error: "not found" }, { status: 404 });
  const subject = p.subject ?? "Physics", board = p.board ?? "AQA";
  const src = await s.insert("sources", { ref_key: key, url: `${p.source ?? "https://filestore.aqa.org.uk"} (${p.ref}, ${p.series})`, title: p.title, kind: "past paper", subject, board, topic: p.paper });
  const label = `${p.title}`;
  let i = 0;
  if (p.general_report) await s.insert("note_chunks", { source_id: src.id, source_title: `Examiners' report: ${label}`, idx: i++, text: `EXAMINERS' REPORT (general comments), ${label}\n${p.general_report.slice(0, 3500)}`, subject, board, topic: p.paper });
  for (const q of p.questions) {
    const head = `REAL PAST PAPER QUESTION ${q.number}, ${label}${q.marks ? ` [${q.marks} marks]` : ""}${q.topic ? ` (topic: ${q.topic})` : ""}`;
    const body = [head, q.question && `QUESTION:\n${q.question}`, q.mark_scheme && `MARK SCHEME:\n${q.mark_scheme}`, q.examiner && `EXAMINERS' COMMENTS:\n${q.examiner}`].filter(Boolean).join("\n\n");
    await s.insert("note_chunks", { source_id: src.id, source_title: `${label} Q${q.number}`, idx: i++, text: body.slice(0, 9000), subject, board, topic: q.topic ?? p.paper });
    await s.insert("questions", { subject, board, topic: q.topic, spec_code: q.spec_code, source: "past paper", source_key: key, paper: `${p.ref} ${p.paper}`, year: p.series, number: q.number, question: q.question || "(question text not available; see mark scheme)", marks: q.marks, mark_scheme: q.mark_scheme || null, examiner_report: q.examiner || null, difficulty: null, tags: `real past paper,${p.level}` });
  }
  return Response.json({ ok: true, key, questions: p.questions.length });
}
