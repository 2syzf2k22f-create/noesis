"use client";
// Notes: lesson notes and topic notes, organised by subject -> topic (and spec code), with a Markdown + maths
// editor (live preview, autosave, version history), templates (Cornell, summary, lesson, mind map, formula
// sheet, exam technique), links and videos per topic, tags, pins, colours, and Apollo built in: notes ->
// flashcards (following your own instructions), quiz me, explain/expand, tidy up, summarise, and a chat about
// the note. Notes can join your spaced-repetition reviews, be read aloud, and be exported or printed.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useApollo } from "@/shell/apollo";
import { TeacherPages } from "./TeacherPages";
import { RichText } from "./RichText";
import { RoomChat } from "./RoomChat";
import { NoteCanvas, canvasText, emptyCanvas, type Canvas } from "./NoteCanvas";
import { useApollo as useApolloN } from "@/shell/apollo";
import u from "./ui.module.css";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type A = any;
const SUBJ = ["Maths", "Further Maths", "Physics", "Economics", "Other"];
const api = (b: object) => fetch("/api/notes", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }).then((r) => r.json());
const field: React.CSSProperties = { height: 32, padding: "0 8px", borderRadius: 8, background: "var(--bg)", border: "1px solid var(--border)", color: "var(--text)" };
const COLORS = ["", "#3ee0ff", "#f5a524", "#30a46c", "#e5484d", "#9b8cff"];
const TEMPLATES: Record<string, string> = {
  Blank: "",
  Lesson: "## Lesson: {topic}\n**Date:** {date}\n\n### Key ideas\n- \n\n### Worked example\n\n### Questions I still have\n- \n\n### Homework / next steps\n- ",
  Cornell: "| Cues / questions | Notes |\n|---|---|\n|  |  |\n|  |  |\n\n### Summary\n",
  Summary: "## {topic}\n### In one sentence\n\n### Key points\n1. \n2. \n3. \n\n### Formulas\n$$ $$\n\n### Common mistakes\n- \n\n### Exam tips\n- ",
  "Mind map": "```mermaid\nmindmap\n  root(({topic}))\n    Idea 1\n      Detail\n    Idea 2\n    Idea 3\n```\n",
  "Formula sheet": "## {topic}: formulas\n| Formula | When to use | Units / notes |\n|---|---|---|\n| $ $ |  |  |\n",
  "Exam technique": "## {topic}: exam technique\n### Command words\n- **Explain:** \n- **Evaluate:** \n\n### How marks are given\n- \n\n### Model answer\n",
  Definitions: "## {topic}: definitions\n- **Term**: definition\n- **Term**: definition\n",
};

export function NotesHub() {
  const { submit } = useApollo();
  const [list, setList] = useState<A[]>([]);
  const [q, setQ] = useState("");
  const [subject, setSubject] = useState<string>("all");
  const [kind, setKind] = useState<string>("all");
  const [openId, setOpenId] = useState<string | null>(null);
  useEffect(() => { const o = new URLSearchParams(location.search).get("open"); if (o) queueMicrotask(() => setOpenId(o)); }, []);
  const [tick, setTick] = useState(0);
  const [map, setMap] = useState<string | null>(null);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  useEffect(() => { const t = setTimeout(() => fetch(`/api/notes${q ? `?q=${encodeURIComponent(q)}` : ""}`).then((r) => r.json()).then((j) => setList(Array.isArray(j) ? j : [])).catch(() => {}), q ? 250 : 0); return () => clearTimeout(t); }, [q, tick]);
  useEffect(() => { const id = new URLSearchParams(location.search).get("note"); if (id) queueMicrotask(() => setOpenId(id)); }, []);
  // teachers' OneNote pages are for Apollo (filed under the spec), not his notes list: kept out of here
  const teacher = list.filter((n) => n.source === "onenote");
  const [tp, setTp] = useState(false);
  const shown = list.filter((n) => n.source !== "onenote").filter((n) => (subject === "all" || (n.subject ?? "Other") === subject) && (kind === "all" || n.kind === kind || (kind === "pinned" && n.pinned) || (kind === "review" && n.review)));
  // subject -> topic tree
  const tree = useMemo(() => {
    const m = new Map<string, A[]>();
    for (const n of shown) { const k = n.topic || "(no topic)"; m.set(k, [...(m.get(k) ?? []), n]); }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }));
  }, [shown]);
  const create = async (template = "Blank", extra: object = {}) => {
    const topic = (extra as A).topic ?? "";
    const body = (TEMPLATES[template] ?? "").replace(/\{topic\}/g, topic || "Topic").replace(/\{date\}/g, new Date().toLocaleDateString("en-GB"));
    const n = await api({ action: "create", title: template === "Lesson" ? `Lesson ${new Date().toLocaleDateString("en-GB")}` : topic || "Untitled note", kind: template === "Lesson" ? "lesson" : "topic", subject: subject !== "all" ? subject : "Maths", template, body, lesson_date: template === "Lesson" ? new Date().toISOString().slice(0, 10) : null, ...extra });
    reload(); setOpenId(n.id);
  };
  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 280px) minmax(0, 1fr)", gap: 14 }} className={u.studyGrid}>
      <aside style={{ display: "grid", gap: 8, alignContent: "start" }}>
        <div className={u.row} style={{ gap: 6, flexWrap: "nowrap" }}>
          <button className="pill" data-active="true" style={{ flex: 1, height: 36 }} onClick={() => void create("Blank")}>＋ New note</button>
          <button className="pill" style={{ height: 36 }} onClick={() => void create("Lesson")} title="A lesson note dated today">＋ Lesson</button>
          <details data-ui="more-menu" style={{ position: "relative" }}>
            <summary className="pill" style={{ height: 36, listStyle: "none", cursor: "pointer" }} title="Import, OneNote, mind map, templates">⋯</summary>
            <div style={{ position: "absolute", zIndex: 40, top: "calc(100% + 6px)", right: 0, width: 300, display: "grid", gap: 8, padding: 10, background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, boxShadow: "0 10px 30px rgba(0,0,0,.3)" }}>
        <div className={u.row} style={{ gap: 6, flexWrap: "nowrap" }}>
          <label className="pill" style={{ height: 30, cursor: "pointer", flex: 1, justifyContent: "center", fontSize: 12 }} title="Import a page (OneNote export: PDF, Word or .mht, or screenshots): in OneNote use File > Export (PDF, Word or Single File Web Page .mht), or screenshots. Several files make one page.">📥 Import page<input type="file" multiple hidden accept=".pdf,.docx,.mht,.mhtml,.html,.htm,.txt,.md,image/*" onChange={async (e) => {
            const fs = [...(e.target.files ?? [])]; e.target.value = ""; if (!fs.length) return;
            try { const { importFiles } = await import("./importPage"); const r = await importFiles(fs); await create("Blank", { title: r.title, topic: "", canvas: r.canvas, body: r.body }); }
            catch (err) { alert(`Couldn't import that file: ${(err as Error).message}`); }
          }} /></label>
          <button className="pill" style={{ height: 30, flex: 1, justifyContent: "center", fontSize: 12 }} title="Pulls new and changed pages from your OneNote class notebooks' Content Library (also runs automatically weekdays 07:40 and 16:10 while your PC is on)" onClick={async () => { const r = await api({ action: "pull_onenote" }); alert(r.queued ? "Checking OneNote for new and changed pages on your PC now." : r.note ?? "Couldn't start."); }}>⟳ Refresh OneNote</button>
        </div>
        <details style={{ padding: 8, borderRadius: 10, background: "var(--surface)", fontSize: 13 }}>
          <summary className="label" style={{ cursor: "pointer" }}>📘 Teacher OneNote (for Apollo) · {teacher.length} page{teacher.length === 1 ? "" : "s"}</summary>
          <small style={{ display: "block", margin: "6px 0", color: "var(--text-dim)" }}>Your teachers&apos; Content Library pages are read on your PC (new and changed pages only, weekdays 07:40 and 16:10, plus a full re-read monthly) and filed under the spec for Apollo to use. They&apos;re kept out of your notes.</small>
          <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
            <button className="pill" style={{ height: 26, fontSize: 11 }} data-active="true" onClick={() => setTp(true)}>👁 View pages</button>
            {([["scan", "⟳ Check now", "New and changed pages"], ["full", "🔍 Check every section", "Walks every section; still only reads new or changed pages"], ["reread", "♻ Full re-read", "Reads EVERY page again (slower, more tokens): catches edits the change check can't see"]] as const).map(([k, l, t]) =>
              <button key={k} className="pill" style={{ height: 26, fontSize: 11 }} title={t} onClick={async () => { if (k === "reread" && !confirm("Re-read every OneNote page? It runs on your PC and takes a while.")) return; const r = await api({ action: "pull_onenote", full: k === "full", reread: k === "reread" }); alert(r.queued ? "Started on your PC." : r.note ?? "Couldn't start."); }}>{l}</button>)}
          </div>
          <SectionScan />
          {tp && <TeacherPages onClose={() => setTp(false)} />}
        </details>
        <button className="pill" onClick={() => setMap(subject === "all" ? "Maths" : subject)}>🧠 Spec mind map{subject !== "all" ? ` (${subject})` : ""}</button>
        <details><summary className="label" style={{ cursor: "pointer" }}>New from a template</summary><div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 6 }}>{Object.keys(TEMPLATES).map((t) => <button key={t} className="pill" style={{ height: 26, fontSize: 12 }} onClick={() => { const topic = prompt("Topic?") ?? ""; void create(t, { topic }); }}>{t}</button>)}</div></details>
            </div>
          </details>

        </div>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search all notes…" style={field} />
        <div style={{ display: "flex", gap: 6 }}>
          <select value={subject} onChange={(e) => setSubject(e.target.value)} style={{ ...field, flex: 1, height: 32 }} aria-label="Subject">{["all", ...SUBJ].map((s) => <option key={s} value={s}>{s === "all" ? "All subjects" : s}</option>)}</select>
          <select value={kind} onChange={(e) => setKind(e.target.value)} style={{ ...field, flex: 1, height: 32 }} aria-label="Show">{[["all", "All notes"], ["lesson", "Lessons"], ["topic", "Topics"], ["pinned", "📌 Pinned"], ["review", "🔁 In reviews"]].map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        </div>
        <small className="label">{shown.length} note{shown.length === 1 ? "" : "s"}</small>
        <div style={{ display: "grid", gap: 4, maxHeight: "calc(100vh - 250px)", overflowY: "auto" }}>
          {shown.filter((n) => n.pinned).length > 0 && <div><span className="label">Pinned</span>{shown.filter((n) => n.pinned).map((n) => <NoteRow key={n.id} n={n} active={openId === n.id} onClick={() => setOpenId(n.id)} />)}</div>}
          {tree.map(([topic, ns]) => (
            <details key={topic} open={tree.length < 8 || ns.some((n) => n.id === openId)}>
              <summary style={{ cursor: "pointer", fontSize: 13, fontWeight: 600 }}>{topic} <small className="label">({ns.length})</small></summary>
              {ns.map((n) => <NoteRow key={n.id} n={n} active={openId === n.id} onClick={() => setOpenId(n.id)} />)}
            </details>
          ))}
          {!shown.length && <small className="label">No notes here yet. Start one, or ask Apollo to write notes from a lesson or a tutor session.</small>}
        </div>
      </aside>
      <main style={{ minWidth: 0 }}>
        {openId ? <NoteEditor key={openId} id={openId} onChanged={reload} onDeleted={() => { setOpenId(null); reload(); }} submit={submit} />
          : <div style={{ padding: 18, borderRadius: 14, background: "var(--surface)", display: "grid", gap: 8 }}>
            <b style={{ fontSize: 18 }}>Your notes</b>
            <span className="label">Pick a note, or start one. Notes support headings, lists, tables, LaTeX maths ($x^2$), diagrams (```mermaid), graphs (```plot) and pasted images. Apollo can turn any note into flashcards, quiz you on it, explain it, or tidy it up.</span>
          </div>}
      </main>
      {map && <SpecMap subject={map} onClose={() => setMap(null)} />}
    </div>
  );
}
/** The whole spec for a subject as a mind map (headings and topics), from the imported spec statements. */
function SpecMap({ subject, onClose }: { subject: string; onClose: () => void }) {
  const [code, setCode] = useState<string | null>(null);
  useEffect(() => {
    fetch("/api/data", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ binds: [{ table: "spec_points", where: { subject }, limit: 500 }] }) }).then((r) => r.json()).then((j) => {
      const rows: A[] = (j?.[0]?.rows ?? []).filter((p: A) => p.level <= 3).sort((a: A, b: A) => String(a.code).localeCompare(String(b.code), undefined, { numeric: true }));
      const clean = (t: string) => String(t).replace(/[()[\]{}"]/g, " ").replace(/\s+/g, " ").trim().slice(0, 42);
      const lines = [`mindmap`, `  root((${clean(subject)}))`, ...rows.map((p) => `${"  ".repeat(Math.min(3, Number(p.level)) + 1)}${clean(`${p.code} ${p.title ?? ""}`)}`)];
      setCode(rows.length ? lines.join("\n") : "");
    }).catch(() => setCode(""));
  }, [subject]);
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 330, background: "rgba(0,0,0,.55)", display: "grid", placeItems: "center" }}>
      <div onClick={(e) => e.stopPropagation()} className="panel" style={{ background: "var(--bg)", padding: 16, width: "min(1100px, 96vw)", maxHeight: "90vh", overflow: "auto" }}>
        <b>{subject}: the spec as a mind map</b>
        {code == null ? <p className="label">Loading…</p> : code ? <RichText text={"```mermaid\n" + code + "\n```"} /> : <p className="label">No spec imported for {subject} yet (School › Spec).</p>}
      </div>
    </div>
  );
}
const NoteRow = ({ n, active, onClick }: { n: A; active: boolean; onClick: () => void }) => (
  <button onClick={onClick} className="pill" data-active={active} style={{ display: "grid", justifyItems: "start", textAlign: "left", height: "auto", padding: "4px 10px", width: "100%", marginTop: 3, borderLeft: n.color ? `3px solid ${n.color}` : undefined }}>
    <b style={{ fontSize: 13 }}>{n.pinned ? "📌 " : ""}{n.title}</b>
    <small className="label">{n.kind === "lesson" ? "lesson" : "topic"}{n.subject ? ` · ${n.subject}` : ""}{n.spec_code ? ` · ${n.spec_code}` : ""} · {n.words} words</small>
  </button>
);

function NoteEditor({ id, onChanged, onDeleted, submit }: { id: string; onChanged: () => void; onDeleted: () => void; submit: (t: string, o?: A) => void }) {
  const [n, setN] = useState<A>(null);
  const [mode, setMode] = useState<"page" | "split" | "edit" | "read">("page");
  const pageRef = useRef<HTMLDivElement | null>(null);
  const { changes } = useApolloN();
  const lastEdit = useRef(0);
  const [saved, setSaved] = useState("");
  const [vers, setVers] = useState<A[] | null>(null);
  const [chat, setChat] = useState<string | null>(null);
  const [link, setLink] = useState({ title: "", url: "" });
  const [chatOpen, setChatOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { fetch(`/api/notes?id=${id}`).then((r) => r.json()).then((j) => { setN(j); setMode(j.canvas || !j.body ? "page" : "read"); }).catch(() => {}); fetch(`/api/chats?space=notes:${id}`).then((r) => r.json()).then((j) => { if (Array.isArray(j) && j[0]) setChat(j[0].id); }).catch(() => {}); }, [id]);
  const save = useCallback((patch: A) => {
    lastEdit.current = Date.now();
    setN((x: A) => ({ ...x, ...patch })); setSaved("Saving…");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => { timer.current = null; await api({ action: "update", id, ...patch }); setSaved("Saved"); onChanged(); }, 700);
  }, [id, onChanged]);
  // Apollo edited the note (e.g. added a diagram from the side chat): pick it up unless you're mid-edit
  // only take the server's copy when it was changed after our last save (never while a save is pending), so a
  // stale copy can't wipe what's on the page (this was the "page gone after the whiteboard" bug)
  useEffect(() => {
    if (Date.now() - lastEdit.current < 4000 || timer.current) return;
    const since = lastEdit.current;
    fetch(`/api/notes?id=${id}`).then((r) => r.json()).then((j) => {
      if (j.error || lastEdit.current !== since || timer.current) return;
      const newer = !since || Date.parse(j.updated_at ?? 0) > since + 1500;
      setN((x: A) => ({ ...x, allocation: j.allocation, ...(newer ? { body: j.body, ...(j.canvas ? { canvas: j.canvas } : {}) } : {}) }));
    }).catch(() => {});
  }, [changes, id]);
  // filing happens only when you mark the note finished (Apollo reads the whole page, a picture of it too, and proposes where each part belongs)
  const finish = async () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; await api({ action: "update", id, title: n.title, body: n.body, canvas: n.canvas }); }
    let snapshot: string | undefined;
    try { if (pageRef.current) { const { toJpeg } = await import("html-to-image"); snapshot = await toJpeg(pageRef.current, { quality: 0.7, pixelRatio: 0.8, backgroundColor: "#fffef9" }); } } catch {}
    await api({ action: "analyse", id, snapshot, finished: true });
    setN((x: A) => ({ ...x, allocation: { ...(x.allocation ?? {}), finished_at: new Date().toISOString(), status: "analysing" } }));
  };
  if (!n) return <div className="label">Loading…</div>;
  const wrap = (a: string, b = a) => { const t = area.current; if (!t) return; const s = t.selectionStart, e = t.selectionEnd; const body = n.body.slice(0, s) + a + n.body.slice(s, e) + b + n.body.slice(e); save({ body }); setTimeout(() => { t.focus(); t.setSelectionRange(s + a.length, e + a.length); }, 0); };
  const pasteImg = async (f: File) => {
    // images are shrunk and kept in the note itself
    const img = await createImageBitmap(f); const k = Math.min(1, 1100 / img.width); const c = document.createElement("canvas"); c.width = img.width * k; c.height = img.height * k; c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    wrap(`\n![image](${c.toDataURL("image/jpeg", 0.8)})\n`, "");
  };
  const ctx = `The note Reg has open (id ${n.id}, ${n.subject ?? ""} ${n.topic ?? ""}${n.spec_code ? ` spec ${n.spec_code}` : ""}):\n<note title="${String(n.title).replace(/"/g, "'")}">\n${String(n.body).replace(/!\[[^\]]*\]\(data:[^)]+\)/g, "[image]").slice(0, 9000)}\n</note>\nTo ADD something to his page (a diagram, graph, worked example, table...) use add_to_note with this note id: draw diagrams as \`\`\`svg (clean, labelled axes and curves, equilibrium points marked, unless he says otherwise) or \`\`\`plot / \`\`\`chart / \`\`\`mermaid. To change the text use the update tool on notes (keep his wording unless asked).`;
  const ask = (t: string) => { setChatOpen(true); setTimeout(() => document.getElementById(`note-chat-${n.id}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 100); return submit(t, { mode: "tutor", space: `notes:${n.id}`, conversationId: chat, context: ctx }); };
  const words = String(n.body).split(/\s+/).filter(Boolean).length;
  return (
    <div style={{ display: "grid", gap: 8, minWidth: 0 }}>
      <div className={u.row} style={{ gap: 6, flexWrap: "wrap" }}>
        <input value={n.title} onChange={(e) => save({ title: e.target.value })} style={{ ...field, flex: "1 1 260px", height: 38, fontSize: 18, fontWeight: 600 }} />
        <details data-ui="more-menu" style={{ position: "relative" }}>
          <summary className="pill" style={{ listStyle: "none", cursor: "pointer", maxWidth: 280, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title="Subject, topic, spec code, tags, pin, colour">{[n.subject, n.kind === "lesson" ? "Lesson" : "Topic", n.topic, n.spec_code].filter(Boolean).join(" · ") || "Details"} ▾</summary>
          <div style={{ position: "absolute", zIndex: 40, top: "calc(100% + 6px)", right: 0, width: 340, display: "grid", gap: 8, padding: 10, background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, boxShadow: "0 10px 30px rgba(0,0,0,.3)" }}>
            <div className={u.row} style={{ gap: 6, flexWrap: "wrap", alignItems: "center" }}>
        <button className="pill" data-active={n.pinned} onClick={() => save({ pinned: !n.pinned })}>📌</button>
        {COLORS.map((c) => <button key={c || "none"} title="Colour" onClick={() => save({ color: c || null })} style={{ width: 18, height: 18, borderRadius: 99, background: c || "var(--surface-2)", border: n.color === c ? "2px solid var(--text)" : "1px solid var(--border)" }} />)}
        <small className="label">{saved} · {words} words</small>
            </div>
      <div style={{ display: "grid", gap: 6 }}>
        <select value={n.subject ?? ""} onChange={(e) => save({ subject: e.target.value || null })} style={field}><option value="">No subject</option>{SUBJ.map((s) => <option key={s}>{s}</option>)}</select>
        <select value={n.kind} onChange={(e) => save({ kind: e.target.value })} style={field}><option value="topic">Topic note</option><option value="lesson">Lesson note</option></select>
        <input value={n.topic ?? ""} onChange={(e) => save({ topic: e.target.value })} placeholder="Topic" style={{ ...field, width: 170 }} />
        <input value={n.spec_code ?? ""} onChange={(e) => save({ spec_code: e.target.value || null })} placeholder="Spec code" style={{ ...field, width: 100 }} />
        {n.kind === "lesson" && <input type="date" value={n.lesson_date ?? ""} onChange={(e) => save({ lesson_date: e.target.value || null })} style={field} />}
        <input value={(n.tags ?? []).join(", ")} onChange={(e) => save({ tags: e.target.value.split(",").map((x) => x.trim()).filter(Boolean) })} placeholder="tags, comma separated" style={{ ...field, minWidth: 0, width: 180 }} />
      </div>
          </div>
        </details>
      </div>
      <div className={u.row} style={{ gap: 4, flexWrap: "wrap" }}>
        {[["page", "✒ Page"], ["edit", "Text"], ["split", "Split"], ["read", "Read"]].map(([k, l]) => <button key={k} className="pill" data-active={mode === k} onClick={() => setMode(k as "edit")}>{l}</button>)}
        {(() => { const f = n.allocation?.finished_at, edited = f && n.updated_at && Date.parse(n.updated_at) > Date.parse(f) + 5000;
          return <button className="pill" data-active={!f || edited ? "true" : undefined} onClick={() => void finish()} title="When the note is finished, Apollo reads it properly and suggests which spec statements each part belongs to. You confirm before anything is filed.">
            {!f ? "✅ Mark finished & file" : edited ? "✅ Edited since finished: re-file" : n.allocation?.status === "analysing" ? "⏳ Reading your note…" : "✓ Finished (file again)"}</button>; })()}
        {mode !== "read" && mode !== "page" && <>
          <span style={{ width: 8 }} />
          <button className="pill" onClick={() => wrap("**")}><b>B</b></button>
          <button className="pill" onClick={() => wrap("*")}><i>I</i></button>
          <button className="pill" onClick={() => wrap("\n## ", "")}>H</button>
          <button className="pill" onClick={() => wrap("\n- ", "")}>• List</button>
          <button className="pill" onClick={() => wrap("$", "$")}>∑ maths</button>
          <button className="pill" onClick={() => wrap("\n$$\n", "\n$$\n")}>∑ block</button>
          <button className="pill" onClick={() => wrap("\n| A | B |\n|---|---|\n| ", " |  |\n")}>Table</button>
          <button className="pill" onClick={() => wrap("\n```mermaid\nflowchart LR\n  A --> B\n```\n", "")}>Diagram</button>
          <button className="pill" onClick={() => wrap("\n```plot\ny = x^2\nx: -5..5\n```\n", "")}>Graph</button>
          <button className="pill" onClick={() => wrap("\n- [ ] ", "")}>☐</button>
        </>}
      </div>
      <Allocation n={n} onFix={(quote, rep) => {
        // put the corrected words into the note itself: the text body and the page's text boxes
        const swap = (t: string | undefined) => (t && t.includes(quote) ? t.split(quote).join(rep) : t);
        const cv = n.canvas as Canvas | undefined; let hit = String(n.body ?? "").includes(quote);
        const els = cv?.elements.map((e) => { const h = swap(e.html), c = swap(e.content); if (h !== e.html || c !== e.content) hit = true; return { ...e, html: h, content: c }; });
        if (!hit) return false;
        const canvas = cv ? { ...cv, elements: els! } : undefined;
        save({ body: canvas ? canvasText(canvas) : swap(n.body), ...(canvas ? { canvas } : {}) }); return true;
      }} onDone={async () => { const j = await fetch(`/api/notes?id=${id}`).then((r) => r.json()); setN(j); }} />
      {mode === "page" && <NoteCanvas pageRef={pageRef} value={(n.canvas as Canvas) ?? emptyCanvas(n.body)} onChange={(cv) => save({ canvas: cv, body: canvasText(cv) })}
        side={<RoomChat space={`notes:${n.id}`} conversationId={chat} onConversation={setChat} mode="tutor" height="100%" context={ctx} placeholder="Ask Apollo to add to this page, e.g. a labelled Keynesian LRAS and AD diagram…" />} />}
      {mode !== "page" && <div style={{ display: "grid", gridTemplateColumns: mode === "split" ? "1fr 1fr" : "1fr", gap: 10 }}>
        {mode !== "read" && <textarea ref={area} value={n.body} onChange={(e) => save({ body: e.target.value })} onPaste={(e) => { const f = [...e.clipboardData.files].find((x) => x.type.startsWith("image/")); if (f) { e.preventDefault(); void pasteImg(f); } }}
          placeholder="Write here. Markdown and LaTeX work. Paste images straight in." style={{ minHeight: 440, padding: 12, borderRadius: 12, background: "var(--surface)", color: "var(--text)", border: "1px solid var(--border)", font: "14px/1.55 var(--font-mono, ui-monospace)", resize: "vertical" }} />}
        {mode !== "edit" && <div style={{ minHeight: 200, padding: 14, borderRadius: 12, background: "var(--surface)", overflowX: "auto" }} className="note-print"><RichText text={n.body || "_Empty note_"} /></div>}
      </div>}
      <div className={u.row} style={{ gap: 4, flexWrap: "wrap" }}>
        <button className="pill" data-active="true" onClick={() => ask("Turn this note into flashcards following my flashcard instructions (settings.data.flashcard_instructions if set: read it with list_records on settings). Save them with create on flashcards (deck = the note's subject, topic, spec_code), then tell me how many you made.")}>⚡ Flashcards</button>
        <button className="pill" onClick={() => ask("Quiz me on this note: 5 questions, one at a time, mark each answer.")}>Quiz me</button>
        <button className="pill" onClick={() => ask("Explain the hardest part of this note more clearly, with an example.")}>Explain</button>
        <button className="pill" onClick={() => ask("Fill the gaps in this note against the spec (get_spec for its code) and add what's missing, clearly marked as added.")}>Fill gaps</button>
        <button className="pill" data-active={n.review} onClick={() => save({ review: !n.review })} title="Comes back in your spaced-repetition reviews">🔁 {n.review ? "In reviews" : "Add to reviews"}</button>
        <details data-ui="more-menu" style={{ position: "relative" }}>
          <summary className="pill" style={{ listStyle: "none", cursor: "pointer" }}>More ▾</summary>
          <div onClick={(e) => { if ((e.target as HTMLElement).closest("button")) (e.currentTarget.parentElement as HTMLDetailsElement).open = false; }}
            style={{ position: "absolute", zIndex: 40, top: "calc(100% + 6px)", left: 0, display: "grid", gap: 4, padding: 6, minWidth: 180, background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 10, boxShadow: "0 10px 30px rgba(0,0,0,.3)" }}>
            <button className="pill" onClick={() => ask("Tidy this note: fix structure, headings and maths formatting without changing my meaning. Save it.")}>Tidy up</button>
            <button className="pill" onClick={() => ask("Rewrite this note in Cornell format (cues | notes table + summary) and save it.")}>→ Cornell</button>
            <button className="pill" onClick={() => ask("Make a one-screen summary of this note with the key formulas and common mistakes, and save it as a new topic note.")}>Summarise</button>
            <button className="pill" onClick={() => ask("Draw a diagram (```mermaid mind map or flowchart) of how the ideas in this note connect, and add it to the end of the note.")}>Mind map</button>
            <button className="pill" onClick={() => { const t = String(n.body).replace(/!\[[^\]]*\]\([^)]+\)/g, "").replace(/[#*`$|]/g, " "); const s = new SpeechSynthesisUtterance(`${n.title}. ${t}`); s.lang = "en-GB"; speechSynthesis.cancel(); speechSynthesis.speak(s); }}>🔊 Read aloud</button>
            <button className="pill" onClick={() => { const blob = new Blob([`# ${n.title}\n\n${n.body}`], { type: "text/markdown" }); const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `${n.title}.md`; a.click(); }}>⬇ .md</button>
            <button className="pill" onClick={() => window.print()}>🖨 Print / PDF</button>
            <button className="pill" onClick={async () => setVers((await api({ action: "versions", id })).versions)}>⟲ History</button>
          </div>
        </details>
        <button className="pill" onClick={async () => { if (confirm("Move this note to the bin?")) { await api({ action: "delete", id }); onDeleted(); } }}>🗑</button>
      </div>
      {vers && <div style={{ display: "grid", gap: 4, padding: 10, borderRadius: 10, background: "var(--surface)" }}>{!vers.length && <span className="label">No earlier versions yet.</span>}{vers.map((v) => <div key={v.i} className={u.row}><small className="label" style={{ flex: 1 }}>{new Date(v.at).toLocaleString("en-GB")} · {v.words} words · {v.preview}</small><button className="pill" onClick={async () => { await api({ action: "restore_version", id, i: v.i }); setVers(null); const j = await fetch(`/api/notes?id=${id}`).then((r) => r.json()); setN(j); }}>Restore</button></div>)}<button className="pill" onClick={() => setVers(null)} style={{ justifySelf: "start" }}>Close</button></div>}
      <details open={(n.resources ?? []).length > 0 || undefined} style={{ padding: 10, borderRadius: 12, background: "var(--surface)", display: "grid", gap: 6 }}>
        <summary className="label" style={{ cursor: "pointer" }}>Links and videos for {n.topic || "this topic"}{(n.resources ?? []).length ? ` (${(n.resources ?? []).length})` : ""}</summary>
        {(n.resources ?? []).map((r: A) => <a key={r.id} href={r.url} target="_blank" rel="noreferrer" style={{ fontSize: 13 }}>{/youtu/.test(r.url) ? "▶ " : "🔗 "}{r.title}</a>)}
        <div className={u.row} style={{ gap: 4, flexWrap: "wrap" }}>
          <input value={link.title} onChange={(e) => setLink({ ...link, title: e.target.value })} placeholder="Title" style={{ ...field, width: 180 }} />
          <input value={link.url} onChange={(e) => setLink({ ...link, url: e.target.value })} placeholder="https://… (YouTube, website)" style={{ ...field, flex: 1, minWidth: 180 }} />
          <button className="pill" disabled={!/^https?:\/\//.test(link.url)} onClick={async () => { const r = await api({ action: "link", id, ...link }); setN({ ...n, resources: [...(n.resources ?? []), r] }); setLink({ title: "", url: "" }); }}>Add</button>
          <button className="pill" onClick={() => ask("Find 3 good free resources (videos and pages) for this note's topic at A-level and save them to resource_links with subject, topic and spec_code.")}>Find some for me</button>
        </div>
      </details>
      <details open={chatOpen} onToggle={(e) => setChatOpen((e.target as HTMLDetailsElement).open)} id={`note-chat-${n.id}`}>
        <summary className="label" style={{ cursor: "pointer" }}>Chat about this note (Apollo&apos;s answers to the buttons above appear here)</summary>
        <div style={{ marginTop: 8 }}><RoomChat space={`notes:${n.id}`} conversationId={chat} onConversation={setChat} mode="tutor" context={ctx} height={380} /></div>
      </details>
    </div>
  );
}

/** Apollo's suggestion for filing parts of the note under spec statements: confirm (all or some), or dismiss. */
function Allocation({ n, onDone, onFix }: { n: A; onDone: () => void; onFix: (quote: string, rep: string) => boolean }) {
  const [checks, setChecks] = useState<A[]>(n.allocation?.checks ?? []);
  const [own, setOwn] = useState<Record<string, string | undefined>>({});
  useEffect(() => { queueMicrotask(() => setChecks(n.allocation?.checks ?? [])); }, [n.allocation?.checks]);
  const answer = async (c: A, state: "accepted" | "rejected" | "own", used?: string) => {
    if (state !== "rejected" && !onFix(c.quote, used ?? c.fix)) { alert("Couldn't find those exact words on the page any more (maybe they're split by formatting or handwritten). Change it on the page yourself, then press Rejected/done."); return; }
    setChecks((cs) => cs.map((x) => (x.id === c.id ? { ...x, state, used } : x)));
    await api({ action: "check_state", id: n.id, check: c.id, state, used });
  };
  const openChecks = (n.allocation?.status === "proposed" ? checks : []).filter((c) => c.state === "open");
  const al = n.allocation;
  const [pick, setPick] = useState<Record<string, boolean>>({});
  const [links, setLinks] = useState<A[]>([]);
  useEffect(() => { void api({ action: "links", id: n.id }).then((j) => setLinks(Array.isArray(j) ? j : [])); }, [n.id, al?.status]);
  const items: A[] = al?.status === "proposed" ? al.items ?? [] : [];
  const key = (i: number, c: A) => `${i}|${c.subject}|${c.code}`;
  const on = (i: number, c: A) => pick[key(i, c)] !== false;
  return (
    <>
      {(n.allocation?.status === "proposed" ? checks : []).length > 0 && (
        <div style={{ padding: 12, borderRadius: 12, background: "color-mix(in srgb, var(--warn, #e0a100) 14%, var(--surface))", display: "grid", gap: 8 }}>
          <b>🔎 Apollo checked your note: {openChecks.length ? `${openChecks.length} thing${openChecks.length === 1 ? "" : "s"} may be wrong` : "all checks answered"}</b>
          <small className="label">Checked against the spec, your teachers&apos; pages and the facts. Accept the fix, reject it if you&apos;re right, or write your own. Filing waits until you&apos;ve answered these.</small>
          {checks.map((c) => (
            <div key={c.id} style={{ padding: 8, borderRadius: 8, background: "var(--surface)", display: "grid", gap: 4, opacity: c.state === "open" ? 1 : 0.6 }}>
              <div style={{ fontSize: 13 }}><span style={{ textDecoration: "line-through", color: "var(--danger, #d83a3a)" }}>{c.quote}</span></div>
              <div style={{ fontSize: 13 }}>→ <b>{c.state === "own" ? c.used : c.fix}</b></div>
              <small className="label">{c.issue}{c.source ? ` (checked against ${c.source})` : ""}</small>
              {c.state === "open" ? (own[c.id] !== undefined
                ? <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}><input autoFocus value={own[c.id]} onChange={(e) => setOwn({ ...own, [c.id]: e.target.value })} style={{ ...field, flex: "1 1 220px", minWidth: 0 }} /><button className="pill" data-active="true" disabled={!own[c.id]?.trim()} onClick={() => void answer(c, "own", own[c.id]!.trim())}>Use mine</button><button className="pill" onClick={() => setOwn({ ...own, [c.id]: undefined })}>Cancel</button></div>
                : <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                    <button className="pill" data-active="true" onClick={() => void answer(c, "accepted")}>✓ Accept fix</button>
                    <button className="pill" onClick={() => void answer(c, "rejected")}>✗ Reject (mine is right)</button>
                    <button className="pill" onClick={() => setOwn({ ...own, [c.id]: c.fix })}>✎ My own fix</button>
                  </div>)
                : <small className="label">{c.state === "accepted" ? "✓ Fixed on your page" : c.state === "own" ? "✓ Your fix is on your page" : "✗ Kept as you wrote it"}</small>}
            </div>
          ))}
        </div>
      )}
      {items.length > 0 && (
        <div style={{ padding: 12, borderRadius: 12, background: "color-mix(in srgb, var(--accent) 12%, var(--surface))", display: "grid", gap: 8 }}>
          <b>Apollo suggests filing parts of this note under these spec statements</b>
          <small className="label">Untick anything you don&apos;t want. Nothing is filed until you confirm. A part can go under several statements.</small>
          {items.map((it, i) => (
            <div key={i} style={{ padding: 8, borderRadius: 8, background: "var(--surface)", display: "grid", gap: 4 }}>
              <div style={{ fontSize: 13, maxHeight: 110, overflow: "auto" }}><RichText text={it.excerpt} /></div>
              <div style={{ display: "grid", gap: 4 }}>{(it.codes ?? []).map((c: A) => <div key={key(i, c)} style={{ display: "flex", gap: 6, alignItems: "flex-start" }}><input type="checkbox" checked={on(i, c)} onChange={(e) => setPick({ ...pick, [key(i, c)]: e.target.checked })} style={{ marginTop: 4 }} /><Statement subject={c.subject} code={c.code} /></div>)}</div>
              {it.reason && <small className="label">{it.reason}</small>}
            </div>
          ))}
          <div className={u.row} style={{ gap: 6 }}>
            {openChecks.length > 0 && <small className="label">Answer the {openChecks.length} check{openChecks.length === 1 ? "" : "s"} above first.</small>}
            <button className="pill" data-active="true" disabled={openChecks.length > 0} onClick={async () => { await api({ action: "allocate", id: n.id, items: items.map((it, i) => ({ excerpt: it.excerpt, codes: (it.codes ?? []).filter((c: A) => on(i, c)) })).filter((x) => x.codes.length) }); onDone(); }}>Confirm and file</button>
            <button className="pill" onClick={async () => { await api({ action: "allocation_dismiss", id: n.id }); onDone(); }}>Dismiss</button>
          </div>
        </div>
      )}
      {links.length > 0 && <small className="label">Filed under: {[...new Set(links.map((l) => `${l.subject} ${l.spec_code}`))].join(" · ")}</small>}
    </>
  );
}

/** A spec statement in a filing suggestion: click to read what it actually says, to compare with the excerpt. */
const stmtCache = new Map<string, Promise<A>>();
function Statement({ subject, code }: { subject: string; code: string }) {
  const [d, setD] = useState<A | null>(null);
  const load = () => { const k = `${subject}|${code}`; if (!stmtCache.has(k)) stmtCache.set(k, fetch(`/api/spec?view=scope&subject=${encodeURIComponent(subject)}&code=${encodeURIComponent(code)}`).then((r) => r.json()).catch(() => ({}))); void stmtCache.get(k)!.then(setD); };
  return (
    <details onToggle={(e) => { if ((e.target as HTMLDetailsElement).open && !d) load(); }} style={{ flex: 1, minWidth: 0 }}>
      <summary style={{ cursor: "pointer", fontSize: 13 }}>→ <b>{subject} {code}</b> <span style={{ color: "var(--text-dim)" }}>(show statement)</span></summary>
      <div style={{ marginTop: 4, padding: "6px 8px", borderRadius: 8, background: "var(--surface-2)", fontSize: 13, display: "grid", gap: 4 }}>
        {!d ? <span className="label">Loading…</span> : !(d.title || d.text) ? <span>Couldn&apos;t find this statement in the spec.</span> : <>
          {d.parent && <small style={{ color: "var(--text-dim)" }}>{d.parent}</small>}
          {d.title && <b>{d.title}</b>}
          {d.text && d.text !== d.title && <RichText text={d.text} />}
          {d.notes && <small style={{ color: "var(--text-dim)" }}>{d.notes}</small>}
          {Array.isArray(d.scope) && d.scope.length > 0 && <small style={{ color: "var(--text-dim)" }}>Exam scope: {d.scope.map((x: A) => (typeof x === "string" ? x : x.skill ?? x.text ?? "")).filter(Boolean).join(" · ").slice(0, 400)}</small>}
        </>}
      </div>
    </details>
  );
}

/** Pick one OneNote section to scan again (e.g. Physics › Electricity). */
function SectionScan() {
  const [secs, setSecs] = useState<A[] | null>(null);
  const [pick, setPick] = useState("");
  const [all, setAll] = useState(true);
  const [custom, setCustom] = useState({ notebook: "", section: "" });
  useEffect(() => { void api({ action: "onenote_sections" }).then((j) => setSecs(Array.isArray(j) ? j : [])).catch(() => setSecs([])); }, []);
  const go = async (notebook: string, section: string) => { const r = await api({ action: "pull_onenote_section", notebook, section, reread: all }); alert(r.queued ? `Scanning ${notebook} › ${section} on your PC now.` : r.note ?? "Couldn't start."); };
  const sel = secs?.find((x) => `${x.notebook}/${x.section}` === pick);
  return (
    <div style={{ display: "grid", gap: 4, marginTop: 6 }}>
      <small className="label">Scan one section</small>
      <div style={{ display: "flex", gap: 4 }}>
        <select value={pick} onChange={(e) => setPick(e.target.value)} style={{ ...field, flex: 1, height: 28, fontSize: 12, minWidth: 0 }}>
          <option value="">{secs === null ? "Loading…" : "Choose a section…"}</option>
          {(secs ?? []).map((x) => <option key={`${x.notebook}/${x.section}`} value={`${x.notebook}/${x.section}`}>{x.notebook} › {x.section} ({x.pages})</option>)}
          <option value="__other">Another section (type it)…</option>
        </select>
        <button className="pill" style={{ height: 28, fontSize: 11 }} disabled={!pick || (pick === "__other" && !(custom.notebook && custom.section))} onClick={() => void (sel ? go(sel.notebook, sel.section) : go(custom.notebook, custom.section))}>Scan</button>
      </div>
      {pick === "__other" && <div style={{ display: "flex", gap: 4 }}><input placeholder="Notebook" value={custom.notebook} onChange={(e) => setCustom({ ...custom, notebook: e.target.value })} style={{ ...field, flex: 1, height: 28, minWidth: 0 }} /><input placeholder="Section" value={custom.section} onChange={(e) => setCustom({ ...custom, section: e.target.value })} style={{ ...field, flex: 1, height: 28, minWidth: 0 }} /></div>}
      <label style={{ display: "flex", gap: 4, alignItems: "center", fontSize: 12 }}><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />Re-read every page (untick: only new, changed or badly captured)</label>
    </div>
  );
}
