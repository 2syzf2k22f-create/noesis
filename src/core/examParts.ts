// Splits a past-paper question's text into its stem and parts, so it can be shown like the printed paper
// ((a), (b)(i)… on their own lines, marks on the right, multiple-choice options listed) and marked part by part.
// Used by scripts/build-library.mts (marks per part for the library filters) and by the paper library page.
// Handles the three layouts we hold: Edexcel ("(a) …" then "(4)"), OCR ("(a) … [4]") and AQA ("0 1 . 2 … [2 marks]").

export type Option = { l: string; t: string };
export type Part = { label: string; text: string; marks: number | null; options?: Option[]; choice?: boolean; answer?: string };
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

export function parseQuestion(raw: string, total?: number | null): Parsed {
  const lines = (raw ?? "").replace(/\r/g, "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uE000-\uF8FF]/g, "").split("\n").filter((l) => !NOISE.some((r) => r.test(l)));
  type Raw = { label: string; lines: string[]; choice: boolean };
  const aqa = /\[\d+ marks?\]/.test(raw ?? "");
  const parts: Raw[] = [];
  const stem: string[] = [];
  let letter = "", cur: Raw | null = null, pendingChoice = false, closed = false;
  let lead: string[] = [];
  for (let line of lines) {
    const t = line.trim();
    if (/^(EITHER|OR)$/.test(t)) { pendingChoice = true; continue; }
    // AQA "0 1 . 2" / "1 2 . 3"
    let m = aqa ? /^\s*(\d)\s?(\d)\s*\.\s*(\d{1,2})\s+(.*)$/.exec(line) : null;
    if (m) { cur = { label: `${Number(m[1] + m[2])}.${m[3]}`, lines: [...lead, m[4]], choice: pendingChoice }; parts.push(cur); pendingChoice = false; lead = []; closed = false; continue; }
    // AQA question number on its own ("0 1   Figure 1 shows…") or Edexcel/OCR "6 (a) …" / "3     (a) …": strip the leading number
    if (!parts.length && !stem.length) line = line.replace(/^\s*(\d\s?\d|\d{1,2})(?=\s{2,}|\s+\(|\s[A-Z])\s*/, "");
    m = /^\s*(?:\d{1,2}\s*)?\(([a-z])\)\s*(?:\(([ivx]{1,4})\)\s*)?(.*)$/.exec(line);
    // "(i)", "(v)", "(x)" are sub-parts once a letter is running, unless they really are the next letter (h→i, u→v, w→x)
    if (m && letter && /^[ivx]$/.test(m[1]) && String.fromCharCode(m[1].charCodeAt(0) - 1) !== letter && !m[2]) m = null;
    const r = m ? null : /^\s*\(([ivx]{1,4})\)\s*(.*)$/.exec(line);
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
  const byLabel = new Map<string, Part & { n: number }>();
  for (const r of parts) {
    let text = tidy(r.lines.join("\n"));
    const ms = markOf(text);
    text = tidy(text.replace(/\s*\[(\d{1,2})\s*marks?\]\s*$/gim, "").replace(/\s{2,}\[(\d{1,2})\]\s*$/gm, "").replace(/\s\[(\d{1,2})\]\s*$/gm, "").replace(/^\s*\((\d{1,2})\)\s*$/gm, ""));
    const o = options(text);
    const p = { label: r.label, text: tidy(o.text), marks: ms.length ? ms[0] : null, n: ms.length, ...(o.options ? { options: o.options } : {}), ...(r.choice ? { choice: true } : {}) };
    const prev = byLabel.get(p.label);
    if (prev && prev.n === 1 && p.n !== 1) continue;
    byLabel.set(p.label, p);
  }
  // fold "(a)" lead-ins with no marks into their first roman sub-part
  const out: Part[] = [...byLabel.values()].map(({ n: _n, ...p }) => { void _n; return p; });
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
