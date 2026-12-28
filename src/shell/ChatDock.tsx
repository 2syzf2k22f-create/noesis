"use client";
// The ever-present chatbox beside the docked orb. Ask about anything on screen (it sends
// a description of the page with each question), or anything at all, or "take me to…".
// Apollo can move/resize it, open it next to something it's explaining, and highlight things.

import { mergeLocal } from "@/ui/mergeLocal";
import { FxButton, MathPreview } from "@/ui/MathTools";
import { RichText } from "@/ui/RichText";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useApollo } from "./apollo";
import { useStickyScroll } from "@/ui/useStickyScroll";
import { Icon } from "./Icon";
import { findTarget, uiStore, useUi, type Box } from "./uiStore";
import { ACCEPT, readAttachment, type Attached } from "./files";
import s from "./dock.module.css";

type Msg = { id: string; role: string; content: string; at?: number };
const DEFAULT_BOX: Box = { x: 104, y: 12, w: 400, h: 480 };

export function ChatDock() {
  const pathname = usePathname();
  const { submit, reply, activeConv, chatId, changes, toggleMic, orbState, draft, openChat, notice, stopSpeaking, piSpeaker, setPiSpeaker, piTalking } = useApollo();
  const ui = useUi();
  const [text, setText] = useState("");
  const [imgs, setImgs] = useState<string[]>([]);
  const [docs, setDocs] = useState<Attached[]>([]);
  const [fileErr, setFileErr] = useState<string | null>(null);
  const [reading, setReading] = useState(0);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [tick, setTick] = useState(0);
  const drag = useRef<{ mode: "move" | "size"; sx: number; sy: number; b: Box } | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const open = ui.chat.open;
  const { ref: list, away, jump } = useStickyScroll<HTMLDivElement>([msgs, reply?.text, open]);
  const box = ui.chat.box ?? DEFAULT_BOX;
  const conv = activeConv ?? chatId;

  // load the conversation when opened, and after each reply
  useEffect(() => {
    if (!open || !conv) return;
    let live = true;
    fetch(`/api/chats/${conv}`).then((r) => (r.ok ? r.json() : null)).then((j) => { if (live && j?.messages) setMsgs((prev) => mergeLocal(prev, j.messages.slice(-40), (m) => m.id.startsWith("local-"))); }).catch(() => {});
    return () => { live = false; };
  }, [open, conv, changes, reply?.pending, tick]);
  // pick up replies that arrive on their own (e.g. Apollo finishing a task after you allowed a PC command)
  useEffect(() => { if (!open) return; const t = setInterval(() => setTick((n) => n + 1), 6000); return () => clearInterval(t); }, [open]);

  // a new answer opens the box
  // only answers to the main chat open it: tutor rooms, notes, ask-boxes answer on their own page
  // Only when a reply *starts* (not on every page change while one is still queued), and never after he closed it.
  const wasPending = useRef(false);
  useEffect(() => {
    const starts = !!reply?.pending && !wasPending.current;
    wasPending.current = !!reply?.pending;
    if (starts && !reply?.origin && location.pathname !== "/") uiStore.setChat({ open: true });
  }, [reply?.pending, reply?.origin]);
  // "/" focuses the box
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key !== "/" || (e.target as HTMLElement)?.closest?.("input,textarea,select,[contenteditable]")) return;
      e.preventDefault(); uiStore.setChat({ open: true }); setTimeout(() => input.current?.focus(), 30);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);

  if (pathname === "/") return null;

  const send = () => {
    const t = text.trim();
    if ((!t && !imgs.length && !docs.length) || reading) return;
    setText("");
    const pics = imgs;
    setImgs([]);
    const ds = docs; setDocs([]); setFileErr(null);
    setMsgs((m) => [...m, { id: `local-${m.length}`, role: "user", at: Date.now(), content: `${t}${pics.length ? ` [${pics.length} image${pics.length > 1 ? "s" : ""}]` : ""}${ds.map((d) => ` [file: ${d.name}]`).join("")}` }]);
    uiStore.setChat({ open: true });
    submit(t || (ds.length ? "Have a look at this." : ""), pics.length || ds.length ? { images: pics, files: ds.map((d) => ({ name: d.name, kind: d.kind, text: d.text ?? "" })) } : undefined);
  };
  const addFiles = async (files: Iterable<File>) => {
    const list = [...files];
    if (!list.length) return;
    uiStore.setChat({ open: true });
    setReading((n) => n + list.length);
    const errs: string[] = [];
    for (const f of list) {
      try {
        const a = await readAttachment(f);
        if (a.image) setImgs((x) => (x.length >= 4 ? (errs.push("Up to 4 pictures per message."), x) : [...x, a.image!]));
        else setDocs((x) => (x.length >= 5 ? (errs.push("Up to 5 files per message."), x) : [...x, a]));
      } catch (e) { errs.push(e instanceof Error ? e.message : `Couldn't read ${f.name}.`); }
      setReading((n) => n - 1);
    }
    setFileErr(errs.length ? [...new Set(errs)].join(" ") : null);
  };
  const begin = (mode: "move" | "size", e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest("button,textarea")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { mode, sx: e.clientX, sy: e.clientY, b: box };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.sx, dy = e.clientY - d.sy, vw = window.innerWidth, vh = window.innerHeight;
    uiStore.setChat({ box: d.mode === "move"
      ? { ...d.b, x: Math.max(0, Math.min(vw - 120, d.b.x + dx)), y: Math.max(0, Math.min(vh - 60, d.b.y + dy)) }
      : { ...d.b, w: Math.max(280, Math.min(vw - d.b.x - 8, d.b.w + dx)), h: Math.max(180, Math.min(vh - d.b.y - 8, d.b.h + dy)) } });
  };
  const end = () => { drag.current = null; };
  const live = reply && !reply.origin && (reply.pending || reply.text) ? reply : null;
  const shown = msgs.filter((m) => !(live && !live.pending && m.role === "assistant" && m.content.replace(/\s+/g, " ").trim().slice(0, 80) === live.text.replace(/\s+/g, " ").trim().slice(0, 80)));

  const inputRow = (
    <div className={s.inputWrap} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void addFiles(e.dataTransfer.files); }}>
    {(docs.length > 0 || reading > 0 || fileErr) && (
      <div className={s.thumbs} style={{ flexWrap: "wrap" }}>
        {docs.map((d, i) => (
          <span key={i} className="pill" title={d.note ?? `${d.text?.length.toLocaleString()} characters`} style={{ display: "inline-flex", gap: 6, alignItems: "center", fontSize: 12 }}>
            📄 {d.name.length > 28 ? `${d.name.slice(0, 26)}…` : d.name} <small className="label">{d.kind.toUpperCase()} · {(d.size / 1024).toFixed(0)} KB{d.note ? " · trimmed" : ""}</small>
            <button onClick={() => setDocs(docs.filter((_, j) => j !== i))} aria-label="Remove" style={{ background: "none", border: 0, color: "inherit", cursor: "pointer" }}>✕</button>
          </span>
        ))}
        {reading > 0 && <small className="label">Reading {reading} file{reading > 1 ? "s" : ""}…</small>}
        {fileErr && <small style={{ color: "var(--danger)" }}>{fileErr}</small>}
      </div>
    )}
    {imgs.length > 0 && (
      <div className={s.thumbs}>
        {imgs.map((src, i) => (
          <span key={i} className={s.thumb}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt="" />
            <button onClick={() => setImgs(imgs.filter((_, j) => j !== i))} aria-label="Remove">✕</button>
          </span>
        ))}
      </div>
    )}
    {open && <MathPreview value={text} />}
    <div className={s.inputRow}>
      <label className={s.mic} title="Attach a picture or file: PDF, Word, CSV, text (or paste / drop it)" style={{ cursor: "pointer" }}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="3" y="5" width="18" height="14" rx="2" /><circle cx="9" cy="10" r="2" /><path d="M21 16l-5-5-8 8" /></svg>
        <input type="file" accept={ACCEPT} multiple hidden onChange={(e) => { if (e.target.files) void addFiles(e.target.files); e.target.value = ""; }} />
      </label>
      <textarea ref={input} rows={1} value={draft || text} placeholder={orbState === "listening" ? "Listening… (Alt+P again to send)" : "Ask Apollo…  ( / )"}
        onPaste={(e) => { const fs = [...e.clipboardData.files]; if (fs.length) { e.preventDefault(); void addFiles(fs); } }}
        onChange={(e) => setText(e.target.value)} onFocus={() => uiStore.setChat({ open: true })}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } if (e.key === "Escape") { (e.target as HTMLElement).blur(); uiStore.setChat({ open: false }); } }} />
      {open && <FxButton target={() => input.current} value={text} set={setText} compact />}
      {(orbState === "speaking" || piTalking) && <button className={s.mic} onClick={stopSpeaking} title="Stop talking (Esc)" aria-label="Stop talking">■</button>}
      <button className={s.mic} data-on={orbState === "listening"} onClick={toggleMic} aria-label="Talk"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg></button>
      <button className={s.send} onClick={send} aria-label="Send" disabled={(!text.trim() && !imgs.length && !docs.length) || reading > 0}>↑</button>
    </div>
    </div>
  );

  if (!open)
    return (
      <div className={s.collapsed} data-chatdock data-ui="chatdock">
        {inputRow}
      </div>
    );

  return (
    <section className={s.dock} data-chatdock data-ui="chatdock" style={{ left: box.x, top: box.y, width: box.w, height: box.h }} aria-label="Apollo chat">
      <header className={s.head} onPointerDown={(e) => begin("move", e)} onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
        <i className={s.dot} data-state={orbState} />
        <b>Apollo</b>
        <span className={s.headTools}>
          {(orbState === "speaking" || piTalking) && <button onClick={stopSpeaking} title="Stop talking (Esc)" style={{ color: "var(--danger)" }}>■ Stop</button>}
          <button onClick={() => { if (piSpeaker) stopSpeaking(); setPiSpeaker(!piSpeaker); }} aria-pressed={piSpeaker} style={piSpeaker ? { color: "var(--accent)" } : undefined} title={piSpeaker ? "Replies come out of the Pi's speaker. Click to turn off." : "Have replies come out of the Pi's speaker"}>Pi speaker: {piSpeaker ? "on" : "off"}</button>
          <button onClick={() => { openChat(null); setMsgs([]); }} title="New chat">New</button>
          <button onClick={() => uiStore.setChat({ box: null })} title="Back beside the orb">Reset</button>
          <button onClick={() => uiStore.setChat({ open: false })} aria-label="Collapse"><Icon name="close" size={14} /></button>
        </span>
      </header>
      <div className={s.msgs} ref={list}>
        {shown.length === 0 && !live && (
          <div className={s.hint}>
            <p>Ask about anything on this page (“explain this graph”, “why was that move a blunder?”), anything in general, or say “open poker side by side”.</p>
            <p>Press <kbd>/</kbd> to type from anywhere.</p>
          </div>
        )}
        {shown.map((m) => <div key={m.id} className={s.msg} data-role={m.role}><RichText text={m.content} /></div>)}
        {notice && <div className="label" style={{ textAlign: "center" }}>{notice}</div>}
        <Proposals />
        <PcApprovals />
        {live && <div className={s.msg} data-role="assistant" data-pending={live.pending} data-tone={live.tone}>{live.text ? <RichText text={live.text} /> : "…"}</div>}
      </div>
      {away && <button className="pill" onClick={jump} style={{ position: "absolute", bottom: 64, left: "50%", transform: "translateX(-50%)", height: 26, fontSize: 12 }}>↓ Jump to latest</button>}
      {inputRow}
      <span className={s.grip} onPointerDown={(e) => begin("size", e)} onPointerMove={move} onPointerUp={end} onPointerCancel={end} aria-hidden />
    </section>
  );
}

/** Apollo's proposed code changes: one click to build (nothing runs without it). */
function Proposals() {
  const { changes, reply } = useApollo();
  const [list, setList] = useState<{ id: string; title: string | null; request: string }[]>([]);
  useEffect(() => {
    fetch("/api/build").then((r) => (r.ok ? r.json() : null)).then((j) => setList((j?.builds ?? []).filter((b: { status: string }) => b.status === "proposed"))).catch(() => {});
  }, [changes, reply?.pending]);
  const act = async (id: string, action: string) => { await fetch(`/api/build/${id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action }) }); setList((l) => l.filter((x) => x.id !== id)); };
  if (!list.length) return null;
  return (
    <>
      {list.map((b) => (
        <div key={b.id} className={s.msg} data-role="assistant" style={{ borderLeft: "3px solid var(--accent)" }}>
          <b>Proposed change to NOESIS</b>{b.title ? `: ${b.title}` : ""}
          <details><summary className="label" style={{ cursor: "pointer" }}>What it would do</summary><div style={{ whiteSpace: "pre-wrap", fontSize: 12.5 }}>{b.request}</div></details>
          <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
            <button className="pill" data-active="true" onClick={() => act(b.id, "approve")}>Build it</button>
            <button className="pill" onClick={() => act(b.id, "decline")}>No thanks</button>
          </div>
        </div>
      ))}
    </>
  );
}

/** Risky PC commands Apollo wants to run: nothing runs until you press Allow. */
function PcApprovals() {
  const { changes, reply } = useApollo();
  const [list, setList] = useState<{ id: string; status: string; command: string; why?: string; risk?: string; allowable?: { label: string } | null }[]>([]);
  const load = () => fetch("/api/pc").then((r) => (r.ok ? r.json() : null)).then((j) => setList((j?.items ?? []).filter((x: { status: string }) => x.status === "proposed"))).catch(() => {});
  useEffect(() => { void load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, [changes, reply?.pending]);
  const act = async (id: string, action: string) => { setList((l) => l.filter((x) => x.id !== id)); await fetch(`/api/pc/${id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action }) }); };
  if (!list.length) return null;
  return (
    <>
      {list.map((p) => (
        <div key={p.id} className={s.msg} data-role="assistant" style={{ borderLeft: "3px solid var(--danger)" }}>
          <b>Run this on your PC?</b> {p.why}
          {p.risk && <div className="label" style={{ color: "var(--danger)" }}>Asking because it {p.risk}.</div>}
          <pre style={{ whiteSpace: "pre-wrap", fontSize: 11.5, margin: "6px 0", padding: 8, borderRadius: 6, background: "var(--surface-2)", maxHeight: 160, overflow: "auto" }}>{p.command}</pre>
          <div style={{ display: "flex", gap: 6 }}>
            <button className="pill" data-active="true" onClick={() => act(p.id, "allow")}>Allow</button>
            {p.allowable && <button className="pill" onClick={() => act(p.id, "always")} title={`Saves a rule: ${p.allowable.label}. Sensitive apps and sites still ask. Manage it in Settings › PC permissions.`}>Always allow this type</button>}
            <button className="pill" onClick={() => act(p.id, "deny")}>Deny</button>
          </div>
        </div>
      ))}
    </>
  );
}

/** Glowing rings Apollo draws around things to show where they are. */
export function Highlighter() {
  const ui = useUi();
  const [rects, setRects] = useState<{ id: number; r: DOMRect | null; label?: string }[]>([]);
  const scrolled = useRef(new Set<number>());
  useEffect(() => {
    if (!ui.highlights.length) { queueMicrotask(() => setRects([])); return; }
    let raf = 0;
    const tick = () => {
      setRects(ui.highlights.map((h) => {
        const el = findTarget(h.target);
        if (el && !scrolled.current.has(h.id)) { scrolled.current.add(h.id); el.scrollIntoView({ behavior: "smooth", block: "center" }); }
        return { id: h.id, r: el?.getBoundingClientRect() ?? null, label: h.label };
      }));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [ui.highlights]);
  return (
    <>
      {rects.filter((x) => x.r).map((x) => (
        <div key={x.id} className={s.ring} style={{ left: x.r!.left - 6, top: x.r!.top - 6, width: x.r!.width + 12, height: x.r!.height + 12 }} onClick={() => uiStore.unhighlight(x.id)}>
          {x.label && <span className={s.ringLabel} data-below={x.r!.top < 60}>{x.label}</span>}
        </div>
      ))}
    </>
  );
}
