"use client";
// A scientific calculator for lessons (like a Casio): type or click, degrees/radians, trig and inverses, logs,
// powers and roots, factorial, nCr/nPr, π and e, Ans, memory, a history you can click to reuse, and standard
// form results. Its own small parser (no eval).
import { useEffect, useRef, useState } from "react";

type Tok = { t: "n"; v: number } | { t: "id"; v: string } | { t: "op"; v: string };
const FN: Record<string, (x: number, deg: boolean) => number> = {
  sin: (x, d) => Math.sin(d ? (x * Math.PI) / 180 : x), cos: (x, d) => Math.cos(d ? (x * Math.PI) / 180 : x), tan: (x, d) => Math.tan(d ? (x * Math.PI) / 180 : x),
  asin: (x, d) => (d ? (Math.asin(x) * 180) / Math.PI : Math.asin(x)), acos: (x, d) => (d ? (Math.acos(x) * 180) / Math.PI : Math.acos(x)), atan: (x, d) => (d ? (Math.atan(x) * 180) / Math.PI : Math.atan(x)),
  sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, asinh: Math.asinh, acosh: Math.acosh, atanh: Math.atanh,
  ln: Math.log, log: Math.log10, sqrt: Math.sqrt, cbrt: Math.cbrt, abs: Math.abs, exp: Math.exp, floor: Math.floor, ceil: Math.ceil, round: Math.round,
};
function fact(n: number) { if (n < 0 || !Number.isInteger(n)) { // gamma for non-integers
    const g = 7, c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
    const gam = (z: number): number => { if (z < 0.5) return Math.PI / (Math.sin(Math.PI * z) * gam(1 - z)); z -= 1; let x = c[0]; for (let i = 1; i < g + 2; i++) x += c[i] / (z + i); const t = z + g + 0.5; return Math.sqrt(2 * Math.PI) * t ** (z + 0.5) * Math.exp(-t) * x; };
    return gam(n + 1); }
  let r = 1; for (let i = 2; i <= n; i++) r *= i; return r; }
const nCr = (n: number, r: number) => fact(n) / (fact(r) * fact(n - r));
const nPr = (n: number, r: number) => fact(n) / fact(n - r);

function lex(src: string): Tok[] {
  const s = src.replace(/×/g, "*").replace(/÷/g, "/").replace(/−/g, "-").replace(/π/g, "pi").replace(/√/g, "sqrt").replace(/\*\*/g, "^").replace(/²/g, "^2").replace(/³/g, "^3").replace(/⁻¹/g, "^-1");
  const out: Tok[] = []; let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) { i++; continue; }
    const num = /^(\d+\.?\d*|\.\d+)(E[+-]?\d+|e[+-]?\d+(?![a-z]))?/.exec(s.slice(i));
    if (num) { out.push({ t: "n", v: parseFloat(num[0].replace(/E/, "e")) }); i += num[0].length; continue; }
    const id = /^[a-zA-Z]+/.exec(s.slice(i));
    if (id) { out.push({ t: "id", v: id[0] }); i += id[0].length; continue; }
    if ("+-*/^()!%,".includes(ch)) { out.push({ t: "op", v: ch }); i++; continue; }
    throw new Error(`Unexpected "${ch}"`);
  }
  return out;
}
/** Evaluate a maths expression. Implicit multiplication (2π, 3(4+1), 2sin30) works. */
export function calc(src: string, o: { deg: boolean; ans: number; mem: number }): number {
  const tk = lex(src); let p = 0;
  const peek = () => tk[p], take = () => tk[p++];
  const isOp = (v: string) => peek()?.t === "op" && peek()!.v === v;
  const startsAtom = () => { const t = peek(); return !!t && (t.t === "n" || t.t === "id" || (t.t === "op" && t.v === "(")); };
  function expr(): number { let v = term(); while (isOp("+") || isOp("-")) { const op = take().v; const r = term(); v = op === "+" ? v + r : v - r; } return v; }
  function term(): number {
    let v = unary();
    for (;;) {
      if (isOp("*") || isOp("/")) { const op = take().v; const r = unary(); v = op === "*" ? v * r : v / r; }
      else if (peek()?.t === "id" && (peek()!.v === "C" || peek()!.v === "P" || peek()!.v === "nCr" || peek()!.v === "nPr")) { const op = String(take().v); const r = unary(); v = op.endsWith("C") ? nCr(v, r) : nPr(v, r); }
      else if (startsAtom()) v = v * unary(); // implicit multiplication
      else return v;
    }
  }
  function unary(): number { if (isOp("-")) { take(); return -unary(); } if (isOp("+")) { take(); return unary(); } return power(); }
  function power(): number { const b = postfix(); if (isOp("^")) { take(); return b ** unary(); } return b; }
  function postfix(): number { let v = atom(); for (;;) { if (isOp("!")) { take(); v = fact(v); } else if (isOp("%")) { take(); v = v / 100; } else return v; } }
  function atom(): number {
    const t = take(); if (!t) throw new Error("Incomplete");
    if (t.t === "n") return t.v;
    if (t.t === "op" && t.v === "(") { const v = expr(); if (isOp(")")) take(); return v; } // a missing ) at the end is fine
    if (t.t === "id") {
      const k = t.v;
      if (k === "pi") return Math.PI; if (k === "e") return Math.E; if (k === "Ans" || k === "ans") return o.ans; if (k === "M") return o.mem;
      if (k === "g") return 9.81;
      if (FN[k]) { const a = isOp("(") ? (take(), (() => { const v = expr(); if (isOp(")")) take(); return v; })()) : power(); return FN[k](a, o.deg); }
      if (k === "root" || k === "logb") { if (!isOp("(")) throw new Error(`${k}(a, b)`); take(); const a = expr(); if (!isOp(",")) throw new Error(`${k}(a, b)`); take(); const b = expr(); if (isOp(")")) take(); return k === "root" ? Math.sign(b) * Math.abs(b) ** (1 / a) : Math.log(b) / Math.log(a); }
      throw new Error(`Unknown "${k}"`);
    }
    throw new Error(`Unexpected "${t.v}"`);
  }
  const v = expr(); if (p < tk.length) throw new Error(`Unexpected "${(tk[p] as { v: unknown }).v}"`);
  return v;
}
export function fmtNum(v: number) {
  if (!Number.isFinite(v)) return Number.isNaN(v) ? "Math ERROR" : v > 0 ? "∞" : "-∞";
  if (Math.abs(v) < 1e-12) return "0";
  const a = Math.abs(v);
  if (a >= 1e10 || a < 1e-4) { const [m, e] = v.toExponential(8).split("e"); return `${String(parseFloat(m))} × 10^${Number(e)}`; }
  return String(parseFloat(v.toPrecision(12)));
}

const KEYS: [string, string, string?][][] = [
  [["sin", "sin("], ["cos", "cos("], ["tan", "tan("], ["(", "("], [")", ")"], ["⌫", "BS"]],
  [["sin⁻¹", "asin("], ["cos⁻¹", "acos("], ["tan⁻¹", "atan("], ["x²", "^2"], ["xʸ", "^"], ["AC", "AC"]],
  [["√", "sqrt("], ["ʸ√x", "root(", "root(n, x)"], ["ln", "ln("], ["log", "log("], ["logₐ", "logb(", "logb(base, x)"], ["eˣ", "e^("]],
  [["7", "7"], ["8", "8"], ["9", "9"], ["÷", "÷"], ["x!", "!"], ["nCr", "C", "e.g. 5C2"]],
  [["4", "4"], ["5", "5"], ["6", "6"], ["×", "×"], ["x⁻¹", "^-1"], ["nPr", "P", "e.g. 5P2"]],
  [["1", "1"], ["2", "2"], ["3", "3"], ["−", "-"], ["π", "π"], ["e", "e"]],
  [["0", "0"], [".", "."], ["×10ˣ", "E", "standard form, e.g. 3E8"], ["+", "+"], ["Ans", "Ans"], ["=", "="]],
];

export function Calculator({ onClose }: { onClose?: () => void }) {
  const [src, setSrc] = useState("");
  const [deg, setDeg] = useState(true);
  const [ans, setAns] = useState(0);
  const [mem, setMem] = useState(0);
  const [hist, setHist] = useState<{ q: string; a: string; v: number }[]>([]);
  const [err, setErr] = useState("");
  const inp = useRef<HTMLInputElement>(null);
  useEffect(() => { queueMicrotask(() => { try { const j = JSON.parse(localStorage.getItem("noesis.calc") ?? "null"); if (j) { setDeg(j.deg ?? true); setMem(j.mem ?? 0); setHist(j.hist ?? []); setAns(j.ans ?? 0); } } catch {} }); }, []);
  const persist = (x: object) => { try { localStorage.setItem("noesis.calc", JSON.stringify({ deg, mem, hist, ans, ...x })); } catch {} };
  let preview = "";
  try { if (src.trim()) preview = fmtNum(calc(src, { deg, ans, mem })); } catch { preview = ""; }
  const run = () => {
    if (!src.trim()) return;
    try { const v = calc(src, { deg, ans, mem }); const h = [{ q: src, a: fmtNum(v), v }, ...hist].slice(0, 30); setHist(h); setAns(v); setSrc(""); setErr(""); persist({ hist: h, ans: v }); }
    catch (e) { setErr(e instanceof Error ? e.message : "Syntax ERROR"); }
  };
  const press = (k: string) => {
    if (k === "=") return run();
    if (k === "AC") { setSrc(""); setErr(""); return; }
    if (k === "BS") { setSrc((s) => s.slice(0, -1)); return; }
    setSrc((s) => (s === "" && /^[+\-×÷^!]|^\^/.test(k) && k !== "-" ? "Ans" + k : s + k)); // start with an operator → carry on from Ans
    inp.current?.focus();
  };
  const B = { height: 34, borderRadius: 8, border: "1px solid var(--border)", background: "var(--surface-2)", color: "var(--text)", fontSize: 13, cursor: "pointer", padding: 0 } as const;
  return (
    <div style={{ display: "grid", gap: 6, padding: 10, borderRadius: 12, background: "var(--surface)", border: "1px solid var(--border)", width: "100%", maxWidth: 380 }}>
      <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
        <b style={{ fontSize: 13 }}>🧮 Calculator</b>
        <button className="pill" style={{ height: 24, fontSize: 11 }} onClick={() => { setDeg(!deg); persist({ deg: !deg }); }} title="Angle mode">{deg ? "DEG" : "RAD"}</button>
        <button className="pill" style={{ height: 24, fontSize: 11 }} title="Store the last answer in memory" onClick={() => { setMem(ans); persist({ mem: ans }); }}>M=Ans</button>
        <button className="pill" style={{ height: 24, fontSize: 11 }} title="Insert memory" onClick={() => press("M")}>M{mem ? ` (${fmtNum(mem)})` : ""}</button>
        <span style={{ flex: 1 }} />
        {onClose && <button className="pill" style={{ height: 24, fontSize: 11 }} onClick={onClose}>✕</button>}
      </div>
      <div style={{ maxHeight: 110, overflowY: "auto", display: "grid", gap: 2, fontSize: 12 }}>
        {[...hist].reverse().map((h, i) => <button key={i} onClick={() => setSrc((s) => s + `(${h.q})`)} title="Click to reuse" style={{ background: "none", border: 0, color: "var(--text-dim)", textAlign: "right", cursor: "pointer", fontFamily: "var(--font-mono, monospace)" }}>{h.q} = <b style={{ color: "var(--text)" }}>{h.a}</b></button>)}
      </div>
      <input ref={inp} value={src} onChange={(e) => { setSrc(e.target.value); setErr(""); }} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); run(); } if (e.key === "Escape") setSrc(""); }}
        placeholder="e.g. 2sin(30)+√(9)^2, 5C2, 3E8/2" spellCheck={false}
        style={{ height: 38, padding: "0 10px", borderRadius: 8, background: "var(--bg)", color: "var(--text)", border: "1px solid var(--border)", fontFamily: "var(--font-mono, monospace)", fontSize: 15, textAlign: "right" }} />
      <div style={{ minHeight: 18, textAlign: "right", fontSize: 13, color: err ? "var(--danger, #d83a3a)" : "var(--text-dim)", fontFamily: "var(--font-mono, monospace)" }}>{err || (preview && `= ${preview}`)}</div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(6, 1fr)", gap: 4 }}>
        {KEYS.flat().map(([l, k, t]) => <button key={l} title={t} onMouseDown={(e) => e.preventDefault()} onClick={() => press(k)} style={{ ...B, ...(k === "=" ? { background: "var(--accent)", color: "#08101f", fontWeight: 700 } : /^\d$|^\.$/.test(k) ? { background: "var(--bg)" } : {}) }}>{l}</button>)}
      </div>
    </div>
  );
}
