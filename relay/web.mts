// A hidden browser for Teams and Arbor. Reg signs in ONCE in a normal window (npm run school:login); the sign-in
// is kept in a browser profile on this machine (never a password in Noesis), and from then on Apollo reads
// Teams assignments, Arbor behaviour points and the like in the background: nothing opens on his screen.
// Read-only by design: Apollo can open pages, read them and click to move around, but can't type, upload,
// submit or turn anything in here.
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { BrowserContext, Frame, Page } from "playwright-core";
import { nowIso, type Store } from "../src/core/store";

export const PROFILE_DIR = process.env.NOESIS_BROWSER_DIR || join(process.cwd(), ".relay-browser");
export const hasSchoolProfile = () => existsSync(join(PROFILE_DIR, "Default")) || existsSync(join(PROFILE_DIR, "Local State"));
export const TEAMS_URL = "https://teams.microsoft.com/v2/";
export const ARBOR_URL = () => process.env.ARBOR_URL?.trim() || "";
const ALLOWED = /(^|\.)(microsoft\.com|microsoftonline\.com|office\.com|office365\.com|live\.com|onenote\.com|sharepoint\.com|teams\.cloud\.microsoft|cloud\.microsoft|arbor\.sc|arbor-education\.com)$/i;

/** Edge on Windows (already installed), otherwise Playwright's Chromium (`npx playwright-core install chromium`). */
export async function openProfile(headless: boolean): Promise<BrowserContext> {
  const { chromium } = await import("playwright-core");
  mkdirSync(PROFILE_DIR, { recursive: true });
  return chromium.launchPersistentContext(PROFILE_DIR, {
    headless,
    channel: process.platform === "win32" ? "msedge" : undefined,
    executablePath: process.env.NOESIS_BROWSER_BIN || undefined,
    viewport: { width: 1366, height: 900 },
    locale: "en-GB",
    timezoneId: "Europe/London",
  });
}

let ctx: Promise<BrowserContext> | null = null;
let page: Page | null = null;
async function current(): Promise<Page> {
  if (!hasSchoolProfile()) throw new Error("Not signed in yet: Reg needs to run `npm run school:login` once on the relay machine and sign in to Teams and Arbor.");
  ctx ??= openProfile(true).catch((e) => {
    ctx = null;
    throw new Error(/lock|in use|already running/i.test(String(e)) ? "The hidden browser is busy with another check. Try again in a minute." : `Couldn't start the hidden browser: ${(e as Error).message.slice(0, 200)}`);
  });
  const c = await ctx;
  if (!page || page.isClosed()) page = c.pages()[0] ?? (await c.newPage());
  return page;
}
const close = () => { void ctx?.then((c) => c.close()).catch(() => {}); ctx = null; page = null; };
process.once("exit", close);
process.once("SIGTERM", () => { close(); process.exit(0); });

/** Visible text of the page and its frames (Teams puts Assignments in a frame). */
async function readAll(p: Page, max: number) {
  const parts: string[] = [];
  const one = async (f: Frame) => { try { const t = await f.evaluate(() => document.body?.innerText ?? ""); if (t.trim()) parts.push(t.trim()); } catch {} };
  for (const f of p.frames()) await one(f);
  const text = [...new Set(parts)].join("\n\n---\n\n").replace(/\n{3,}/g, "\n\n");
  return text.length > max ? `${text.slice(0, max)}\n…(cut at ${max} characters)` : text;
}
const signedOut = (url: string, text: string) => /login\.microsoftonline\.com|\/login|sign in to your account|pick an account/i.test(url) || /^(sign in|log in)\b/im.test(text.slice(0, 300));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Tool = { name: string; description: string; input: z.ZodRawShape; run: (ctx: unknown, a: any) => Promise<unknown> };
export const WEB_TOOLS: Tool[] = [
  {
    name: "school_web_open",
    description: "Open a page in the HIDDEN school browser (signed in to Reg's Teams and Arbor; nothing shows on his screen) and return its text. Only Microsoft (Teams, Office) and Arbor sites. Teams: https://teams.microsoft.com/v2/ then click Assignments. Arbor: his school's Arbor address (ARBOR_URL). If it says signed out, tell Reg to run `npm run school:login` on the relay machine.",
    input: { url: z.string().url(), wait_ms: z.number().int().min(0).max(20000).optional(), max_chars: z.number().int().min(1000).max(60000).optional() },
    async run(_c, a: { url: string; wait_ms?: number; max_chars?: number }) {
      const host = new URL(a.url).hostname;
      const arbor = ARBOR_URL() ? new URL(ARBOR_URL()).hostname : "";
      if (!ALLOWED.test(host) && host !== arbor) return { error: "The hidden browser only opens Teams/Microsoft and Arbor pages." };
      const p = await current();
      await p.goto(a.url, { waitUntil: "domcontentloaded", timeout: 45_000 });
      await p.waitForTimeout(a.wait_ms ?? 6000); // Teams and Arbor build the page after it loads
      const text = await readAll(p, a.max_chars ?? 20000);
      return { url: p.url(), title: await p.title(), signed_out: signedOut(p.url(), text), text };
    },
  },
  {
    name: "school_web_read",
    description: "Read the text of the page currently open in the hidden school browser again (after clicking, or to see more).",
    input: { wait_ms: z.number().int().min(0).max(20000).optional(), max_chars: z.number().int().min(1000).max(60000).optional() },
    async run(_c, a: { wait_ms?: number; max_chars?: number }) {
      const p = await current();
      if (a.wait_ms) await p.waitForTimeout(a.wait_ms);
      const text = await readAll(p, a.max_chars ?? 20000);
      return { url: p.url(), title: await p.title(), signed_out: signedOut(p.url(), text), text };
    },
  },
  {
    name: "school_web_click",
    description: "Click something in the hidden school browser by its visible text (a tab, a link, 'Assignments', 'Completed', 'Behaviour', a class name) to move around. NEVER click anything that changes things: Turn in, Hand in, Submit, Send, Upload, Delete, Edit, Reply.",
    input: { text: z.string().min(1).max(120), exact: z.boolean().optional(), wait_ms: z.number().int().min(0).max(20000).optional() },
    async run(_c, a: { text: string; exact?: boolean; wait_ms?: number }) {
      if (/\b(turn in|hand in|submit|send|upload|delete|remove|edit|reply|post|attach|undo turn in)\b/i.test(a.text)) return { error: "That would change something on Teams/Arbor: the hidden browser only looks." };
      const p = await current();
      for (const f of p.frames()) {
        const loc = f.getByText(a.text, { exact: !!a.exact }).first();
        if (await loc.count().catch(() => 0)) {
          await loc.click({ timeout: 10_000 }).catch(() => null);
          await p.waitForTimeout(a.wait_ms ?? 4000);
          return { clicked: a.text, url: p.url(), text: await readAll(p, 20000) };
        }
      }
      return { error: `Couldn't find "${a.text}" on the page.` };
    },
  },
  {
    name: "school_save_arbor",
    description: "Save what you read on Arbor so the dashboard and future chats can use it: behaviour points (positive and negative totals, this term), the recent incidents with dates and reasons, attendance %, and term dates if Arbor lists them. Replaces the previous snapshot.",
    input: {
      positive_points: z.number().optional(), negative_points: z.number().optional(), attendance_pct: z.number().optional(),
      recent: z.array(z.object({ date: z.string(), kind: z.enum(["positive", "negative", "other"]), points: z.number().optional(), reason: z.string().max(300), staff: z.string().max(80).optional() })).max(40).optional(),
      terms: z.array(z.object({ name: z.string().max(60).optional(), start: z.string(), end: z.string() })).max(12).optional(),
      notes: z.string().max(1000).optional(),
    },
    async run(c, a: Record<string, unknown>) {
      const store = (c as { store: Store }).store;
      const st = await store.get("settings", "main");
      await store.update("settings", "main", { data: { ...(st?.data ?? {}), arbor: { ...a, read_at: nowIso() } } });
      return { saved: true };
    },
  },
];
