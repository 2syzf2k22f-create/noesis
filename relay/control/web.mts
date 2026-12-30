// Apollo Browser in control mode, over its door on this PC (127.0.0.1 only; see the browser's src/control.js and src/drive.js).
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { Stopped, type BrowserWorld, type Done } from "./session.mts";
import type { Act, Page } from "./words.mts";

const FILE = () => process.env.APOLLO_BROWSER_CONTROL || join(homedir(), ".apollo-browser", "control.json");
const HOME = join(import.meta.dirname, "..", ".sandbox", "control", "browser.json");
export const OLD = "SAY Your browser needs its update before I can do that by myself.";
type Door = { port: number; token: string; pid?: number };

export function door(): Door | null {
  try { const c = JSON.parse(readFileSync(FILE(), "utf8")) as Door; if (Number.isInteger(c.port) && c.port > 1023 && c.port < 65536 && typeof c.token === "string" && c.token.length >= 24) { if (c.pid) try { process.kill(c.pid, 0); } catch (e) { if ((e as NodeJS.ErrnoException).code === "ESRCH") return null; } return c; } } catch { /* not running */ }
  return null;
}
export async function ask(op: string, body: object, ms = 30_000): Promise<{ status: number; json: Record<string, unknown> }> {
  const c = door(); if (!c) return { status: 0, json: { error: "closed" } };
  try {
    const r = await fetch(`http://127.0.0.1:${c.port}/v1/${op}`, { method: "POST", redirect: "error", headers: { "content-type": "application/json", authorization: `Bearer ${c.token}` }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms) });
    return { status: r.status, json: ((await r.json().catch(() => null)) ?? {}) as Record<string, unknown> };
  } catch (e) { return { status: 0, json: { error: (e as Error).name === "TimeoutError" ? "slow" : "closed" } }; }
}

/** Where the browser is installed, learnt from the running one (its process) so it can be started next time. */
export function rememberBrowser(exe: string) { try { mkdirSync(dirname(HOME), { recursive: true }); writeFileSync(HOME, JSON.stringify({ exe })); } catch { /* only a shortcut */ } }
export function browserPath(): string | null {
  try { const e = JSON.parse(readFileSync(HOME, "utf8")).exe; if (e && existsSync(e)) return e; } catch { /* not learnt yet */ }
  const at = [process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, "Programs"), process.env.ProgramFiles].filter(Boolean).flatMap((d) => ["Apollo Browser", "apollo-browser"].map((n) => join(d as string, n, "Apollo Browser.exe")));
  return at.find((p) => existsSync(p)) ?? null;
}
let opening: Promise<boolean> | null = null;
/** Opens the browser if it isn't, and waits for its door. */
export function ready(start?: () => Promise<void>): Promise<boolean> {
  if (door()) return Promise.resolve(true);
  return opening ??= (async () => {
    const exe = browserPath();
    if (exe) spawn(exe, [], { detached: true, stdio: "ignore" }).on("error", () => {}).unref(); else await start?.();
    for (const end = Date.now() + 25_000; Date.now() < end;) { if (door()) return true; await new Promise((r) => setTimeout(r, 60)); }
    return false;
  })().finally(() => { opening = null; });
}

export class Browser implements BrowserWorld {
  private session = "";
  private ended = false;
  constructor(private o: { start?: () => Promise<void>; onStop(why: string): void; /** An app of his that's been read in this session. */ seen?(): string }) {}
  private async go(op: string, body: object, ms?: number) {
    const r = await ask(`drive/${op}`, { session: this.session, ...body }, ms);
    if (r.json.stopped && !this.ended) throw new Stopped(String(r.json.stopped));
    if (r.status === 0) throw new Error(r.json.error === "slow" ? "SAY The browser stopped answering, so I've had to leave it." : "SAY The browser closed, so I've had to stop.");
    if (r.status === 404) throw new Error(OLD);
    return r;
  }
  async begin(goal: string, here: boolean) {
    if (!(await ready(this.o.start))) throw new Error("SAY I couldn't get into your browser. Is it open, with Let Apollo control this browser switched on in its settings?");
    let r = await this.go("start", { goal, here, approved: true });
    if (r.status === 409) { await new Promise((x) => setTimeout(x, 700)); r = await this.go("start", { goal, here, approved: true }); }
    if (!r.json.session) throw new Error(`SAY The browser said no: ${String(r.json.error ?? "I don't know why")}`);
    this.session = String(r.json.session); this.ended = false; void this.watch();
    return { page: (r.json.page ?? null) as Page | null, tabs: (r.json.tabs ?? []) as { id: number; title: string; site: string; active: boolean }[] };
  }
  /** Hears at once when Reg presses Esc or Stop, or takes over the page. */
  private async watch() {
    const mine = this.session;
    while (!this.ended && this.session === mine) {
      const r = await ask("drive/watch", { session: mine }, 40_000);
      if (this.ended || this.session !== mine) return;
      if (r.json.stopped) return this.o.onStop(String(r.json.stopped));
      if (r.status === 0) { if (!door()) return this.o.onStop("closed"); await new Promise((x) => setTimeout(x, 300)); }
    }
  }
  async act(a: Act, yes?: string): Promise<Done> {
    const { type, ...rest } = a, seen = this.o.seen?.() ?? "";
    const r = await this.go("act", { actions: [{ type, ...rest }], ...(yes ? { yes } : {}), ...(seen ? { seen } : {}) }, 45_000);
    const d = (r.json.done as Done[] | undefined)?.[0];
    return d ?? { ok: false, error: String(r.json.error ?? "the browser didn't say") };
  }
  async see(o: { picture?: boolean }): Promise<Page | null> {
    const r = await this.go("see", { picture: !!o.picture }, 30_000), p = r.json as unknown as Page & { error?: string };
    if (p.error) return { url: "", title: "", lines: [], note: p.error };
    return Array.isArray(p.lines) ? p : null;
  }
  halt() { if (this.session && !this.ended) void ask("drive/stop", { session: this.session }, 1500); }
  async pause(on: boolean) { await this.go("pause", { on }).catch(() => {}); }
  async finish() { if (this.ended || !this.session) return; this.ended = true; await ask("drive/end", { session: this.session }, 4000); }
}
