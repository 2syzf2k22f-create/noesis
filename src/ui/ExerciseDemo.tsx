"use client";
// How to do an exercise: photos of the start and end positions alternating (a simple animation, from the open
// free-exercise-db, public domain), a male anatomy diagram with the worked muscles highlighted, and the steps.
import { useEffect, useMemo, useState } from "react";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type A = any;
const SRC = ["https://cdn.jsdelivr.net/gh/yuhonas/free-exercise-db@main/dist/exercises.json", "https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/dist/exercises.json"];
const IMG = (p: string) => `https://cdn.jsdelivr.net/gh/yuhonas/free-exercise-db@main/exercises/${p}`;
let dbP: Promise<A[]> | null = null;
const loadDb = () => (dbP ??= (async () => { for (const u of SRC) { try { const r = await fetch(u); if (r.ok) return await r.json(); } catch {} } throw new Error("Couldn't load the exercise library (the network may block it)."); })().catch((e) => { dbP = null; throw e; }));
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\b(barbell|dumbbell|db|bb|the)\b/g, " ").replace(/\s+/g, " ").trim();
export function findExercise(db: A[], q: string) {
  const n = norm(q), words = n.split(" ").filter(Boolean);
  return db.map((e) => { const en = norm(e.name); const score = (en === n ? 100 : 0) + words.filter((w) => en.includes(w)).length * 10 - Math.abs(en.length - n.length) * 0.1 + (/barbell/i.test(q) === /barbell/i.test(e.name) ? 2 : 0); return { e, score }; }).sort((a, b) => b.score - a.score)[0]?.e ?? null;
}

export function ExerciseDemo({ name }: { name: string }) {
  const [ex, setEx] = useState<A>(null);
  const [err, setErr] = useState("");
  const [f, setF] = useState(0);
  const [pause, setPause] = useState(false);
  useEffect(() => { let ok = true; loadDb().then((db) => { if (ok) setEx(findExercise(db, name) ?? false); }).catch((e) => ok && setErr(e.message)); return () => { ok = false; }; }, [name]);
  useEffect(() => { if (pause || !ex?.images?.length) return; const t = setInterval(() => setF((x) => (x + 1) % ex.images.length), 900); return () => clearInterval(t); }, [ex, pause]);
  if (err) return <div className="label">{err}</div>;
  if (ex === null) return <div className="label">Loading the demo…</div>;
  if (ex === false) return <div className="label">No demo found for “{name}”.</div>;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12, padding: 12, borderRadius: 12, background: "var(--surface-2)", margin: "6px 0" }}>
      <div style={{ display: "grid", gap: 6, justifyItems: "center" }}>
        <b>{ex.name}</b>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={IMG(ex.images[f] ?? ex.images[0])} alt={`${ex.name}, ${f === 0 ? "start" : "end"} position`} onClick={() => setPause(!pause)} style={{ width: "100%", maxWidth: 320, borderRadius: 8, cursor: "pointer", background: "#fff" }} referrerPolicy="no-referrer" />
        <small className="label">{f === 0 ? "Start" : "End"} position · tap to {pause ? "play" : "pause"} · {ex.equipment ?? "body only"} · {ex.level}</small>
      </div>
      <div style={{ display: "grid", gap: 6, justifyItems: "center" }}>
        <MuscleMap primary={ex.primaryMuscles ?? []} secondary={ex.secondaryMuscles ?? []} />
        <small className="label"><b style={{ color: "#e5484d" }}>■</b> main: {(ex.primaryMuscles ?? []).join(", ")}{ex.secondaryMuscles?.length ? <> · <b style={{ color: "#f5a524" }}>■</b> also: {ex.secondaryMuscles.join(", ")}</> : null}</small>
      </div>
      <ol style={{ margin: 0, paddingLeft: 18, fontSize: 13, display: "grid", gap: 4, gridColumn: "1 / -1" }}>{(ex.instructions ?? []).map((s: string, i: number) => <li key={i}>{s}</li>)}</ol>
    </div>
  );
}

/** A male figure, front and back, with the muscles a movement works highlighted. */
export function MuscleMap({ primary, secondary }: { primary: string[]; secondary: string[] }) {
  const col = useMemo(() => (m: string) => { const has = (l: string[]) => l.some((x) => x.toLowerCase().includes(m) || m.includes(x.toLowerCase())); return has(primary) ? "#e5484d" : has(secondary) ? "#f5a524" : "#c8ccd6"; }, [primary, secondary]);
  const skin = "#e9dccd", line = "#5b5f6b";
  const body = (dx: number) => <g transform={`translate(${dx} 0)`} stroke={line} strokeWidth={1}>
    <circle cx={60} cy={22} r={14} fill={skin} />
    <rect x={54} y={35} width={12} height={9} fill={skin} />
    <path d="M30 46 Q60 38 90 46 L94 112 Q60 122 26 112 Z" fill={skin} />
    <path d="M30 46 L14 52 L8 112 L18 114 L28 70 Z" fill={skin} /><path d="M90 46 L106 52 L112 112 L102 114 L92 70 Z" fill={skin} />
    <path d="M30 112 L58 116 L56 210 L36 210 Z" fill={skin} /><path d="M90 112 L62 116 L64 210 L84 210 Z" fill={skin} />
  </g>;
  return (
    <svg viewBox="0 0 250 220" width={240} height={212} role="img" aria-label="Muscles worked">
      {body(0)}{body(130)}
      {/* front */}
      <ellipse cx={46} cy={58} rx={14} ry={9} fill={col("chest")} /><ellipse cx={74} cy={58} rx={14} ry={9} fill={col("chest")} />
      <circle cx={28} cy={50} r={8} fill={col("shoulders")} /><circle cx={92} cy={50} r={8} fill={col("shoulders")} />
      <ellipse cx={18} cy={72} rx={6} ry={12} fill={col("biceps")} /><ellipse cx={102} cy={72} rx={6} ry={12} fill={col("biceps")} />
      <ellipse cx={13} cy={98} rx={5} ry={12} fill={col("forearms")} /><ellipse cx={107} cy={98} rx={5} ry={12} fill={col("forearms")} />
      <rect x={50} y={70} width={20} height={36} rx={5} fill={col("abdominals")} />
      <ellipse cx={45} cy={145} rx={10} ry={26} fill={col("quadriceps")} /><ellipse cx={75} cy={145} rx={10} ry={26} fill={col("quadriceps")} />
      <ellipse cx={34} cy={80} rx={4} ry={14} fill={col("abductors")} opacity={0.9} /><ellipse cx={86} cy={80} rx={4} ry={14} fill={col("abductors")} opacity={0.9} />
      <ellipse cx={55} cy={128} rx={4} ry={12} fill={col("adductors")} /><ellipse cx={65} cy={128} rx={4} ry={12} fill={col("adductors")} />
      <ellipse cx={45} cy={190} rx={7} ry={14} fill={col("calves")} /><ellipse cx={75} cy={190} rx={7} ry={14} fill={col("calves")} />
      {/* back */}
      <path d="M170 44 Q190 36 210 44 L204 58 Q190 52 176 58 Z" fill={col("traps")} />
      <circle cx={158} cy={50} r={8} fill={col("shoulders")} /><circle cx={222} cy={50} r={8} fill={col("shoulders")} />
      <path d="M164 60 L184 64 L182 96 L168 92 Z" fill={col("lats")} /><path d="M216 60 L196 64 L198 96 L212 92 Z" fill={col("lats")} />
      <rect x={180} y={64} width={20} height={20} rx={4} fill={col("middle back")} />
      <rect x={180} y={88} width={20} height={20} rx={4} fill={col("lower back")} />
      <ellipse cx={148} cy={72} rx={6} ry={12} fill={col("triceps")} /><ellipse cx={232} cy={72} rx={6} ry={12} fill={col("triceps")} />
      <ellipse cx={178} cy={122} rx={13} ry={11} fill={col("glutes")} /><ellipse cx={202} cy={122} rx={13} ry={11} fill={col("glutes")} />
      <ellipse cx={175} cy={155} rx={9} ry={20} fill={col("hamstrings")} /><ellipse cx={205} cy={155} rx={9} ry={20} fill={col("hamstrings")} />
      <ellipse cx={175} cy={190} rx={7} ry={14} fill={col("calves")} /><ellipse cx={205} cy={190} rx={7} ry={14} fill={col("calves")} />
      <text x={60} y={219} fontSize={9} textAnchor="middle" fill="currentColor">front</text><text x={190} y={219} fontSize={9} textAnchor="middle" fill="currentColor">back</text>
    </svg>
  );
}

/** Fitness page block: search any exercise and see how to do it. */
export function ExerciseLookup() {
  const [q, setQ] = useState("Bench Press");
  const [show, setShow] = useState("Bench Press");
  return (
    <div style={{ display: "grid", gap: 8 }}>
      <div style={{ display: "flex", gap: 6 }}><input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") setShow(q); }} placeholder="Exercise, e.g. Romanian deadlift" style={{ flex: 1, height: 34, padding: "0 10px", borderRadius: 8, background: "var(--bg)", border: "1px solid var(--border)", color: "var(--text)" }} /><button className="pill" data-active="true" onClick={() => setShow(q)}>Show me</button></div>
      <ExerciseDemo key={show} name={show} />
    </div>
  );
}
