"use client";
// Telegram reminders panel: setup steps, connection status, test message, on/off, and today's list of changes.
import { useEffect, useState } from "react";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type A = any;
const post = (action: string) => fetch("/api/telegram", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action }) }).then((r) => r.json());

export function TelegramPanel() {
  const [s, setS] = useState<A>(null);
  const [msg, setMsg] = useState("");
  const [tick, setTick] = useState(0);
  useEffect(() => { fetch("/api/telegram").then((r) => r.json()).then(setS).catch(() => setS({ error: true })); }, [tick]);
  if (!s) return <div className="label">Loading…</div>;
  if (s.error) return <div className="label">Couldn&apos;t load Telegram status.</div>;
  const act = async (a: string, ok: string) => { const r = await post(a); setMsg(r.error ?? ok); setTick((t) => t + 1); };
  return (
    <div style={{ display: "grid", gap: 8 }}>
      {!s.configured ? (
        <ol style={{ margin: 0, paddingLeft: 18, lineHeight: 1.6 }}>
          <li>In Telegram, message <b>@BotFather</b>, send <code>/newbot</code> and pick a name. It gives you a token.</li>
          <li>Add <code>TELEGRAM_BOT_TOKEN</code> with that token in two places: Vercel (Project, Settings, Environment Variables, then redeploy) so the buttons here work, and the relay&apos;s <code>.env.relay</code> on your PC (then restart the relay) so it checks every minute and sends the messages.</li>
          <li>Open your new bot and send it any message (e.g. &quot;hi&quot;), then press <b>Send test</b> here.</li>
        </ol>
      ) : !s.chat ? <span>Bot token found. Now open your bot in Telegram and send it any message, then press <b>Send test</b>.</span>
        : <span>✅ Connected. {s.off ? <b>Reminders are paused.</b> : "You get a message at every change, as it happens."}</span>}
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        <button className="pill" data-active="true" disabled={!s.configured} onClick={() => void act("test", "Test sent. Check Telegram.")}>Send test</button>
        {s.chat && <button className="pill" onClick={() => void act(s.off ? "on" : "off", s.off ? "Reminders on." : "Reminders paused.")}>{s.off ? "▶ Resume reminders" : "⏸ Pause reminders"}</button>}
        {s.configured && <button className="pill" title="Use the chat that most recently messaged the bot" onClick={() => void act("relink", "Relinked to the latest chat.")}>↻ Relink chat</button>}
      </div>
      {msg && <small className="label">{msg}</small>}
      <details>
        <summary className="label" style={{ cursor: "pointer" }}>Today&apos;s reminders ({s.today.length})</summary>
        <div style={{ display: "grid", gap: 2, marginTop: 6, fontSize: 13 }}>
          {s.today.map((c: A, i: number) => <div key={i} style={{ opacity: c.at <= s.now ? 0.5 : 1 }}>🔔 {c.text}</div>)}
          {!s.today.length && <span className="label">Nothing in the timetable today.</span>}
        </div>
      </details>
    </div>
  );
}
