// Apollo in Windows apps: talks to one hidden PowerShell that stays open (hands.ps1), and to the glow and pointer (overlay.ps1).
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { join } from "node:path";
import { judge, offLimits, type Info } from "./guard.mts";
import { Stopped, type Done, type Need, type WindowsWorld } from "./session.mts";
import { FULL, type Act, type Page, type Target } from "./words.mts";

const IS_WIN = process.platform === "win32", HERE = import.meta.dirname;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
type Answer = { id: number; ok: boolean; r?: Record<string, unknown>; error?: string };
const command = (file: string): [string, string[]] => (process.env.APOLLO_HANDS ? [process.execPath, [process.env.APOLLO_HANDS, file]] : ["powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", join(HERE, file)]]);

/** The helper program. If something in an app holds it up, it's left behind and a fresh one takes over. */
export class Hands {
  private child: ChildProcessWithoutNullStreams | null = null;
  private up: Promise<void> | null = null;
  /** Who is waiting for an answer from the helper in use (each helper has its own list). */
  private waiting = new Map<number, (a: Answer) => void>();
  private next = 1;
  err = "";
  startedIn = 0;
  static available = () => IS_WIN || !!process.env.APOLLO_HANDS;
  start(): Promise<void> {
    if (this.child && this.child.exitCode === null && this.up) return this.up;
    const t0 = Date.now(), [exe, args] = command("hands.ps1"), child = spawn(exe, args, { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
    const waiting = this.waiting = new Map<number, (a: Answer) => void>();
    this.child = child; let buf = "";
    return this.up = new Promise<void>((ready, fail) => {
      const late = setTimeout(() => fail(new Error("Windows took too long to get ready")), 25_000);
      child.stdout.setEncoding("utf8"); child.stderr.setEncoding("utf8"); child.stdin.on("error", () => {});
      child.stdout.on("data", (d: string) => { buf += d; for (let nl; (nl = buf.indexOf("\n")) >= 0;) { const l = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1); if (!l.startsWith("{")) continue; let a: Answer; try { a = JSON.parse(l); } catch { continue; } if (a.id === 0 && a.ok) { clearTimeout(late); this.startedIn = Date.now() - t0; ready(); } else { waiting.get(a.id)?.(a); waiting.delete(a.id); } } });
      child.stderr.on("data", (d: string) => { this.err = (this.err + d).slice(-4000); });
      child.on("error", (e) => { clearTimeout(late); fail(e); });
      child.on("close", () => { clearTimeout(late); fail(new Error(this.err.trim().slice(0, 300) || "the Windows helper stopped")); if (this.child === child) { this.child = null; this.up = null; } for (const f of [...waiting.values()]) f({ id: 0, ok: false, error: "the Windows helper stopped" }); waiting.clear(); });
    });
  }
  async do<T = Record<string, unknown>>(what: string, body: object = {}, ms = 8000): Promise<T> {
    await this.start(); const child = this.child!, waiting = this.waiting, id = this.next++;
    const a = await new Promise<Answer>((done) => {
      const t = setTimeout(() => { waiting.delete(id); this.leave(child); done({ id, ok: false, error: "SLOW" }); }, ms);
      waiting.set(id, (x) => { clearTimeout(t); done(x); });
      child.stdin.write(`${JSON.stringify({ ...body, n: id, do: what })}\n`);      // (id is taken: it's the button or box being talked about)
    });
    if (!a.ok) throw new Error(a.error ?? "failed");
    return (a.r ?? {}) as T;
  }
  /** Pressing a button that opens a window can block until that window is closed: carry on with a new helper. */
  private leave(child: ChildProcessWithoutNullStreams) { if (this.child !== child) return; this.child = null; this.up = null; setTimeout(() => { try { child.kill(); } catch { /* gone */ } }, 60_000).unref(); void this.start().catch(() => {}); }
  stop() { const c = this.child; this.child = null; this.up = null; try { c?.kill(); } catch { /* gone */ } }
}

/** The glow round the screens, the label with its Stop button, and Apollo's pointer. */
export class Overlay {
  private child: ChildProcessWithoutNullStreams | null = null;
  onEvent: (e: string) => void = () => {};
  err = "";
  startedIn = 0;
  start(): Promise<boolean> {
    if (!Hands.available()) return Promise.resolve(false);
    if (this.child && this.child.exitCode === null) return Promise.resolve(true);
    const t0 = Date.now(), [exe, args] = command("overlay.ps1"), a = args.includes("-NonInteractive") ? ["-STA", ...args] : args, child = spawn(exe, a, { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
    this.child = child; let buf = "";
    return new Promise((ready) => {
      const late = setTimeout(() => ready(false), 20_000);
      child.stdout.setEncoding("utf8"); child.stderr.setEncoding("utf8"); child.stdin.on("error", () => {});
      child.stdout.on("data", (d: string) => { buf += d; for (let nl; (nl = buf.indexOf("\n")) >= 0;) { const l = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1); try { const e = JSON.parse(l) as { event: string; error?: string }; if (e.event === "ready") { clearTimeout(late); this.startedIn = Date.now() - t0; ready(true); } else if (e.event === "oops") this.err = String(e.error).slice(0, 300); else this.onEvent(e.event); } catch { /* not ours */ } } });
      child.stderr.on("data", (d: string) => { this.err = (this.err + d).slice(-1000); });
      child.on("error", () => { clearTimeout(late); ready(false); }); child.on("close", () => { clearTimeout(late); ready(false); if (this.child === child) this.child = null; });
    });
  }
  private send(o: object) { try { this.child?.stdin.write(`${JSON.stringify(o)}\n`); } catch { /* only pictures */ } }
  /** mouse: stop when Reg moves his mouse; esc: Esc stops it wherever he is. Only while Apollo is in Windows apps. */
  show(text: string, o: { mouse?: boolean; esc?: boolean } = {}) { this.send({ do: "show", text, mouse: !!o.mouse, esc: !!o.esc }); }
  hide() { this.send({ do: "hide" }); }
  point(x: number, y: number, hit = false) { this.send({ do: "point", x, y, hit }); }
  /** Apollo is about to move the real mouse itself. */
  mine(ms: number) { this.send({ do: "mine", ms }); }
  esc(on: boolean) { this.send({ do: "esc", on }); }
  stop() { try { this.child?.kill(); } catch { /* gone */ } this.child = null; }
}

const VK: Record<string, number> = { win: 0x5b, ctrl: 0x11, control: 0x11, alt: 0x12, shift: 0x10, left: 0x25, up: 0x26, right: 0x27, down: 0x28, tab: 9, enter: 13, return: 13, esc: 27, escape: 27, space: 32, backspace: 8, delete: 0x2e, del: 0x2e, insert: 0x2d, home: 0x24, end: 0x23, pageup: 0x21, pagedown: 0x22, printscreen: 0x2c, menu: 0x5d, "=": 0xbb, "+": 0xbb, plus: 0xbb, "-": 0xbd, minus: 0xbd, ",": 0xbc, ".": 0xbe, "/": 0xbf, ";": 0xba, "'": 0xde, "[": 0xdb, "]": 0xdd, "\\": 0xdc, "`": 0xc0,
  ...Object.fromEntries("abcdefghijklmnopqrstuvwxyz".split("").map((c) => [c, c.toUpperCase().charCodeAt(0)])), ...Object.fromEntries(Array.from({ length: 10 }, (_, i) => [String(i), 48 + i])), ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`f${i + 1}`, 0x70 + i])) };
export const chord = (keys: string) => { const parts = keys.toLowerCase().split("+").map((k) => k.trim()).filter(Boolean); if (/\+\s*$/.test(keys)) parts.push("="); const codes = parts.map((k) => VK[k]); return codes.length && codes.every(Boolean) ? codes : null; };
const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/&/g, " and ").replace(/[^\p{L}\p{N}£$€%+#]+/gu, " ").trim();
/** "Track 4" isn't "Track 40". */
const splits = (l: string, w: string) => { const i = l.indexOf(w), d = (c?: string) => !!c && /\d/.test(c); return (d(w[w.length - 1]) && d(l[i + w.length])) || (d(w[0]) && d(l[i - 1])); };
export const score = (want: string, label: string) => { const l = norm(label); if (!l || !want) return 0; if (l === want) return 100; if (l.startsWith(`${want} `)) return 84; if (` ${l} `.includes(` ${want} `)) return 74; if (l.startsWith(want) && !splits(l, want)) return 68; const ws = want.split(" "), have = new Set(l.split(" ")), hit = ws.filter((x) => have.has(x)).length; if (ws.length > 1 && hit === ws.length) return 62; if (want.length > 3 && l.includes(want) && !splits(l, want)) return 58; return 0; };

const inside = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) => a.x >= b.x - 3 && a.y >= b.y - 3 && a.x + a.w <= b.x + b.w + 3 && a.y + a.h <= b.y + b.h + 3;
type Win = { h: number; title: string; app: string; pid: number; min: boolean; front: boolean; class: string; w: number; hh: number };
type El = { id: number; type: string; name: string; x: number; y: number; w: number; h: number; f: string; v: string };
const KIND: Record<string, string> = { Button: "button", SplitButton: "button", Hyperlink: "link", MenuItem: "option", ListItem: "option", TreeItem: "option", DataItem: "option", TabItem: "tab", CheckBox: "tick", RadioButton: "dot", ComboBox: "box", Edit: "box", Document: "box", Spinner: "box", Slider: "slider" };
/** What he calls things -> what Windows calls them. */
const NICK: Record<string, string> = { "vs code": "visual studio code", vscode: "visual studio code", "file explorer": "explorer", files: "explorer", explorer: "explorer", chrome: "google chrome", edge: "microsoft edge", word: "word", powerpoint: "powerpoint", ppt: "powerpoint", "task manager": "task manager", calc: "calculator", "browser": "apollo browser", "my browser": "apollo browser", "the browser": "apollo browser", settings: "settings", "windows settings": "settings", "apple music": "apple music", notes: "sticky notes", terminal: "terminal" };
const DIRECT: Record<string, string> = { explorer: "explorer.exe", settings: "ms-settings:", calculator: "calc.exe", notepad: "notepad.exe", paint: "mspaint.exe" };

export class WindowsApps implements WindowsWorld {
  private win: Win | null = null;
  private els: El[] = [];
  /** The last look, word for word, and when each window was first looked at. */
  private sig = "";
  private known = new Map<number, number>();
  /** When the window was last read, if nothing has been done in it since. */
  private readAt = 0;
  private readOf = 0;
  /** Boxes that were empty until Apollo typed in them: those it may type over. */
  private mine = new Set<number>();
  private offset = { x: 0, y: 0 };
  private scale = 1;
  private ask: (Need & { sig: string; at: number }) | null = null;
  private ok = "";
  halt: string | null = null;
  constructor(private hands: Hands, private over: Overlay | null, private shot: (w: Win) => Promise<{ jpeg: string; width: number; height: number; x: number; y: number; perPx: number } | null>) {}
  private check() { if (this.halt) throw new Stopped(this.halt); }
  private busy() { this.over?.show("Apollo is in control", { mouse: true, esc: true }); }

  async list() { return (await this.hands.do<{ windows: Win[] }>("tops")).windows; }
  async windows() { return (await this.list()).filter((w) => !offLimits(w.app, w.title)).map((w) => `${w.app}: "${w.title.slice(0, 80)}"${w.front ? " (in front)" : w.min ? " (minimised)" : ""}`); }
  private pick(all: Win[], want: string) { let best: Win | null = null, top = 0; for (const w of all) { const s = Math.max(score(want, w.app) + 4, score(want, w.title), /apollo browser/.test(want) ? 0 : score(want.replace(/ /g, ""), w.app)) + (w.front ? 1 : 0); if (s > top) { top = s; best = w; } } return top >= 58 ? best : null; }
  /** Opens an app, or switches to it if it's open already. */
  async app(name: string): Promise<Done> {
    this.check(); const said = norm(name).replace(/^(?:the|my) /, "").replace(/ (?:app|program|window)$/, ""), want = NICK[said] ?? said;
    if (offLimits(want)) return { ok: false, denied: true, error: "That app holds his passwords or protections, so it's his to open." };
    try {
      const before = await this.list(), open = this.pick(before, want);
      if (open) { await this.use(open); return { ok: true, note: `${open.app} was already open.` }; }
      const apps = (await this.hands.do<{ apps: { name: string; id: string }[] }>("apps", {}, 15_000)).apps;
      let hit: { name: string; id: string } | null = null, top = 0; for (const a of apps) { const s = score(want, a.name) - (/uninstall|help|website|readme|manual/i.test(a.name) ? 40 : 0) - a.name.length / 200; if (s > top) { top = s; hit = a; } }
      if (hit && top > 55 && offLimits(hit.name)) return { ok: false, denied: true, error: "That app holds his passwords or protections, so it's his to open." };
      const listed = hit && top > 55 ? { id: hit.id } : null, direct = DIRECT[want] ? { path: DIRECT[want] } : null;
      if (!listed && !direct) return { ok: false, error: `No app called "${name}" on this PC.` };
      await this.hands.do("launch", (direct ?? listed)!).catch(async (e) => { if (direct && listed) await this.hands.do("launch", listed); else throw e; });
      const had = new Set(before.map((w) => w.h));
      for (const end = Date.now() + 15_000; Date.now() < end;) { this.check(); await sleep(70); const now = await this.list(), w = now.find((x) => !had.has(x.h) && (score(want, x.app) || score(want, x.title) || (hit && score(norm(hit.name), x.title)))) ?? this.pick(now, want) ?? now.find((x) => !had.has(x.h) && x.front); if (w) { await this.use(w); await sleep(120); return { ok: true }; } }
      return { ok: false, error: `${hit?.name ?? name} was started, but its window hasn't come up.` };
    } catch (e) { return this.wrong(e); }
  }
  /** What was on the last window means nothing in this one. */
  private to(w: Win) { if (this.win?.h !== w.h) this.els = []; this.win = w; }
  async use(w: Win) { this.to(w); this.busy(); const r = await this.hands.do<{ front: boolean; locked?: boolean }>("focus", { h: w.h }); if (r.locked) throw new Error("LOCKED_PC"); }
  /** The window in front of him right now. */
  async front(): Promise<Win | null> { const all = await this.list(); const w = all.find((x) => x.front) ?? null; if (w) { this.to(w); await this.hands.do("target", { h: w.h }); } return w; }
  current() { return this.win; }

  async see(o: { picture?: boolean }): Promise<Page | null> {
    this.check(); if (!this.win) await this.front(); if (!this.win) return { app: "Windows", url: "", title: "", lines: [], note: "No window is open." };
    if (offLimits(this.win.app, this.win.title)) return { app: this.win.app, url: "", title: "", lines: [], note: "That app holds his passwords or protections, so I don't look at it. Leave it." };
    let r: { rows: string[]; count: number; x: number; y: number; w: number; hh: number; page: boolean } | null = null, was = "";
    if (!this.known.has(this.win.h)) this.known.set(this.win.h, Date.now());
    const first = this.known.get(this.win.h)!, young = Date.now() - first < 2500;
    const until = Date.now() + 12_000;      // (a program that's still loading)
    const web = /^Chrome_WidgetWin/.test(this.win.class);      // Discord, Claude, VS Code…: what's inside turns up a moment after the frame
    const same = o.picture && this.els.length > 0 && this.readOf === this.win.h && Date.now() - this.readAt < 4000;      // it only wants the picture of what it has just read
    for (let i = 0; i < 9 && !same; i++) {      // many apps only describe themselves once somebody asks, and windows fill in as they open
      this.check(); const t0 = Date.now();
      try { r = await this.hands.do("read", { h: this.win.h }, 9000); } catch (e) { if (/GONE/.test((e as Error).message)) { const was = this.win; this.win = null; const now = await this.front(); return now ? this.see(o) : { app: was.app, url: "", title: "", lines: [], note: "That window has closed." }; } if (/SLOW/.test((e as Error).message)) break; if (/BUSY/.test((e as Error).message)) { await sleep(300); if (i === 8 && Date.now() < until) i = 7; continue; } throw e; }
      if (!r) break;
      const now = r.rows.join("\n");
      if (web && !r.page && i < 7) { await sleep(140); continue; }
      if (o.picture && r.rows.length) break;                                        // the picture shows the rest
      if (Date.now() - t0 > 300 && r.rows.length > 5 && (i > 0 || Date.now() - first > 600)) break;      // an app that's slow to describe itself: once is enough
      if (r.rows.length > 1 && now === was) break;                                  // the same twice: it has settled
      if (!young && r.rows.length > 5 && now !== this.sig) break;                   // a window it knows, and something has changed
      if (r.rows.length > 11 && i > 2) break;
      was = now; await sleep(r.rows.length < 6 ? 160 : young ? 60 : 110);
    }
    if (!same) this.sig = r?.rows.join("\n") ?? "";
    const all = await this.list(), mine = all.find((w) => w.h === this.win!.h); if (mine) this.win = mine;
    // a box that's popped up in front of it belongs to it
    const pop = all.find((w) => w.front && w.pid === this.win!.pid && w.h !== this.win!.h); if (pop) { this.to(pop); return this.see(o); }
    if (!same) this.els = (r?.rows ?? []).map((l) => { const [id, type, name, x, y, w, h, f, v] = l.split("\t"); return { id: Number(id) || 0, type, name, x: Number(x), y: Number(y), w: Number(w), h: Number(h), f, v }; });
    this.readAt = Date.now(); this.readOf = this.win.h;
    const page: Page = { app: this.win.app, url: "", title: this.win.title, lines: this.lines(), controls: this.els.filter((e) => e.id).length, words: this.els.reduce((n, e) => n + e.name.length, 0) };
    if (o.picture) { const s = await this.shot(this.win).catch(() => null); if (s) { this.offset = { x: s.x, y: s.y }; this.scale = s.perPx; page.picture = { jpeg: s.jpeg, width: s.width, height: s.height }; } }
    return page;
  }
  /** One line per row on the screen, so it reads the way it looks. */
  private lines(): string[] {
    const out: string[] = []; let y = -1e9, h = 0, row: string[] = [], said = "", item = "";
    const flush = () => { if (row.length) { const l = row.join(" "); if (l !== out[out.length - 1]) out.push(l.slice(0, 1800)); } row = []; };
    const twice = new Set(this.els.filter((c) => c.type === "ComboBox" && this.els.some((e) => e.type === "Edit" && e.name === c.name && inside(e, c))));
    for (const e of this.els) {
      if (twice.has(e) || (e.type === "Edit" && e.v && e.v === item)) continue;
      if (e.type === "ListItem" || e.type === "DataItem") item = e.name;
      const mid = e.y + e.h / 2; if (Math.abs(mid - y) > Math.max(9, Math.min(h, e.h) / 2) || row.length > 14) { flush(); y = mid; h = e.h; }
      if (!e.id) { if (e.name === said || (e.type === "Image" && e.name.length < 3)) continue; row.push(e.type === "Image" ? `(picture: ${e.name.slice(0, 60)})` : e.name); said = e.name; continue; }
      const k = KIND[e.type] ?? "button", f = e.f;
      let s = k === "box" ? (f.includes("p") ? " (private: Reg fills this in)" : e.v ? ` = ${JSON.stringify(e.v)}` : e.type === "ComboBox" ? "" : " empty") : k === "tick" ? (f.includes("t") ? " on" : " off") : k === "dot" ? (f.includes("s") ? " on" : " off") : f.includes("s") || f.includes("t") ? " selected" : "";
      if (f.includes("e")) s += " open"; if (f.includes("d")) s += " disabled"; if (f.includes("f") && k === "box") s += " focused";
      row.push(`[${e.id} ${k} ${JSON.stringify(e.name.slice(0, 90))}${s}]`); said = e.name;
    }
    flush(); return out.slice(0, 220);
  }

  private wrong(e: unknown): Done {
    const m = (e as Error).message; if (e instanceof Stopped) throw e;
    const why: Record<string, string> = { GONE: "That has gone from the window.", DISABLED: "That's greyed out just now.", OFFSCREEN: "That isn't on screen: scroll to it.", PRIVATE: "That box is private: Reg fills it in himself.", LOCKED: "That box can't be changed.", BEHIND: "Windows wouldn't bring that app to the front, so I didn't type anything.", BLOCKED: "Windows won't let me type there (that app runs as administrator), so Reg has to.", ONE_SCREEN: "He only has one screen.", LOCKED_PC: "The PC is locked, so apps can't be used until Reg signs in. His browser still can.", SLOW: "The app is taking its time: look again." };
    if (m.startsWith("FULL ")) return { ok: false, error: `There's already writing in there (${m.slice(5)} characters), so I haven't typed over it. ${FULL}` };
    return { ok: false, error: why[m] ?? `Windows said: ${m.slice(0, 160)}`, ...(m === "PRIVATE" ? { denied: true } : {}) };
  }
  private el(on: Target | undefined, typing = false): El | null {
    if (typeof on === "number") return this.els.find((e) => e.id === on) ?? null;
    const box = (e: El) => KIND[e.type] === "box";
    if (on === undefined || on === "" || (typing && typeof on === "string" && /^(?:the )?(?:(?:text|input|answer|search|chat|message)? ?(?:box|field|bar))?$|^answer$/i.test(on))) return this.els.find((e) => e.id && box(e) && e.f.includes("f")) ?? this.els.find((e) => e.id && box(e) && !e.f.includes("d") && !e.f.includes("p")) ?? null;
    if (typeof on !== "string") return null;
    const want = norm(on); let best: El | null = null, top = 0;
    for (const e of this.els) { if (!e.id || (typing && !box(e))) continue; const s = score(want, e.name) - (e.f.includes("d") ? 30 : 0) + (typing && e.type !== "ComboBox" ? 1 : 0); if (s > top) { top = s; best = e; } }
    return top >= 55 ? best : null;
  }
  /** By number, or by name: names are waited for, as in the browser. */
  private async find(on: Target | undefined, typing = false): Promise<El> {
    const now = this.el(on, typing); if (now && (typing || typeof on !== "string" || !on || score(norm(on), now.name) > 80)) return now;
    if (typeof on === "number") throw new Error("GONE");
    const far = typeof on === "string" && on && !typing ? await this.hands.do<El & { none?: boolean }>("seek", { name: on }, 4000).catch(() => null) : null;      // further down a list
    if (far?.id) { const e = { ...far, f: "", v: "" }; this.els.push(e); return e; }
    if (now) return now;
    for (const end = Date.now() + 6000; Date.now() < end;) { this.check(); await this.see({}); const e = this.el(on, typing); if (e) return e; await sleep(120); }
    throw new Error(`Nothing called "${String(on ?? "that")}" turned up.`);
  }
  private gate(a: Act, i: Info | null, what: string, yes?: string): Done | null {
    const v = judge({ type: a.type, enter: !!a.enter, keys: String(a.keys ?? ""), text: String(a.text ?? "") }, i, { app: i?.app || this.win?.app || "", title: this.win?.title ?? "" });
    if (!v) return null; if ("deny" in v) return { ok: false, denied: true, error: v.deny };
    const sig = JSON.stringify([a.type, a.keys ?? "", i?.label ?? what, this.win?.h]);
    if (yes && this.ask && this.ask.id === yes && this.ask.sig === sig && Date.now() - this.ask.at < 5 * 60_000) { this.ask = null; this.ok = ""; return null; }
    this.ask = { id: `win-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`, kind: v.kind, why: v.why, what: what || i?.label || String(a.keys ?? ""), site: this.win?.title ? `${this.win.app}` : "", sig, at: Date.now() };
    const { sig: _s, at: _a, ...need } = this.ask; void _s; void _a;
    return { ok: false, error: "Needs a yes from Reg.", needs: need };
  }
  private async info(id: number) { return this.hands.do<Info>("info", { id }); }

  async act(a: Act, yes?: string): Promise<Done> {
    this.check(); this.readAt = 0; if (!this.win) await this.front(); if (!this.win && a.type !== "key") return { ok: false, error: "No app is open: use app \"…\" first." };
    try {
      switch (a.type) {
        case "click": {
          if (typeof a.x === "number" && typeof a.y === "number") {
            const x = Math.round(this.offset.x + a.x * this.scale), y = Math.round(this.offset.y + a.y * this.scale), u = await this.hands.do<Info & { none?: boolean }>("under", { x, y });
            const stop = this.gate(a, u.none ? null : u, u.label ?? "", yes); if (stop) return stop;
            this.over?.point(x, y, true); this.over?.mine(700); await this.hands.do("at", { x, y, double: !!a.double, right: !!a.right }); return { ok: true, pressed: u.label?.slice(0, 60) || "" };
          }
          const e = await this.find(a.on), i = await this.info(e.id), stop = this.gate(a, i, e.name, yes); if (stop) return stop;
          this.over?.point(e.x + e.w / 2, e.y + e.h / 2, true); this.over?.mine(900);
          try { await this.hands.do("click", { id: e.id, double: !!a.double, right: !!a.right }, 4500); } catch (x) { if ((x as Error).message !== "SLOW") throw x; }      // it opened something that has to be dealt with first
          return { ok: true, pressed: e.name.slice(0, 80) };
        }
        case "type": {
          const e = await this.find(a.on, true), i = await this.info(e.id), stop = this.gate(a, i, e.name || "that box", yes); if (stop) return stop;
          this.over?.point(e.x + Math.min(40, e.w / 2), e.y + e.h / 2, true); this.over?.mine(1500);
          const got = await this.hands.do<{ empty: boolean; done: boolean }>("ready", { id: e.id, all: !a.add, mine: this.mine.has(e.id) }); if (got.empty) this.mine.add(e.id);
          if (!got.empty && !got.done) { await this.press([VK.ctrl, VK.end]); if (!a.add) await this.press([VK.ctrl, VK.shift, VK.home]); }
          await this.words(String(a.text ?? ""), !a.add && !got.empty); if (a.enter) { await sleep(25); await this.press([VK.enter]); }
          return { ok: true, typed: String(a.text ?? "").slice(0, 80) };
        }
        case "keys": { const f = await this.hands.do<Info & { none?: boolean }>("focused"), stop = this.gate({ ...a, type: "type" }, f.none ? null : f, "that box", yes); if (stop) return stop; this.over?.mine(1200); await this.words(String(a.text ?? "")); if (a.enter) await this.press([VK.enter]); return { ok: true, typed: String(a.text ?? "").slice(0, 80) }; }
        case "key": {
          const codes = chord(String(a.keys ?? "")); if (!codes) return { ok: false, error: `I don't know the key "${a.keys}".` };
          if (/^win\+l$/i.test(String(a.keys))) return { ok: false, denied: true, error: "Locking the PC would shut us both out." };
          const f = await this.hands.do<Info & { none?: boolean }>("focused").catch(() => ({ none: true }) as Info & { none?: boolean }), stop = this.gate(a, f.none ? null : f, f.label || String(a.keys), yes); if (stop) return stop;
          await this.press(codes, Number(a.times) || 1, Number(a.hold) || 0); return { ok: true };
        }
        case "pick": { const f = await this.find(a.on), e = this.els.find((c) => c.type === "ComboBox" && c !== f && inside(f, c)) ?? f; this.over?.point(e.x + e.w / 2, e.y + e.h / 2, true); this.over?.mine(900); await this.hands.do("click", { id: e.id }, 4000).catch(() => {}); await sleep(150); await this.see({}); return this.act({ type: "click", on: String(a.value) }); }
        case "scroll": { this.over?.mine(700); const r = await this.hands.do<{ moved?: boolean }>("scroll", { dir: a.dir, ...(typeof a.on === "number" ? { id: a.on } : {}) }); return { ok: true, ...(r.moved === false ? { end: true } : {}) }; }
        case "hover": { const e = await this.find(a.on); this.over?.point(e.x + e.w / 2, e.y + e.h / 2); this.over?.mine(1500); await this.hands.do("move", { x: Math.round(e.x + e.w / 2), y: Math.round(e.y + e.h / 2) }); return { ok: true }; }
        case "drag": {
          const at = async (v: Target) => { if (typeof v === "object") return { x: this.offset.x + v.x * this.scale, y: this.offset.y + v.y * this.scale }; const e = await this.find(v); return { x: e.x + e.w / 2, y: e.y + e.h / 2 }; };
          const p = await at(a.from as Target), q = await at(a.to as Target); this.over?.point(q.x, q.y, true); this.over?.mine(1500); await this.hands.do("drag", { x: p.x, y: p.y, x2: q.x, y2: q.y }); return { ok: true };
        }
        case "wait": {
          if (a.ms) { for (const end = Date.now() + Number(a.ms); Date.now() < end;) { this.check(); await sleep(Math.min(100, Math.max(1, end - Date.now()))); } return { ok: true }; }
          const had = new Set(this.els.map((e) => e.name)), want = a.text ? norm(String(a.text)) : "";
          for (const end = Date.now() + 9000; Date.now() < end;) { await this.see({}); if (want ? this.els.some((e) => norm(e.name).includes(want)) !== !!a.gone : this.els.some((e) => e.id && e.name && !had.has(e.name))) return { ok: true }; await sleep(150); }
          return { ok: true, note: want ? `"${a.text}" ${a.gone ? "didn't go" : "didn't turn up"}` : "Nothing new turned up." };
        }
        case "window": {
          const how = String(a.how ?? ""), to = /\b(left|right|top|bottom)\b/.exec(how)?.[1] ?? (/max|full/.test(how) ? "max" : /min/.test(how) ? "min" : /close/.test(how) ? "close" : /other|next|second/.test(how) ? "other" : /restore|normal/.test(how) ? "normal" : "");
          if (!to) return { ok: false, error: "window left, right, max, min, close or other screen" };
          this.over?.mine(600); await this.hands.do("arrange", { h: this.win!.h, how: to }); if (to === "close") this.win = null; return { ok: true };
        }
        default: return { ok: false, error: `"${a.type}" only works in the browser: use web first.` };
      }
    } catch (e) { return this.wrong(e); }
  }
  private async press(codes: number[], times = 1, hold = 0) { const esc = codes.includes(27); if (esc) { this.over?.esc(false); await sleep(30); } await this.hands.do("chord", { codes, times, hold, front: !codes.includes(0x5b) }); if (esc) setTimeout(() => this.over?.esc(true), 120); }
  private async words(text: string, replace = false) { if (!text) { if (replace) await this.press([VK.backspace]); return; } await this.hands.do("text", { text, front: true }, 20_000); }
  async finish() { this.over?.hide(); }
}
