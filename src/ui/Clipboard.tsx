"use client";
// Clipboard history: everything copied on the PC (through the helper) plus anything pasted or dropped here.
// Search covers text and the text read out of images, with the site's synonym matching.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useApollo } from "@/shell/apollo";
import { highlightRe, matcher } from "@/core/searchTerms";
import { appKey, secretReason, type Clip, type ClipSettings } from "@/core/clipboard";
import k from "./clipboard.module.css";

type Data = { items: Clip[]; settings: ClipSettings; at: number };
const DATES = [["all", "Any time"], ["1", "Today"], ["7", "7 days"], ["30", "30 days"]] as const;
const KINDS = [["all", "All"], ["text", "Text"], ["link", "Links"], ["image", "Images"], ["pinned", "Pinned"]] as const;

async function post(body: Record<string, unknown>) {
  const r = await fetch("/api/clipboard", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return r.json().catch(() => ({ ok: false }));
}

/* ---------- images: shrink before upload (same limits as the PC helper) ---------- */
const blobOf = (c: HTMLCanvasElement, type: string, q?: number) => new Promise<Blob | null>((res) => c.toBlob(res, type, q));
const dataUrl = (b: Blob) => new Promise<string>((res, rej) => { const f = new FileReader(); f.onload = () => res(String(f.result)); f.onerror = rej; f.readAsDataURL(b); });
function draw(bmp: ImageBitmap, max: number) {
  const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(bmp.width * s)); c.height = Math.max(1, Math.round(bmp.height * s));
  const g = c.getContext("2d")!; g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
  return c;
}
export async function shrinkImage(file: Blob) {
  const bmp = await createImageBitmap(file);
  let max = 1600, out: Blob | null = null, c = draw(bmp, max);
  for (let i = 0; i < 5; i++) {
    const png = await blobOf(c, "image/png"), jpg = await blobOf(c, "image/jpeg", i ? 0.72 : 0.82);
    out = png && jpg ? (png.size <= jpg.size ? png : jpg) : png ?? jpg;
    if (out && out.size <= 1_000_000) break;
    max = Math.round(max * 0.8); c = draw(bmp, max);
  }
  const thumb = await blobOf(draw(bmp, 360), "image/jpeg", 0.72);
  if (!out) throw new Error("couldn't read the image");
  return { image: await dataUrl(out), thumb: thumb ? await dataUrl(thumb) : undefined, mime: out.type, width: c.width, height: c.height };
}
async function asPng(blob: Blob) {
  if (blob.type === "image/png") return blob;
  const c = draw(await createImageBitmap(blob), 4000);
  return (await blobOf(c, "image/png"))!;
}

/* ---------- helpers ---------- */
const dayKey = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Europe/London" });
const todayKey = () => dayKey(new Date().toISOString());
function dayLabel(key: string) {
  const t = todayKey(), y = dayKey(new Date(Date.now() - 864e5).toISOString());
  if (key === t) return "Today"; if (key === y) return "Yesterday";
  return new Date(`${key}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short" });
}
const hm = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit" });
const kb = (n: number | null) => (!n ? "" : n < 1e6 ? `${Math.round(n / 1000)} KB` : `${(n / 1e6).toFixed(1)} MB`);

function Hl({ text, re }: { text: string; re: RegExp | null }) {
  if (!re) return <>{text}</>;
  const parts = text.split(re);
  return <>{parts.map((p, i) => (i % 2 ? <mark key={i}>{p}</mark> : p))}</>;
}

export function ClipboardBoard() {
  const { changes, submit } = useApollo();
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<(typeof KINDS)[number][0]>("all");
  const [days, setDays] = useState<(typeof DATES)[number][0]>("all");
  const [older, setOlder] = useState<Clip[] | null>(null);
  const [toast, setToast] = useState("");
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);
  const say = useCallback((m: string) => { setToast(m); window.setTimeout(() => setToast((t) => (t === m ? "" : t)), 2200); }, []);

  const load = useCallback(async () => {
    const r = await fetch("/api/clipboard?limit=1000").then((x) => x.json()).catch(() => null);
    if (!r?.items) { setErr(r?.error === "not_configured" ? "The database isn't connected." : "Couldn't load the clipboard."); return; }
    setErr(""); setD({ ...r, at: Date.now() });
  }, []);
  useEffect(() => { const t = setTimeout(load, 0); return () => clearTimeout(t); }, [load, changes]);
  // new items from the PC show up without a refresh
  useEffect(() => { const id = setInterval(() => { if (document.visibilityState === "visible") void load(); }, 15_000); return () => clearInterval(id); }, [load]);

  const items = useMemo(() => d?.items ?? [], [d]);
  const re = useMemo(() => (q.trim() ? highlightRe(q) : null), [q]);
  const shown = useMemo(() => {
    const hit = q.trim() ? matcher(q) : null;
    const since = days === "all" ? "" : new Date((d?.at ?? 0) - Number(days) * 864e5).toISOString();
    const pool = older ? [...items, ...older.filter((o) => !items.some((i) => i.id === o.id))] : items;
    return pool.filter((c) => (kind === "all" || (kind === "pinned" ? c.pinned : c.kind === kind))
      && (days !== "1" ? !since || c.copied_at >= since : dayKey(c.copied_at) === todayKey())
      && (!hit || hit([c.text, c.ocr_text, c.url, c.domain, c.source_app].filter(Boolean).join("\n"))));
  }, [items, older, q, kind, days, d?.at]);
  // only 1000 are loaded: for a search past those, ask the server too
  useEffect(() => {
    if (items.length < 1000 || !q.trim()) { const t = setTimeout(() => setOlder(null), 0); return () => clearTimeout(t); }
    const t = setTimeout(() => { fetch(`/api/clipboard?q=${encodeURIComponent(q)}&limit=200&before=${encodeURIComponent(items[items.length - 1].copied_at)}`).then((r) => r.json()).then((j) => setOlder(j.items ?? [])).catch(() => {}); }, 300);
    return () => clearTimeout(t);
  }, [q, items]);

  const groups = useMemo(() => {
    const m = new Map<string, Clip[]>();
    for (const c of shown) { const key = dayKey(c.copied_at); m.set(key, [...(m.get(key) ?? []), c]); }
    return [...m.entries()];
  }, [shown]);

  /* ---------- adding ---------- */
  const addText = useCallback(async (text: string, origin: "paste" | "drop") => {
    if (!text.trim()) return;
    if (secretReason(text)) { say("That looks like a password or card number, so it wasn't saved."); return; }
    const r = await post({ op: "add", text, origin });
    say(r.ok ? (r.bumped ? "Already saved: moved to the top" : "Saved") : r.skipped === "duplicate" ? "Same as the last item" : `Not saved: ${r.skipped ?? r.error ?? "error"}`);
    void load();
  }, [load, say]);
  const addImage = useCallback(async (file: Blob, origin: "paste" | "drop") => {
    setBusy(true);
    try {
      const img = await shrinkImage(file);
      const r = await post({ op: "add", ...img, origin });
      say(r.ok ? (r.bumped ? "Already saved: moved to the top" : "Image saved. Its text is read when your PC helper is on.") : `Not saved: ${r.skipped ?? r.error ?? "error"}`);
      void load();
    } catch (e) { say((e as Error).message); } finally { setBusy(false); }
  }, [load, say]);

  // Ctrl+V anywhere on the page (except inside a text box)
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el?.closest("input, textarea, [contenteditable='true']")) return;
      const dt = e.clipboardData; if (!dt) return;
      const file = [...dt.items].find((i) => i.kind === "file" && i.type.startsWith("image/"))?.getAsFile();
      if (file) { e.preventDefault(); void addImage(file, "paste"); return; }
      const text = dt.getData("text/plain");
      if (text) { e.preventDefault(); void addText(text, "paste"); }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [addImage, addText]);
  const pasteButton = async () => {
    try {
      const its = await navigator.clipboard.read();
      for (const it of its) {
        const t = it.types.find((x) => x.startsWith("image/"));
        if (t) { await addImage(await it.getType(t), "paste"); return; }
        if (it.types.includes("text/plain")) { await addText(await (await it.getType("text/plain")).text(), "paste"); return; }
      }
      say("The clipboard is empty.");
    } catch { say("The browser blocked reading the clipboard. Press Ctrl+V instead."); }
  };
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault(); setDrag(false);
    const files = [...e.dataTransfer.files].filter((f) => f.type.startsWith("image/"));
    if (files.length) { void (async () => { for (const f of files.slice(0, 10)) await addImage(f, "drop"); })(); return; }
    const t = e.dataTransfer.getData("text/uri-list") || e.dataTransfer.getData("text/plain");
    if (t) void addText(t, "drop"); else say("Only images and text can be dropped here.");
  };

  /* ---------- item actions ---------- */
  const patch = (id: string, f: (c: Clip) => Clip | null) => setD((cur) => (cur ? { ...cur, items: cur.items.map((c) => (c.id === id ? f(c) : c)).filter(Boolean) as Clip[] } : cur));
  const copy = async (c: Clip) => {
    try {
      if (c.kind === "image") {
        const blob = await fetch(`/api/clipboard/image?id=${c.id}`).then((r) => (r.ok ? r.blob() : Promise.reject(new Error("image"))));
        await navigator.clipboard.write([new ClipboardItem({ "image/png": asPng(blob) })]);
      } else await navigator.clipboard.writeText(c.text ?? c.url ?? "");
      say("Copied");
    } catch { say("Couldn't copy: the browser said no."); }
  };
  const pin = (c: Clip) => { patch(c.id, (x) => ({ ...x, pinned: !x.pinned })); void post({ op: "pin", id: c.id, pinned: !c.pinned }); };
  const del = (c: Clip) => { patch(c.id, () => null); void post({ op: "delete", id: c.id }).then(() => say("Deleted")); };
  const readProperly = async (c: Clip) => {
    try {
      const blob = await fetch(`/api/clipboard/image?id=${c.id}`).then((r) => r.blob());
      submit(`Read all the text in this clipboard image exactly as written: keep the line breaks, write maths in plain text, and describe any diagram in one line. Then save it with set_clipboard_text for clipboard item ${c.id}, and tell me in one line that it's done.`, { images: [await dataUrl(blob)] });
      say("Sent to Apollo");
    } catch { say("Couldn't load the image."); }
  };

  /* ---------- settings ---------- */
  const setS = (p: Partial<ClipSettings>) => {
    setD((cur) => (cur ? { ...cur, settings: { ...cur.settings, ...p } } : cur));
    void post({ op: "settings", settings: p });
  };
  const counts = useMemo(() => ({ all: items.length, text: items.filter((c) => c.kind === "text").length, link: items.filter((c) => c.kind === "link").length, image: items.filter((c) => c.kind === "image").length, pinned: items.filter((c) => c.pinned).length }), [items]);
  const lastPc = items.find((c) => c.origin === "pc");

  if (err) return <div className={k.empty}>{err}</div>;
  if (!d) return <div className={k.skel} />;
  const st = d.settings;
  return (
    <div className={k.board} data-drag={drag || undefined} onDragOver={(e) => { e.preventDefault(); if (!drag) setDrag(true); }} onDragLeave={(e) => { if (e.currentTarget === e.target) setDrag(false); }} onDrop={onDrop}>
      <div className={k.top}>
        <div className={k.search}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 4a7 7 0 1 0 0 14a7 7 0 0 0 0-14z M20 20l-4-4" /></svg>
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search text and text in images…" aria-label="Search the clipboard" />
          {q && <button className={k.clear} onClick={() => setQ("")} aria-label="Clear search">×</button>}
        </div>
        <button className={k.btn} onClick={pasteButton} disabled={busy}>{busy ? "Saving…" : "Paste"}</button>
      </div>
      <div className={k.filters}>
        <div className={k.chips} role="tablist" aria-label="Type">
          {KINDS.map(([v, l]) => <button key={v} role="tab" aria-selected={kind === v} data-on={kind === v} onClick={() => setKind(v)}>{l}<span>{counts[v]}</span></button>)}
        </div>
        <select className={k.select} value={days} onChange={(e) => setDays(e.target.value as typeof days)} aria-label="Date">
          {DATES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </div>

      <details className={k.settings}>
        <summary>
          <span className={k.dot} data-on={!st.paused} />
          {st.paused ? "Capture paused" : "Capturing"}
          <span className={k.sub}>{lastPc ? `last from PC ${dayKey(lastPc.copied_at) === todayKey() ? hm(lastPc.copied_at) : dayLabel(dayKey(lastPc.copied_at))}` : "nothing from the PC helper yet"} · kept {st.retention_days} days</span>
          <label className={k.switch} onClick={(e) => e.stopPropagation()}>
            <input type="checkbox" checked={!st.paused} onChange={(e) => setS({ paused: !e.target.checked })} aria-label="Capture from the PC" /><i />
          </label>
        </summary>
        <Settings st={st} onChange={setS} />
      </details>

      {drag && <div className={k.dropHint}>Drop images or text to save them</div>}
      {!items.length ? (
        <div className={k.empty}>Nothing yet. Copy something on your PC (with the helper running), or press <b>Ctrl+V</b> here, or drop an image on this page.</div>
      ) : !shown.length ? (
        <div className={k.empty}>Nothing matches{q ? <> &ldquo;{q}&rdquo;</> : null}.</div>
      ) : groups.map(([day, list]) => (
        <section key={day} className={k.group}>
          <h3>{dayLabel(day)}<span>{list.length}</span></h3>
          <ul>{list.map((c) => <Item key={c.id} c={c} re={re} onCopy={copy} onPin={pin} onDelete={del} onRead={readProperly} />)}</ul>
        </section>
      ))}
      {toast && <div className={k.toast} role="status">{toast}</div>}
    </div>
  );
}

function Item({ c, re, onCopy, onPin, onDelete, onRead }: { c: Clip; re: RegExp | null; onCopy: (c: Clip) => void; onPin: (c: Clip) => void; onDelete: (c: Clip) => void; onRead: (c: Clip) => void }) {
  const [open, setOpen] = useState(false);
  const [big, setBig] = useState(false);
  const long = (c.text ?? c.ocr_text ?? "").length > 360 || (c.text ?? "").split("\n").length > 5;
  return (
    <li className={k.item} data-kind={c.kind} data-pinned={c.pinned || undefined}>
      <div className={k.meta}>
        <span className={k.kind}>{c.kind === "link" ? "Link" : c.kind === "image" ? "Image" : "Text"}</span>
        <span>{hm(c.copied_at)}</span>
        {c.source_app && <span>{c.source_app}</span>}
        {c.origin !== "pc" && <span>{c.origin === "drop" ? "dropped here" : "pasted here"}</span>}
        {c.kind === "image" && c.width ? <span>{c.width}×{c.height} · {kb(c.bytes)}</span> : null}
        {c.pinned && <span className={k.pinTag}>Pinned</span>}
      </div>
      <div className={k.body}>
        {c.kind === "image" ? (
          <div className={k.imgRow}>
            {c.thumb_url ? (
              <button className={k.thumb} onClick={() => setBig(!big)} aria-label="Show the full image">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={big ? `/api/clipboard/image?id=${c.id}` : c.thumb_url} alt={c.ocr_text ? c.ocr_text.slice(0, 120) : "Copied image"} data-big={big || undefined} loading="lazy" />
              </button>
            ) : <div className={k.noThumb}>Image</div>}
            <div className={k.ocr}>
              {c.ocr_status === "pending" ? <span className={k.dim}>Reading text… (needs the PC helper)</span>
                : c.ocr_text ? <p data-open={open || undefined}><Hl text={c.ocr_text} re={re} /></p>
                : <span className={k.dim}>{c.ocr_status === "failed" ? "Couldn't read text" : "No text in this image"}</span>}
            </div>
          </div>
        ) : c.kind === "link" ? (
          <a className={k.link} href={c.url ?? "#"} target="_blank" rel="noreferrer noopener">
            <b><Hl text={c.domain ?? ""} re={re} /></b><span><Hl text={c.url ?? ""} re={re} /></span>
          </a>
        ) : (
          <pre className={k.text} data-open={open || undefined}><Hl text={c.text ?? ""} re={re} /></pre>
        )}
        {long && <button className={k.more} onClick={() => setOpen(!open)}>{open ? "Show less" : "Show all"}</button>}
      </div>
      <div className={k.acts}>
        <button className={k.copy} onClick={() => onCopy(c)} title="Copy back to the clipboard">Copy</button>
        <button onClick={() => onPin(c)} data-on={c.pinned} title={c.pinned ? "Unpin" : "Pin: pinned items are never auto-deleted"} aria-label={c.pinned ? "Unpin" : "Pin"}>
          <svg viewBox="0 0 24 24"><path d="M9 4h6l-1 6l3 3H7l3-3z M12 13v7" /></svg>
        </button>
        {c.kind === "image" && <button onClick={() => onRead(c)} title="Ask Apollo to read it properly (handwriting, maths, tables)">Read properly</button>}
        <button onClick={() => onDelete(c)} className={k.del} title="Delete" aria-label="Delete">
          <svg viewBox="0 0 24 24"><path d="M5 7h14 M10 7V5h4v2 M7 7l1 13h8l1-13" /></svg>
        </button>
      </div>
    </li>
  );
}

function Settings({ st, onChange }: { st: ClipSettings; onChange: (p: Partial<ClipSettings>) => void }) {
  const [app, setApp] = useState("");
  const [days, setDays] = useState(String(st.retention_days));
  const ref = useRef<HTMLInputElement>(null);
  const add = () => { const a = appKey(app); if (a && !st.exclude_apps.includes(a)) onChange({ exclude_apps: [...st.exclude_apps, a] }); setApp(""); ref.current?.focus(); };
  return (
    <div className={k.setBody}>
      <label className={k.row}>
        <span>Delete items after</span>
        <input type="number" min={1} max={3650} value={days} onChange={(e) => setDays(e.target.value)} onBlur={() => { const n = Math.round(Number(days)); if (n >= 1) onChange({ retention_days: n }); else setDays(String(st.retention_days)); }} />
        <span>days <small className={k.dim}>(pinned items are kept)</small></span>
      </label>
      <div>
        <div className={k.row}><span>Never capture from these apps</span></div>
        <div className={k.apps}>
          {st.exclude_apps.map((a) => <span key={a} className={k.app}>{a}<button onClick={() => onChange({ exclude_apps: st.exclude_apps.filter((x) => x !== a) })} aria-label={`Allow ${a}`}>×</button></span>)}
          <form onSubmit={(e) => { e.preventDefault(); add(); }} className={k.addApp}>
            <input ref={ref} value={app} onChange={(e) => setApp(e.target.value)} placeholder="App name, e.g. chrome or KeePass.exe" aria-label="App to exclude" />
            <button disabled={!app.trim()}>Add</button>
          </form>
        </div>
      </div>
      <p className={k.dim}>
        Apps that mark copies as private (most password managers and banking apps) are always skipped, and so is anything that
        looks like a password, card number or API key. Pausing reaches the PC within about 30 seconds.
      </p>
    </div>
  );
}
