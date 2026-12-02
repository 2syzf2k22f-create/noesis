"use client";
/* eslint-disable react-hooks/refs, react-hooks/immutability -- the pen stroke being drawn lives in a ref and is re-rendered by a counter, on purpose (smooth drawing) */
// A OneNote-style page: draw and write anywhere (pen, highlighter, eraser; pressure on a stylus), text boxes you
// can place, move and resize (Markdown + maths + diagrams), pictures you paste or drop and resize, a full-screen
// mode with Apollo beside the page ("add a Keynesian LRAS against AD diagram"), and a whiteboard you can fill
// and wipe. The page's text is kept in the note's body too, so search, flashcards and filing all see it.
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { RichText } from "./RichText";
import u from "./ui.module.css";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type A = any;
import { canvasText, emptyCanvas, type Canvas, type El, type Stroke } from "./noteCanvasModel";
export { canvasText, emptyCanvas, type Canvas, type El, type Stroke };
const W = 1100; // page width in page units (scales to fit the screen)
const rid = () => Math.random().toString(36).slice(2, 10);
const path = (s: Stroke) => s.pts.length === 1 ? `M${s.pts[0][0]},${s.pts[0][1]}l0.1,0` : s.pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join("");
async function shrink(f: Blob, max = 1400) {
  const img = await createImageBitmap(f); const k = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement("canvas"); c.width = img.width * k; c.height = img.height * k; c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  return { src: c.toDataURL("image/jpeg", 0.85), w: c.width, h: c.height };
}

export function NoteCanvas({ value, onChange, side, pageRef }: { value: Canvas; onChange: (c: Canvas) => void; side?: React.ReactNode; pageRef?: React.RefObject<HTMLDivElement | null> }) {
  const [tool, setTool] = useState<"select" | "pen" | "hl" | "erase" | "text">("pen");
  const [color, setColor] = useState("#1b2a6b");
  const [size, setSize] = useState(2.5);
  const [full, setFull] = useState(false);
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
  const c = value;
  const commit = useCallback((next: Canvas) => { hist.current.push(c); if (hist.current.length > 50) hist.current.shift(); onChange(next); }, [c, onChange]);
  // fit the page width to the space available
  useEffect(() => {
    const el = hostRef.current; if (!el) return;
    const ro = new ResizeObserver(() => setScale(Math.min(1.6, Math.max(0.35, el.clientWidth / W))));
    ro.observe(el); return () => ro.disconnect();
  }, [full]);
  const pt = (e: React.PointerEvent): [number, number] => { const r = innerRef.current!.getBoundingClientRect(); return [(e.clientX - r.left) / scale, (e.clientY - r.top) / scale]; };
  const grow = (y: number, cc: Canvas) => (y > cc.height - 200 ? { ...cc, height: Math.ceil((y + 600) / 100) * 100 } : cc);

  const down = (e: React.PointerEvent) => {
    if (e.button === 2) return;
    const [x, y] = pt(e);
    if (tool === "pen" || tool === "hl") {
      (e.target as Element).setPointerCapture?.(e.pointerId);
      cur.current = { c: tool === "hl" ? "#ffe066" : color, w: tool === "hl" ? 16 : size * (e.pressure && e.pointerType === "pen" ? 0.6 + e.pressure : 1), hl: tool === "hl", pts: [[x, y]] };
      force((n) => n + 1);
    } else if (tool === "erase") {
      (e.target as Element).setPointerCapture?.(e.pointerId);
      cur.current = { c: "", w: 0, pts: [[x, y]] }; eraseAt(x, y);
    } else if (tool === "text" && e.target === e.currentTarget) {
      const id = rid(); commit(grow(y, { ...c, elements: [...c.elements, { id, type: "text", x, y, w: 360, content: "" }] })); setEditing(id); setSel(id); setTool("select");
    } else if (tool === "select" && e.target === e.currentTarget) { setSel(null); setEditing(null); }
  };
  const eraseAt = (x: number, y: number) => {
    const keep = c.strokes.filter((s) => !s.pts.some((p) => Math.hypot(p[0] - x, p[1] - y) < 12 + s.w));
    if (keep.length !== c.strokes.length) onChange({ ...c, strokes: keep });
  };
  const move = (e: React.PointerEvent) => {
    if (drag.current) {
      const d = drag.current, dx = (e.clientX - d.sx) / scale, dy = (e.clientY - d.sy) / scale;
      onChange(grow(d.oy + dy, { ...c, elements: c.elements.map((el) => el.id !== d.id ? el : d.mode === "move" ? { ...el, x: Math.max(0, d.ox + dx), y: Math.max(0, d.oy + dy) } : { ...el, w: Math.max(80, d.ow + dx), h: el.type === "image" ? Math.max(40, d.oh + dy) : el.h }) }));
      return;
    }
    if (!cur.current) return;
    const [x, y] = pt(e);
    if (tool === "erase") { eraseAt(x, y); return; }
    cur.current.pts.push([x, y]); force((n) => n + 1);
  };
  const up = () => {
    if (drag.current) { hist.current.push(c); drag.current = null; return; }
    const s = cur.current; cur.current = null;
    if (s && s.c && s.pts.length) commit(grow(Math.max(...s.pts.map((p) => p[1])), { ...c, strokes: [...c.strokes, s] }));
    force((n) => n + 1);
  };
  const startDrag = (e: React.PointerEvent, el: El, mode: "move" | "size") => { e.stopPropagation(); (e.target as Element).setPointerCapture?.(e.pointerId); drag.current = { id: el.id, mode, sx: e.clientX, sy: e.clientY, ox: el.x, oy: el.y, ow: el.w, oh: el.h ?? 200 }; setSel(el.id); };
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
      if ((e.target as HTMLElement)?.closest?.("textarea,input")) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { const prev = hist.current.pop(); if (prev) { e.preventDefault(); onChange(prev); } }
      if ((e.key === "Delete" || e.key === "Backspace") && sel) { e.preventDefault(); commit({ ...c, elements: c.elements.filter((x) => x.id !== sel) }); setSel(null); }
      if (e.key === "Escape" && full && !board) setFull(false);
    };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  });
  const paper = c.paper ?? "lined";
  const bg = paper === "lined" ? "repeating-linear-gradient(to bottom, transparent 0 31px, #c9d6f0 31px 32px)" : paper === "grid" ? "linear-gradient(#dde5f5 1px, transparent 1px) 0 0/32px 32px, linear-gradient(90deg, #dde5f5 1px, transparent 1px) 0 0/32px 32px" : "none";
  const COLORS = ["#1b2a6b", "#111111", "#d83a3a", "#1f9d55", "#1e5bd8", "#9b4dca", "#e07b00"];
  const toolbar = (
    <div className={u.row} style={{ gap: 4, flexWrap: "wrap", alignItems: "center", padding: "6px 8px", borderRadius: 10, background: "var(--surface)", position: "sticky", top: 0, zIndex: 3 }}>
      {([["select", "↖ Select"], ["pen", "✒ Pen"], ["hl", "🖍 Highlight"], ["erase", "⌫ Eraser"], ["text", "T Text box"]] as const).map(([k, l]) => <button key={k} className="pill" data-active={tool === k} onClick={() => setTool(k)} style={{ height: 30 }}>{l}</button>)}
      <span style={{ width: 6 }} />
      {COLORS.map((x) => <button key={x} onClick={() => { setColor(x); if (tool !== "pen") setTool("pen"); }} title="Pen colour" style={{ width: 20, height: 20, borderRadius: 99, background: x, border: color === x ? "2px solid var(--accent)" : "1px solid #888" }} />)}
      <select value={size} onChange={(e) => setSize(Number(e.target.value))} style={{ height: 30, borderRadius: 8, background: "var(--bg)", color: "var(--text)", border: "1px solid var(--border)" }}>{[1.5, 2.5, 4, 7, 12].map((x) => <option key={x} value={x}>{x < 2 ? "fine" : x < 3 ? "medium" : x < 5 ? "thick" : x < 8 ? "marker" : "huge"}</option>)}</select>
      <label className="pill" style={{ height: 30, cursor: "pointer" }}>🖼 Picture<input type="file" accept="image/*" multiple hidden onChange={(e) => { if (e.target.files) void addImages(e.target.files); e.target.value = ""; }} /></label>
      <button className="pill" style={{ height: 30 }} onClick={() => setBoard(true)} title="A big whiteboard you can fill and wipe">🧑‍🏫 Whiteboard</button>
      <select value={paper} onChange={(e) => onChange({ ...c, paper: e.target.value as Canvas["paper"] })} style={{ height: 30, borderRadius: 8, background: "var(--bg)", color: "var(--text)", border: "1px solid var(--border)" }}><option value="lined">Lined</option><option value="grid">Grid</option><option value="plain">Plain</option></select>
      <button className="pill" style={{ height: 30 }} onClick={() => { const prev = hist.current.pop(); if (prev) onChange(prev); }} title="Undo (Ctrl+Z)">↶</button>
      {sel && <button className="pill" style={{ height: 30 }} onClick={() => { commit({ ...c, elements: c.elements.filter((x) => x.id !== sel) }); setSel(null); }}>Delete box</button>}
      <span style={{ flex: 1 }} />
      <button className="pill" data-active={full} style={{ height: 30 }} onClick={() => setFull(!full)}>{full ? "⤡ Exit full screen" : "⤢ Full screen"}</button>
    </div>
  );
  const page = (
    <div ref={hostRef} style={{ overflow: "auto", flex: 1, minWidth: 0 }}
      onPaste={(e) => { const fs = [...e.clipboardData.files]; if (fs.length && !editing) { e.preventDefault(); void addImages(fs); } else if (!editing && e.clipboardData.getData("text").trim() && !(e.target as HTMLElement).closest("textarea")) { e.preventDefault(); const y = Math.max(40, ...c.elements.map((x) => x.y + (x.h ?? 100))) + 20; commit(grow(y, { ...c, elements: [...c.elements, { id: rid(), type: "text", x: 40, y, w: 600, content: e.clipboardData.getData("text") }] })); } }}
      onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const r = innerRef.current!.getBoundingClientRect(); void addImages(e.dataTransfer.files, [(e.clientX - r.left) / scale, (e.clientY - r.top) / scale]); }}>
      <div style={{ width: W * scale, height: c.height * scale, position: "relative" }}>
        <div ref={(el) => { innerRef.current = el; if (pageRef) (pageRef as React.MutableRefObject<HTMLDivElement | null>).current = el; }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
          style={{ width: W, height: c.height, transform: `scale(${scale})`, transformOrigin: "0 0", position: "absolute", background: `#fffef9`, backgroundImage: bg === "none" ? undefined : bg, color: "#1a1a1a", borderRadius: 6, touchAction: tool === "select" ? "auto" : "none", cursor: tool === "pen" || tool === "hl" ? "crosshair" : tool === "erase" ? "cell" : tool === "text" ? "text" : "default", boxShadow: "0 8px 30px rgba(0,0,0,.35)" }}>
          {c.elements.map((el) => (
            <div key={el.id} onPointerDown={(e) => { if (tool === "select" || tool === "text") { e.stopPropagation(); setSel(el.id); } }} onDoubleClick={() => { if (el.type === "text") { setEditing(el.id); setSel(el.id); } }}
              style={{ position: "absolute", left: el.x, top: el.y, width: el.w, height: el.type === "image" ? el.h : undefined, outline: sel === el.id ? "1.5px dashed #1e5bd8" : undefined, pointerEvents: tool === "pen" || tool === "hl" || tool === "erase" ? "none" : "auto", padding: el.type === "text" ? "4px 6px" : 0, fontSize: 16, lineHeight: "32px" }}>
              {sel === el.id && tool === "select" && <span onPointerDown={(e) => startDrag(e, el, "move")} title="Drag to move" style={{ position: "absolute", top: -14, left: -2, height: 14, width: 44, background: "#1e5bd8", borderRadius: "6px 6px 0 0", cursor: "move", color: "#fff", fontSize: 10, textAlign: "center", lineHeight: "14px" }}>⠿ move</span>}
              {el.type === "image"
                ? <img src={el.src} alt="" draggable={false} style={{ width: "100%", height: "100%", objectFit: "contain", userSelect: "none" }} /> // eslint-disable-line @next/next/no-img-element
                : editing === el.id
                  ? <textarea autoFocus value={el.content ?? ""} onBlur={() => { setEditing(null); if (!el.content?.trim()) onChange({ ...c, elements: c.elements.filter((x) => x.id !== el.id) }); }} onChange={(e) => onChange({ ...c, elements: c.elements.map((x) => (x.id === el.id ? { ...x, content: e.target.value } : x)) })}
                    style={{ width: "100%", minHeight: 64, font: "16px/32px var(--font-body)", background: "rgba(255,255,255,.85)", color: "#111", border: "1px solid #9ab", borderRadius: 4, resize: "vertical" }} placeholder="Type… (Markdown, $maths$, ```plot, ```mermaid)" />
                  : <div className="note-ink-text" style={{ color: "#1a1a1a", minHeight: 32 }}>{el.content?.trim() ? <RichText text={el.content} /> : <span style={{ opacity: 0.4 }}>Empty box</span>}</div>}
              {sel === el.id && tool === "select" && <span onPointerDown={(e) => startDrag(e, el, "size")} title="Drag to resize" style={{ position: "absolute", right: -6, bottom: -6, width: 12, height: 12, background: "#1e5bd8", borderRadius: 3, cursor: "nwse-resize" }} />}
            </div>
          ))}
          <svg width={W} height={c.height} style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
            {c.strokes.map((s, i) => <path key={i} d={path(s)} stroke={s.c} strokeWidth={s.w} fill="none" strokeLinecap="round" strokeLinejoin="round" opacity={s.hl ? 0.4 : 1} />)}
            {cur.current?.c && <path d={path(cur.current)} stroke={cur.current.c} strokeWidth={cur.current.w} fill="none" strokeLinecap="round" strokeLinejoin="round" opacity={cur.current.hl ? 0.4 : 1} />}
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
          <div style={{ display: "flex", gap: 10, minHeight: 0 }}>{page}{side && <div style={{ width: "min(380px, 34vw)", minWidth: 280, overflow: "auto" }}>{side}</div>}</div>
        </div>, document.body,
      ) : <div style={{ display: "grid", gap: 6 }}>{toolbar}<div style={{ display: "flex", maxHeight: "78vh" }}>{page}</div></div>}
      {board && createPortal(<Whiteboard onClose={() => setBoard(false)} onInsert={(png) => { setBoard(false); void fetch(png).then((r) => r.blob()).then((b) => addImages([new File([b], "whiteboard.png", { type: "image/png" })])); }} />, document.body)}
    </>
  );
}

/** A full-screen whiteboard: write and draw as big as you like, Clear wipes it, Insert puts a picture of it in the note. */
export function Whiteboard({ onClose, onInsert }: { onClose: () => void; onInsert: (png: string) => void }) {
  const cv = useRef<HTMLCanvasElement>(null);
  const [color, setColor] = useState("#111111");
  const [erase, setErase] = useState(false);
  const [size, setSize] = useState(4);
  const drawing = useRef(false);
  const last = useRef<[number, number] | null>(null);
  useEffect(() => { const c = cv.current!; c.width = window.innerWidth * 1.5; c.height = (window.innerHeight - 60) * 1.5; const g = c.getContext("2d")!; g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); }, []);
  const p = (e: React.PointerEvent): [number, number] => { const r = cv.current!.getBoundingClientRect(); return [(e.clientX - r.left) * (cv.current!.width / r.width), (e.clientY - r.top) * (cv.current!.height / r.height)]; };
  const clear = () => { const c = cv.current!; const g = c.getContext("2d")!; g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); };
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 2100, background: "#fff", display: "grid", gridTemplateRows: "auto 1fr" }}>
      <div style={{ display: "flex", gap: 6, padding: 8, alignItems: "center", flexWrap: "wrap", background: "#f1f3f8", color: "#111" }}>
        <b style={{ marginRight: 8 }}>Whiteboard</b>
        {["#111111", "#1e5bd8", "#d83a3a", "#1f9d55", "#e07b00"].map((c) => <button key={c} onClick={() => { setColor(c); setErase(false); }} style={{ width: 26, height: 26, borderRadius: 99, background: c, border: color === c && !erase ? "3px solid #3ee0ff" : "1px solid #888" }} />)}
        <select value={size} onChange={(e) => setSize(Number(e.target.value))}>{[2, 4, 8, 14, 24].map((x) => <option key={x} value={x}>{x}px</option>)}</select>
        <button className="pill" data-active={erase} onClick={() => setErase(!erase)}>Eraser</button>
        <button className="pill" onClick={clear}>🧽 Clear</button>
        <span style={{ flex: 1 }} />
        <button className="pill" onClick={() => onInsert(cv.current!.toDataURL("image/png"))}>Insert into note</button>
        <button className="pill" data-active="true" onClick={onClose}>Close</button>
      </div>
      <canvas ref={cv} style={{ width: "100%", height: "100%", touchAction: "none", cursor: "crosshair" }}
        onPointerDown={(e) => { drawing.current = true; last.current = p(e); cv.current!.setPointerCapture(e.pointerId); }}
        onPointerMove={(e) => { if (!drawing.current) return; const g = cv.current!.getContext("2d")!; const q = p(e); g.strokeStyle = erase ? "#fff" : color; g.lineWidth = (erase ? size * 6 : size) * (e.pointerType === "pen" && e.pressure ? 0.5 + e.pressure : 1) * 1.5; g.lineCap = "round"; g.beginPath(); g.moveTo(...last.current!); g.lineTo(...q); g.stroke(); last.current = q; }}
        onPointerUp={() => { drawing.current = false; }} />
    </div>
  );
}
