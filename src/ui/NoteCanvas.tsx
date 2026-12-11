"use client";
/* eslint-disable react-hooks/refs, react-hooks/immutability -- the pen stroke being drawn lives in a ref and is re-rendered by a counter, on purpose (smooth drawing) */
// A OneNote-style page: draw and write anywhere (pen, highlighter, eraser; pressure on a stylus), text boxes you
// can place, move and resize (Markdown + maths + diagrams), pictures you paste or drop and resize, a full-screen
// mode with Apollo beside the page ("add a Keynesian LRAS against AD diagram"), and a whiteboard you can fill
// and wipe. The page's text is kept in the note's body too, so search, flashcards and filing all see it.
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { RichText } from "./RichText";
import { autocorrectAtCaret } from "./autocorrect";
import u from "./ui.module.css";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type A = any;
import { canvasText, emptyCanvas, type Canvas, type El, type Stroke } from "./noteCanvasModel";
export { canvasText, emptyCanvas, type Canvas, type El, type Stroke };
const W = 1100; // page width in page units (scales to fit the screen)
const rid = () => Math.random().toString(36).slice(2, 10);
const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const clean = (h: string) => h.replace(/<script[\s\S]*?<\/script>/gi, "").replace(/\son\w+="[^"]*"/gi, "");

/** A OneNote-style text box: click anywhere in it to type there; formatting via the toolbar (bold, colours, size…). */
function RichBox({ html, fs, editable, focus, onInput, onFocus, onBlur, autocorrect }: { html: string; fs: number; editable: boolean; focus?: boolean; autocorrect?: boolean; onInput: (h: string) => void; onFocus: () => void; onBlur: (h: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  // only push outside changes in while you're not typing (so the caret never jumps)
  useEffect(() => { const d = ref.current; if (d && document.activeElement !== d && d.innerHTML !== html) d.innerHTML = clean(html); }, [html]);
  // a box you've just made gets the caret straight away
  useEffect(() => { const d = ref.current; if (focus && d && document.activeElement !== d) { d.focus(); const r = document.createRange(); r.selectNodeContents(d); r.collapse(false); const sl = window.getSelection(); sl?.removeAllRanges(); sl?.addRange(r); } }, [focus]);
  return <div ref={ref} className="note-ink-text note-rich" contentEditable={editable} suppressContentEditableWarning spellCheck
    onFocus={onFocus}
    onKeyDown={(e) => { if (autocorrect && !e.ctrlKey && !e.metaKey && (e.key === " " || e.key === "Enter" || /^[.,;:!?)]$/.test(e.key))) autocorrectAtCaret(); }}
    onInput={(e) => onInput(clean((e.target as HTMLDivElement).innerHTML))} onBlur={(e) => onBlur((e.target as HTMLDivElement).innerHTML)}
    style={{ minHeight: 32, outline: "none", color: "#1a1a1a", fontSize: fs, lineHeight: fs <= 20 ? "32px" : 1.3, whiteSpace: "pre-wrap", wordBreak: "break-word", cursor: editable ? "text" : "inherit" }} />;
}
type Tool = "lasso" | "divider" | "select" | "pen" | "pencil" | "hl" | "erase" | "text" | "sticky" | "line" | "arrow" | "rect" | "ellipse";
const SHAPES: Tool[] = ["line", "arrow", "rect", "ellipse"];
function shapePts(t: Tool, a: [number, number], b: [number, number]): [number, number][] {
  if (t === "rect") return [a, [b[0], a[1]], b, [a[0], b[1]], a];
  if (t === "ellipse") { const cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2, rx = Math.abs(b[0] - a[0]) / 2, ry = Math.abs(b[1] - a[1]) / 2; return Array.from({ length: 49 }, (_, i) => [cx + rx * Math.cos((i / 48) * 2 * Math.PI), cy + ry * Math.sin((i / 48) * 2 * Math.PI)] as [number, number]); }
  return [a, b];
}
function arrowHead(a: [number, number], b: [number, number]): [number, number][] {
  const ang = Math.atan2(b[1] - a[1], b[0] - a[0]), L = 14;
  return [[b[0] - L * Math.cos(ang - 0.45), b[1] - L * Math.sin(ang - 0.45)], b, [b[0] - L * Math.cos(ang + 0.45), b[1] - L * Math.sin(ang + 0.45)]];
}
const path = (s: Stroke) => s.pts.length === 1 ? `M${s.pts[0][0]},${s.pts[0][1]}l0.1,0` : s.pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join("");
async function shrink(f: Blob, max = 1400) {
  const img = await createImageBitmap(f); const k = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement("canvas"); c.width = img.width * k; c.height = img.height * k; c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  return { src: c.toDataURL("image/jpeg", 0.85), w: c.width, h: c.height };
}

export function NoteCanvas({ value, onChange, side, pageRef }: { value: Canvas; onChange: (c: Canvas) => void; side?: React.ReactNode; pageRef?: React.RefObject<HTMLDivElement | null> }) {
  const [tool, setTool] = useState<Tool>("select");
  const [eraser, setEraser] = useState<{ mode: "stroke" | "point"; r: number }>({ mode: "stroke", r: 12 });
  const [zoom, setZoom] = useState(1);
  // dark mode: the page is shown inverted (black ink → white, white paper → dark) with hues kept; pictures are flipped back
  const [dark, setDark] = useState(false);
  useEffect(() => { queueMicrotask(() => { try { setDark(localStorage.getItem("noesis.noteDark") === "1"); } catch {} }); }, []);
  const toggleDark = () => { setDark(!dark); try { localStorage.setItem("noesis.noteDark", dark ? "0" : "1"); } catch {} };
  const clip = useRef<El | null>(null);
  const future = useRef<Canvas[]>([]);
  const shapeStart = useRef<[number, number] | null>(null);
  // pen / highlighter / eraser settings are remembered across all notes
  const [prefs, setPrefs] = useState({ autocorrect: true, color: "#1b2a6b", size: 2.5, penOp: 1, hlColor: "#ffe066", hlSize: 16, hlOp: 0.4 });
  useEffect(() => { queueMicrotask(() => { try { const j = JSON.parse(localStorage.getItem("noesis.inkPrefs") ?? "null"); if (j) { setPrefs((p) => ({ ...p, ...j })); if (j.eraser) setEraser(j.eraser); } } catch {} }); }, []);
  const setPref = (patch: Partial<typeof prefs> & { eraser?: { mode: "stroke" | "point"; r: number } }) => { const { eraser: er, ...rest } = patch; const next = { ...prefs, ...rest }; setPrefs(next); if (er) setEraser(er); try { localStorage.setItem("noesis.inkPrefs", JSON.stringify({ ...next, eraser: er ?? eraser })); } catch {} };
  const color = tool === "hl" ? prefs.hlColor : prefs.color, size = tool === "hl" ? prefs.hlSize : prefs.size;
  const setColor = (x: string) => setPref(tool === "hl" ? { hlColor: x } : { color: x });
  const setSize = (x: number) => setPref(tool === "hl" ? { hlSize: x } : { size: x });
  const [full, setFull] = useState(false);
  // Apollo beside the page (full screen): resizable by dragging its edge, and can be hidden; both remembered
  const [sideW, setSideW] = useState(380);
  const [sideOpen, setSideOpen] = useState(true);
  const sideDrag = useRef<{ x: number; w: number } | null>(null);
  useEffect(() => { queueMicrotask(() => { try { const w = Number(localStorage.getItem("noesis.sideW")); if (w) setSideW(Math.min(w, Math.round(window.innerWidth * 0.6))); else setSideW(Math.round(Math.min(380, window.innerWidth * 0.3))); setSideOpen(localStorage.getItem("noesis.sideOpen") !== "0"); } catch {} }); }, []);
  const toggleSide = (v: boolean) => { setSideOpen(v); try { localStorage.setItem("noesis.sideOpen", v ? "1" : "0"); } catch {} };
  const [board, setBoard] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [scale, setScale] = useState(1);
  const hostRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const cur = useRef<Stroke | null>(null);
  const [, force] = useState(0);
  const drag = useRef<{ id: string; mode: "move" | "size"; sx: number; sy: number; ox: number; oy: number; ow: number; oh: number } | null>(null);
  const hist = useRef<Canvas[]>([]);
  // lasso: Ctrl+drag (or the Select-ink tool) draws a box; everything inside (ink and boxes) can then be dragged as one
  const [inkSel, setInkSel] = useState<{ s: number[]; e: string[] } | null>(null);
  const justMade = useRef(false);
  useEffect(() => { if (tool !== "lasso" && tool !== "select") queueMicrotask(() => setInkSel(null)); }, [tool]);
  const marq = useRef<{ a: [number, number]; b: [number, number] } | null>(null);
  const grab = useRef<{ x: number; y: number; base: Canvas } | null>(null);
  const c = value;
  const commit = useCallback((next: Canvas) => { future.current = []; hist.current.push(c); if (hist.current.length > 50) hist.current.shift(); onChange(next); }, [c, onChange]);
  // erasing and dragging change the page live, so remember the page as it was before they start
  const snap = () => { future.current = []; hist.current.push(c); if (hist.current.length > 50) hist.current.shift(); };
  const undo = () => { const prev = hist.current.pop(); if (prev) { future.current.push(c); onChange(prev); } };
  const redo = () => { const nx = future.current.pop(); if (nx) { hist.current.push(c); onChange(nx); } };
  const dup = (el: El) => { const id = rid(); commit({ ...c, elements: [...c.elements, { ...el, id, x: el.x + 24, y: el.y + 24, locked: false }] }); setSel(id); };
  // rich-text formatting for the box being typed in: keep the text selection across toolbar clicks
  const range = useRef<Range | null>(null);
  const saveSel = () => { const sl = window.getSelection(); if (sl?.rangeCount && (sl.anchorNode as HTMLElement | null)?.parentElement?.closest(".note-rich")) range.current = sl.getRangeAt(0).cloneRange(); };
  const restoreSel = () => { const sl = window.getSelection(); if (range.current && sl) { sl.removeAllRanges(); sl.addRange(range.current); } };
  const boxOf = () => (window.getSelection()?.anchorNode as HTMLElement | null)?.parentElement?.closest(".note-rich") as HTMLDivElement | null;
  // formatting a highlighted bit must not leak into what you type straight after it (clicking B with nothing selected still does)
  const leak = useRef<{ cmd: string; r: Range } | null>(null);
  const TOGGLES = ["bold", "italic", "underline", "strikeThrough"];
  useEffect(() => {
    const h = (e: InputEvent) => {
      const p = leak.current; if (!p || !e.inputType.startsWith("insert")) return;
      const sl = window.getSelection(); if (!sl?.isCollapsed || !sl.anchorNode) return;
      let atEnd = false;
      try { atEnd = p.r.comparePoint(sl.anchorNode, sl.anchorOffset) === 0 && (sl.anchorNode.nodeType !== Node.TEXT_NODE || sl.anchorOffset === (sl.anchorNode.textContent ?? "").length); } catch {}
      leak.current = null;
      if (atEnd && document.queryCommandState(p.cmd)) document.execCommand(p.cmd);
    };
    document.addEventListener("beforeinput", h); return () => document.removeEventListener("beforeinput", h);
  }, []);
  const fmt = (cmd: string, val?: string) => {
    if (!boxOf()) restoreSel();
    const box = boxOf(); if (!box) return;
    const ranged = !window.getSelection()?.isCollapsed;
    document.execCommand("styleWithCSS", false, "true"); document.execCommand(cmd, false, val);
    const sl = window.getSelection();
    leak.current = ranged && TOGGLES.includes(cmd) && sl?.rangeCount && document.queryCommandState(cmd) ? { cmd, r: sl.getRangeAt(0).cloneRange() } : null;
    box.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const fmtSize = (px: number) => {
    restoreSel(); const box = boxOf(); const sl = window.getSelection();
    if (!box || !sl || sl.isCollapsed) { if (sel) setEl(sel, { fs: px }); return; }
    document.execCommand("styleWithCSS", false, "false"); document.execCommand("fontSize", false, "7");
    box.querySelectorAll('font[size="7"]').forEach((f) => { const sp = document.createElement("span"); sp.style.fontSize = `${px}px`; sp.innerHTML = f.innerHTML; f.replaceWith(sp); });
    box.dispatchEvent(new Event("input", { bubbles: true }));
  };
  useEffect(() => { const h = () => saveSel(); document.addEventListener("selectionchange", h); return () => document.removeEventListener("selectionchange", h); }, []);
  const setEl = (id: string, patch: Partial<El>) => commit({ ...c, elements: c.elements.map((x) => (x.id === id ? { ...x, ...patch } : x)) });
  // Front = above your drawing (and other boxes); Back = under the drawing (and other boxes)
  const order = (id: string, front: boolean) => { const el = { ...c.elements.find((x) => x.id === id)!, above: front }; const rest = c.elements.filter((x) => x.id !== id); commit({ ...c, elements: front ? [...rest, el] : [el, ...rest] }); };
  const zoomRef = useRef(1); zoomRef.current = zoom;
  // fit the page width to the space available
  useEffect(() => {
    const el = hostRef.current; if (!el) return;
    const ro = new ResizeObserver(() => setScale(Math.min(1.6, Math.max(0.35, el.clientWidth / W)) * zoomRef.current));
    ro.observe(el); return () => ro.disconnect();
  }, [full, zoom]);
  // Ctrl + wheel (or a trackpad pinch) zooms the page; the page scrolls left/right as well as up/down when zoomed in
  useEffect(() => {
    const el = hostRef.current; if (!el) return;
    const w = (e: WheelEvent) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); setZoom((z) => Math.min(4, Math.max(0.25, +(z * (e.deltaY < 0 ? 1.1 : 1 / 1.1)).toFixed(2)))); };
    el.addEventListener("wheel", w, { passive: false }); return () => el.removeEventListener("wheel", w);
  }, [full]);
  const pt = (e: React.PointerEvent): [number, number] => { const r = innerRef.current!.getBoundingClientRect(); return [(e.clientX - r.left) / scale, (e.clientY - r.top) / scale]; };
  const grow = (y: number, cc: Canvas) => (y > cc.height - 200 ? { ...cc, height: Math.ceil((y + 600) / 100) * 100 } : cc);

  const selBox = () => {
    if (!inkSel) return null; const xs: number[] = [], ys: number[] = [];
    inkSel.s.forEach((i) => c.strokes[i]?.pts.forEach((p) => { xs.push(p[0]); ys.push(p[1]); }));
    inkSel.e.forEach((id) => { const el = c.elements.find((x) => x.id === id); if (el) { xs.push(el.x, el.x + el.w); ys.push(el.y, el.y + (el.h ?? 40)); } });
    return xs.length ? { x0: Math.min(...xs) - 8, y0: Math.min(...ys) - 8, x1: Math.max(...xs) + 8, y1: Math.max(...ys) + 8 } : null;
  };
  const down = (e: React.PointerEvent) => {
    if (e.button === 2) return;
    const [x, y] = pt(e);
    const b = selBox();
    if (b && x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1) {
      e.preventDefault(); (e.currentTarget as Element).setPointerCapture?.(e.pointerId); snap(); grab.current = { x, y, base: c }; return;
    }
    if ((e.ctrlKey || e.metaKey || tool === "lasso") && (e.target === e.currentTarget || tool === "lasso")) {
      e.preventDefault(); window.getSelection()?.removeAllRanges(); (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
      marq.current = { a: [x, y], b: [x, y] }; setInkSel(null); setSel(null); setEditing(null); force((n) => n + 1); return;
    }
    if (inkSel) setInkSel(null);
    if (tool === "divider") { commit(grow(y, { ...c, strokes: [...c.strokes, { c: color, w: Math.max(2, size), pts: [[20, y], [W - 20, y]] }] })); return; }
    if (tool === "pen" || tool === "hl" || tool === "pencil") {
      e.preventDefault(); window.getSelection()?.removeAllRanges(); (e.target as Element).setPointerCapture?.(e.pointerId);
      cur.current = { c: color, sq: tool === "hl" || undefined, w: tool === "hl" ? size : tool === "pencil" ? Math.max(1, size * 0.6) : size * (e.pressure && e.pointerType === "pen" ? 0.6 + e.pressure : 1), hl: tool === "hl", op: tool === "hl" ? prefs.hlOp : tool === "pencil" ? 0.65 * prefs.penOp : prefs.penOp < 1 ? prefs.penOp : undefined, pts: [[x, y]] };
      if (e.shiftKey) shapeStart.current = [x, y]; // Shift = a straight line
      force((n) => n + 1);
    } else if (SHAPES.includes(tool)) {
      (e.target as Element).setPointerCapture?.(e.pointerId);
      shapeStart.current = [x, y]; cur.current = { c: color, w: size, pts: [[x, y]] }; force((n) => n + 1);
    } else if (tool === "erase") {
      (e.target as Element).setPointerCapture?.(e.pointerId);
      snap(); cur.current = { c: "", w: 0, pts: [[x, y]] }; eraseAt(x, y);
    } else if (tool === "text" || tool === "sticky") {
      justMade.current = true; newBox(x, y, tool === "sticky" ? { bg: "#fff3a3", w: 240 } : {}); setTool("select");
    } else if (tool === "select" && e.target === e.currentTarget) { setSel(null); setEditing(null); }
  };
  const newBox = (x: number, y: number, extra: Partial<El> = {}, content = "") => {
    const id = rid(); commit(grow(y, { ...c, elements: [...c.elements, { id, type: "text", x, y: Math.max(0, y - 16), w: 360, html: content ? esc(content).replace(/\n/g, "<br>") : "", ...extra }] })); setEditing(id); setSel(id);
  };
  // stroke eraser removes whole strokes it touches; point eraser rubs out just the bit under it (splitting the stroke)
  const eraseAt = (x: number, y: number) => {
    const r = eraser.r, hit = (p: [number, number], s: Stroke) => Math.hypot(p[0] - x, p[1] - y) < r + s.w / 2;
    if (eraser.mode === "stroke") {
      const keep = c.strokes.filter((s) => !s.pts.some((p) => hit(p, s)));
      if (keep.length !== c.strokes.length) onChange({ ...c, strokes: keep });
      return;
    }
    let changed = false; const out: Stroke[] = [];
    for (const s of c.strokes) {
      if (!s.pts.some((p) => hit(p, s))) { out.push(s); continue; }
      changed = true; let run: [number, number][] = [];
      // densify so a long straight segment can be cut in the middle
      const pts: [number, number][] = [];
      s.pts.forEach((p, i) => { if (i) { const q = s.pts[i - 1], d = Math.hypot(p[0] - q[0], p[1] - q[1]), n = Math.floor(d / 4); for (let k = 1; k < n; k++) pts.push([q[0] + ((p[0] - q[0]) * k) / n, q[1] + ((p[1] - q[1]) * k) / n]); } pts.push(p); });
      for (const p of pts) { if (hit(p, s)) { if (run.length > 1) out.push({ ...s, pts: run }); run = []; } else run.push(p); }
      if (run.length > 1) out.push({ ...s, pts: run });
    }
    if (changed) onChange({ ...c, strokes: out });
  };
  const move = (e: React.PointerEvent) => {
    if (marq.current) { marq.current.b = pt(e); force((n) => n + 1); return; }
    if (grab.current && inkSel) {
      const [x, y] = pt(e), dx = x - grab.current.x, dy = y - grab.current.y, base = grab.current.base;
      onChange(grow(Math.max(0, ...inkSel.s.flatMap((i) => base.strokes[i]?.pts.map((p) => p[1] + dy) ?? [])), { ...base,
        strokes: base.strokes.map((s, i) => inkSel.s.includes(i) ? { ...s, pts: s.pts.map((p) => [p[0] + dx, p[1] + dy] as [number, number]) } : s),
        elements: base.elements.map((el) => inkSel.e.includes(el.id) ? { ...el, x: Math.max(0, el.x + dx), y: Math.max(0, el.y + dy) } : el) }));
      return;
    }
    if (drag.current) {
      const d = drag.current, dx = (e.clientX - d.sx) / scale, dy = (e.clientY - d.sy) / scale;
      onChange(grow(d.oy + dy, { ...c, elements: c.elements.map((el) => el.id !== d.id ? el : d.mode === "move" ? { ...el, x: Math.max(0, d.ox + dx), y: Math.max(0, d.oy + dy) } : { ...el, w: Math.max(80, d.ow + dx), h: el.type === "image" ? Math.max(40, d.oh + dy) : el.h }) }));
      return;
    }
    if (!cur.current) return;
    const [x, y] = pt(e);
    if (tool === "erase") { eraseAt(x, y); return; }
    if (shapeStart.current) { cur.current.pts = shapePts(SHAPES.includes(tool) ? tool : "line", shapeStart.current, [x, y]); force((n) => n + 1); return; }
    cur.current.pts.push([x, y]); force((n) => n + 1);
  };
  const up = () => {
    if (marq.current) {
      const { a, b } = marq.current; marq.current = null;
      const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
      const inR = (p: [number, number]) => p[0] >= x0 && p[0] <= x1 && p[1] >= y0 && p[1] <= y1;
      const s = c.strokes.map((st, i) => (st.pts.some(inR) ? i : -1)).filter((i) => i >= 0);
      const els = c.elements.filter((el) => !el.locked && el.x < x1 && el.x + el.w > x0 && el.y < y1 && el.y + (el.h ?? 40) > y0).map((el) => el.id);
      setInkSel(s.length || els.length ? { s, e: els } : null); force((n) => n + 1); return;
    }
    if (grab.current) { const base = grab.current.base; grab.current = null; if (base !== c) { future.current = []; hist.current.push(base); } return; }
    if (drag.current) { hist.current.push(c); drag.current = null; return; }
    const s = cur.current; cur.current = null; const wasShape = shapeStart.current && tool === "arrow"; shapeStart.current = null;
    if (s && s.c && s.pts.length) {
      const extra = wasShape && s.pts.length === 2 ? [{ ...s, pts: arrowHead(s.pts[0], s.pts[1]) }] : [];
      commit(grow(Math.max(...s.pts.map((p) => p[1])), { ...c, strokes: [...c.strokes, s, ...extra] }));
    }
    force((n) => n + 1);
  };
  const startDrag = (e: React.PointerEvent, el: El, mode: "move" | "size") => { e.stopPropagation(); (e.target as Element).setPointerCapture?.(e.pointerId); snap(); drag.current = { id: el.id, mode, sx: e.clientX, sy: e.clientY, ox: el.x, oy: el.y, ow: el.w, oh: el.h ?? 200 }; setSel(el.id); };
  const addImages = async (files: Iterable<File>, at?: [number, number]) => {
    let y = at?.[1] ?? Math.max(40, ...c.elements.map((e) => e.y + (e.h ?? 120)), ...c.strokes.flatMap((s) => s.pts.map((p) => p[1]))) + 30;
    let next = c;
    for (const f of files) {
      if (!f.type.startsWith("image/")) continue;
      const im = await shrink(f); const w = Math.min(700, im.w), h = Math.round((im.h / im.w) * w);
      next = grow(y + h, { ...next, elements: [...next.elements, { id: rid(), type: "image", x: at?.[0] ?? 40, y, w, h, src: im.src }] }); y += h + 20;
    }
    commit(next);
  };
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.("textarea,input,select,[contenteditable]")) return;
      if (!hostRef.current?.isConnected) return;
      const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
      if (mod && k === "z" && !e.shiftKey) { e.preventDefault(); undo(); }
      if (mod && (k === "y" || (k === "z" && e.shiftKey))) { e.preventDefault(); redo(); }
      if (inkSel && (e.key === "Delete" || e.key === "Backspace")) { e.preventDefault(); commit({ ...c, strokes: c.strokes.filter((_, i) => !inkSel.s.includes(i)), elements: c.elements.filter((x) => !inkSel.e.includes(x.id)) }); setInkSel(null); return; }
      if (inkSel && e.key === "Escape") { setInkSel(null); return; }
      const el = c.elements.find((x) => x.id === sel);
      if (mod && k === "c" && el) clip.current = el;
      if (mod && k === "d" && el) { e.preventDefault(); dup(el); }
      if (mod && k === "v" && clip.current && !e.defaultPrevented) { /* boxes paste via the paste handler below */ }
      // only Delete removes a whole box (Backspace never does, so you can't lose a box by accident)
      if (e.key === "Delete" && el && !el.locked) { e.preventDefault(); commit({ ...c, elements: c.elements.filter((x) => x.id !== sel) }); setSel(null); }
      if (e.key === "Enter" && el?.type === "text") { e.preventDefault(); setEditing(el.id); }
      if (e.key === "Escape" && full && !board) setFull(false);
    };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  });
  const paper = c.paper ?? "lined";
  const bg = paper === "dots" ? "radial-gradient(#b9c4dc 1.2px, transparent 1.4px) 0 0/24px 24px" : paper === "lined" ? "repeating-linear-gradient(to bottom, transparent 0 31px, #c9d6f0 31px 32px)" : paper === "grid" ? "linear-gradient(#dde5f5 1px, transparent 1px) 0 0/32px 32px, linear-gradient(90deg, #dde5f5 1px, transparent 1px) 0 0/32px 32px" : "none";
  const COLORS = ["#1b2a6b", "#111111", "#d83a3a", "#1f9d55", "#1e5bd8", "#9b4dca", "#e07b00"];
  const selEl = c.elements.find((x) => x.id === sel);
  const ins = (text: string) => { if (selEl?.type === "text") setEl(selEl.id, { content: (selEl.content ?? "") + (selEl.content ? "\n" : "") + text }); else newBox(40, Math.max(40, ...c.elements.map((x) => x.y + (x.h ?? 100))) + 20, {}, text); };
  const S = { height: 30, borderRadius: 8, background: "var(--bg)", color: "var(--text)", border: "1px solid var(--border)" } as const;
  const toolbar = (
    <div className={u.row} style={{ gap: 4, flexWrap: "wrap", alignItems: "center", padding: "6px 8px", borderRadius: 10, background: "var(--surface)", position: "sticky", top: 0, zIndex: 3 }}>
      {([["select", "↖ Select", "Click a box to edit it, double-click the page to write. Ctrl + drag selects drawings to move"], ["lasso", "⬚ Select ink", "Drag a box round drawings (or hold Ctrl and drag with any tool), then drag them to move. Delete removes them"], ["text", "T Text", "Click anywhere to type"], ["pen", "✒ Pen", ""], ["pencil", "✏ Pencil", ""], ["hl", "🖍 Highlight", ""], ["erase", "⌫ Eraser", ""]] as const).map(([k, l, t]) => <button key={k} className="pill" title={t} data-active={tool === k} onClick={() => setTool(k)} style={{ height: 30 }}>{l}</button>)}
      {tool === "erase" && <>
        <select value={eraser.mode} onChange={(e) => setPref({ eraser: { ...eraser, mode: e.target.value as "stroke" | "point" } })} style={S} title="Stroke eraser removes whole strokes; point eraser rubs out just what it touches"><option value="stroke">Stroke eraser</option><option value="point">Point eraser</option></select>
        <select value={eraser.r} onChange={(e) => setPref({ eraser: { ...eraser, r: Number(e.target.value) } })} style={S}>{[[4, "Tiny"], [8, "Small"], [12, "Medium"], [22, "Large"], [40, "Huge"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      </>}
      <select value={SHAPES.includes(tool) ? tool : ""} onChange={(e) => e.target.value && setTool(e.target.value as Tool)} style={S} title="Shapes (or hold Shift with the pen for a straight line)"><option value="">◇ Shapes</option><option value="line">／ Line</option><option value="arrow">→ Arrow</option><option value="rect">▭ Rectangle</option><option value="ellipse">◯ Ellipse</option></select>
      <button className="pill" style={{ height: 30 }} data-active={tool === "divider"} onClick={() => setTool("divider")} title="Click where you want a line right across the page to split sections">━ Divider</button>
      <span style={{ width: 4 }} />
      {(tool === "hl" ? ["#ffe066", "#7cf27c", "#7cc8ff", "#ff8fc7", "#ffb347", "#c9a7ff"] : COLORS).map((x) => <button key={x} onClick={() => { setColor(x); if (!["pen", "pencil", "hl", ...SHAPES].includes(tool)) setTool("pen"); }} title={tool === "hl" ? "Highlighter colour" : "Pen colour"} style={{ width: 20, height: 20, borderRadius: 99, background: x, border: color === x ? "2px solid var(--accent)" : "1px solid #888" }} />)}
      <input type="color" value={color} onChange={(e) => setColor(e.target.value)} title="Any colour" style={{ width: 26, height: 26, padding: 0, border: "none", background: "none" }} />
      {tool === "hl"
        ? <select value={size} onChange={(e) => setSize(Number(e.target.value))} style={S} title="Highlighter size">{[8, 12, 16, 24, 32, 48].map((x) => <option key={x} value={x}>{x}px wide</option>)}</select>
        : <select value={size} onChange={(e) => setSize(Number(e.target.value))} style={S} title="Pen size">{[1, 1.5, 2.5, 4, 7, 12, 20].map((x) => <option key={x} value={x}>{x < 1.2 ? "hairline" : x < 2 ? "fine" : x < 3 ? "medium" : x < 5 ? "thick" : x < 8 ? "marker" : x < 15 ? "huge" : "giant"}</option>)}</select>}
      <select value={tool === "hl" ? prefs.hlOp : prefs.penOp} onChange={(e) => setPref(tool === "hl" ? { hlOp: Number(e.target.value) } : { penOp: Number(e.target.value) })} style={S} title="Opacity">{[0.15, 0.25, 0.4, 0.55, 0.7, 0.85, 1].map((x) => <option key={x} value={x}>{Math.round(x * 100)}% opacity</option>)}</select>
      <select value="" onChange={(e) => { const v = e.target.value; e.target.value = ""; const d = new Date();
        const m: Record<string, string> = { todo: "- [ ] ", imp: "⭐ **Important:** ", q: "❓ **Question:** ", def: "📖 **Definition:** ", rem: "🔔 **Remember for later:** ", date: d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" }), time: d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }), table: "| | | |\n|---|---|---|\n| | | |\n| | | |", eq: "$$ y = mx + c $$", plot: "```plot\ny = x^2\n```", link: "[link text](https://)", hr: "---" };
        if (m[v]) ins(m[v]); }} style={S} title="Tags and inserts"><option value="">🏷 Tag / insert</option><option value="todo">☐ To-do</option><option value="imp">⭐ Important</option><option value="q">❓ Question</option><option value="def">📖 Definition</option><option value="rem">🔔 Remember</option><option value="date">📅 Date</option><option value="time">🕒 Time</option><option value="table">▦ Table</option><option value="eq">∑ Equation</option><option value="plot">📈 Graph</option><option value="link">🔗 Link</option><option value="hr">― Divider</option></select>
      <button className="pill" style={{ height: 30 }} onClick={() => setTool("sticky")} data-active={tool === "sticky"} title="Click the page to place a sticky note">🗒 Sticky</button>
      <label className="pill" style={{ height: 30, cursor: "pointer" }}>🖼 Picture<input type="file" accept="image/*" multiple hidden onChange={(e) => { if (e.target.files) void addImages(e.target.files); e.target.value = ""; }} /></label>
      <button className="pill" style={{ height: 30 }} onClick={() => setBoard(true)} title="A big whiteboard you can fill and wipe (your page is kept)">🧑‍🏫 Whiteboard</button>
      <select value={paper} onChange={(e) => onChange({ ...c, paper: e.target.value as Canvas["paper"] })} style={S}><option value="lined">Lined</option><option value="grid">Grid</option><option value="dots">Dotted</option><option value="plain">Plain</option></select>
      <select value={c.pageColor ?? "#fffef9"} onChange={(e) => onChange({ ...c, pageColor: e.target.value })} style={S} title="Page colour">{[["#fffef9", "White"], ["#fdf6e3", "Cream"], ["#eef6ff", "Blue"], ["#effaf0", "Green"], ["#fff0f3", "Pink"], ["#f3f3f3", "Grey"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      <button className="pill" style={{ height: 30 }} data-active={dark} onClick={toggleDark} title="Dark mode for the page (ink and paper flip so everything stays visible)">{dark ? "☀ Light page" : "🌙 Dark page"}</button>
      <button className="pill" style={{ height: 30 }} onClick={undo} title="Undo (Ctrl+Z)">↶</button>
      <button className="pill" style={{ height: 30 }} onClick={redo} title="Redo (Ctrl+Y)">↷</button>
      <button className="pill" style={{ height: 30 }} onClick={() => setZoom(Math.max(0.25, +(zoom - 0.25).toFixed(2)))} title="Zoom out">−</button>
      <small className="label" style={{ minWidth: 34, textAlign: "center" }}>{Math.round(zoom * 100)}%</small>
      <button className="pill" style={{ height: 30 }} onClick={() => setZoom(Math.min(4, zoom + 0.25))} title="Zoom in (or Ctrl + mouse wheel / pinch)">+</button>
      {zoom !== 1 && <button className="pill" style={{ height: 30 }} onClick={() => setZoom(1)} title="Fit the page to the width">Fit</button>}
      <span style={{ flex: 1 }} />
      {full && side && <button className="pill" data-active={sideOpen} style={{ height: 30 }} onClick={() => toggleSide(!sideOpen)} title="Show or hide Apollo beside the page (drag its edge to resize)">💬 Apollo</button>}
      <button className="pill" data-active={full} style={{ height: 30 }} onClick={() => setFull(!full)}>{full ? "⤡ Exit full screen" : "⤢ Full screen"}</button>
      {selEl && <div style={{ display: "flex", gap: 4, flexWrap: "wrap", width: "100%", alignItems: "center" }}>
        <small className="label">Selected {selEl.type === "text" ? "box" : "picture"}:</small>
        {selEl.type === "text" && <>
          {/* formatting applies to the selected words (or, with nothing selected, to what you type next) */}
          {([["bold", "B", { fontWeight: 800 }], ["italic", "I", { fontStyle: "italic" }], ["underline", "U", { textDecoration: "underline" }], ["strikeThrough", "S", { textDecoration: "line-through" }]] as const).map(([cmd, l, st]) =>
            <button key={cmd} className="pill" style={{ height: 28, minWidth: 30, ...st }} title={cmd} onMouseDown={(e) => { e.preventDefault(); fmt(cmd); }}>{l}</button>)}
          <label className="pill" style={{ height: 28, gap: 4 }} title="Text colour" onMouseDown={() => saveSel()}>A<input type="color" defaultValue="#d83a3a" onChange={(e) => fmt("foreColor", e.target.value)} style={{ width: 20, height: 18, padding: 0, border: "none", background: "none" }} /></label>
          {["#fff176", "#a5f3a1", "#9fd3ff", "#ffb3d1"].map((h) => <button key={h} title="Highlight the selected text" onMouseDown={(e) => { e.preventDefault(); fmt("hiliteColor", h); }} style={{ width: 20, height: 20, borderRadius: 4, background: h, border: "1px solid #888" }} />)}
          <button className="pill" style={{ height: 28 }} title="Remove formatting" onMouseDown={(e) => { e.preventDefault(); fmt("removeFormat"); }}>⌫ fmt</button>
          <select value="" onMouseDown={() => saveSel()} onChange={(e) => { const v = Number(e.target.value); e.target.value = ""; if (v) fmtSize(v); }} style={S} title="Size of the selected text (or the whole box if nothing's selected)"><option value="">Size</option>{[11, 13, 16, 20, 24, 32, 44, 60].map((x) => <option key={x} value={x}>{x}px</option>)}</select>
          <button className="pill" style={{ height: 28 }} data-active={prefs.autocorrect} onMouseDown={(e) => e.preventDefault()} onClick={() => setPref({ autocorrect: !prefs.autocorrect })} title="Fix common misspellings as you type, like Word (red underlines still show other mistakes: right-click for suggestions)">✓ AutoCorrect</button>
          <button className="pill" style={{ height: 28 }} onMouseDown={(e) => { e.preventDefault(); fmt("insertUnorderedList"); }} title="Bullets">• List</button>
          <button className="pill" style={{ height: 28 }} onMouseDown={(e) => { e.preventDefault(); fmt("insertOrderedList"); }} title="Numbering">1. List</button>
          <select value={selEl.bg ?? ""} onChange={(e) => setEl(selEl.id, { bg: e.target.value || undefined })} style={S} title="Box fill"><option value="">No fill</option><option value="#fff3a3">Yellow</option><option value="#d7ecff">Blue</option><option value="#dcf5dc">Green</option><option value="#ffe0e6">Pink</option><option value="#eee">Grey</option></select>
        </>}
        <button className="pill" style={{ height: 28 }} onClick={() => dup(selEl)} title="Ctrl+D">⧉ Duplicate</button>
        <button className="pill" style={{ height: 28 }} onClick={() => order(selEl.id, true)}>⬆ Front</button>
        <button className="pill" style={{ height: 28 }} onClick={() => order(selEl.id, false)}>⬇ Back</button>
        <button className="pill" style={{ height: 28 }} data-active={!!selEl.locked} onClick={() => setEl(selEl.id, { locked: !selEl.locked })}>{selEl.locked ? "🔒 Locked" : "🔓 Lock"}</button>
        {!selEl.locked && <button className="pill" style={{ height: 28 }} onClick={() => { commit({ ...c, elements: c.elements.filter((x) => x.id !== sel) }); setSel(null); setEditing(null); }}>🗑 Delete box</button>}
      </div>}
    </div>
  );
  const page = (
    <div ref={hostRef} style={{ overflow: "auto", flex: 1, minWidth: 0, overscrollBehavior: "contain" }}
      onPaste={(e) => { const fs = [...e.clipboardData.files]; if (fs.length && !editing) { e.preventDefault(); void addImages(fs); } else if (!editing && clip.current && !e.clipboardData.getData("text").trim()) { e.preventDefault(); dup(clip.current); } else if (!editing && e.clipboardData.getData("text").trim() && !(e.target as HTMLElement).closest("textarea")) { e.preventDefault(); const y = Math.max(40, ...c.elements.map((x) => x.y + (x.h ?? 100))) + 20; commit(grow(y, { ...c, elements: [...c.elements, { id: rid(), type: "text", x: 40, y, w: 600, content: e.clipboardData.getData("text") }] })); } }}
      onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const r = innerRef.current!.getBoundingClientRect(); void addImages(e.dataTransfer.files, [(e.clientX - r.left) / scale, (e.clientY - r.top) / scale]); }}>
      <div style={{ width: W * scale, height: c.height * scale, position: "relative" }}>
        <div ref={(el) => { innerRef.current = el; if (pageRef) (pageRef as React.MutableRefObject<HTMLDivElement | null>).current = el; }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
          onMouseDown={(e) => { if (tool === "text" || tool === "sticky" || justMade.current) e.preventDefault(); justMade.current = false; /* the click that made a box mustn't take the caret back out of it */ }}
          onDoubleClick={(e) => { if (e.target === e.currentTarget && (tool === "select" || tool === "text")) { const [x, y] = pt(e as unknown as React.PointerEvent); newBox(x, y); } }}
          style={{ width: W, height: c.height, transform: `scale(${scale})`, transformOrigin: "0 0", position: "absolute", filter: dark ? "invert(1) hue-rotate(180deg)" : undefined, background: bg === "none" ? (c.pageColor ?? "#fffef9") : `${bg}, ${c.pageColor ?? "#fffef9"}`, color: "#1a1a1a", borderRadius: 6, touchAction: tool === "select" ? "auto" : "none", userSelect: tool === "select" || tool === "text" || tool === "sticky" ? "auto" : "none", WebkitUserSelect: tool === "select" || tool === "text" || tool === "sticky" ? "auto" : "none", cursor: tool === "erase" ? "cell" : tool === "text" || tool === "sticky" ? "text" : tool === "select" ? "default" : "crosshair", boxShadow: "0 8px 30px rgba(0,0,0,.35)" }}>
          {c.elements.map((el) => (
            <div key={el.id} onPointerDown={(e) => { if (tool === "select" || tool === "text" || tool === "sticky") { e.stopPropagation(); if (el.type === "text" && editing !== el.id && !el.locked) setEditing(el.id); setSel(el.id); if (tool !== "select") setTool("select"); } }}
              onMouseDown={(e) => { if (editing !== el.id && !(el.type === "text" && el.html !== undefined)) e.preventDefault(); /* keep focus in the box that's opening */ }}
              onDoubleClick={(e) => { e.stopPropagation(); if (el.type === "text") { setEditing(el.id); setSel(el.id); } }}
              style={{ position: "absolute", zIndex: el.above ? 3 : 1, left: el.x, top: el.y, width: el.w, height: el.type === "image" ? el.h : undefined, outline: sel === el.id ? "1.5px dashed #1e5bd8" : undefined, pointerEvents: tool === "select" || tool === "text" || tool === "sticky" ? "auto" : "none", padding: el.type === "text" ? "4px 6px" : 0, fontSize: el.fs ?? 16, lineHeight: el.fs && el.fs > 20 ? 1.3 : "32px", background: el.bg, borderRadius: el.bg ? 6 : undefined, boxShadow: el.bg ? "0 2px 6px rgba(0,0,0,.15)" : undefined }}>
              {sel === el.id && tool === "select" && !el.locked && <span onPointerDown={(e) => startDrag(e, el, "move")} title="Drag to move" style={{ position: "absolute", top: -14, left: -2, height: 14, width: 44, background: "#1e5bd8", borderRadius: "6px 6px 0 0", cursor: "move", color: "#fff", fontSize: 10, textAlign: "center", lineHeight: "14px" }}>⠿ move</span>}
              {el.type === "image"
                ? <img src={el.src} alt="" draggable={false} style={{ width: "100%", height: "100%", objectFit: "contain", userSelect: "none", filter: dark ? "hue-rotate(180deg) invert(1)" : undefined }} /> // eslint-disable-line @next/next/no-img-element
                : el.html !== undefined
                  ? <RichBox autocorrect={prefs.autocorrect} html={el.html} fs={el.fs ?? 16} focus={editing === el.id} editable={!el.locked && (tool === "select" || tool === "text" || tool === "sticky")} onFocus={() => { setEditing(el.id); setSel(el.id); }}
                      onInput={(h) => onChange({ ...c, elements: c.elements.map((x) => (x.id === el.id ? { ...x, html: h } : x)) })}
                      onBlur={(h) => { setEditing(null); if (!h.replace(/<[^>]+>|&nbsp;|\s/g, "")) onChange({ ...c, elements: c.elements.filter((x) => x.id !== el.id) }); }} />
                : editing === el.id
                  ? <textarea autoFocus value={el.content ?? ""} onBlur={() => { setEditing(null); if (!el.content?.trim()) onChange({ ...c, elements: c.elements.filter((x) => x.id !== el.id) }); }} onChange={(e) => onChange({ ...c, elements: c.elements.map((x) => (x.id === el.id ? { ...x, content: e.target.value } : x)) })}
                    style={{ width: "100%", minHeight: 64, font: `${el.fs ?? 16}px/${el.fs && el.fs > 20 ? 1.3 : "32px"} var(--font-body)`, background: "transparent", color: "#111", border: "none", outline: "none", padding: 0, resize: "vertical" }} placeholder="Type… (Markdown, $maths$, ```plot, ```mermaid)" />
                  : <div className="note-ink-text" style={{ color: "#1a1a1a", minHeight: 32 }}>{el.content?.trim() ? <RichText text={el.content} /> : <span style={{ opacity: 0.4 }}>Empty box</span>}</div>}
              {sel === el.id && tool === "select" && !el.locked && <span onPointerDown={(e) => startDrag(e, el, "size")} title="Drag to resize" style={{ position: "absolute", right: -6, bottom: -6, width: 12, height: 12, background: "#1e5bd8", borderRadius: 3, cursor: "nwse-resize" }} />}
            </div>
          ))}
          <svg width={W} height={c.height} style={{ position: "absolute", inset: 0, pointerEvents: "none", zIndex: 2 }}>
            {c.strokes.map((s, i) => <path key={i} d={path(s)} stroke={s.c} strokeWidth={s.w} fill="none" strokeLinecap={s.sq ? "butt" : "round"} strokeLinejoin={s.sq ? "bevel" : "round"} opacity={s.op ?? (s.hl ? 0.4 : 1)} style={s.hl ? { mixBlendMode: "multiply" } : undefined} />)}
            {marq.current && <rect x={Math.min(marq.current.a[0], marq.current.b[0])} y={Math.min(marq.current.a[1], marq.current.b[1])} width={Math.abs(marq.current.b[0] - marq.current.a[0])} height={Math.abs(marq.current.b[1] - marq.current.a[1])} fill="rgba(30,91,216,.08)" stroke="#1e5bd8" strokeDasharray="5 4" />}
            {(() => { const b = selBox(); return b && <rect x={b.x0} y={b.y0} width={b.x1 - b.x0} height={b.y1 - b.y0} fill="rgba(30,91,216,.05)" stroke="#1e5bd8" strokeDasharray="6 4" strokeWidth={1.5} />; })()}
            {cur.current?.c && <path d={path(cur.current)} stroke={cur.current.c} strokeWidth={cur.current.w} fill="none" strokeLinecap={cur.current.sq ? "butt" : "round"} strokeLinejoin={cur.current.sq ? "bevel" : "round"} opacity={cur.current.op ?? (cur.current.hl ? 0.4 : 1)} />}
          </svg>
        </div>
      </div>
    </div>
  );
  return (
    <>
      {full ? createPortal(
        <div style={{ position: "fixed", inset: 0, zIndex: 2000, background: "var(--bg)", display: "grid", gridTemplateRows: "auto 1fr", padding: 8, gap: 8 }}>
          {toolbar}
          <div style={{ display: "flex", gap: 0, minHeight: 0, minWidth: 0 }}>{page}
            {side && sideOpen && <>
              <div title="Drag to resize Apollo" onPointerDown={(e) => { (e.target as Element).setPointerCapture(e.pointerId); sideDrag.current = { x: e.clientX, w: sideW }; }}
                onPointerMove={(e) => { const d = sideDrag.current; if (d) setSideW(Math.min(Math.max(240, d.w - (e.clientX - d.x)), Math.round(window.innerWidth * 0.7))); }}
                onPointerUp={() => { sideDrag.current = null; try { localStorage.setItem("noesis.sideW", String(sideW)); } catch {} }}
                style={{ width: 10, cursor: "col-resize", flex: "none", display: "grid", placeItems: "center", touchAction: "none" }}><span style={{ width: 4, height: 48, borderRadius: 4, background: "var(--border)" }} /></div>
              <div style={{ width: sideW, flex: "none", minWidth: 0, minHeight: 0, display: "grid", gridTemplateRows: "auto minmax(0,1fr)", gap: 4 }}>
                <div style={{ display: "flex", justifyContent: "flex-end" }}><button className="pill" style={{ height: 24, fontSize: 12 }} onClick={() => toggleSide(false)} title="Hide Apollo (bring it back with the Apollo button)">Hide Apollo ›</button></div>
                <div style={{ minHeight: 0, display: "grid" }}>{side}</div>
              </div>
            </>}
          </div>
        </div>, document.body,
      ) : <div style={{ display: "grid", gap: 6, minWidth: 0, maxWidth: "100%" }}>{toolbar}<div style={{ display: "flex", maxHeight: "78vh", minWidth: 0 }}>{page}</div></div>}
      {board && createPortal(<Whiteboard onClose={() => setBoard(false)} onInsert={(png) => { setBoard(false); void fetch(png).then((r) => r.blob()).then((b) => addImages([new File([b], "whiteboard.png", { type: "image/png" })])); }} />, document.body)}
    </>
  );
}

/** A full-screen whiteboard: write and draw as big as you like, Clear wipes it, Insert puts a picture of it in the note. */
export function Whiteboard({ onClose, onInsert }: { onClose: () => void; onInsert: (png: string) => void }) {
  const cv = useRef<HTMLCanvasElement>(null);
  const [color, setColor] = useState(() => { try { return localStorage.getItem("noesis.boardDark") === "1" ? "#f2f2f2" : "#111111"; } catch { return "#111111"; } });
  const [erase, setErase] = useState(false);
  const [size, setSize] = useState(4);
  // Type: click the board to put a text box there; Enter (or clicking away) writes it onto the board, Shift+Enter = new line, Esc cancels
  const [typing, setTyping] = useState(false);
  const [box, setBox] = useState<{ sx: number; sy: number; x: number; y: number; text: string } | null>(null);
  const [fontPx, setFontPx] = useState(28);
  const drawing = useRef(false);
  const last = useRef<[number, number] | null>(null);
  const [dark, setDark] = useState(() => { try { return localStorage.getItem("noesis.boardDark") === "1"; } catch { return false; } });
  const paper = dark ? "#16181d" : "#fff";
  const hist = useRef<ImageData[]>([]), fut = useRef<ImageData[]>([]);
  const g2 = () => { const c = cv.current!; return [c, c.getContext("2d", { willReadFrequently: true })!] as const; };
  const snap = () => { const [c, g] = g2(); hist.current.push(g.getImageData(0, 0, c.width, c.height)); if (hist.current.length > 40) hist.current.shift(); fut.current = []; };
  const undo = () => { const [c, g] = g2(); const h = hist.current.pop(); if (h) { fut.current.push(g.getImageData(0, 0, c.width, c.height)); g.putImageData(h, 0, 0); } };
  const redo = () => { const [c, g] = g2(); const h = fut.current.pop(); if (h) { hist.current.push(g.getImageData(0, 0, c.width, c.height)); g.putImageData(h, 0, 0); } };
  // dark mode flips the board's pixels (black ink ↔ white) so what you've drawn stays visible; undo history is flipped too
  const flip = (d: ImageData) => { const a = d.data; for (let i = 0; i < a.length; i += 4) { a[i] = 255 - a[i]; a[i + 1] = 255 - a[i + 1]; a[i + 2] = 255 - a[i + 2]; } return d; };
  const toggleDark = () => { const [c, g] = g2(); g.putImageData(flip(g.getImageData(0, 0, c.width, c.height)), 0, 0); hist.current.forEach(flip); fut.current.forEach(flip); setColor((x) => x === "#111111" ? "#f2f2f2" : x === "#f2f2f2" ? "#111111" : x); setDark(!dark); try { localStorage.setItem("noesis.boardDark", dark ? "0" : "1"); } catch {} };
  useEffect(() => { const [c, g] = g2(); c.width = window.innerWidth * 1.5; c.height = (window.innerHeight - 60) * 1.5; g.fillStyle = paper; g.fillRect(0, 0, c.width, c.height); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const k = (e: KeyboardEvent) => { const mod = e.ctrlKey || e.metaKey, key = e.key.toLowerCase(); if (mod && key === "z" && !e.shiftKey) { e.preventDefault(); e.stopImmediatePropagation(); undo(); } else if (mod && (key === "y" || (key === "z" && e.shiftKey))) { e.preventDefault(); e.stopImmediatePropagation(); redo(); } };
    window.addEventListener("keydown", k, true); return () => window.removeEventListener("keydown", k, true);
  });
  const p = (e: React.PointerEvent): [number, number] => { const r = cv.current!.getBoundingClientRect(); return [(e.clientX - r.left) * (cv.current!.width / r.width), (e.clientY - r.top) * (cv.current!.height / r.height)]; };
  const commitText = () => {
    if (!box) return; const t = box.text.replace(/\s+$/, ""); setBox(null); if (!t) return;
    snap(); const [, g] = g2(); const k = cv.current!.width / cv.current!.getBoundingClientRect().width, fs = fontPx * k;
    g.fillStyle = color; g.font = `${fs}px system-ui, -apple-system, "Segoe UI", sans-serif`; g.textBaseline = "top";
    t.split("\n").forEach((line, i) => g.fillText(line, box.x, box.y + i * fs * 1.25));
  };
  const clear = () => { snap(); const [c, g] = g2(); g.fillStyle = paper; g.fillRect(0, 0, c.width, c.height); };
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 2100, background: paper, display: "grid", gridTemplateRows: "auto 1fr" }}>
      <div style={{ display: "flex", gap: 6, padding: 8, alignItems: "center", flexWrap: "wrap", background: dark ? "#23262e" : "#f1f3f8", color: dark ? "#eee" : "#111" }}>
        <b style={{ marginRight: 8 }}>Whiteboard</b>
        {[dark ? "#f2f2f2" : "#111111", "#1e5bd8", "#d83a3a", "#1f9d55", "#e07b00"].map((c) => <button key={c} onClick={() => { setColor(c); setErase(false); }} style={{ width: 26, height: 26, borderRadius: 99, background: c, border: color === c && !erase ? "3px solid #3ee0ff" : "1px solid #888" }} />)}
        <select value={size} onChange={(e) => setSize(Number(e.target.value))}>{[2, 4, 8, 14, 24].map((x) => <option key={x} value={x}>{x}px</option>)}</select>
        <button className="pill" data-active={erase} onClick={() => { setErase(!erase); setTyping(false); }}>Eraser</button>
        <button className="pill" data-active={typing} onClick={() => { setTyping(!typing); setErase(false); }} title="Click the board and type">T Type</button>
        {typing && <select value={fontPx} onChange={(e) => setFontPx(Number(e.target.value))} title="Text size">{[16, 22, 28, 36, 48, 72].map((x) => <option key={x} value={x}>{x}px text</option>)}</select>}
        <button className="pill" onClick={undo} title="Undo (Ctrl+Z)">↶</button>
        <button className="pill" onClick={redo} title="Redo (Ctrl+Y)">↷</button>
        <button className="pill" onClick={clear}>🧽 Clear</button>
        <button className="pill" data-active={dark} onClick={toggleDark} title="Dark board">{dark ? "☀ Light" : "🌙 Dark"}</button>
        <span style={{ flex: 1 }} />
        <button className="pill" onClick={() => onInsert(cv.current!.toDataURL("image/png"))}>Insert into note</button>
        <button className="pill" data-active="true" onClick={onClose}>Close</button>
      </div>
      <div style={{ position: "relative", minHeight: 0 }}>
      <canvas ref={cv} style={{ width: "100%", height: "100%", touchAction: "none", cursor: typing ? "text" : "crosshair", display: "block" }}
        onPointerDown={(e) => { if (typing) { e.preventDefault(); commitText(); const r = cv.current!.getBoundingClientRect(); const [x, y] = p(e); setBox({ sx: e.clientX - r.left, sy: e.clientY - r.top, x, y, text: "" }); return; } snap(); drawing.current = true; last.current = p(e); cv.current!.setPointerCapture(e.pointerId); }}
        onPointerMove={(e) => { if (!drawing.current) return; const g = cv.current!.getContext("2d")!; const q = p(e); g.strokeStyle = erase ? paper : color; g.lineWidth = (erase ? size * 6 : size) * (e.pointerType === "pen" && e.pressure ? 0.5 + e.pressure : 1) * 1.5; g.lineCap = "round"; g.beginPath(); g.moveTo(...last.current!); g.lineTo(...q); g.stroke(); last.current = q; }}
        onPointerUp={() => { drawing.current = false; }} />
      {box && <textarea autoFocus value={box.text} placeholder="Type…" onChange={(e) => setBox({ ...box, text: e.target.value })} onBlur={commitText}
        onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); commitText(); } else if (e.key === "Escape") setBox(null); }}
        rows={Math.max(1, box.text.split("\n").length)} style={{ position: "absolute", left: box.sx, top: box.sy, minWidth: 160, width: `${Math.max(8, ...box.text.split("\n").map((l) => l.length + 2))}ch`, maxWidth: "80vw", font: `${fontPx}px system-ui, -apple-system, "Segoe UI", sans-serif`, lineHeight: 1.25, color, background: "transparent", border: "1px dashed #3ee0ff", outline: "none", resize: "none", padding: 0, margin: 0, overflow: "hidden" }} />}
      </div>
    </div>
  );
}
