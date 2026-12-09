"use client";
// School > Videos: animated, narrated revision videos. Each video is a list of scenes; each scene is one SVG
// whose parts appear, draw themselves on or animate in step with the narration (one "beat" per sentence or two).
// Narration uses the neural voice service (/api/tts) when it is set up, otherwise the most natural voice the
// browser has. Chapters, speed, captions, quick-check pauses, and links onward to the page, questions and
// timetable when it ends.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { VIDEOS, type VideoMeta } from "@/data/videos";

export type Beat = { say: string; key?: string; tag?: "learn" | "sheet" | "both"; ask?: { q: string; a: string } };
export type Scene = { title: string; codes?: string[]; svg: string; beats: Beat[] };
export type Video = { id: string; title: string; subject: string; topic: string; codes: string[]; scenes: Scene[] };

const SUBJ = ["Physics", "Maths", "Further Maths", "Economics"];
const enc = encodeURIComponent;

export function RevisionVideos() {
  const [subject, setSubject] = useState("");
  const [open, setOpen] = useState<VideoMeta | null>(null);
  const [watched, setWatched] = useState<Record<string, number>>({});
  useEffect(() => {
    queueMicrotask(() => { try { setWatched(JSON.parse(localStorage.getItem("noesis:videos-watched") ?? "{}")); } catch {} });
    const q = new URLSearchParams(location.search), id = q.get("video"), code = q.get("code"), topic = (q.get("topic") ?? "").toLowerCase(), sj = q.get("subject");
    let hit = id ? VIDEOS.find((v) => v.id === id) : undefined;
    if (!hit && code) hit = VIDEOS.find((v) => v.codes.some((c) => c === code || code.startsWith(c) || c.startsWith(code)));
    if (!hit && topic) { const w = topic.split(/\W+/).filter((x) => x.length > 3); hit = VIDEOS.filter((v) => !sj || v.subject === sj).find((v) => w.some((x) => `${v.title} ${v.topic}`.toLowerCase().includes(x))); }
    queueMicrotask(() => { if (hit) setOpen(hit); else if (sj) setSubject(sj); });
  }, []);
  if (open) return <Player meta={open} onBack={() => { setOpen(null); try { setWatched(JSON.parse(localStorage.getItem("noesis:videos-watched") ?? "{}")); } catch {} }} />;
  const shown = VIDEOS.filter((v) => !subject || v.subject === subject);
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        <button className="pill" data-active={!subject} onClick={() => setSubject("")}>All</button>
        {SUBJ.map((s) => <button key={s} className="pill" data-active={subject === s} onClick={() => setSubject(s)}>{s}</button>)}
      </div>
      {!shown.length && <span className="label">No videos for this subject yet.</span>}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: 10 }}>
        {shown.map((v) => (
          <button key={v.id} onClick={() => setOpen(v)} style={{ textAlign: "left", padding: 0, borderRadius: 14, border: "1px solid var(--border)", background: "var(--surface)", color: "var(--text)", cursor: "pointer", overflow: "hidden" }}>
            <div style={{ aspectRatio: "16/9", background: v.color ?? "#1d3557", display: "grid", placeItems: "center", color: "#fff", fontSize: 20, fontWeight: 700, padding: 14, textAlign: "center" }}>{v.title}</div>
            <div style={{ padding: 10, display: "grid", gap: 4 }}>
              <span className="label">{v.subject} · {v.codes.join(", ")} · ~{v.minutes} min</span>
              <b>{v.topic}</b>
              {watched[v.id] ? <small className="label">✓ watched {new Date(watched[v.id]).toLocaleDateString("en-GB")}</small> : null}
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------- narration ----------
type Voice = { kind: "azure"; id: string } | { kind: "browser"; v: SpeechSynthesisVoice | null };
const audioCache = new Map<string, Promise<string | null>>();
function azureUrl(text: string, voice: string): Promise<string | null> {
  const k = `${voice}|${text}`;
  if (!audioCache.has(k)) audioCache.set(k, fetch("/api/tts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text, voice }) })
    .then((r) => (r.ok ? r.blob() : null)).then((b) => (b ? URL.createObjectURL(b) : null)).catch(() => null));
  return audioCache.get(k)!;
}
function bestBrowserVoice(): SpeechSynthesisVoice | null {
  if (typeof speechSynthesis === "undefined") return null;
  const vs = speechSynthesis.getVoices().filter((v) => v.lang.startsWith("en"));
  const rank = (v: SpeechSynthesisVoice) => (/natural|neural|online/i.test(v.name) ? 40 : 0) + (v.lang === "en-GB" ? 20 : 0) + (/google uk english male|ryan|thomas|daniel/i.test(v.name) ? 10 : 0) + (/google/i.test(v.name) ? 5 : 0);
  return vs.sort((a, b) => rank(b) - rank(a))[0] ?? null;
}
/** Speaks one beat and resolves when it has finished (or was stopped). */
function speak(text: string, voice: Voice, rate: number, audio: HTMLAudioElement, cancel: { stop: boolean }): Promise<void> {
  return new Promise((res) => {
    if (cancel.stop) return res();
    if (voice.kind === "azure") {
      void azureUrl(text, voice.id).then((url) => {
        if (cancel.stop) return res();
        if (!url) return speak(text, { kind: "browser", v: bestBrowserVoice() }, rate, audio, cancel).then(res);
        audio.src = url; audio.playbackRate = rate; audio.onended = () => res(); audio.onerror = () => res();
        void audio.play().catch(() => res());
      });
    } else {
      try {
        speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(text); if (voice.v) u.voice = voice.v; u.lang = voice.v?.lang ?? "en-GB"; u.rate = rate;
        u.onend = () => res(); u.onerror = () => res(); speechSynthesis.speak(u);
      } catch { setTimeout(res, text.length * 60); }
    }
  });
}

// ---------- player ----------
function Player({ meta, onBack }: { meta: VideoMeta; onBack: () => void }) {
  const router = useRouter();
  const [v, setV] = useState<Video | null>(null);
  const [pos, setPos] = useState({ s: 0, b: 0 });
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(1);
  const [cc, setCc] = useState(true);
  const [voices, setVoices] = useState<{ configured: boolean; voices: { id: string; name: string; note: string }[] }>({ configured: false, voices: [] });
  const [voiceId, setVoiceId] = useState("browser");
  const [asking, setAsking] = useState<null | "q" | "a">(null);
  const [done, setDone] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const player = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(false);
  // Fullscreen: real fullscreen where the browser allows it, otherwise the player fills the window (iPhone).
  const toggleFull = useCallback(() => {
    const el = player.current; if (!el) return;
    if (full) { if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}); setFull(false); return; }
    setFull(true);
    try { void el.requestFullscreen?.().catch(() => {}); } catch {}
    try { (screen.orientation as unknown as { lock?: (o: string) => Promise<void> }).lock?.("landscape").catch(() => {}); } catch {}
  }, [full]);
  useEffect(() => { const h = () => { if (!document.fullscreenElement) setFull(false); }; document.addEventListener("fullscreenchange", h); return () => document.removeEventListener("fullscreenchange", h); }, []);
  // Size the frame to the space left after captions, badges and controls.
  useEffect(() => {
    const fit = () => { const el = player.current, f = frame.current; if (!el || !f) return; if (!full) { f.style.width = ""; return; }
      f.style.width = "10px"; const other = [...el.children].filter((c) => c !== f && getComputedStyle(c).display !== "none").reduce((a, c) => a + (c as HTMLElement).offsetHeight + 6, 0);
      f.style.width = `${Math.min(innerWidth - 16, Math.max(120, innerHeight - 16 - other) * 16 / 9)}px`; };
    fit(); const t = setTimeout(fit, 120); window.addEventListener("resize", fit); return () => { clearTimeout(t); window.removeEventListener("resize", fit); };
  });
  const audio = useRef<HTMLAudioElement | null>(null);
  const run = useRef({ stop: true });
  useEffect(() => { void meta.load().then((m) => setV(m.default as Video)); }, [meta]);
  useEffect(() => {
    audio.current = new Audio();
    void fetch("/api/tts").then((r) => r.json()).then((j) => { setVoices(j); let saved = ""; try { saved = localStorage.getItem("noesis:video-voice") ?? ""; } catch {} if (j.configured) setVoiceId(saved && saved !== "browser" ? saved : j.voices[0]?.id ?? "browser"); }).catch(() => {});
    const r = () => {}; if (typeof speechSynthesis !== "undefined") speechSynthesis.addEventListener("voiceschanged", r);
    return () => { run.current.stop = true; audio.current?.pause(); try { speechSynthesis.cancel(); } catch {} };
  }, []);
  const flat = useMemo(() => (v ? v.scenes.flatMap((sc, s) => sc.beats.map((_, b) => ({ s, b }))) : []), [v]);
  const idx = flat.findIndex((x) => x.s === pos.s && x.b === pos.b);
  const scene = v?.scenes[pos.s];
  const beat = scene?.beats[pos.b];

  // Render the scene's SVG once per scene, then reveal parts as beats advance.
  useEffect(() => {
    const el = stage.current; if (!el || !scene) return;
    el.innerHTML = scene.svg;
    el.querySelectorAll<SVGGeometryElement>("[data-a=draw]").forEach((p) => { try { const L = Math.ceil(p.getTotalLength?.() ?? 1000); p.style.setProperty("--len", String(L)); } catch {} });
  }, [scene]);
  useEffect(() => {
    const el = stage.current; if (!el) return;
    el.querySelectorAll<HTMLElement>("[data-b]").forEach((n) => {
      const on = Number(n.dataset.b) <= pos.b, out = n.dataset.out != null && Number(n.dataset.out) <= pos.b;
      n.classList.toggle("on", on && !out); n.classList.toggle("gone", out);
    });
  }, [pos, scene]);

  const go = useCallback((i: number) => { run.current.stop = true; audio.current?.pause(); try { speechSynthesis.cancel(); } catch {} setAsking(null); const x = flat[Math.max(0, Math.min(flat.length - 1, i))]; if (x) setPos(x); }, [flat]);
  const voice = useMemo<Voice>(() => (voiceId !== "browser" && voices.configured ? { kind: "azure", id: voiceId } : { kind: "browser", v: bestBrowserVoice() }), [voiceId, voices.configured]);

  // The play loop: speak the current beat, then move on (pausing at quick-check questions).
  useEffect(() => {
    if (!playing || !v || !beat || asking) return;
    const tok = { stop: false }; run.current = tok;
    const nx = flat[idx + 1];
    if (nx && voice.kind === "azure") void azureUrl(v.scenes[nx.s].beats[nx.b].say, voice.id); // prefetch
    void speak(beat.say, voice, rate, audio.current!, tok).then(() => {
      if (tok.stop) return;
      if (beat.ask) { setAsking("q"); return; }
      setTimeout(() => {
        if (tok.stop) return;
        if (nx) setPos(nx);
        else { setPlaying(false); setDone(true); try { const w = JSON.parse(localStorage.getItem("noesis:videos-watched") ?? "{}"); w[v.id] = Date.now(); localStorage.setItem("noesis:videos-watched", JSON.stringify(w)); } catch {}
          const plan = new URLSearchParams(location.search).get("plan"); if (plan) void fetch("/api/revision", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "update", id: plan, status: "done" }) }); }
      }, nx && nx.s !== pos.s ? 900 : 350);
    });
    return () => { tok.stop = true; };
  }, [playing, pos, v, asking]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.target as HTMLElement).closest("input, textarea, select")) return;
      if (e.key === " ") { e.preventDefault(); setPlaying((p) => { if (p) { run.current.stop = true; audio.current?.pause(); try { speechSynthesis.cancel(); } catch {} } return !p; }); }
      else if (e.key === "ArrowRight") go(idx + 1); else if (e.key === "ArrowLeft") go(idx - 1); else if (e.key === "f" || e.key === "F") toggleFull(); else if (e.key === "Escape") setFull(false); };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, [idx, go, toggleFull]);

  if (!v || !scene || !beat) return <div className="label">Loading video…</div>;
  const pause = () => { run.current.stop = true; audio.current?.pause(); try { speechSynthesis.cancel(); } catch {} setPlaying(false); };
  const p0 = { subject: v.subject, topic: v.topic, spec_code: v.codes[0] };
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <style>{CSS}</style>
      <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
        <button className="pill" onClick={() => { pause(); onBack(); }}>← All videos</button>
        <b style={{ flex: 1 }}>{v.title}</b>
        <span className="label">{v.subject} · spec {v.codes.join(", ")}</span>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 8 }}>
        <div ref={player} className={full ? "vid-player vid-full" : "vid-player"}>
        <div ref={frame} className="vid-frame" onClick={() => (playing ? pause() : setPlaying(true))}>
          <div ref={stage} className="vid-stage" />
          <div className="vid-chapter">{scene.title}</div>
          {!playing && !asking && !done && <div className="vid-big">▶</div>}
          {asking && beat.ask && (
            <div className="vid-ask" onClick={(e) => e.stopPropagation()}>
              <b>Quick check</b>
              <div style={{ fontSize: 18 }}>{beat.ask.q}</div>
              {asking === "a" ? <div className="vid-ans">{beat.ask.a}</div> : <small>Pause and try it, then reveal.</small>}
              <div style={{ display: "flex", gap: 8 }}>
                {asking === "q" ? <button className="pill" data-active="true" onClick={() => setAsking("a")}>Reveal answer</button>
                  : <button className="pill" data-active="true" onClick={() => { setAsking(null); const nx = flat[idx + 1]; if (nx) setPos(nx); }}>Continue ▶</button>}
              </div>
            </div>
          )}
          {done && (
            <div className="vid-ask" onClick={(e) => e.stopPropagation()}>
              <b style={{ fontSize: 20 }}>Nice — that&apos;s {v.topic} covered.</b>
              <small>Lock it in while it&apos;s fresh:</small>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "center" }}>
                <button className="pill" data-active="true" onClick={() => router.push(`/s/school/tutor?new=${enc(`${v.subject}|${v.codes[0]}|exam`)}`)}>Exam questions with the tutor</button>
                <button className="pill" onClick={() => router.push(`/s/school/revisionpages?subject=${enc(v.subject)}&code=${enc(v.codes[0])}&topic=${enc(v.topic)}`)}>Read the revision page</button>
                <button className="pill" onClick={() => router.push(`/s/school/tutor?new=${enc(`${v.subject}|${v.codes[0]}|revise`)}`)}>Blurt it</button>
                <button className="pill" onClick={async () => { await fetch("/api/revision", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "add", ...p0, date: new Date(Date.now() + 864e5).toLocaleDateString("en-CA", { timeZone: "Europe/London" }), start_time: "17:30", minutes: 30, method: "questions", locked: true, reason: `follow-up to the video ${v.title}` }) }); alert("Added: questions on this tomorrow 17:30 (move it in the timetable)."); }}>＋ Practice tomorrow in my timetable</button>
                <button className="pill" onClick={() => { setDone(false); go(0); }}>↺ Watch again</button>
              </div>
            </div>
          )}
        </div>
        {cc && <div className="vid-cc">{beat.say}</div>}
        <div className="vid-keyrow">
          {beat.tag && <div key={`t${pos.s}-${pos.b}`} className={`vid-tag vid-${beat.tag}`}>{beat.tag === "learn" ? "🧠 Learn this: not given in the exam" : beat.tag === "sheet" ? "📄 On your formula sheet: know how to use it" : "🧠 Learn the definition word for word · 📄 the equation is on your sheet"}</div>}
          {beat.key ? <div key={`${pos.s}-${pos.b}`} className="vid-key"><span>Exam wording</span>{beat.key}</div> : !beat.tag && <small className="label">Exam wording appears here when it matters.</small>}
        </div>
        <div style={{ height: 6, borderRadius: 3, background: "var(--surface-2)", cursor: "pointer" }} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); go(Math.floor(((e.clientX - r.left) / r.width) * flat.length)); }}>
          <div style={{ height: 6, borderRadius: 3, width: `${((idx + 1) / flat.length) * 100}%`, background: "var(--accent)" }} />
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
          <button className="pill" onClick={() => go(idx - 1)} title="Back (←)">⏮</button>
          <button className="pill" data-active="true" onClick={() => (playing ? pause() : setPlaying(true))} title="Space">{playing ? "⏸ Pause" : "▶ Play"}</button>
          <button className="pill" onClick={() => go(idx + 1)} title="Next (→)">⏭</button>
          <select value={rate} onChange={(e) => setRate(Number(e.target.value))} className="pill">{[0.8, 0.9, 1, 1.1, 1.25, 1.4].map((r) => <option key={r} value={r}>{r}×</option>)}</select>
          <button className="pill" data-active={cc} onClick={() => setCc(!cc)}>CC</button>
          <select value={voiceId} onChange={(e) => { setVoiceId(e.target.value); try { localStorage.setItem("noesis:video-voice", e.target.value); } catch {} }} className="pill">
            {voices.configured && voices.voices.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.note})</option>)}
            <option value="browser">Browser voice{voices.configured ? "" : " (neural voices not set up)"}</option>
          </select>
          <button className="pill" onClick={toggleFull} title="Fullscreen (F)">{full ? "✕ Exit fullscreen" : "⛶ Fullscreen"}</button>
          <span className="label" style={{ marginLeft: "auto" }}>{idx + 1}/{flat.length}</span>
        </div>
        </div>
        <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
          {v.scenes.map((sc, s) => <button key={s} className="pill" data-active={s === pos.s} style={{ fontSize: 12, height: "auto", minHeight: 26 }} onClick={() => go(flat.findIndex((x) => x.s === s))}>{s + 1}. {sc.title}</button>)}
        </div>
      </div>
    </div>
  );
}

const CSS = `
.vid-player{display:grid;gap:8px}
.vid-full{position:fixed;inset:0;z-index:2000;background:#000;padding:8px;display:flex;flex-direction:column;gap:6px;color:#fff}
.vid-full .vid-frame{flex:none;margin:0 auto;border-radius:6px}
.vid-full .vid-cc{color:#fff;font-size:clamp(13px,1.5vw,20px);min-height:0}
.vid-full .vid-keyrow{min-height:0}
.vid-full .vid-key,.vid-full .vid-tag{font-size:13px;padding:5px 9px}
@media (max-height:500px){.vid-full .vid-cc{display:none}}
.vid-frame{position:relative;aspect-ratio:16/9;border-radius:14px;overflow:hidden;background:#fdfbf4;cursor:pointer;box-shadow:0 6px 24px rgba(0,0,0,.25)}
.vid-stage,.vid-stage svg{position:absolute;inset:0;width:100%;height:100%}
.vid-stage [data-b]{opacity:0;transition:opacity .55s ease, transform .55s cubic-bezier(.2,.9,.3,1.3);transform-box:fill-box;transform-origin:center}
.vid-stage [data-b][data-a=pop]{transform:scale(.4)}
.vid-stage [data-b][data-a=up]{transform:translateY(18px)}
.vid-stage [data-b][data-a=left]{transform:translateX(-30px)}
.vid-stage [data-b].on{opacity:1;transform:none}
.vid-stage [data-b].gone{opacity:0;transition:opacity .4s}
.vid-stage [data-b][data-a=draw]{opacity:1;stroke-dasharray:var(--len,2000);stroke-dashoffset:var(--len,2000);transition:stroke-dashoffset 1.6s ease-in-out}
.vid-stage [data-b][data-a=draw].on{stroke-dashoffset:0}
.vid-stage [data-b][data-a=draw].gone{opacity:0}
.vid-stage .flow{animation:vidflow 1.2s linear infinite}
@keyframes vidflow{to{stroke-dashoffset:-40}}
.vid-stage .pulse.on{animation:vidpulse 1.6s ease-in-out infinite}
@keyframes vidpulse{50%{opacity:.45}}
.vid-chapter{position:absolute;left:14px;top:10px;font:600 12px system-ui;color:#555;background:rgba(255,255,255,.8);padding:3px 8px;border-radius:99px}
.vid-keyrow{min-height:52px;display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.vid-tag{font:700 14px system-ui;padding:8px 12px;border-radius:10px;border:2px solid #1b1b1b;box-shadow:3px 3px 0 #1b1b1b;animation:vidkey .4s ease;color:#1b1b1b}
.vid-learn{background:#ffd6e0}
.vid-sheet{background:#d6ecff}
.vid-both{background:linear-gradient(90deg,#ffd6e0,#d6ecff)}
.vid-key{font:600 15px/1.35 system-ui;color:#1b1b1b;background:#fff3b0;border:2px solid #1b1b1b;border-radius:10px;padding:8px 10px;box-shadow:3px 3px 0 #1b1b1b;animation:vidkey .4s ease}
.vid-key span{display:block;font-size:10px;text-transform:uppercase;letter-spacing:.08em;color:#7a5d00}
@keyframes vidkey{from{transform:translateY(-8px);opacity:0}}
.vid-cc{min-height:3.2em;text-align:center;font:500 16px/1.45 system-ui;color:var(--text);padding:2px 8px}
.vid-big{position:absolute;inset:0;display:grid;place-items:center;font-size:64px;color:rgba(0,0,0,.55);background:rgba(255,255,255,.25)}
.vid-ask{position:absolute;inset:8% 12%;background:#fff;color:#111;border:3px solid #111;border-radius:16px;box-shadow:6px 6px 0 #111;display:grid;gap:10px;place-content:center;justify-items:center;text-align:center;padding:18px;cursor:default}
.vid-ans{font:600 17px/1.4 system-ui;color:#0b6b3a;max-width:640px}
`;
