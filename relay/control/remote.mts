// Apollo's side of PC control (on the Pi, or on the PC when it's running everything itself): takes what Reg says or types,
// gets his yes, wakes the PC if it's asleep, passes his words on while it works, and tells him how it went.
import { randomUUID } from "node:crypto";
import { createSocket } from "node:dgram";
import { controlSettings, forSession, niceName, pcIntent, plainAsk, type ControlSettings, type Intent } from "../../src/core/control";
import { nowIso, type Row, type Store } from "../../src/core/store";
import { homeAddresses, Line, listen, type Msg } from "./line.mts";
import type { Event, Need } from "./session.mts";

type SessionEvent = Event & { session: string };
/** Where the answers go: out loud, or into the chat he typed in. */
export type Sink = { kind: "voice" | "chat"; step(s: string): void; say(t: string): void; ask(t: string): void; end(t: string): void; /** He's said something new, and the rest goes there instead. */ passed?(): void };
export type Heard = { say: string; routine?: "home" | "bed"; extra?: Record<string, unknown>; /** The rest arrives through the sink. */ more?: boolean };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const pick = (a: string[]) => a[Math.floor(Math.random() * a.length)];
const ONLINE_MS = 45_000;

/** "Wake up" for a sleeping PC: its network card listens for its own address repeated sixteen times. */
export function wake(macs: string[], last: string[] = []) {
  const s = createSocket("udp4"), to = new Set(["255.255.255.255", ...last]);
  for (const a of homeAddresses()) { const ip = a.address.split(".").map(Number), m = a.netmask.split(".").map(Number); to.add(ip.map((x, i) => (x & m[i]) | (~m[i] & 255)).join(".")); }
  const packets = macs.map((x) => x.replace(/[^0-9a-f]/gi, "")).filter((x) => x.length === 12 && !/^0+$/.test(x)).map((x) => Buffer.concat([Buffer.alloc(6, 0xff), ...Array.from({ length: 16 }, () => Buffer.from(x, "hex"))]));
  if (!packets.length) { s.close(); return false; }
  s.on("error", () => {});
  s.bind(() => { try { s.setBroadcast(true); } catch { /* still worth a try */ } let n = 0; const go = () => { for (const p of packets) for (const h of to) for (const port of [9, 7]) s.send(p, port, h, () => {}); if (++n < 4) setTimeout(go, 250); else setTimeout(() => s.close(), 300); }; go(); });
  return true;
}

/** The PC, over the direct line if there is one, otherwise through the database. */
export class Pc {
  line: Line | null = null;
  apps = new Set<string>();
  private wol: { mac: string[]; ip: string[] } = { mac: [], ip: [] };
  private up: (() => void)[] = [];
  constructor(private store: Store, private log: (...a: unknown[]) => void, readonly local: { handle(m: Msg): Promise<unknown> } | null, private onEvent: (e: SessionEvent) => void) {}
  /** Opens the Pi's end of the direct line. */
  open() {
    void this.store.get("settings", "control_pc").then((r) => { if (r?.data) { this.wol = { mac: r.data.mac ?? [], ip: r.data.ip ?? [] }; this.apps = new Set((r.data.apps ?? []) as string[]); } }).catch(() => {});
    return listen({ log: this.log, joined: (l) => { this.line?.close(); this.line = l; this.log("the PC is on the direct line"); }, left: (l) => { if (this.line === l) { this.line = null; this.log("the PC has gone from the direct line"); } }, on: (m) => this.take(m) });
  }
  async take(m: Msg) {
    if (m.do === "event") { this.onEvent(m.event as SessionEvent); return; }
    if (m.do === "hello") {
      const home = (m.home ?? []) as { address: string; mac: string }[]; this.apps = new Set(((m.apps ?? []) as string[]).map((a) => plainAsk(a)).filter(Boolean)); this.wol = { mac: home.map((h) => h.mac), ip: home.map((h) => h.address) };
      const data = { host: m.host, mac: this.wol.mac, ip: this.wol.ip, apps: [...this.apps] };
      await this.store.insert("settings", { id: "control_pc", data }).catch(() => null);
      for (const f of this.up.splice(0)) f();
    }
  }
  /** It's on, but its helper is from before any of this. */
  outdated = false;
  async online() {
    this.outdated = false; if (this.local || this.line?.open) return true;
    const r = (await this.store.list("relay_status", { limit: 50 }).catch(() => [] as Row[])).find((r) => r.info?.platform === "win32" && Date.now() - Date.parse(r.last_heartbeat) < ONLINE_MS);
    this.outdated = !!r && !r.info?.control; return !!r;
  }
  async ask<T = Record<string, unknown>>(m: Msg, ms = 30_000): Promise<T> {
    if (this.local) return (await this.local.handle(m)) as T;
    if (this.line?.open) return this.line.ask<T>(m, ms);
    const job = await this.store.insert("jobs", { kind: "pc", status: "queued", ui_actions: [], output: null, input: { line: m } });
    for (const end = Date.now() + ms; Date.now() < end;) { await sleep(300); const j = await this.store.get("jobs", job.id).catch(() => null); if (j?.status === "done") return (j.output?.result ?? {}) as T; if (j?.status === "error") throw new Error(String(j.error ?? "the PC couldn't do it")); }
    await this.store.update("jobs", job.id, { status: "error", error: "timed out", finished_at: nowIso() }).catch(() => null); throw new Error("Your PC didn't answer.");
  }
  tell(m: Msg) { if (this.local) void this.local.handle(m).catch(() => {}); else if (this.line?.open) this.line.tell(m); }
  canWake() { return this.wol.mac.length > 0; }
  /** Wakes it and waits for it to come back. */
  async wake(ms = 120_000) {
    if (!wake(this.wol.mac, this.wol.ip)) return false;
    let back = false; const came = new Promise<void>((r) => this.up.push(() => { back = true; r(); }));
    for (const end = Date.now() + ms; Date.now() < end && !back;) { await Promise.race([came, sleep(4000)]); if (back || this.line?.open || (Date.now() > end - ms + 12_000 && await this.online())) return true; if (Date.now() < end - ms / 2) wake(this.wol.mac, this.wol.ip); }
    return back;
  }
}

const words = (t: string) => t.toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z' ]+/g, " ").replace(/\b(?:apollo|please|thanks|thank you|um|uh|oh|well|mate|then)\b/g, " ").replace(/\s+/g, " ").trim();
const AGREE = /^(?:(?:yes|yeah|yep|yup|sure|ok|okay|allow|allowed|allow it|allow that|go on|go ahead|go for it|do it|do that|press it|send it|that's fine|sounds good|definitely|of course|just this once|just once|this time|once)(?: |$))+$/;
const REFUSE = /^(?:(?:no|nope|nah|don't|do not|deny|cancel|cancel it|cancel that|stop|leave it|don't do it|don't do that|never ?mind|not now|no thanks)(?: |$))+$/;
const ALWAYS = /\b(?:always|every time|don't ask(?: me)?(?: again)?|stop asking)\b/;
const OLD_PC = "Your PC's helper needs its update before I can do that. The steps are in Noesis, under Settings.";
const RISKY = new Set(["money", "remove", "install", "account", "run", "carry"]);

type Live = { id: string; goal: string; state: "working" | "asking" | "waiting"; text: string; need: Need | null; step: string; sink: Sink; began: number };
export class Control {
  readonly pc: Pc;
  private live: Live | null = null;
  private recent: { goal: string; text: string; at: number } | null = null;
  private want: { goal: string; here: boolean; context?: string; at: number; sink: Sink } | null = null;
  private off: { how: "off" | "restart"; at: number } | null = null;
  private set: ControlSettings = controlSettings(null);
  private setAt = 0;
  constructor(private o: { store: Store; log: (...a: unknown[]) => void; local?: { handle(m: Msg): Promise<unknown> } | null; speaker?: (path: string, body?: object) => Promise<unknown> }) { this.pc = new Pc(o.store, o.log, o.local ?? null, (e) => this.event(e)); void this.settings(); }
  busy() { return !!this.live; }
  /** It has asked him something and his next words are the answer. */
  asking() { return !!this.want || !!this.off || (!!this.live && this.live.state !== "working"); }

  async settings() { if (Date.now() - this.setAt > 20_000) { this.set = controlSettings((await this.o.store.get("settings", "control").catch(() => null))?.data); this.setAt = Date.now(); } return this.set; }
  /** Only from his own words or click. */
  private async allow(ok: ControlSettings["ok"]) { const row = await this.o.store.get("settings", "control").catch(() => null), data = { ...(row?.data ?? {}), ok }; if (row) await this.o.store.update("settings", "control", { data, updated_at: nowIso() }); else await this.o.store.insert("settings", { id: "control", data }); this.set = controlSettings(data); this.setAt = Date.now(); }

  /** After a restart nothing is going on, whatever the site was last told. */
  fresh() { this.shown = ""; this.show(); }
  // ---- what the site shows
  private shown = ""; private showing: NodeJS.Timeout | null = null;
  private show() {
    const l = this.live, data = l ? { state: l.state, goal: l.goal.slice(0, 200), step: l.step, text: l.state === "working" ? "" : l.text, need: l.need ? { kind: l.need.kind, what: l.need.what } : null, at: nowIso() } : this.want && Date.now() - this.want.at < 90_000 ? { state: "consent", goal: this.want.goal.slice(0, 200), at: nowIso() } : { state: "off", at: nowIso() };
    const key = JSON.stringify({ ...data, at: 0 }); if (key === this.shown) return; this.shown = key;
    if (this.showing) clearTimeout(this.showing); this.showing = setTimeout(() => void this.o.store.insert("settings", { id: "control_now", data }).catch(() => null), 250);
  }
  private mode(on: boolean) { void this.o.speaker?.("/control", { on })?.catch?.(() => {}); }

  // ---- news from the PC
  event(e: SessionEvent) {
    const l = this.live; if (!l || e.session !== l.id) return;
    if (e.state === "working") { l.state = "working"; l.need = null; if (e.step) { l.step = e.step; l.sink.step(e.step); } if (e.say) l.sink.say(e.say); return this.show(); }
    if (e.state === "asking" || e.state === "waiting") { l.state = e.state; l.text = e.text; l.need = e.state === "asking" ? e.need ?? null : null; l.sink.ask(e.text); return this.show(); }
    this.live = null; this.mode(false); this.recent = { goal: l.goal, text: e.text, at: Date.now() };
    this.o.log(`control: ${e.state} in ${e.seconds}s, ${e.stats.turns} turns, ${e.stats.actions} actions`);
    l.sink.end(e.text); this.show();
  }

  /** Starts a session, waking the PC first if it's asleep. What to say straight away comes back; the rest goes to the sink. */
  private async begin(w: { goal: string; here: boolean; context?: string }, sink: Sink): Promise<Heard> {
    const id = randomUUID(); this.want = null;
    if (this.live) { this.live.sink.end("Okay, leaving that."); this.live = null; }
    const live: Live = this.live = { id, goal: w.goal, state: "working", text: "", need: null, step: "", sink, began: Date.now() }; this.show();
    const start = () => this.pc.ask({ do: "start", session: id, goal: w.goal, here: w.here, ...(w.context ? { context: w.context } : {}), approved: true }, 20_000);
    const failed = (e: unknown) => { if (this.live !== live) return; this.live = null; this.mode(false); this.show(); sink.end((e as Error).message.replace(/^SAY /, "") || "That didn't work, sorry."); };
    if (await this.pc.online()) { this.mode(true); void start().catch(failed); return { say: pick(["On it.", "Yep, on it.", "Okay, on it.", "Sure, doing that now."]), more: true }; }
    if (!this.pc.canWake()) { this.live = null; this.show(); return { say: "Your PC's off, so I can't get to it just now." }; }
    void this.pc.wake().then(async (up) => { if (this.live !== live) return; if (!up) throw new Error("I tried to wake your PC, but it isn't answering. It may be fully off."); this.mode(true); await sleep(800); await start(); }).catch(failed);
    return { say: "Your PC's asleep, so I'm waking it up first.", more: true };
  }
  /** His yes to being in control at all: every time, unless he's said always. */
  private async consent(w: { goal: string; here: boolean; context?: string }, sink: Sink, sure = false): Promise<Heard> {
    const set = await this.settings();
    if (set.ok === "off") return { say: "PC control's switched off in your Noesis settings." };
    if (await this.pc.online() && this.pc.outdated) return { say: OLD_PC };
    if (set.ok === "always" && !sure) return this.begin(w, sink);
    const first = !(await this.o.store.get("settings", "control").catch(() => null))?.data?.asked;
    this.want = { ...w, at: Date.now(), sink }; this.show();
    if (sure && set.ok === "always") return { say: `Shall I take control of your PC to ${w.goal.replace(/^(?:please )?(?:to )?/i, "").replace(/[.?!]+$/, "").slice(0, 160)}?` };
    if (first) { const row = await this.o.store.get("settings", "control").catch(() => null); void (row ? this.o.store.update("settings", "control", { data: { ...row.data, asked: true } }) : this.o.store.insert("settings", { id: "control", data: { asked: true } })).catch(() => null); }
    return { say: first ? "That means taking control of your PC for a bit. I'd still stop and ask before buying, sending, deleting, installing or signing in to anything. Say yes for just this once, or always and I won't ask again." : "Shall I take control for that? Yes, or always." };
  }

  /** What he said or typed. Returns null when it's an ordinary question for Apollo. */
  async hear(text: string, sink: Sink, o: { context?: () => Promise<string> } = {}): Promise<Heard | null> {
    const t = words(text), voice = sink.kind === "voice";
    // his answer about starting at all
    if (this.want && Date.now() - this.want.at < 90_000 && !this.live) {
      const w = this.want;
      if (REFUSE.test(t)) { this.want = null; this.show(); return { say: pick(["No worries.", "Okay, I'll leave it."]) }; }
      if (ALWAYS.test(t) && t.split(" ").length < 9 && !/\bnever|not\b/.test(t)) { await this.allow("always"); return this.begin(w, sink); }
      if (AGREE.test(t)) return this.begin(w, sink);
      this.want = null; this.show();
    }
    if (this.off && Date.now() - this.off.at < 60_000) { const w = this.off; this.off = null; if (/\ballow\b/.test(t) || (!voice && AGREE.test(t))) { await this.pc.ask({ do: "power", how: w.how }).catch(() => null); return { say: w.how === "off" ? "Okay, shutting it down." : "Okay, restarting it." }; } if (AGREE.test(t)) { this.off = { ...w, at: Date.now() }; return { say: "Say allow if you're sure, in case something's unsaved." }; } if (REFUSE.test(t)) return { say: "Okay, leaving it on." }; }

    const l = this.live, over = (x: Live) => { if (x.sink !== sink) { x.sink.passed?.(); x.sink = sink; } };
    if (l) {
      if (forSession(text, { busy: true }) === "stop" && (!l.need || /\b(?:stop|cancel|abort|quit|enough|control)\b/.test(t))) { over(l); this.halt(); return { say: "", more: true }; }
      if (l.state === "asking" && l.need) {
        const yes = AGREE.test(t), no = REFUSE.test(t);
        if (yes && RISKY.has(l.need.kind) && voice && !/\ballow\b/.test(t)) return { say: "That one's a bit risky, so say allow if you're sure." };
        if (yes || no) { over(l); l.state = "working"; l.need = null; this.show(); await this.pc.ask({ do: "answer", yes }, 8000).catch(() => null); return { say: yes ? pick(["Okay.", "Right, doing it."]) : "Okay, I won't.", more: true }; }
      } else if (l.state !== "working") { over(l); l.state = "working"; this.show(); await this.pc.ask({ do: "answer", text }, 8000).catch(() => null); return { say: pick(["Okay.", "Got it."]), more: true }; }
    }
    const recent = !!this.recent && Date.now() - this.recent.at < 3 * 60_000, set = await this.settings();
    const intent = pcIntent(text, { busy: !!l, recent, music: Date.now() - this.musicAt < 3 * 3600_000, sites: Object.keys(set.known), known: (n) => (this.pc.apps.has(n) || [...this.pc.apps].some((a) => a.startsWith(`${n} `) && n.length > 3) ? "app" : set.known[n] ? "site" : null) });
    if (intent?.kind === "routine") return this.routine(intent.which);
    if (intent?.kind === "power") return this.power(intent.how);
    if (intent?.kind === "music") return this.music(intent, sink);
    if (l && intent?.kind !== "quick") { if (forSession(text, { busy: true }) === "more") { over(l); void this.pc.ask({ do: "say", text }, 8000).catch(() => null); return { say: pick(["Okay.", "Got it."]), more: true }; } return null; }
    if (intent?.kind === "goal") return this.consent({ goal: intent.goal, here: intent.here, ...(o.context ? { context: await o.context().catch(() => "") } : {}) }, sink);
    if (intent?.kind === "quick") {
      if (!(await this.pc.online())) { if (!this.pc.canWake()) return { say: "Your PC's off just now." }; void this.pc.wake().then(async (up) => { if (!up) return sink.end("I couldn't wake your PC. It may be fully off."); await sleep(1500); await this.pc.ask({ do: "quick", steps: intent.steps }, 60_000); }).catch(() => {}); return { say: "Your PC's asleep. I'll wake it and open that." , more: true }; }
      if (this.pc.outdated) return { say: OLD_PC };
      const run = this.pc.ask<{ done?: { ok: boolean; error?: string; needs?: unknown }[] }>({ do: "quick", steps: intent.steps }, 60_000).then(async (r) => {
        const bad = r.done?.find((d) => !d.ok); if (!bad) return "";
        if (bad.needs) { const b = await this.consent({ goal: text, here: true }, sink); return b.say; }      // one of the stops: do it properly, where he can be asked
        return bad.error ? `Hmm. ${bad.error}` : "Hmm, that didn't work.";
      }, (e) => (e as Error).message);
      // if it fails straight away say so instead of saying it's done
      const soon = await Promise.race([run, sleep(intent.say ? 260 : 900).then(() => null)]);
      if (soon !== null) return { say: soon || intent.say };
      void run.then((x) => { if (x) sink.end(x); }); return { say: intent.say };
    }
    if (recent && !l && forSession(text, { busy: false }) === "more") { const r = this.recent!; return this.consent({ goal: text, here: true, context: `He asked you to: ${r.goal}. You did it and told him: ${r.text}` }, sink); }
    return null;
  }

  // ---- music
  private musicAt = 0;
  private async music(i: Extract<Intent, { kind: "music" }>, sink: Sink): Promise<Heard> {
    type Got = { ok: boolean; why?: string; what?: string; at?: string; now?: { title: string; artist: string; state: string } | null };
    const room = async () => ((await this.o.speaker?.("/status").catch(() => null)) as { music?: { ready?: boolean; playing?: boolean } } | null | undefined)?.music, here = async () => (await room())?.ready === true, arrives = async () => { for (let n = 0; n < 12; n++) { if ((await room())?.playing) return true; await sleep(500); } return false; };      // is the speaker in his room ready for music?
    const ask = (body: object, ms: number) => this.pc.ask<Got>({ do: "music", ...body }, ms), on = await this.pc.online();
    if (i.do === "play") {
      const name = i.want.q.replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/'[A-Z]\b/g, (c) => c.toLowerCase()).replace(/ (By|The|Of|And|To|In|A|On) /g, (c) => c.toLowerCase()), called = i.want.loose ? name : i.want.kind === "playlist" ? `${name} playlist` : name;
      const go = async () => ask({ what: "play", want: i.want, speaker: await here() }, 75_000).then(async (r) => { if (r.ok) this.musicAt = Date.now(); return r.ok ? r.at === "pc" && !(await arrives()) ? "It's on your PC. Apple Music can't see my speaker at the moment." : "" : r.why ?? "That didn't play."; }, (e) => (e as Error).message);
      if (!on) { if (!this.pc.canWake()) return { say: "Your PC's off, and that's where the music is." }; void this.pc.wake().then(async (up) => { if (!up) return sink.end("I couldn't wake your PC."); await sleep(2500); const x = await go(); if (x) sink.end(x); }).catch(() => {}); return { say: `Waking your PC up, then I'll put ${called} on.`, more: true }; }
      if (this.pc.outdated) return { say: OLD_PC };
      void go().then((x) => { if (x) sink.end(x); else sink.passed?.(); }); return { say: pick([`${called}, coming up.`, `Putting ${called} on.`]), more: true };
    }
    if (!on) return { say: "Your PC's off, so nothing's playing." };
    if (i.do === "now") { const r = await ask({ what: "now" }, 10_000).catch(() => null), n = r?.now; if (n?.title) this.musicAt ||= Date.now(); return { say: !r ? "I can't tell, your PC isn't answering." : !n?.title ? "Nothing's playing." : `${n.title}${n.artist ? ` by ${n.artist.split(" — ")[0]}` : ""}${n.state === "Paused" ? ", but it's paused" : ""}.` }; }
    if (i.do === "move") { if (i.on === "speaker" && !(await here())) return { say: "My speaker isn't set up for music yet." }; void ask({ what: "move", on: i.on }, 30_000).then(async (r) => { if (!r.ok && !(i.on === "speaker" && await arrives())) sink.end(r.why ?? "That didn't work."); }, (e) => sink.end((e as Error).message)); return { say: i.on === "pc" ? "Moving it to your PC." : "Bringing it over here." }; }
    const r = await ask({ what: i.do }, 10_000).catch((e) => ({ ok: false, why: (e as Error).message }) as Got); if (r.ok) this.musicAt = Date.now();
    if (r.ok) return { say: "" }; return { say: i.do === "resume" && /nothing/i.test(r.why ?? "") ? "There's nothing to carry on with. Who do you want on?" : r.why ?? "That didn't work." };
  }

  // ---- power and routines
  async power(how: "wake" | "sleep" | "lock" | "off" | "restart"): Promise<Heard> {
    const on = await this.pc.online();
    if (how === "wake") { if (on) return { say: "It's already on." }; if (!this.pc.canWake()) return { say: "I don't know how to wake it yet. It needs to be on once with my new update, then I'll have what I need." }; void this.pc.wake(60_000); return { say: "Waking it up now." }; }
    if (!on) return { say: "It's off already." };
    if (this.pc.outdated) return { say: OLD_PC };
    if (how === "off" || how === "restart") { this.off = { how, at: Date.now() }; return { say: `${how === "off" ? "Shut your PC down" : "Restart your PC"}? Anything unsaved would go, so say allow if you're sure.${how === "off" ? " Or I can just put it to sleep." : ""}` }; }
    await this.pc.ask({ do: "power", how }, 6000).catch(() => null); return { say: how === "sleep" ? "Night night, PC." : "Locked." };
  }
  private async routine(which: "home" | "bed"): Promise<Heard> {
    const on = await this.pc.online() && !this.pc.outdated, set = await this.settings();
    if (which === "bed") return { say: "", routine: "bed", extra: { pc_is_on: on } };
    const steps = set.home.map((what) => ({ do: "open" as const, what })), names = set.home.map((x) => (/browser/.test(x) ? "your browser" : niceName(x))), list = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0];
    if (on) void this.pc.ask({ do: "quick", steps }, 90_000).catch((e) => this.o.log("home routine:", (e as Error).message));
    else if (this.pc.canWake()) void this.pc.wake(4 * 60_000).then(async (up) => { if (up) { await sleep(2500); await this.pc.ask({ do: "quick", steps }, 90_000); } }).catch(() => {});
    const hi = pick(["Hey, welcome back.", "Welcome home.", "Hey Reg, you're back."]);
    if (this.pc.outdated) return { say: `${hi} Your PC's helper needs its update before I can open things on it.`, routine: "home", extra: { pc: "on, but its helper needs updating before Apollo can open anything on it" } };
    const say = on ? `${hi} I'm opening ${list} for you.` : this.pc.canWake() ? `${hi} I'm waking your PC up, and I'll open ${list}.` : hi;
    return { say, routine: "home", extra: { pc: on ? `on, and opening ${list} right now` : this.pc.canWake() ? `was asleep: it's waking up and will open ${list} by itself` : "off, and it can't be woken yet" } };
  }

  /** Everything stops, whatever it was in the middle of. False if nothing was going on. */
  halt() {
    const l = this.live; this.want = null;
    if (!l) { this.show(); this.pc.tell({ do: "stop" }); return false; }
    void this.pc.ask({ do: "stop" }, 5000).catch(() => null).then(async () => { await sleep(1500); if (this.live === l) { this.live = null; this.mode(false); this.show(); l.sink.end("Okay, I've stopped."); } });
    return true;
  }
  /** Started by Apollo itself, from something Reg asked for. Same yes, same stops. sure: it's been reading things other people wrote, so Reg is asked even if he's said "always". */
  async fromApollo(goal: string, here: boolean, sink: Sink, sure: boolean) { return this.live ? { say: "", busy: true } as Heard & { busy?: boolean } : this.consent({ goal, here }, sink, sure); }
  /** The buttons in Noesis: they're his own click. */
  async button(b: { do: string; text?: string }, sink: Sink): Promise<Heard | null> {
    if (b.do === "stop") { this.halt(); return null; }
    if (b.do !== "yes" && b.do !== "no" && b.do !== "always") return null;
    const l = this.live;
    if (l) { if (!l.need) return null; l.state = "working"; l.need = null; this.show(); await this.pc.ask({ do: "answer", yes: b.do !== "no" }, 8000).catch(() => null); return null; }
    return this.want ? this.hear(b.do, sink) : null;
  }
}
