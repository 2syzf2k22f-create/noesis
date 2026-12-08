"use client";
// School > Revision pages: a full revision page per topic, in spec order. Each section says which spec statements
// it covers, then explanation, diagrams and graphs, worked examples, exam technique, and practice questions with
// the mark scheme and a model answer hidden until he's tried them. Contents bar to jump around; print-friendly.
import { useEffect, useState } from "react";
import { RichText } from "./RichText";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type A = any;
const SUBJ = ["Maths", "Further Maths", "Physics", "Economics"];

export function RevisionPages() {
  const [list, setList] = useState<A[] | null>(null);
  const [subject, setSubject] = useState("");
  const [page, setPage] = useState<A | null>(null);
  useEffect(() => { void fetch("/api/revision-pages").then((r) => r.json()).then((j) => setList(Array.isArray(j) ? j : [])).catch(() => setList([])); }, []);
  const open = async (id: string) => { const p = await fetch(`/api/revision-pages?id=${id}`).then((r) => r.json()); if (!p.error) { setPage(p); window.scrollTo({ top: 0 }); } };
  useEffect(() => { const id = new URLSearchParams(location.search).get("page"); if (id) void fetch(`/api/revision-pages?id=${id}`).then((r) => r.json()).then((p) => { if (!p.error) setPage(p); }); }, []);
  // Deep link from elsewhere (timetable, spec, videos): ?subject=&topic= or ?code= opens the best-matching page.
  useEffect(() => {
    const q = new URLSearchParams(location.search), code = q.get("code"), topic = (q.get("topic") ?? "").toLowerCase(), sj = q.get("subject");
    if (!list || (!code && !topic)) return;
    const pool = list.filter((p) => !sj || p.subject === sj);
    const words = topic.split(/\W+/).filter((w) => w.length > 3);
    const score = (p: A) => (code && (p.spec_code === code || (p.spec_codes ?? []).some((c: string) => c === code || code.startsWith(c) || c.startsWith(code)) || (p.sections ?? []).some((x: A) => (x.codes ?? []).includes(code))) ? 10 : 0)
      + words.filter((w) => `${p.topic} ${(p.sections ?? []).map((x: A) => x.heading).join(" ")}`.toLowerCase().includes(w)).length;
    const best = pool.map((p) => [score(p), p] as const).sort((a, b) => b[0] - a[0])[0];
    queueMicrotask(() => { if (best && best[0] > 0) void open(best[1].id); else if (sj) setSubject(sj); });
  }, [list]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = (list ?? []).filter((p) => !subject || p.subject === subject);
  if (page) return <Reader p={page} onBack={() => setPage(null)} />;
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        <button className="pill" data-active={!subject} onClick={() => setSubject("")}>All</button>
        {SUBJ.map((s) => <button key={s} className="pill" data-active={subject === s} onClick={() => setSubject(s)}>{s}</button>)}
      </div>
      {list === null ? <span className="label">Loading…</span> : !shown.length ? <span className="label">No revision pages yet. Ask Apollo (or Claude) to write one for a topic.</span> : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: 10 }}>
          {shown.map((p) => (
            <button key={p.id} onClick={() => void open(p.id)} style={{ textAlign: "left", padding: 14, borderRadius: 14, border: "1px solid var(--border)", background: "var(--surface)", color: "var(--text)", cursor: "pointer", display: "grid", gap: 6 }}>
              <small className="label">{p.subject}{p.spec_code ? ` · ${p.spec_code}` : ""}</small>
              <b style={{ fontSize: 17 }}>{p.topic}</b>
              {p.summary && <span style={{ fontSize: 13, color: "var(--text-dim)" }}>{p.summary}</span>}
              <small className="label">{p.sections.length} sections · {p.spec_codes?.length ?? 0} statements {p.updated_at && !isNaN(Date.parse(p.updated_at)) ? ` · updated ${new Date(p.updated_at).toLocaleDateString("en-GB")}` : ""}</small>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Reader({ p, onBack }: { p: A; onBack: () => void }) {
  const secs: A[] = p.sections ?? [];
  const [cur, setCur] = useState(0);
  const [menu, setMenu] = useState(false);
  useEffect(() => {
    const els = secs.map((_, i) => document.getElementById(`rv-${i}`)).filter(Boolean) as HTMLElement[];
    const io = new IntersectionObserver((es) => { const v = es.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0]; if (v) setCur(Number(v.target.id.slice(3))); }, { rootMargin: "-20% 0px -70% 0px" });
    els.forEach((e) => io.observe(e)); return () => io.disconnect();
  }, [secs]);
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }} className="no-print">
        <button className="pill" onClick={onBack}>◀ All revision pages</button>
        <span style={{ flex: 1 }} />
        <button className="pill" onClick={() => window.print()}>🖨 Print / PDF</button>
      </div>
      <header style={{ display: "grid", gap: 4 }}>
        <small className="label">{p.subject}{p.spec_code ? ` · spec ${p.spec_code}` : ""}</small>
        <h2 style={{ margin: 0, fontSize: 28 }}>{p.topic}</h2>
        {p.summary && <p style={{ margin: 0, color: "var(--text-dim)" }}>{p.summary}</p>}
      </header>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 220px) minmax(0, 1fr)", gap: 16, alignItems: "start" }} className="rvGrid">
        <nav style={{ position: "sticky", top: 12, display: "grid", gap: 2, maxHeight: "calc(100vh - 40px)", overflowY: "auto", padding: 8, borderRadius: 12, background: "var(--surface)", border: "1px solid var(--border)" }} className="no-print">
          <small className="label" style={{ padding: "2px 6px" }}>Contents</small>
          {secs.map((s, i) => <a key={i} href={`#rv-${i}`} style={{ padding: "5px 8px", borderRadius: 8, fontSize: 13, textDecoration: "none", color: "var(--text)", background: cur === i ? "color-mix(in srgb, var(--accent) 22%, transparent)" : undefined, fontWeight: cur === i ? 600 : 400 }}>{i + 1}. {s.heading}</a>)}
        </nav>
        <div style={{ display: "grid", gap: 16, minWidth: 0 }}>
          {secs.map((s, i) => (
            <section key={i} id={`rv-${i}`} style={{ scrollMarginTop: 12, padding: "16px 20px", borderRadius: 16, background: "var(--surface)", border: "1px solid var(--border)", minWidth: 0 }}>
              <div style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap", marginBottom: 6 }}>
                <h3 style={{ margin: 0, fontSize: 21 }}>{i + 1}. {s.heading}</h3>
                {(s.codes ?? []).map((c: string) => <span key={c} className="pill" style={{ height: 22, fontSize: 11, cursor: "default" }}>spec {c}</span>)}
              </div>
              <RichText text={s.body ?? ""} />
            </section>
          ))}
        </div>
      </div>
      {/* floating contents: always reachable however far down you are */}
      <div className="no-print" style={{ position: "fixed", left: "50%", transform: "translateX(-50%)", bottom: 16, zIndex: 40, display: "grid", justifyItems: "center", gap: 6 }}>
        {menu && <div style={{ display: "grid", gap: 2, padding: 8, borderRadius: 12, background: "var(--bg)", border: "1px solid var(--border)", boxShadow: "0 10px 40px rgba(0,0,0,.45)", maxHeight: "60vh", overflowY: "auto", width: "min(340px, calc(100vw - 32px))" }}>
          {secs.map((x, i) => <a key={i} href={`#rv-${i}`} onClick={() => setMenu(false)} style={{ padding: "6px 10px", borderRadius: 8, fontSize: 13, textDecoration: "none", color: "var(--text)", background: cur === i ? "color-mix(in srgb, var(--accent) 22%, transparent)" : undefined }}>{i + 1}. {x.heading}</a>)}
          <a href="#" onClick={(e) => { e.preventDefault(); window.scrollTo({ top: 0, behavior: "smooth" }); setMenu(false); }} style={{ padding: "6px 10px", fontSize: 12, color: "var(--text-dim)", textDecoration: "none" }}>↑ Back to top</a>
        </div>}
        <button className="pill" data-active="true" onClick={() => setMenu(!menu)} style={{ height: 34, boxShadow: "0 6px 20px rgba(0,0,0,.35)", maxWidth: "calc(100vw - 32px)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>☰ {cur + 1}/{secs.length} · {secs[cur]?.heading}</button>
      </div>
      <style>{`@media (max-width: 820px) { .rvGrid { grid-template-columns: 1fr !important; } .rvGrid nav { position: static !important; } } @media print { .no-print, nav, aside, header ~ .rvGrid > nav { display: none !important; } .rvGrid { grid-template-columns: 1fr !important; } section { break-inside: avoid-page; } }`}</style>
    </div>
  );
}
