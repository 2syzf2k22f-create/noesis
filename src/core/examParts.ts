// Splits a past-paper question's text into its stem and parts, so it can be shown like the printed paper
// ((a), (b)(i)… on their own lines, marks on the right, multiple-choice options listed) and marked part by part.
// Used by scripts/build-library.mts (marks per part for the library filters) and by the paper library page.
// Handles the three layouts we hold: Edexcel ("(a) …" then "(4)"), OCR ("(a) … [4]") and AQA ("0 1 . 2 … [2 marks]").

export type Option = { l: string; t: string };
export type Part = { label: string; text: string; marks: number | null; options?: Option[]; choice?: boolean; answer?: string; missing?: boolean };
export type Parsed = { stem: string; stemOptions?: Option[]; parts: Part[]; total: number | null };

const NOISE = [
  /^\s*\(Total for Question \d+ = \d+ marks?\)\s*$/i, /^\s*TOTAL FOR (SECTION|PAPER)\b.*$/i, /^\s*(QUESTION \d+|SECTION [A-C]) BEGINS ON THE NEXT PAGE\.?\s*$/i,
  /^\s*Question \d+(\s?\([a-z]\))?\s*$/i, /^\s*Write your answer here:?\s*$/i, /^\s*Question \d+ continues on the next page\s*$/i,
  /^\s*Do not write\s*outside the\s*box\s*$/i, /^\s*Turn over( for the next question)?\s*$/i, /^\s*DO NOT WRITE IN THIS AREA.*$/i, /^[\s.]*\.{5,}[\s.]*$/,
  /^\s*[A-Za-z][\w ()]{0,40}=\s*(unit\s*=\s*)?$/,
  /^\s*END OF QUESTIONS?\s*$/i, /^\s*Copyright.*$/i,
];

const markOf = (s: string): number[] => {
  const out: number[] = [];
  for (const m of s.matchAll(/\[(\d{1,2})\s*marks?\]|\[(\d{1,2})\]\s*$|^\s*\((\d{1,2})\)\s*$/gim)) out.push(Number(m[1] ?? m[2] ?? m[3]));
  return out;
};

/** Pulls "A …", "B …", "C …", "D …" option lines out of a block (needs at least three, in order). */
function options(text: string): { text: string; options?: Option[] } {
  const lines = text.split("\n");
  // walk back from the last "D"/"C" line so a stem that happens to start with "A " isn't taken for option A
  const at = (ch: string, before: number) => { for (let i = before - 1; i >= 0; i--) if (new RegExp(`^\\s*${ch}(\\s|$)`).test(lines[i])) return i; return -1; };
  let idx: number[] = [];
  const d = at("D", lines.length), c = at("C", d >= 0 ? d : lines.length), b = c >= 0 ? at("B", c) : -1, a = b >= 0 ? at("A", b) : -1;
  if (a >= 0) idx = d > c ? [a, b, c, d] : [a, b, c];
  if (idx.length < 3) return { text };
  const used = new Set<number>();
  const opts = idx.map((from, k) => {
    used.add(from);
    const words = [/^\s*[A-D]\s*(.*)$/.exec(lines[from])![1].trim()];
    const stop = k + 1 < idx.length ? idx[k + 1] : Math.min(lines.length, from + 3);
    for (let j = from + 1; j < stop; j++) {
      const s = lines[j].trim();
      if (!s) { if (k + 1 >= idx.length) break; continue; }
      if (markOf(s).length || (k + 1 >= idx.length && s.length > 40)) break;
      words.push(s); used.add(j);
    }
    return { l: "ABCD"[k], t: words.filter(Boolean).join(" ").replace(/\s{2,}/g, " ") };
  });
  return { text: lines.filter((_, i) => !used.has(i)).join("\n"), options: opts };
}

// private-use glyphs (tick boxes, symbol fonts) print as empty boxes; short table cells get one line each, not a blank gap
const tidy = (s: string) => s.replace(/[\uE000-\uF8FF]/g, "").replace(/^(.{1,32})\n\n(?=.{1,32}$)/gm, "$1\n").replace(/[ \t]+$/gm, "").replace(/^\n+|\n+$/g, "").replace(/\n{3,}/g, "\n\n");

export function parseQuestion(raw: string, total?: number | null, num?: string): Parsed {
  const lines = (raw ?? "").replace(/\r/g, "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uE000-\uF8FF]/g, "").split("\n").filter((l) => !NOISE.some((r) => r.test(l)));
  type Raw = { label: string; lines: string[]; choice: boolean };
  const aqa = /\[\d+ marks?\]/.test(raw ?? "");
  const parts: Raw[] = [];
  const stem: string[] = [];
  let letter = "", cur: Raw | null = null, pendingChoice = false, closed = false;
  // old OCR papers number the main parts (i), (ii) with (a), (b) inside them
  let roman = "";
  const romanMajor = /^\s*(?:\d{1,2}\s+)?\(i\)(?:(?!^\s*\(ii\))[\s\S])*?^\s*\(a\)[\s\S]*?^\s*\(ii\)/m.test(raw ?? "") && !/^\s*(?:\d{1,2}\s*)?\(a\)[\s\S]*^\s*\(i\)/m.test(raw ?? "");
  // "(i)" before any letter while "(b)" follows: part (a)'s own line was lost, so (i) is (a)(i)
  const lostA = !romanMajor && /^\s*\(b\)/m.test(raw ?? "") && !/^\s*(?:\d{1,2}\s*)?\(a\)/m.test(raw ?? "");
  const qn = num ? Number(num) : null;
  let lead: string[] = [];
  for (let line of lines) {
    const t = line.trim();
    if (/^(EITHER|OR)$/.test(t)) { pendingChoice = true; continue; }
    // AQA "0 1 . 2" / "1 2 . 3"
    let m = aqa ? /^\s*(\d)\s?(\d)\s*\.\s*(\d{1,2})(?:\s+(.*))?\s*$/.exec(line) : null;
    // stray numbers ("1 5 . 5 million") aren't part labels: the major number must be this question's
    if (m && qn != null && Number(m[1] + m[2]) !== qn) m = null;
    if (m) { cur = { label: `${Number(m[1] + m[2])}.${m[3]}`, lines: [...lead, m[4] ?? ""], choice: pendingChoice }; parts.push(cur); pendingChoice = false; lead = []; closed = false; continue; }
    // AQA question number on its own ("0 1   Figure 1 shows…") or Edexcel/OCR "6 (a) …" / "3     (a) …": strip the leading number
    if (!parts.length && !stem.length) line = line.replace(/^\s*(\d\s?\d|\d{1,2})(?=\s{2,}|\s+\(|\s[A-Z])\s*/, "");
    if (romanMajor) {
      const rm = /^\s*(?:\d{1,2}\s+)?\(([ivx]{1,4})\)\s*(?:\(([a-z])\)\s*)?(.*)$/.exec(line);
      const lm = rm ? null : /^\s*\(([a-h])\)\s*(.*)$/.exec(line);
      if (rm || (lm && roman)) {
        if (rm) roman = rm[1];
        const label = rm ? (rm[2] ? `${roman}(${rm[2]})` : roman) : `${roman}(${lm![1]})`;
        cur = { label, lines: [...lead, rm ? rm[3] : lm![2]], choice: pendingChoice }; parts.push(cur); pendingChoice = false; lead = []; closed = false; continue;
      }
    }
    m = romanMajor ? null : /^\s*(?:\d{1,2}\s*)?\(([a-z])\)\s*(?:\(([ivx]{1,4})\)\s*)?(.*)$/.exec(line);
    // "(i)", "(v)", "(x)" are sub-parts once a letter is running, unless they really are the next letter (h→i, u→v, w→x)
    if (m && letter && /^[ivx]$/.test(m[1]) && String.fromCharCode(m[1].charCodeAt(0) - 1) !== letter && !m[2]) m = null;
    if (m && !letter && lostA && /^[ivx]$/.test(m[1]) && !m[2]) { letter = "a"; m = null; }
    const r = m || romanMajor ? null : /^\s*\(([ivx]{1,4})\)\s*(.*)$/.exec(line);
    if (m || (r && letter)) {
      if (m) letter = m[1];
      const label = m ? (m[2] ? `${letter}(${m[2]})` : letter) : `${letter}(${r![1]})`;
      cur = { label, lines: [...lead, m ? m[3] : r![2]], choice: pendingChoice }; parts.push(cur); pendingChoice = false; lead = []; closed = false; continue;
    }
    // words after a part's mark ("[3]" / "(4)") introduce the next part, e.g. "The point B has position vector 6i."
    if (cur && closed && !/^(Answer|Write|Give)/.test(t) && !markOf(line).length) { lead.push(line); continue; }
    if (cur) { cur.lines.push(line); if (markOf(line).length) closed = true; } else stem.push(line);
  }
  if (lead.length) (cur ? cur.lines : stem).push(...lead);
  // a letter that only introduces roman sub-parts ("(a) The polynomial… (i) Show…") keeps its words as a lead-in
  // papers that list the parts twice (once compact with the marks bunched up, once with answer space): per label,
  // keep the copy that carries exactly one mark, else the last copy
  const byLabel = new Map<string, Part & { n: number; all: number[] }>();
  for (const r of parts) {
    let text = tidy(r.lines.join("\n"));
    const ms = markOf(text);
    text = tidy(text.replace(/\s*\[(\d{1,2})\s*marks?\]\s*$/gim, "").replace(/\s{2,}\[(\d{1,2})\]\s*$/gm, "").replace(/\s\[(\d{1,2})\]\s*$/gm, "").replace(/^\s*\((\d{1,2})\)\s*$/gm, ""));
    const o = options(text);
    const p = { label: r.label, text: tidy(o.text), marks: ms.length ? ms[0] : null, n: ms.length, all: ms, ...(o.options ? { options: o.options } : {}), ...(r.choice ? { choice: true } : {}) };
    const prev = byLabel.get(p.label);
    if (prev && prev.n === 1 && p.n !== 1) continue;
    byLabel.set(p.label, p);
  }
  // fold "(a)" lead-ins with no marks into their first roman sub-part
  // marks printed bunched together after the last part ("(4)" "(1)" under (b)) belong to the unmarked parts before it, in order
  const list = [...byLabel.values()];
  for (let i = 0; i < list.length; i++) {
    const k = list[i].all.length;
    if (k < 2) continue;
    const before = list.slice(Math.max(0, i - k + 1), i);
    if (before.length === k - 1 && before.every((b) => b.marks == null)) { before.forEach((b, j) => { b.marks = list[i].all[j]; }); list[i].marks = list[i].all[k - 1]; }
  }
  const out: Part[] = list.map(({ n: _n, all: _a, ...p }) => { void _n; void _a; return p; });
  // the PDF sometimes prints a multiple-choice part's options after the NEXT part's wording: give them back
  const asks = (t: string) => /which (one )?of the following|most likely|:\s*$|is:?\s*$|are:?\s*$/i.test(t.trim());
  for (let i = 1; i < out.length; i++) {
    const p = out[i], prev = out[i - 1];
    if (p.options && !prev.options && asks(prev.text) && !asks(p.text) && prev.marks === 1) { prev.options = p.options; delete p.options; }
  }
  for (let i = 0; i < out.length - 1; i++) {
    const p = out[i], n = out[i + 1];
    if (p.marks == null && !p.options && !p.label.includes("(") && n.label.startsWith(`${p.label}(`)) { n.text = tidy(`${p.text}\n\n${n.text}`); out.splice(i, 1); i--; }
  }
  // a part whose wording didn't survive the PDF (often it sits inside a diagram): keep its place and its marks
  const letters = out.map((p) => /^([a-h])/.exec(p.label)?.[1]).filter(Boolean) as string[];
  if (letters.length && !romanMajor && !aqa) {
    const have = new Set(letters), last = letters.reduce((a, b) => (b > a ? b : a));
    const missing = "abcdefgh".slice(0, "abcdefgh".indexOf(last)).split("").filter((c) => !have.has(c));
    const got = out.reduce((a, p) => a + (p.choice ? 0 : p.marks ?? 0), 0) + Math.max(0, ...out.filter((p) => p.choice).map((p) => p.marks ?? 0));
    const left = total != null ? total - got : null;
    for (const c of missing.reverse()) {
      const at = out.findIndex((p) => p.label >= c);
      out.splice(at < 0 ? out.length : at, 0, { label: c, text: "This part's wording didn't come through from the paper (it's printed with a diagram). The Mark scheme tab shows what it asks.", marks: missing.length === 1 && left != null && left > 0 ? left : null, missing: true });
    }
    // and an unmarked part takes whatever is left over
    const un = out.filter((p) => p.marks == null && !p.choice);
    const got2 = out.reduce((a, p) => a + (p.choice ? 0 : p.marks ?? 0), 0) + Math.max(0, ...out.filter((p) => p.choice).map((p) => p.marks ?? 0));
    if (un.length === 1 && total != null && total > got2) un[0].marks = total - got2;
  }
  const s = options(tidy(stem.join("\n")));
  const sum = out.reduce((a, p) => a + (p.choice ? 0 : p.marks ?? 0), 0) + Math.max(0, ...out.filter((p) => p.choice).map((p) => p.marks ?? 0));
  const whole = markOf(stem.join("\n")).reduce((a, b) => a + b, 0);
  return {
    stem: tidy(s.text.replace(/\s*\[(\d{1,2})\s*marks?\]\s*$/gim, "").replace(/\s{2,}\[(\d{1,2})\]\s*$/gm, "").replace(/^\s*\((\d{1,2})\)\s*$/gm, "")),
    ...(s.options ? { stemOptions: s.options } : {}),
    parts: out,
    total: total ?? (sum || whole || null),
  };
}

/** "The only correct answer is C" / AQA "C" answer rows: the letter a multiple-choice part's mark scheme gives. */
export function mcqAnswer(markScheme: string | undefined, label?: string): string | null {
  if (!markScheme) return null;
  let s = markScheme;
  if (label) {
    const at = s.search(new RegExp(`\\b\\d{1,2}\\s?\\(?${label.replace(/[()]/g, "\\$&")}\\)?`));
    if (at >= 0) s = s.slice(at);
  }
  const m = /correct answer is\s*\(?([A-D])\b/i.exec(s) ?? /^\s*\d{1,2}\s{2,}([A-D])\s*$/m.exec(s);
  return m ? m[1] : null;
}
