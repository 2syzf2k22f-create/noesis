"use client";
// Settings: connect Spotify, and manage PC "always allow" rules.

import { useEffect, useState } from "react";
import u from "./ui.module.css";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type A = any;

const when = (iso?: string | null) => (iso ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "never");
const post = (url: string, body: object) => fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json()).catch(() => null);

export function SpotifyBlock() {
  const [st, setSt] = useState<{ configured: boolean; connected: boolean; user: string | null; product: string | null; premium: boolean; service: "apple_music" | "spotify" } | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const load = () => fetch("/api/spotify/status").then((r) => (r.ok ? r.json() : null)).then(setSt).catch(() => {});
  useEffect(() => {
    void load();
    const q = new URLSearchParams(location.search).get("spotify");
    if (q) queueMicrotask(() => setFlash(q === "connected" ? "Spotify connected." : q === "denied" ? "You cancelled the Spotify sign-in." : "Spotify sign-in failed. Try again."));
  }, []);
  if (!st) return <div className="label">Loading…</div>;
  const pick = (service: string) => <button className="pill" data-active={st.service === service} onClick={async () => { await post("/api/spotify/status", { action: "service", service }); void load(); }}>{service === "apple_music" ? "Apple Music" : "Spotify"}</button>;
  return (
    <div style={{ display: "grid", gap: 10 }}>
      {flash && <div className="label">{flash}</div>}
      <div className={u.row}><span className="label">Apollo plays music with</span>{pick("apple_music")}{pick("spotify")}</div>
      {st.service === "apple_music" ? (
        <small className="label">Apple Music: Apollo opens the Apple Music app on your PC, searches and presses play on the best match (Apple has no free playback API, so it drives the app). Needs the Apple Music app from the Microsoft Store. Pause, skip and volume use the media keys. Nothing to sign in to.</small>
      ) : <>
      <div className={u.row}>
        <span style={{ color: st.connected ? "var(--good)" : "var(--text-dim)" }}>● {st.connected ? `Connected${st.user ? ` as ${st.user}` : ""}` : "Not connected"}</span>
        {st.connected && <span className="pill" data-active={st.premium}>{st.premium ? "Premium: Apollo can play exact songs" : `${st.product ?? "Free"}: Apollo can only open searches`}</span>}
      </div>
      <div className={u.row}>
        {!st.configured ? <span className="label">Waiting for SPOTIFY_CLIENT_ID to be set in Vercel.</span>
          : st.connected ? <button className="pill" onClick={async () => { await post("/api/spotify/status", { action: "disconnect" }); void load(); }}>Disconnect</button>
          : <a className="pill" data-active="true" href="/api/spotify/login">Connect Spotify</a>}
      </div>
      <small className="label">Lets Apollo search your music, read your Liked Songs and play a specific track on your PC. Playing an exact song needs Premium and the Spotify app open (Apollo opens it). Sign-in tokens stay on the server.</small>
      </>}
    </div>
  );
}

type Rule = { id: string; label: string; category: string; pattern: string; enabled: boolean; uses: number; last_used_at: string | null; created_at: string };
export function PcRulesBlock() {
  const [rules, setRules] = useState<Rule[] | null>(null);
  const load = () => fetch("/api/pc/rules").then((r) => (r.ok ? r.json() : null)).then((j) => setRules(j?.rules ?? [])).catch(() => setRules([]));
  useEffect(() => { void load(); }, []);
  const act = async (body: object) => { await post("/api/pc/rules", body); void load(); };
  if (!rules) return <div className="label">Loading…</div>;
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <small className="label">Commands you chose &ldquo;Always allow this type&rdquo; for run without asking. Each rule covers one kind of action (e.g. launching apps) on every app and site except sensitive ones (password managers, banking, system tools, account and admin pages), which always ask. Deleting, installing, downloading, killing programs, system settings, admin and secrets always ask, whatever the rules say.</small>
      {rules.length === 0 ? <div className="label">No rules yet.</div> : (
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 6 }}>
          {rules.map((r) => (
            <li key={r.id} className={u.row} style={{ padding: "8px 10px", borderRadius: 8, background: "var(--surface)", opacity: r.enabled ? 1 : 0.6 }}>
              <label style={{ display: "flex", gap: 8, alignItems: "center", flex: 1, minWidth: 0 }}>
                <input type="checkbox" checked={r.enabled} onChange={(e) => act({ action: "toggle", id: r.id, enabled: e.target.checked })} />
                <b style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{r.label}</b>
              </label>
              <small className="label">used {r.uses}× · last {when(r.last_used_at)}</small>
              <button className="pill" onClick={() => act({ action: "delete", id: r.id })}>🗑 Delete</button>
            </li>
          ))}
        </ul>
      )}
      {rules.length > 0 && <button className="pill" style={{ justifySelf: "start" }} onClick={() => { if (confirm("Remove every always-allow rule?")) void act({ action: "revoke_all" }); }}>Revoke all</button>}
    </div>
  );
}

type Control = { settings: { ok: "ask" | "always" | "off"; model: "haiku" | "sonnet"; home: string[]; auto_update: boolean }; sites: { name: string; site: string; notes: string; at: string }[]; pc: { on: boolean; updated: boolean; line: boolean; host: string | null; can_wake: boolean; health: Record<string, Part> | null; updates: { behind: number; problem: string } | null } };
type Part = { ok?: boolean; error?: string; session?: number; open?: boolean; control?: boolean; adapters?: { what?: string; wifi?: boolean; wake?: string }[] };
/** What the PC found when it tried each part after starting, in words that say what to do about it. */
function pcTrouble(h: Record<string, Part> | null): string[] {
  if (!h) return [];
  const out: string[] = [], nets = h.network?.adapters ?? [], wired = nets.filter((a) => !a.wifi);
  if (h.hands?.ok === false) out.push(`The part that works Windows apps didn't start: ${h.hands.error ?? "no reason given"}`);
  else if (h.hands?.session === 0) out.push("The helper is started before you sign in to Windows, so it can use your browser but not apps. In Task Scheduler, open its task and pick “Run only when user is logged on”.");
  if (h.browser?.open && !h.browser.control) out.push("Apollo Browser needs its update before it can be controlled.");
  if (h.claude?.ok === false) out.push(`Claude didn't answer on the PC: ${h.claude.error ?? "no reason given"}`);
  if (h.network?.ok && nets.length > 0 && !nets.some((a) => a.wake === "Enabled")) out.push(wired.length ? "Apollo can't wake this PC yet: in Device Manager, open your network adapter, then under Power Management tick “Allow this device to wake the computer” (and Wake on Magic Packet under Advanced)." : "This PC is on Wi-Fi, and most can only be woken through a network cable.");
  return out;
}
/** Apollo in control of his PC: when it may start, how it thinks, what "I'm home" opens, and what it's learnt about sites. */
export function PcControlBlock() {
  const [c, setC] = useState<Control | null>(null), [home, setHome] = useState<string | null>(null), [note, setNote] = useState("");
  const load = () => fetch("/api/control").then((r) => (r.ok ? r.json() : null)).then((j) => { if (j) setC(j); }).catch(() => {});
  useEffect(() => { void load(); const t = setInterval(load, 15_000); return () => clearInterval(t); }, []);
  if (!c) return <div className="label">Loading…</div>;
  const set = async (x: object) => { const j = await post("/api/control", { set: x }); if (j?.settings) setC(j); };
  const pill = (on: boolean, label: string, x: object, title?: string) => <button className="pill" data-active={on} title={title} onClick={() => void set(x)}>{label}</button>;
  const pc = c.pc, behind = pc.updates?.behind ?? 0;
  const update = async () => { setNote("Updating…"); const j = await post("/api/control", { do: "update" }); setNote(j?.error ?? "Your PC helper is updating. It'll be back in a few seconds."); setTimeout(() => { void load(); setNote(""); }, 12_000); };
  return (
    <div style={{ display: "grid", gap: 14 }}>
      <div className={u.row} style={{ alignItems: "center" }}><span className="label" style={{ minWidth: 215 }}>When I ask for something on my PC</span><span className={u.row} style={{ flexWrap: "nowrap" }}>{pill(c.settings.ok === "ask", "Ask me first", { ok: "ask" })}{pill(c.settings.ok === "always", "Just do it", { ok: "always" })}{pill(c.settings.ok === "off", "Off", { ok: "off" })}</span></div>
      <small className="label">Whichever you pick, it still stops and asks before paying, sending or posting, deleting, installing, or signing in, and it never types passwords or card numbers. Stop it with Esc, the Stop button, &ldquo;Apollo, stop&rdquo;, or by using the page yourself.</small>
      <div className={u.row} style={{ alignItems: "center" }}><span className="label" style={{ minWidth: 215 }}>How it works things out</span><span className={u.row} style={{ flexWrap: "nowrap" }}>{pill(c.settings.model === "haiku", "Fast", { model: "haiku" }, "Haiku: quickest. Hands over to Sonnet by itself if it gets stuck.")}{pill(c.settings.model === "sonnet", "Careful", { model: "sonnet" }, "Sonnet from the start: slower, better at fiddly jobs.")}</span></div>
      <div className={u.row} style={{ alignItems: "center" }}><span className="label" style={{ minWidth: 215 }}>&ldquo;I&rsquo;m home&rdquo; opens</span>
        <input value={home ?? c.settings.home.join(", ")} onChange={(e) => setHome(e.target.value)} aria-label="What I'm home opens" style={{ flex: 1, minWidth: 180, height: 30, padding: "0 10px", borderRadius: 8, background: "var(--surface)", border: "1px solid var(--border)", color: "var(--text)" }} />
        {home !== null && <button className="pill" data-active onClick={() => { void set({ home: home.split(",") }); setHome(null); }}>Save</button>}
      </div>
      <div className={u.row} style={{ alignItems: "center" }}>
        <span style={{ color: pc.on && pc.updated ? "var(--good)" : "var(--text-dim)" }}>● {!pc.on ? "Your PC is off or its helper isn't running" : !pc.updated ? "Your PC helper needs updating by hand once" : pc.line ? "PC connected directly to Apollo" : "PC connected through the internet (a bit slower)"}</span>
        {pc.on && pc.updated && behind > 0 && <button className="pill" data-active onClick={() => void update()}>Update it now</button>}
        {pc.on && pc.updated && <label className="label" style={{ display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={c.settings.auto_update} onChange={(e) => void set({ auto_update: e.target.checked })} /> Keep it up to date by itself</label>}
        <small className="label">{note || (pc.updates?.problem ? `Last update didn't work: ${pc.updates.problem}` : "")}</small>
      </div>
      {pc.on && !pc.updated && <small className="label">In PowerShell: <code>cd C:\noesis</code>, then <code>git pull</code>, then <code>npm install</code>, then restart the PC.</small>}
      {pc.on && pc.updated && pcTrouble(pc.health).map((t) => <small key={t} className="label" style={{ color: "var(--warn, var(--text-dim))" }}>{t}</small>)}
      {c.sites.length > 0 && (
        <details>
          <summary className="label" style={{ cursor: "pointer" }}>Sites it has learnt ({c.sites.length})</summary>
          <ul style={{ listStyle: "none", margin: "8px 0 0", padding: 0, display: "grid", gap: 6 }}>
            {c.sites.map((x) => (
              <li key={x.name} className={u.row} style={{ padding: "8px 10px", borderRadius: 8, background: "var(--surface)" }}>
                <div style={{ flex: 1, minWidth: 0 }}><b>{x.name}</b> <small className="label">{x.site.replace(/^https?:\/\//, "")}</small>{x.notes && <div className="label">{x.notes}</div>}</div>
                <button className="pill" onClick={async () => { const j = await post("/api/control", { forget: x.name }); if (j?.settings) setC(j); }}>Forget</button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

type RRule = { id?: string; kind: string; label: string; weekday: number; start: string; end_time?: string | null; lead_minutes: number; link?: string | null; active: boolean; scheduled?: number; next?: string | null };
const WD = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
/** Recurring reminders (workouts, study hours): kept 28 days ahead automatically. */
export function RecurringRemindersBlock() {
  const [rules, setRules] = useState<RRule[] | null>(null);
  const [edit, setEdit] = useState<RRule | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = () => fetch("/api/reminders").then((r) => r.json()).then((j) => setRules(j.rules ?? [])).catch(() => setRules([]));
  useEffect(() => { void load(); }, []);
  const save = async (r: RRule) => { const j = await post("/api/reminders", { action: "save", rule: r }); if (j?.error) setErr(j.error); else { setErr(null); setEdit(null); void load(); } };
  const f: React.CSSProperties = { height: 30, padding: "0 6px", borderRadius: 8, background: "var(--surface)", border: "1px solid var(--border)", color: "var(--text)" };
  if (!rules) return <div className="label">Loading…</div>;
  return (
    <div style={{ display: "grid", gap: 8 }}>
      <small className="label">Each rule sends an inbox reminder before every session, every week (UK time, summer time handled). They&apos;re topped up daily to 28 days ahead, so they never run out.</small>
      {rules.map((r) => (
        <div key={r.id} className={u.row} style={{ padding: "6px 10px", borderRadius: 8, background: "var(--surface)", opacity: r.active ? 1 : 0.55, flexWrap: "wrap", gap: 6 }}>
          <label style={{ display: "flex", gap: 6, alignItems: "center", flex: 1, minWidth: 200 }}>
            <input type="checkbox" checked={r.active} onChange={(e) => save({ ...r, active: e.target.checked })} title={r.active ? "Pause" : "Resume"} />
            <b>{WD[r.weekday - 1]} {r.start}</b> {r.kind === "workout" ? `Workout: ${r.label}` : r.label}
          </label>
          <small className="label">{r.lead_minutes} min before · {r.active ? `${r.scheduled ?? 0} scheduled${r.next ? `, next ${new Date(r.next).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" })}` : ""}` : "paused"}</small>
          <button className="pill" onClick={() => setEdit(r)}>Edit</button>
          <button className="pill" onClick={async () => { if (confirm("Delete this rule and its upcoming reminders?")) { await post("/api/reminders", { action: "delete", id: r.id }); void load(); } }}>🗑</button>
        </div>
      ))}
      {edit ? (
        <div className={u.row} style={{ flexWrap: "wrap", gap: 6, padding: 8, borderRadius: 8, border: "1px solid var(--border)" }}>
          <select value={edit.kind} onChange={(e) => setEdit({ ...edit, kind: e.target.value })} style={f}><option value="workout">workout</option><option value="study">study</option><option value="other">other</option></select>
          <input value={edit.label} onChange={(e) => setEdit({ ...edit, label: e.target.value })} placeholder="Label" style={{ ...f, width: 130 }} />
          <select value={edit.weekday} onChange={(e) => setEdit({ ...edit, weekday: Number(e.target.value) })} style={f}>{WD.map((w, i) => <option key={w} value={i + 1}>{w}</option>)}</select>
          <input type="time" value={edit.start} onChange={(e) => setEdit({ ...edit, start: e.target.value })} style={f} />
          <input type="time" value={edit.end_time ?? ""} onChange={(e) => setEdit({ ...edit, end_time: e.target.value })} style={f} title="End (optional)" />
          <label className="label"><input type="number" min={0} max={240} value={edit.lead_minutes} onChange={(e) => setEdit({ ...edit, lead_minutes: Number(e.target.value) })} style={{ ...f, width: 60 }} /> min before</label>
          <button className="pill" data-active="true" onClick={() => save(edit)}>Save</button>
          <button className="pill" onClick={() => setEdit(null)}>Cancel</button>
          {err && <small style={{ color: "var(--danger)" }}>{err}</small>}
        </div>
      ) : <button className="pill" style={{ justifySelf: "start" }} onClick={() => setEdit({ kind: "study", label: "Study hour", weekday: 1, start: "17:00", lead_minutes: 30, active: true, link: "/s/school/revise" })}>＋ Add a rule</button>}
    </div>
  );
}

/** Phone notifications (ntfy), scheduled PC tasks and folder watches. */
export function DeskSettings() {
  const [d, setD] = useState<A | null>(null);
  const [topic, setTopic] = useState("");
  const [msg, setMsg] = useState("");
  const load = () => fetch("/api/desk").then((r) => r.json()).then((j) => { setD(j); setTopic((t) => t || j.push?.topic || ""); }).catch(() => {});
  useEffect(() => { queueMicrotask(load); }, []);
  const post = (b: object) => fetch("/api/desk", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }).then((r) => r.json());
  if (!d) return <div className="label">Loading…</div>;
  const f: React.CSSProperties = { height: 32, padding: "0 8px", borderRadius: 8, background: "var(--surface)", border: "1px solid var(--border)", color: "var(--text)" };
  const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return (
    <div style={{ display: "grid", gap: 16 }}>
      <section style={{ display: "grid", gap: 6 }}>
        <b>Phone notifications</b>
        <small className="label">Install the free ntfy app (iPhone or Android), tap +, and subscribe to the topic below. Reminders, review nudges, PC alerts and background-task results then arrive on your phone (not between {d.push.quiet.replace("-", " and ")}).</small>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
          <input value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="private topic name" style={{ ...f, width: 260 }} />
          <button className="pill" onClick={() => setTopic(`noesis-${crypto.randomUUID().slice(0, 13)}`)}>Make a private topic</button>
          <button className="pill" data-active="true" onClick={async () => { await post({ action: "push_settings", topic, on: true, quiet: d.push.quiet }); setMsg("Saved: on."); void load(); }}>Save and turn on</button>
          {d.push.on && <button className="pill" onClick={async () => { await post({ action: "push_settings", topic, on: false, quiet: d.push.quiet }); setMsg("Turned off."); void load(); }}>Turn off</button>}
          <button className="pill" disabled={!d.push.on} onClick={async () => { const r = await post({ action: "push_test" }); setMsg(r.sent ? "Test sent: check your phone." : `Not sent: ${r.why ?? r.status}`); }}>Send a test</button>
          <small className="label">{msg || (d.push.on ? "On" : "Off")}</small>
        </div>
        <small className="label">Anyone who knows the topic name can read these, so keep it random (Make a private topic).</small>
      </section>
      <section style={{ display: "grid", gap: 6 }}>
        <b>Scheduled PC tasks</b>
        <small className="label">Ask Apollo, e.g. &ldquo;every Friday at 5, back up my notes&rdquo;. They run on your PC while it&apos;s on (a missed time runs when it&apos;s next on that day). Ones with a risky command start switched off: only you can turn them on here.</small>
        {!d.schedules.length && <small className="label">None yet.</small>}
        {d.schedules.map((r: A) => (
          <div key={r.id} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", padding: 8, borderRadius: 8, background: "var(--surface)" }}>
            <b style={{ minWidth: 160 }}>{r.title}</b>
            <span className="label">{(r.days?.length ? r.days.map((x: number) => DAYS[x]).join(", ") : "every day")} at {r.time}{r.last_run_on ? ` · last ran ${r.last_run_on}` : ""}</span>
            <code style={{ fontSize: 11, flex: "1 1 220px", opacity: 0.8, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.kind === "apollo" ? `Apollo: ${r.prompt}` : r.command}</code>
            <label className="label" style={{ display: "flex", gap: 4 }}><input type="checkbox" checked={!!r.enabled} onChange={async (e) => { await post({ action: "schedule_toggle", id: r.id, enabled: e.target.checked }); void load(); }} />on</label>
            <button className="pill" onClick={async () => { await post({ action: "schedule_remove", id: r.id }); void load(); }}>Remove</button>
          </div>
        ))}
      </section>
      <section style={{ display: "grid", gap: 6 }}>
        <b>Watched folders</b>
        <small className="label">Ask Apollo to &ldquo;tell me when something new lands in Downloads&rdquo;.</small>
        {!d.folder_watches.length && <small className="label">None yet.</small>}
        {d.folder_watches.map((w: A) => (
          <div key={w.path} style={{ display: "flex", gap: 8, alignItems: "center" }}><code style={{ fontSize: 12 }}>{w.path}{w.pattern ? ` (${w.pattern})` : ""}</code><button className="pill" onClick={async () => { await post({ action: "watch_remove", path: w.path }); void load(); }}>Stop</button></div>
        ))}
      </section>
    </div>
  );
}
