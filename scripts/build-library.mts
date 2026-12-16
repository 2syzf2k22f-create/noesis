// Builds public/refdata/library.json: a compact, searchable index of every downloaded past-paper question
// (School › Past papers › Library). Full questions, mark schemes and examiners' comments stay in the per-paper
// files and are fetched only when a question is opened. Re-run after adding papers:
//   npx tsx scripts/build-library.mts
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

type Q = { number: string; question: string; marks: number | null; spec_code: string | null; topic: string | null; mark_scheme?: string; examiner?: string };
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
const qs: { k: string; n: string; m: number | null; t: string | null; c: string | null; st: number; x: string; ms: 0 | 1; er: 0 | 1 }[] = [];
for (const f of files) {
  const p = JSON.parse(readFileSync(join(DIR, f), "utf8")) as Paper;
  papers.push({ k: p.key, title: p.title, s: p.subject ?? "Physics", b: p.board ?? "AQA", ref: p.ref, paper: p.paper, series: p.series, level: p.level, n: p.questions.length });
  for (const q of p.questions) {
    const text = clean(q.question ?? "");
    let st = 0;
    STYLES.forEach(([, re], i) => { if (re.test(q.question ?? "")) st |= 1 << i; });
    if (q.marks != null && q.marks >= 9) st |= 1 << STYLES.length; // long answer
    // AQA Physics papers 1 and 2: section B is 25 one-mark multiple-choice questions
    if (q.marks === 1 && /^aqa-physics-7408[12]-/.test(p.key)) st |= 1;
    qs.push({ k: p.key, n: q.number, m: q.marks, t: q.topic, c: q.spec_code, st, x: text.slice(0, 700), ms: q.mark_scheme ? 1 : 0, er: q.examiner ? 1 : 0 });
  }
}
const out = { built: new Date().toISOString().slice(0, 10), styles: [...STYLES.map(([n]) => n), "Long answer (9+ marks)"], papers, qs };
writeFileSync(join(DIR, "library.json"), JSON.stringify(out));
console.log(`library.json: ${papers.length} papers, ${qs.length} questions, ${(JSON.stringify(out).length / 1024).toFixed(0)} KB`);
