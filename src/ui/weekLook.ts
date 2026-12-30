// How blocks look on a week grid (the dashboard's week and School › Timetable share it).
// Colour carries meaning: one colour per subject, everywhere.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type A = any;

const NAMED: [RegExp, string][] = [[/^further maths/i, "var(--subj-fm)"], [/^maths/i, "var(--subj-maths)"], [/^physics/i, "var(--subj-physics)"], [/^econ/i, "var(--subj-econ)"], [/^free time/i, "#2dd4bf"], [/^free/i, "#94a3b8"], [/^lunch/i, "#fde68a"], [/^break/i, "#e2e8f0"], [/^games|football|^pe\b|sport/i, "#a3e635"], [/^gym/i, "#e46a6c"], [/^pshe|tutor time|assembly/i, "#f9a8d4"], [/^tutor/i, "#e879f9"], [/^schoolwork|homework/i, "#60a5fa"], [/^dinner/i, "#fdba74"], [/^morning/i, "#c4b5fd"], [/^sleep|bed/i, "#818cf8"], [/^study|^other/i, "#86efac"]];
export const colourOf = (subject?: string | null, room?: string | null) => {
  const sj = String(subject ?? ""); const hit = NAMED.find(([re]) => re.test(sj === "Other" && room ? String(room) : sj)); if (hit) return hit[1];
  let h = 0; for (const ch of sj) h = (h * 31 + ch.charCodeAt(0)) % 360; return `hsl(${h} 70% 68%)`;
};

export const CONTAINER_RE = /school ?work|homework|free time|^study/i;
export const isHw = (p: A) => /homework/i.test(`${p.method ?? ""} ${p.kind ?? ""} ${p.source ?? ""}`) || !!p.homework_id;
export const SUBJ: [RegExp, string][] = [[/^further maths|^fm\b/i, "var(--subj-fm)"], [/^maths/i, "var(--subj-maths)"], [/^physics/i, "var(--subj-physics)"], [/^econ/i, "var(--subj-econ)"], [/gym|workout|run\b|football|swim|sport|games|^pe\b/i, "var(--subj-gym)"], [/read/i, "var(--subj-read)"]];
export const subjCol = (s?: string | null, room?: string | null) => SUBJ.find(([re]) => re.test(String(s ?? "")))?.[1] ?? colourOf(s, room);
export const tint = (col: string, pct: number) => `color-mix(in srgb, ${col} ${pct}%, transparent)`;
export const ink = (col: string) => `color-mix(in srgb, ${col} 62%, var(--text))`;
export const HATCH = "repeating-linear-gradient(135deg, transparent 0 6px, color-mix(in srgb, var(--text-dim) 9%, transparent) 6px 7px)";

/** A laid-out block ({ kind: "sess" | "busy", it }) -> its style, label and secondary line. */
export function look(l: A): { style: React.CSSProperties; label: string; meta?: string } {
  const it = l.it;
  if (l.kind === "sess") {
    const col = subjCol(it.subject);
    const label = `${it.subject ? `${String(it.subject).replace("Further Maths", "FM")} · ` : ""}${it.topic ?? "Revision"}`;
    const meta = isHw(it) ? "Homework" : it.method ?? undefined;
    if (it.status === "proposed") return { label: `+ ${label}`, meta: "Apollo · proposed", style: { background: tint(col, 8), border: `1px dashed ${col}`, color: ink(col) } };
    if (it.status === "done") return { label: `✓ ${label}`, meta, style: { background: tint(col, 9), border: `1px solid ${tint(col, 22)}`, borderLeft: `3px solid ${tint(col, 60)}`, color: "var(--text-dim)" } };
    if (it.status === "missed") return { label, meta: "missed", style: { background: "var(--surface-2)", border: "1px solid var(--border)", color: "var(--text-faint, var(--text-dim))", textDecoration: "line-through" } };
    return { label, meta, style: { background: tint(col, 16), border: `1px solid ${tint(col, 30)}`, borderLeft: `3px solid ${col}`, color: ink(col) } };
  }
  const label = String(it.why ?? it.subject ?? "");
  if (it.table === "events") {
    if (it.kind === "exam") return { label, meta: "Test", style: { background: "var(--subj-test)", border: "1px solid var(--subj-test)", color: "#fff", fontWeight: 600 } };
    return { label, meta: it.kind && it.kind !== "other" ? it.kind : undefined, style: { background: tint("var(--warn, #e5a03b)", 14), border: `1px solid ${tint("var(--warn, #e5a03b)", 35)}`, color: ink("var(--warn, #e5a03b)") } };
  }
  if (it.table === "timetable" && (CONTAINER_RE.test(`${it.subject ?? ""} ${it.room ?? ""}`) || it.free)) return { label, style: { background: "transparent", border: "1px dashed var(--border-2, var(--border))", color: "var(--text-faint, var(--text-dim))" } };
  if (it.table === "timetable") return { label, meta: it.room ?? undefined, style: { background: "var(--surface-2)", backgroundImage: HATCH, border: "1px solid var(--border)", borderLeft: `2px solid ${tint(subjCol(it.subject, it.room), 70)}`, color: "var(--text-dim)" } };
  if (SUBJ[4][0].test(label)) return { label, style: { background: tint("var(--subj-gym)", 15), border: `1px solid ${tint("var(--subj-gym)", 30)}`, borderLeft: "3px solid var(--subj-gym)", color: ink("var(--subj-gym)") } };
  return { label, style: { background: "var(--surface-2)", border: "1px solid var(--border)", color: "var(--text-dim)" } };
}
