// The PC's side of control: runs sessions, one-off commands ("open Spotify", "scroll down"), power, and the glow.
// Told what to do by Apollo on the Pi (line.mts), or directly when this PC is running everything itself.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { theMusic } from "./music.mts";
import { siteNamed, controlSettings, type MusicWant, type ControlSettings, type Step } from "../../src/core/control";
import { nowIso, type Store } from "../../src/core/store";
import { Agent } from "./agent.mts";
import { Hands, Overlay, WindowsApps, chord } from "./hands.mts";
import { homeAddresses, type Msg } from "./line.mts";
import { appIn, famous, Session, type Event } from "./session.mts";
import { system } from "./words.mts";
import { ask, Browser, browserPath, door, ready, rememberBrowser } from "./web.mts";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const norm = (s: string) => s.toLowerCase().replace(/^(?:the|my) /, "").trim();
const MEDIA: Record<string, number> = { play_pause: 179, next: 176, previous: 177, stop: 178, mute: 173, volume_up: 175, volume_down: 174 };
const BROWSER_APP = /^(apollo browser|electron)$/i;
const EXAM = [
  'It\'s Tuesday, 29 December 2026 at 16:10 in the UK.\nI\'ve opened deepquiz.example for you.\nREG: go on to the deep quiz site and do today\'s quiz\nSCREEN deepquiz.example · "Deep Quiz"\n[1 button "Open menu"]\n# DEEP QUIZ\n5 rounds · 25 seconds each · rarer answers score more\n[2 link "ARCHIVE"] [3 link "UNLIMITED"]\n[4 button "▼ START TODAY\'S QUIZ ▼"]',
  'SCREEN deepquiz.example · "Deep Quiz"\n[5 button "Open menu"]\nROUND 1 OF 5 · SCORE 0\n# Name a bird that can\'t fly\nthe clock starts in 3',
  'SCREEN deepquiz.example · "Deep Quiz"\n[6 button "Open menu"]\nROUND 1 OF 5 · SCORE 60\n# RARE\n+60 PTS\n[7 button "NEXT ROUND ▼"]',
];
/** What he has taught Apollo that matters to this job: about the same site or game, or about how jobs like this should go. */
export function rulesFor(goal: string, all: string[], names: string[]) {
  const site = siteNamed(goal, names), dull = /^(?:about|their|there|which|would|could|should|today|todays|daily|website|please|apollo|going|every|other)$/;
  const mine = new Set(norm(goal).split(" ").filter((w) => w.length > 4 && !dull.test(w)));
  const near = (t: string) => (site && siteNamed(t, [site]) !== null) || norm(t).split(" ").some((w) => mine.has(w)) || [...mine].some((w) => siteNamed(t, [w]) !== null);
  // a rule about another site stays with that site ("stop after each one" was for Farflung, not a dive against the clock)
  const other = (t: string) => { const n = siteNamed(t, names); return !!n && n !== site; };
  return all.filter((t) => t && !other(t) && (near(t) || /\brecaps?\b/i.test(t))).slice(-8);
}
type Opts = { store: Store; log: (...a: unknown[]) => void; emit: (e: Event & { session: string }) => void; tool: (name: string, args: unknown, ctx: { jobId: string | null; actor: string }) => Promise<unknown> };

export class PcControl {
  readonly hands = new Hands();
  readonly over = new Overlay();
  private session: { id: string; s: Session; apps: WindowsApps | null } | null = null;
  private spare: Agent | null = null;
  private spareTill = 0;
  /** When the glow was last wanted: it's closed when it hasn't been for a while, so it costs nothing while he's gaming. */
  private lit = 0;
  private set: ControlSettings = controlSettings(null);
  private setAt = 0;
  private apps: string[] = [];
  /** How long things took on this PC: read from the database when checking how it's going. No page contents, no names. */
  readonly health: Record<string, unknown> = {};
  constructor(private o: Opts) {
    this.over.onEvent = (e) => { if (e === "button" || e === "esc") this.session?.s.stop(e); if (e === "mouse") this.session?.s.stop("takeover"); };
  }

  async settings(fresh = false) {
    if (fresh || Date.now() - this.setAt > 60_000) { this.set = controlSettings((await this.o.store.get("settings", "control").catch(() => null))?.data); this.setAt = Date.now(); }
    return this.set;
  }
  private async learn(name: string, k: { site?: string; notes?: string }) {
    const row = await this.o.store.get("settings", "control").catch(() => null), known = { ...((row?.data?.known ?? {}) as Record<string, object>), [norm(name)]: { ...k, at: nowIso().slice(0, 10) } };
    const keep = Object.fromEntries(Object.entries(known).slice(-80)), data = { ...(row?.data ?? {}), known: keep };
    if (row) await this.o.store.update("settings", "control", { data, updated_at: nowIso() }); else await this.o.store.insert("settings", { id: "control", data });
    this.setAt = 0;
  }

  /** Has the slow-to-start things waiting: he's talking to Apollo, so he may be about to ask for something here. */
  warm() {
    this.spareTill = Date.now() + 30 * 60_000; this.lit = Date.now();
    if (!this.spare || !this.spare.alive()) { try { this.spare = new Agent(this.set.model, system({ windows: Hands.available() })); } catch (e) { this.o.log("control: no Claude here:", (e as Error).message); } }
    if (Hands.available()) { void this.hands.start().then(() => this.hands.do("front")).then(() => theMusic().warm()).catch((e) => { this.health.hands_error = (e as Error).message.slice(0, 200); }); void this.over.start(); }
  }
  /** Lets the waiting Claude go when nobody has wanted it for a while. */
  tidy() {
    if (this.session) { this.lit = Date.now(); return; }
    if (this.spare && Date.now() > this.spareTill) { this.spare.kill(); this.spare = null; }
    if (Date.now() - this.lit > 9 * 60_000) this.over.stop();
  }
  busy() { return !!this.session; }

  private shot = async (w: { h: number }) => {
    const { Monitor } = await import("node-screenshots"), jpeg = (await import("jpeg-js")).default;
    const r = await this.hands.do<{ x: number; y: number; w: number; hh: number }>("rect", { h: w.h }), { screens } = await this.hands.do<{ screens: { x: number; y: number; w: number; h: number }[] }>("screens");
    const cx = r.x + r.w / 2, cy = r.y + r.hh / 2, on = screens.find((s) => cx >= s.x && cx < s.x + s.w && cy >= s.y && cy < s.y + s.h) ?? screens[0];
    // the picture is in real pixels, the same as everything the helper says
    const rank = (list: { x: number; y: number }[], x: { x: number; y: number }) => [...list].sort((a, b) => a.x - b.x || a.y - b.y).indexOf(x), all = Monitor.all().map((m) => ({ m, x: m.x(), y: m.y() }));
    const pick = [...all].sort((a, b) => a.x - b.x || a.y - b.y)[Math.max(0, rank(screens, on))] ?? all[0]; if (!pick) return null;
    const img = await pick.m.captureImage(), raw = await img.toRaw(), k0 = img.width / on.w;
    const X = Math.max(0, Math.round((r.x - on.x) * k0)), Y = Math.max(0, Math.round((r.y - on.y) * k0)), W = Math.min(img.width - X, Math.round(r.w * k0)), H = Math.min(img.height - Y, Math.round(r.hh * k0)); if (W < 20 || H < 20) return null;
    const k = Math.max(1, W / 1100), nw = Math.round(W / k), nh = Math.round(H / k), out = Buffer.alloc(nw * nh * 4);
    for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) { const si = ((Y + Math.min(H - 1, Math.floor(y * k))) * img.width + X + Math.min(W - 1, Math.floor(x * k))) * 4, di = (y * nw + x) * 4; out[di] = raw[si]; out[di + 1] = raw[si + 1]; out[di + 2] = raw[si + 2]; out[di + 3] = 255; }
    return { jpeg: Buffer.from(jpeg.encode({ data: out, width: nw, height: nh }, 62).data).toString("base64"), width: nw, height: nh, x: on.x + X / k0, y: on.y + Y / k0, perPx: k / k0 };
  };
  private windowsApps() { return Hands.available() ? new WindowsApps(this.hands, this.over, this.shot) : null; }
  private startBrowser = async () => { const w = this.windowsApps(); if (w) await w.app("apollo browser"); };

  // ---- a whole session
  private async begin(m: Msg) {
    if (this.session) { this.session.s.stop("replaced"); this.session = null; }
    const set = await this.settings(); if (set.ok === "off") throw new Error("PC control is switched off in Noesis settings.");
    if (m.approved !== true) throw new Error("Reg has to say yes first.");
    const id = String(m.session), apps = this.windowsApps(), agent = this.spare?.alive() && this.spare.turns === 0 && this.spare.model === set.model ? this.spare : null; this.spare = agent ? null : this.spare;
    this.lit = Date.now();
    void this.over.start().then((ok) => { if (ok && this.session?.id === id) this.over.show("Apollo is in control"); });
    // straight into the app he means, or the one in front of him: the browser is only brought in if it's needed
    const goal = String(m.goal ?? "").slice(0, 2000), here = m.here === true, front = here && apps ? await this.hands.do<{ app: string }>("front").catch(() => null) : null;
    const app = here ? (front?.app && !BROWSER_APP.test(front.app) ? "front" : null) : apps ? appIn(goal, this.apps) : null;
    const rules = rulesFor(goal, (((await this.o.store.get("settings", "learned").catch(() => null))?.data?.items ?? []) as { text?: string }[]).map((x) => String(x?.text ?? "")), Object.keys(set.known));
    const web = new Browser({ start: this.startBrowser, onStop: (w) => s.stop(w), seen: () => s.readApp });
    const s: Session = new Session({
      goal, here, app, context: typeof m.context === "string" ? m.context : undefined, rules, model: set.model, web, win: apps, agent,
      known: { find: (n) => this.set.known[norm(n)] ?? null, names: () => Object.keys(this.set.known), learn: (n, k) => { void this.learn(n, k).catch(() => {}); } },
      log: this.o.log,
      emit: (e) => {
        if (e.state === "asking" || e.state === "waiting") this.over.show(e.state === "waiting" ? "Your turn, then tell Apollo to carry on" : "Apollo needs an answer from you");
        else if (e.state === "working") { if (!e.step) this.over.show("Apollo is in control"); }
        else { if (this.session?.id === id) { this.session = null; this.over.hide(); } this.note(e); }
        this.o.emit({ ...e, session: id });
      },
    });
    const stop = s.stop.bind(s); s.stop = (why?: string) => { if (apps) apps.halt = why ?? "asked"; stop(why); };
    this.session = { id, s, apps };
    void s.run().finally(() => { if (this.session?.id === id) { this.session = null; this.over.hide(); } void this.findBrowser(); });
    return { started: true, session: id };
  }
  /** Keeps how fast it went, and what it did, in his own action log. */
  private note(e: Extract<Event, { steps: string[] }>) {
    const s = e.stats, mid = (a: number[]) => (a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] : null);
    this.health.last = { state: e.state, seconds: e.seconds, turns: s.turns, actions: s.actions, model: s.model, first_ms: mid(s.first_ms), turn_ms: mid(s.turn_ms), at: nowIso() };
    void this.o.store.insert("action_log", { actor: "apollo", tool: "control_pc", table_name: null, row_id: null, before: null, after: { state: e.state, steps: e.steps.slice(0, 80), seconds: e.seconds, turns: s.turns, first_ms: mid(s.first_ms), turn_ms: mid(s.turn_ms) } }).catch(() => null);
    void this.o.store.insert("usage_log", { feature: "PC control", model: s.model || null, tokens_in: s.tokensIn, tokens_out: s.tokensOut, duration_ms: Math.round(e.seconds * 1000) }).catch(() => null);
  }
  /** Remember where the browser lives, so it can be opened straight away when it's closed. */
  private async findBrowser() { const d = door(); if (!d?.pid || browserPath() || !Hands.available()) return; const r = await this.hands.do<{ path: string }>("exe", { pid: d.pid }).catch(() => null); if (r?.path && /apollo.browser\.exe$/i.test(r.path)) rememberBrowser(r.path); }

  // ---- one thing at once
  private async site(url: string) { if (!(await ready(this.startBrowser))) return { ok: false, error: "Your browser didn't open." }; const r = await ask("open", { target: url, newTab: true, trusted: true }, 25_000); return r.status === 200 ? { ok: true } : { ok: false, error: String(r.json.error ?? "it didn't open") }; }
  private async open(what: string, as?: "site" | "app") {
    const n = norm(what), set = await this.settings(), k = set.known[n]?.site ?? (n === "noesis" ? process.env.NOESIS_SITE_URL ?? "noesis" : famous(n)), apps = this.windowsApps();
    if (/^(?:apollo )?browser$|^my browser$/.test(n)) { const ok = await ready(this.startBrowser); if (ok && apps) await apps.app("apollo browser").catch(() => null); return ok ? { ok: true } : { ok: false, error: "Your browser didn't open." }; }
    if (as !== "site" && apps && !(k && as !== "app")) { const r = await apps.app(what); if (r.ok || r.denied || as === "app") return r; }
    if (k) return this.site(k);
    if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(n)) return this.site(`https://${n}`);
    // a site by name: the browser's own search, and the result whose address has that name in it
    if (!(await ready(this.startBrowser))) return { ok: false, error: "Your browser didn't open." };
    const st = await ask("drive/start", { goal: what, approved: true }, 8000), session = String(st.json.session ?? ""); if (!session) return this.site(n);
    const r = await ask("drive/act", { session, actions: [{ type: "search", q: what }] }, 20_000), found = ((r.json.done as { results?: { url: string }[] }[] | undefined)?.[0]?.results ?? []), word = n.replace(/[^a-z0-9]/g, "");
    const hit = found.find((x) => { try { return new URL(x.url).hostname.replace(/^www\./, "").split(".")[0].replace(/[^a-z0-9]/g, "") === word; } catch { return false; } }) ?? found[0];
    if (hit) { const at = new URL(hit.url); const home = at.hostname.replace(/^www\./, "").split(".")[0].replace(/[^a-z0-9]/g, "") === word ? `${at.origin}/` : hit.url; await ask("drive/act", { session, actions: [{ type: "open", url: home }] }, 20_000); void this.learn(what, { ...set.known[n], site: home }).catch(() => {}); }
    await ask("drive/end", { session }, 3000); return { ok: true };
  }
  /** Something in front of him: the page if it's his browser, otherwise the window. */
  private async inFront(step: Step): Promise<{ ok: boolean; error?: string; needs?: unknown }> {
    const apps = this.windowsApps(), f = apps ? await apps.front() : null, act = step.do === "scroll" ? { type: "scroll", dir: step.dir } : step.do === "click" ? { type: "click", on: step.what } : step.do === "type" ? { type: "keys", text: step.text, enter: step.enter } : step.do === "key" ? { type: "key", keys: step.keys } : { type: (step as { how: string }).how };
    if (!apps || !f || BROWSER_APP.test(f.app)) {
      const st = await ask("drive/start", { goal: step.do === "type" ? step.text : step.do === "click" ? `click ${step.what}` : step.do, here: true, approved: true }, 10_000), session = String(st.json.session ?? "");
      if (!session) return { ok: false, error: st.status === 404 ? "Your browser needs its update first." : String(st.json.error ?? "I can't reach your browser.") };
      const r = await ask("drive/act", { session, actions: [act] }, 15_000); await sleep(350); await ask("drive/end", { session }, 3000);
      return (r.json.done as { ok: boolean; error?: string; needs?: unknown }[] | undefined)?.[0] ?? { ok: false, error: String(r.json.error ?? "that didn't work") };
    }
    if (step.do === "nav") return { ok: false, error: "That only works in your browser." };
    const page = step.do === "click" ? await apps.see({}) : null; void page;
    const r = await apps.act(act as never); this.over.hide(); return r;
  }
  private async quick(steps: Step[]) {
    const out: { ok: boolean; error?: string; needs?: unknown }[] = [];
    for (const s of steps.slice(0, 8)) {
      try {
        if (s.do === "open") out.push(await this.open(s.what, s.as));
        else if (s.do === "url") out.push(await this.site(s.url));
        else if (s.do === "media") { await this.hands.do("media", { char: MEDIA[s.key], times: s.times ?? 1 }); out.push({ ok: true }); }
        else if (s.do === "volume") { await this.hands.do("media", { char: MEDIA.volume_down, times: 50 }, 12_000); if (s.to > 1) await this.hands.do("media", { char: MEDIA.volume_up, times: Math.round(s.to / 2) }, 12_000); out.push({ ok: true }); }
        else if (s.do === "window") {
          if (s.how === "desktop") { await this.hands.do("desktop"); out.push({ ok: true }); continue; }
          const apps = this.windowsApps(); if (!apps) { out.push({ ok: false, error: "That needs Windows." }); continue; }
          if (s.what) { const open = (await apps.list()).find((w) => norm(`${w.app} ${w.title}`).includes(norm(s.what!))); if (!open) { out.push({ ok: false, error: `${s.what} isn't open.` }); continue; } await this.hands.do("arrange", { h: open.h, how: s.how }); } else { const f = await apps.front(); if (f) await this.hands.do("arrange", { h: f.h, how: s.how }); }
          out.push({ ok: true });
        } else if (s.do === "nav" && !["back", "forward", "reload"].includes(s.how)) {
          const keys = { newtab: "ctrl+t", closetab: "ctrl+w", nexttab: "ctrl+tab", prevtab: "ctrl+shift+tab", reopen: "ctrl+shift+t" }[s.how as "newtab"], apps = this.windowsApps(), f = await apps?.front();
          if (!f || !/browser|chrome|edge|firefox|opera|electron/i.test(f.app)) await apps?.app("apollo browser"); await this.hands.do("chord", { codes: chord(keys)!, times: 1 }); this.over.hide(); out.push({ ok: true });
        } else if (s.do === "key" && /printscreen/.test(s.keys)) { await this.hands.do("chord", { codes: chord(s.keys)!, times: 1 }); out.push({ ok: true }); }
        else out.push(await this.inFront(s));
      } catch (e) { this.o.log("control: quick:", s.do, (e as Error).message); out.push({ ok: false, error: (e as Error).message.replace(/^SAY /, "") }); }
    }
    return { done: out };
  }

  /** Playing something, and pause, skip and "what's this?". */
  private async music(m: Msg) {
    if (m.what === "play") {
      const want = m.want as MusicWant;
      if ((await this.o.store.get("settings", "main").catch(() => null))?.data?.music_service === "spotify") { const r = (await this.o.tool("music_play", { query: want.q }, { jobId: null, actor: "apollo" })) as { played?: boolean; why?: string; track?: string }; return { ok: !!r.played, what: r.track, why: r.why }; }
      const r = await theMusic().play(want, m.speaker === true);
      void this.o.store.insert("action_log", { actor: "apollo", tool: "music", table_name: null, row_id: null, before: null, after: { want, ok: r.ok, what: r.what, why: r.why, ms: r.ms, trace: r.trace } }).catch(() => null); return { ok: r.ok, what: r.what, why: r.why, now: r.now, at: r.at };
    }
    if (m.what === "move") { const r = await theMusic().move(m.on === "pc" ? "pc" : "speaker"); void this.o.store.insert("action_log", { actor: "apollo", tool: "music", table_name: null, row_id: null, before: null, after: { move: m.on, ...r } }).catch(() => null); return { ok: r.ok, why: r.ok ? undefined : m.on === "pc" ? "I couldn't switch it back to your PC." : "Apple Music can't see my speaker at the moment." }; }
    if (m.what === "now") return { ok: true, now: await theMusic().now() };
    return theMusic().press(m.what as "pause");
  }
  private async power(how: string) {
    if (how === "sleep") { setTimeout(() => void this.hands.do("sleep", {}, 5000).catch(() => {}), 400); return { ok: true }; }
    if (how === "lock") { await this.hands.do("lock"); return { ok: true }; }
    if ((how === "off" || how === "restart") && process.platform === "win32") { const { spawn } = await import("node:child_process"); spawn("shutdown.exe", [how === "off" ? "/s" : "/r", "/t", "8", "/c", "Apollo: you asked for this"], { windowsHide: true, stdio: "ignore" }).on("error", () => {}); return { ok: true }; }
    return { ok: false };
  }

  /** What the Pi needs to know about this PC: its network address (to wake it) and what's installed (to know what he means). */
  async hello() {
    if (Hands.available() && !this.apps.length) this.apps = await this.hands.do<{ apps: { name: string }[] }>("apps", {}, 20_000).then((r) => r.apps.map((a) => a.name).filter((n) => n && n.length < 60 && !/uninstall|readme|website|release notes/i.test(n)).slice(0, 500)).catch(() => []);
    return { do: "hello", host: hostname(), apps: this.apps, home: homeAddresses(), busy: !!this.session };
  }
  /** Tries each part once after starting, so a problem shows up in the relay's own status rather than when he needs it. */
  async check() {
    const h = this.health, t = async (n: string, f: () => Promise<unknown>) => { const a = Date.now(); try { const v = await f(); h[n] = { ok: true, ms: Date.now() - a, ...(v && typeof v === "object" ? v : {}) }; } catch (e) { h[n] = { ok: false, ms: Date.now() - a, error: (e as Error).message.slice(0, 200) }; } };
    if (Hands.available()) {
      await t("hands", async () => { await this.hands.start(); return this.hands.do("ping"); });
      await t("windows", async () => ({ n: (await this.hands.do<{ windows: unknown[] }>("tops")).windows.length }));
      await t("reading", async () => { const f = await this.hands.do<{ h: number }>("front"); const r = await this.hands.do<{ rows: unknown[] }>("read", { h: f.h }, 9000); return { rows: r.rows.length }; });
      await t("glow", async () => { if (!(await this.over.start())) throw new Error(this.over.err || "didn't start"); return { startedIn: this.over.startedIn }; });
      await t("music", async () => ({ playing: !!(await theMusic().now()) }));
      await t("network", async () => this.hands.do("network", {}, 20_000));
      await t("apps", async () => ({ n: ((await this.hello()).apps as string[]).length }));
    }
    await t("browser", async () => { const d = door(); if (!d) return { open: false }; const r = await ask("drive/end", { session: "check" }, 3000); return { open: true, control: r.status === 200 }; });
    // three made-up screens, to see how quickly and how well Claude answers in the language it has to use. Once for each version of the instructions.
    const sys = system({ windows: true }), mark = createHash("sha1").update(sys).digest("hex").slice(0, 10), file = join(import.meta.dirname, "..", ".sandbox", "control", "exam.json"), was = (() => { try { return JSON.parse(readFileSync(file, "utf8")); } catch { return null; } })();
    if (was?.mark === mark) h.claude = was.result;
    else await t("claude", async () => {
      const a = new Agent("haiku", sys), said: string[] = [], first: number[] = [], whole: number[] = []; let model = "";
      try { for (const q of EXAM) { const r = await a.turn(q, () => {}, null, 40_000); if (r.error) throw new Error(r.error); said.push(r.text.slice(0, 300)); first.push(r.firstMs); whole.push(r.ms); model = r.model; } } finally { a.kill(); }
      return { first_ms: first, turn_ms: whole, model, said };
    });
    if (was?.mark !== mark && (h.claude as { ok?: boolean })?.ok) try { mkdirSync(join(file, ".."), { recursive: true }); writeFileSync(file, JSON.stringify({ mark, result: h.claude })); } catch { /* it'll sit it again next time */ }
    this.o.log("control check:", Object.entries(h).filter(([, v]) => v && typeof v === "object" && "ok" in (v as object)).map(([k, v]) => `${k} ${(v as { ok: boolean }).ok ? `${(v as { ms: number }).ms}ms` : "FAILED"}`).join(", "));
    void this.findBrowser(); if (!this.session && Date.now() - this.lit > 60_000) this.over.stop();
  }

  async handle(m: Msg): Promise<unknown> {
    switch (m.do) {
      case "start": return this.begin(m);
      case "quick": return this.quick((m.steps ?? []) as Step[]);
      case "say": this.session?.s.say(String(m.text ?? "").slice(0, 1000)); return { ok: !!this.session };
      case "answer": if (this.session?.s.asking() === "yes") { this.session.s.answer(m.yes === true); return { ok: true }; } if (this.session) { this.session.s.say(String(m.text ?? (m.yes === true ? "yes" : "no"))); return { ok: true }; } return { ok: false };
      case "stop": if (this.session) { this.session.s.stop("asked"); return { ok: true }; } await ask("drive/stop", {}, 1500).catch(() => null); return { ok: false };
      case "warm": this.warm(); return { ok: true };
      case "music": return this.music(m);
      case "power": return this.power(String(m.how));
      case "hello": return this.hello();
      case "tool": return this.o.tool(String(m.tool), m.args, { jobId: (m.job_id as string | null) ?? null, actor: String(m.actor ?? "apollo") });
      case "ping": return { ok: true, busy: !!this.session };
      default: throw new Error(`the PC doesn't know "${String(m.do)}"`);
    }
  }
  quit() { theMusic().stop(); this.spare?.kill(); this.hands.stop(); this.over.stop(); }
}
