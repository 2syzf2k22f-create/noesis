"use client";
// Stats > Apollo voice: characters used against the free Azure allowance, and whether that's above or below target.
import { useCallback, useEffect, useState } from "react";
import type { VoiceStats } from "@/core/voiceUsage";
import { Learned } from "./Learned";
import k from "./voiceUsage.module.css";

type Data = VoiceStats & { longest: { id: string; at: string; chars: number; preview: string; source: string }[] };
const n = (x: number) => Math.round(x).toLocaleString("en-GB");
const date = (d: string, o: Intl.DateTimeFormatOptions = { day: "numeric", month: "long" }) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { ...o, timeZone: "UTC" });
const talk = (h: number) => (h < 1 ? `${Math.round(h * 60)} min` : `${h.toFixed(1)} hours`);
const NAMES = { hd: "HD voice", neural: "Normal voice", backup: "Backup voice (on the Pi, free)" } as const;

export function VoiceUsage() {
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const [edit, setEdit] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await fetch("/api/voice-usage").then((x) => (x.ok ? x.json() : null)).catch(() => null);
    if (r) { setD(r); setErr(""); } else setErr("Couldn't load the voice usage.");
  }, []);
  useEffect(() => {
    const go = () => { if (!document.hidden) void load(); };
    const first = setTimeout(go, 0), t = setInterval(go, 60_000);
    document.addEventListener("visibilitychange", go);
    return () => { clearTimeout(first); clearInterval(t); document.removeEventListener("visibilitychange", go); };
  }, [load]);
  const save = async () => {
    const r = await fetch("/api/voice-usage", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ limit: Number((edit ?? "").replace(/[^\d]/g, "")) }) }).then((x) => x.json()).catch(() => null);
    if (r?.limit) { setEdit(null); void load(); } else setErr(r?.error ?? "Couldn't save that.");
  };
  if (!d) return <p className={k.dim}>{err || "Loading…"}</p>;

  const over = d.diff > 0, full = d.used >= d.limit;
  const top = Math.max(d.dailyTarget * 1.3, ...d.days.map((x) => x.hd + x.neural));
  const W = 720, H = 170, step = W / d.days.length;
  const y = (v: number) => H - (v / top) * H;
  return (
    <div className={k.wrap}>
      {err && <p className={k.bad} role="alert">{err}</p>}
      <section className={k.main}>
        <div>
          <div className={k.big}>{n(d.used)} <span>of {n(d.limit)} characters</span></div>
          <div className={k.dim}>{d.pct}% used in {date(`${d.month}-01`, { month: "long" })}. About {talk(d.hoursLeft)} of talking left.</div>
        </div>
        <div className={k.status} data-over={over || full || undefined}>
          <b>{d.used === 0 ? "Nothing used yet" : full ? "Cutoff reached" : d.diff === 0 ? "On target" : `${n(Math.abs(d.diff))} ${over ? "above" : "below"} target`}</b>
          <span>{full ? "Apollo is using its backup voice until next month" : `Target by the end of today: ${n(d.target)}`}</span>
        </div>
        <div className={k.bar} role="img" aria-label={`${d.pct}% of the cutoff used; today's target is ${Math.round((d.target / d.limit) * 100)}%`}>
          <i style={{ width: `${Math.min(100, d.pct)}%` }} data-over={over || full || undefined} />
          <u style={{ left: `${(d.target / d.limit) * 100}%` }} title={`Target by the end of today: ${n(d.target)}`} />
        </div>
      </section>

      <section className={k.tiles}>
        <div><small className="label">Forecast for the month</small><b>{d.forecast == null ? "–" : n(d.forecast)}</b><span>{d.forecast == null ? "Needs 3 days of use" : d.forecast > d.limit ? `${n(d.forecast - d.limit)} over the cutoff` : `${n(d.limit - d.forecast)} to spare`}</span></div>
        <div><small className="label">Reaches the cutoff</small><b>{full ? "Reached" : d.hitsLimitOn ? date(d.hitsLimitOn, { day: "numeric", month: "short" }) : d.forecast == null ? "–" : "Not this month"}</b><span>at your current rate</span></div>
        <div><small className="label">Average a day</small><b>{n(d.perDay)}</b><span>target {n(d.dailyTarget)}</span></div>
        <div><small className="label">Replies spoken</small><b>{n(d.replies)}</b><span>{d.replies ? `${n(d.used / d.replies)} characters each` : "none yet"}</span></div>
      </section>

      <section>
        <h3 className={k.h}>Characters per day</h3>
        <div className={k.chart}>
          <svg viewBox={`0 0 ${W} ${H + 22}`} role="img" aria-label={`Characters per day this month. Daily target ${n(d.dailyTarget)}.`}>
            {d.days.map((x, i) => (
              <g key={x.day}>
                <title>{`${date(x.day)}: ${n(x.hd + x.neural)} (HD ${n(x.hd)}, normal ${n(x.neural)})`}</title>
                <rect x={i * step} y={0} width={step} height={H} fill="transparent" />
                <rect x={i * step + step * 0.15} width={step * 0.7} y={y(x.hd)} height={H - y(x.hd)} className={k.hd} />
                <rect x={i * step + step * 0.15} width={step * 0.7} y={y(x.hd + x.neural)} height={y(x.hd) - y(x.hd + x.neural)} className={k.neural} />
                {(i === 0 || (i + 1) % 5 === 0) && <text x={i * step + step / 2} y={H + 16} textAnchor="middle">{i + 1}</text>}
              </g>
            ))}
            <line x1={0} x2={W} y1={H} y2={H} className={k.axis} />
            <line x1={0} x2={W} y1={y(d.dailyTarget)} y2={y(d.dailyTarget)} className={k.target} />
          </svg>
        </div>
        <p className={k.key}><span><i className={k.hdKey} />HD voice</span><span><i className={k.neuralKey} />Normal voice</span><span><i className={k.targetKey} />Daily target, {n(d.dailyTarget)}</span></p>
      </section>

      <section className={k.cols}>
        <div>
          <h3 className={k.h}>By voice</h3>
          {d.engines.map((e) => <div key={e.engine} className={k.row}><span>{NAMES[e.engine]}</span><b>{n(e.chars)}</b></div>)}
          {d.past.length > 0 && <><h3 className={k.h}>Past months</h3>{d.past.map((m) => <div key={m.month} className={k.row}><span>{date(`${m.month}-01`, { month: "long", year: "numeric" })}</span><b>{n(m.chars)}</b></div>)}</>}
        </div>
        <div>
          <h3 className={k.h}>Longest replies this month</h3>
          {d.longest.length === 0 && <p className={k.dim}>None yet.</p>}
          {d.longest.map((r) => <div key={r.id} className={k.row}><span title={r.preview}>{r.preview || "(no preview)"}</span><b>{n(r.chars)}</b></div>)}
        </div>
      </section>

      <Learned />

      <section className={k.cut}>
        <div>Cutoff: {edit == null
          ? <><b>{n(d.limit)}</b> <button className="pill" onClick={() => setEdit(String(d.limit))}>Change</button></>
          : <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
              <input autoFocus inputMode="numeric" aria-label="Cutoff in characters" value={edit} onChange={(e) => setEdit(e.target.value)} />
              <button className="pill" type="submit">Save</button><button className="pill" type="button" onClick={() => { setEdit(null); setErr(""); }}>Cancel</button>
            </form>}
        </div>
        <p className={k.dim}>Azure gives {n(d.free)} free a month. HD and normal voices are counted together to be safe. This is Noesis&apos;s own count, so Azure&apos;s can differ slightly.</p>
      </section>
    </div>
  );
}
