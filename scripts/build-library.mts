// Builds public/refdata/library.json: a compact, searchable index of every downloaded past-paper question
// (School › Past papers › Library). Full questions, mark schemes and examiners' comments stay in the per-paper
// files and are fetched only when a question is opened. Re-run after adding papers:
//   npx tsx scripts/build-library.mts
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseQuestion } from "../src/core/examParts";

type Q = { number: string; question: string; marks: number | null; spec_code: string | null; topic: string | null; mark_scheme?: string; examiner?: string; sources?: unknown[]; source_text?: string };
type Paper = { subject?: string; board?: string; key: string; title: string; level: string; paper: string; ref: string; series: string; questions: Q[] };

const DIR = join(process.cwd(), "public", "refdata");

/** Question styles from the command words (a question can have several). */
export const STYLES: [string, RegExp][] = [
  ["Multiple choice", /which (one )?of the following|\b(tick|circle)\b.*\b(one|correct) (box|answer)|^\s*\S*\s*[A-D]\s*\n[\s\S]*\n\s*[A-D]\s/im],
  ["Calculate", /\bcalculate|\bdetermine\b|\bfind\b|\bsolve\b|\bwork out\b|\bsimplify\b|\bexpand\b|\bdifferentiate\b|\bintegrate\b|\bestimate\b|\bevaluate\s+[^,.]*\d/i],
  ["Show that", /\bshow that\b/i],
  ["Prove", /\bprove\b|\bproof by\b/i],
  ["Derive", /\bderive\b|\bdeduce\b/i],
  ["Explain", /\bexplain\b|\bwhy\b/i],
  ["Describe", /\bdescribe\b|\boutline\b/i],
  ["Evaluate / discuss", /\bevaluate (the|whether|how|this|likely)|\bdiscuss\b|\bto what extent\b|\bassess\b|\bjustify\b/i],
  ["Analyse", /\banalyse\b|\bexamine\b/i],
  ["Define / state", /\bdefine\b|\bstate\b|\bwhat is meant by\b|\bidentify\b|\bgive (one|two|a)\b/i],
  ["Sketch / draw", /\bsketch\b|\bdraw\b|\bplot\b|\blabel\b/i],
  ["Graph / data", /\bgraph\b|\bfigure \d|\btable \d|\bextract [a-z]\b|\bdata\b/i],
  ["Practical", /\bexperiment|\bpractical|\bapparatus|\buncertaint|\bmeasure(ment|d)?\b/i],
];

const clean = (t: string) => t.replace(/\s+/g, " ").trim();
const files = readdirSync(DIR).filter((f) => f.endsWith(".json") && f !== "index.json" && f !== "library.json" && !f.endsWith("-SPEC.json")).sort();
const papers: { k: string; title: string; s: string; b: string; ref: string; paper: string; series: string; level: string; n: number }[] = [];
const qs: { k: string; n: string; m: number | null; t: string | null; c: string | null; st: number; x: string; ms: 0 | 1; er: 0 | 1; pm?: number[]; h?: string }[] = [];
const styleOf = (text: string, marks: number | null, key: string, mcq: boolean) => {
  let st = 0;
  STYLES.forEach(([, re], i) => { if (re.test(text)) st |= 1 << i; });
  if (marks != null && marks >= 9) st |= 1 << STYLES.length; // long answer
  // AQA Physics papers 1 and 2: section B is 25 one-mark multiple-choice questions
  if (mcq || (marks === 1 && /^aqa-physics-7408[12]-/.test(key))) st |= 1;
  return st;
};
function caseTitle(t: string): string {
  const lines = t.split("\n").map((x) => x.trim()).filter(Boolean);
  const i = lines.findIndex((x) => /^Question \d+$|^Sources for use/.test(x));
  const cand = lines.slice(i + 1, i + 3).find((x) => !/^(Figure|Extract|Table|Read|Study|Sources)\b/.test(x) && x.length < 80 && /^[\p{L}\d\s,'’‘\u2011–—\-()&:.%]+$/u.test(x));
  return cand ?? "";
}
for (const f of files) {
  const p = JSON.parse(readFileSync(join(DIR, f), "utf8")) as Paper;
  papers.push({ k: p.key, title: p.title, s: p.subject ?? "Physics", b: p.board ?? "AQA", ref: p.ref, paper: p.paper, series: p.series, level: p.level, n: p.questions.length });
  for (const q of p.questions) {
    if (!q.question?.trim() && q.marks == null) continue; // stray mark-scheme fragments with no question
    const parsed = parseQuestion(q.question ?? "", q.marks, q.number);
    const pm = parsed.parts.map((x) => x.marks).filter((x): x is number => x != null);
    const mcq = !!parsed.stemOptions || parsed.parts.some((x) => x.options);
    // data-response questions carry their Figures/Extracts: h = the case study's title, for the list and for search
    const h = q.sources?.length ? caseTitle(q.source_text ?? "") : undefined;
    const base = { k: p.key, t: q.topic, c: q.spec_code, ms: (q.mark_scheme ? 1 : 0) as 0 | 1, er: (q.examiner ? 1 : 0) as 0 | 1, ...(q.sources?.length ? { h: h || "Extracts" } : {}) };
    // long data-response questions (Economics 50-markers) are really 5–15 mark questions: list each part on its own
    if ((q.marks ?? 0) >= 20 && parsed.parts.length >= 3 && parsed.parts.every((x) => x.marks != null && !x.label.includes("."))) {
      for (const x of parsed.parts) qs.push({ ...base, n: `${q.number}(${x.label})`, m: x.marks, st: styleOf(x.text, x.marks, p.key, !!x.options), x: clean(x.text).slice(0, 700) });
      continue;
    }
    const text = clean(parsed.parts.length ? `${parsed.stem} ${parsed.parts.map((x) => `(${x.label}) ${x.text}`).join(" ")}` : q.question ?? "");
    qs.push({ ...base, n: q.number, m: parsed.total ?? q.marks, st: styleOf(q.question ?? "", q.marks, p.key, mcq), x: text.slice(0, 700), ...(pm.length > 1 ? { pm } : {}) });
  }
}
const out = { built: new Date().toISOString().slice(0, 10), styles: [...STYLES.map(([n]) => n), "Long answer (9+ marks)"], papers, qs };
writeFileSync(join(DIR, "library.json"), JSON.stringify(out));
console.log(`library.json: ${papers.length} papers, ${qs.length} questions, ${(JSON.stringify(out).length / 1024).toFixed(0)} KB`);
