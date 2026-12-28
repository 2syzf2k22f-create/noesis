"use client";

import { useEffect, useState } from "react";
import { ORB_KEY } from "@/orb/OrbHost";
import { azureInfo, azureVoice, createSpeaker, englishVoices, KOKORO_VOICES, kokoroVoice, loadKokoro, pickVoice, setAzureVoice, setKokoroVoice, setVoice } from "@/voice/voice";
import { useApollo } from "./apollo";
import s from "./shell.module.css";

type Act = { id: string; tool: string; table: string | null; at: string; undone: boolean; label: string };

const ago = (iso?: string | null) => {
  if (!iso) return "never";
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`;
};
const fmt = (n?: number | null) => (n == null ? "no data" : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
const until = (sec: number) => new Date(sec * 1000).toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit" });

/** Relay status, plan usage, and the action log with Undo/rollback. */
export function ApolloPanel() {
  const { status, refreshStatus, changes, undoApollo, voice, setSpeak, piSpeaker, setPiSpeaker } = useApollo();
  const [pi, setPi] = useState<{ available: boolean; browser: boolean } | null>(null);
  useEffect(() => { fetch("/api/speaker").then((r) => (r.ok ? r.json() : null)).then(setPi).catch(() => {}); }, []);
  const setBrowserSpeaker = async (browser: boolean) => { const r = await fetch("/api/speaker", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ browser }) }).then((x) => (x.ok ? x.json() : null)).catch(() => null); if (r) setPi((p) => p && { ...p, browser: r.browser }); };
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [voiceName, setVoiceName] = useState("");
  const [az, setAz] = useState<{ configured: boolean; voices: { id: string; name: string; note: string }[] } | null>(null);
  const [azV, setAzV] = useState("");
  const [kv, setKv] = useState<string>("");
  const [kMsg, setKMsg] = useState("");
  useEffect(() => { queueMicrotask(() => setKv(kokoroVoice() ?? "")); }, []);
  useEffect(() => { void azureInfo().then((a) => { setAz(a); setAzV(azureVoice()); }); }, []);
  useEffect(() => {
    const load = () => { setVoices(englishVoices()); setVoiceName(pickVoice()?.name ?? ""); };
    queueMicrotask(load);
    if (typeof speechSynthesis !== "undefined") speechSynthesis.addEventListener("voiceschanged", load);
    return () => { if (typeof speechSynthesis !== "undefined") speechSynthesis.removeEventListener("voiceschanged", load); };
  }, []);
  const [acts, setActs] = useState<Act[] | null>(null);

  useEffect(() => {
    refreshStatus();
    fetch("/api/actions").then((r) => (r.ok ? r.json() : [])).then(setActs).catch(() => setActs([]));
  }, [changes, refreshStatus]);

  if (status && !status.configured)
    return <div className={s.empty}><div className="display">offline</div><p>The database isn&apos;t connected yet, so the relay, chats and undo are off.</p></div>;

  const plan = status?.plan;
  return (
    <div className={s.apollo}>
      <section>
        <div className={s.kv}>
          <span className="label">Relay</span>
          <span data-good={status?.relay?.online}>{status?.relay?.online ? (status.relay.busy ? "online · working" : "online") : "offline"}</span>
        </div>
        <div className={s.kv}><span className="label">Last seen</span><span>{ago(status?.relay?.lastHeartbeat)}</span></div>
        <div className={s.kv}><span className="label">Queue</span><span>{status?.queued ?? 0}{status?.backAt ? ` · back at ${new Date(status.backAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}` : ""}</span></div>
      </section>

      <section>
        <div className="label">Pro plan usage</div>
        {plan ? (
          (["five_hour", "seven_day"] as const).filter((k) => plan[k]).map((k) => (
            <div key={k} className={s.meter}>
              <div className={s.kv}>
                <span>{k === "five_hour" ? "Session (5 h)" : "Weekly"}</span>
                <span>{Math.round(plan[k].utilization * 100)}% · resets {until(plan[k].resetsAt)}</span>
              </div>
              <i style={{ ["--v" as string]: `${Math.min(100, plan[k].utilization * 100)}%` }} />
            </div>
          ))
        ) : (
          <p className={s.note}>No reading yet. The relay reads it from Claude Code after each job.</p>
        )}
        {status?.planAt && <p className={s.note}>As of {ago(status.planAt)}. <a href="https://claude.ai/settings/usage" target="_blank" rel="noreferrer">claude.ai meter</a></p>}
        <div className={s.kv}><span className="label">Tokens today</span><span>{fmt(status?.tokens?.today)}</span></div>
        <div className={s.kv}><span className="label">This week</span><span>{fmt(status?.tokens?.week)}</span></div>
        <div className={s.kv}><span className="label">Last message</span><span>{fmt(status?.tokens?.last)}</span></div>
      </section>

      <section>
        <div className="label">Voice</div>
        <div className={s.kv}>
          <span>Read replies aloud</span>
          <select value={voice.speak} onChange={(e) => setSpeak(e.target.value as typeof voice.speak)}>
            <option value="always">always</option><option value="voice">only when I talk</option><option value="never">never</option>
          </select>
        </div>
        <label className={s.kv}><span>Speak on the Pi (messages from this device)</span><input type="checkbox" checked={piSpeaker} onChange={(e) => setPiSpeaker(e.target.checked)} /></label>
        <label className={s.kv}><span>Speak on the Pi (Apollo Browser)</span><input type="checkbox" disabled={!pi} checked={!!pi?.browser} onChange={(e) => void setBrowserSpeaker(e.target.checked)} /></label>
        {pi && !pi.available && <p className={s.note}>The Pi&apos;s speaker isn&apos;t answering right now.</p>}
        {az?.configured ? (
          <div className={s.kv}>
            <select value={azV} onChange={(e) => { setAzV(e.target.value); setAzureVoice(e.target.value); }}>
              {az.voices.map((v) => <option key={v.id} value={v.id}>{v.name} ({v.note})</option>)}
            </select>
            <button className={s.linkBtn} onClick={() => createSpeaker({ onStart: () => {}, onEnd: () => {}, onWord: () => {} }).feed("Hello Reg. This is how I sound.", true)}>Test</button>
          </div>
        ) : <div className={s.kv}>
          <select style={{ maxWidth: 230 }} value={voiceName} onChange={(e) => { setVoiceName(e.target.value); setVoice(e.target.value || null); }}>
            <option value="">Automatic (British male)</option>
            {voices.map((v) => <option key={v.name} value={v.name}>{v.name} ({v.lang})</option>)}
          </select>
          <button className={s.linkBtn} onClick={() => createSpeaker({ onStart: () => {}, onEnd: () => {}, onWord: () => {} }).feed("Hello Reg. This is how I sound.", true)}>Test</button>
        </div>}
        <div className={s.kv}>
          <select style={{ maxWidth: 230 }} value={kv} onChange={async (e) => {
            const v = e.target.value; setKv(v); setKokoroVoice(v || null);
            if (v) { setKMsg("Downloading the natural voice (about 90 MB, once)…"); try { await loadKokoro(); setKMsg("Ready."); } catch { setKMsg("Couldn't load it in this browser."); setKokoroVoice(null); setKv(""); } } else setKMsg("");
          }}>
            <option value="">Natural on-device voice: off</option>
            {KOKORO_VOICES.map(([id, n]) => <option key={id} value={id}>Natural: {n}</option>)}
          </select>
          {kv && <button className={s.linkBtn} onClick={() => createSpeaker({ onStart: () => {}, onEnd: () => {}, onWord: () => {} }).feed("Hello Reg. This is how I sound.", true)}>Test</button>}
        </div>
        {kMsg && <p className={s.note}>{kMsg}</p>}
        <div className={s.kv}>
          <span>Orb</span>
          <select defaultValue={(() => { try { return localStorage.getItem(ORB_KEY) ?? "auto"; } catch { return "auto"; } })()} onChange={(e) => { try { localStorage.setItem(ORB_KEY, e.target.value); } catch {} window.dispatchEvent(new Event("noesis:orb-pref")); }}>
            <option value="auto">Automatic (light on slow laptops)</option><option value="3d">Always 3D</option><option value="lite">Always light (fastest)</option>
          </select>
        </div>
        <p className={s.note}>{az?.configured ? "Azure neural voices. Language practice uses a native Spanish, French or Mandarin voice. " : "Azure voices aren't connected yet, so these are your browser's voices. "}The most natural British male voices are in Microsoft Edge (Ryan or Thomas &ldquo;Online (Natural)&rdquo;). Chrome has &ldquo;Google UK English Male&rdquo;. Push to talk: hold Alt+P.</p>
      </section>

      <section>
        <div className={s.kv}>
          <span className="label">Changes</span>
          <button className={s.linkBtn} onClick={() => undoApollo()}>Undo last</button>
        </div>
        {acts === null ? <p className={s.note}>Loading…</p> : acts.length === 0 ? <p className={s.note}>No changes yet.</p> : (
          <ol className={s.actions}>
            {acts.map((a) => (
              <li key={a.id} data-undone={a.undone}>
                <span>{a.tool.replace(/_/g, " ")}{a.label ? ` · ${String(a.label).slice(0, 28)}` : ""}<small>{ago(a.at)}</small></span>
                {!a.undone && <button className={s.linkBtn} onClick={() => undoApollo(a.id)} title="Undo this and everything after it">Roll back</button>}
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
