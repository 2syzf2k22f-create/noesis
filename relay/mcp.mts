// The site's tool server over stdio. Started by Claude Code for each Apollo job
// (NOESIS_JOB_ID tells it which job its UI actions belong to).
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { getStore } from "../src/core/getStore";
import { TOOLS } from "../src/core/tools";
import { setSemanticSearch } from "../src/core/notes";
import { semanticSearch } from "./embed.mts";
import { PC_TOOLS } from "./pc.mts";
import { FILE_TOOLS } from "./files.mts";
import { SPEC_TOOLS } from "./spec.mts";
import { DESK_TOOLS } from "./desk.mts";
import { WEB_TOOLS } from "./web.mts";
import { BROWSER_TOOLS, READS_PAGES } from "./browser.mts";
import { z } from "zod";
import { RELAY_PORT, voiceTools } from "./voice.mts";
import { browserTools, isReadOnly } from "../src/core/browserTools";

// The relay names .env.relay instead of copying the database key into a config file.
if (process.env.NOESIS_ENV_FILE) try { process.loadEnvFile(process.env.NOESIS_ENV_FILE); } catch { /* keys already in the environment */ }

const store = getStore();
if (!store) {
  console.error("noesis-mcp: no store configured (set SUPABASE_URL + SUPABASE_SECRET_KEY)");
  process.exit(1);
}

if (process.env.NOESIS_SMART !== "0") setSemanticSearch(semanticSearch);

const server = new McpServer({ name: "noesis", version: "0.4.0" });
const ctx = { store, jobId: process.env.NOESIS_JOB_ID || null, actor: process.env.NOESIS_ACTOR || "apollo" };

// Reg is talking to Apollo from Apollo Browser: look things up, propose changes, nothing else (see src/core/browserTools.ts).
const IN_BROWSER = process.env.NOESIS_SURFACE === "browser";
// Once this run has read a web page in his browser, that page could be trying to steer Apollo: no PC control and no
// changes to his data until his next message. One tool server runs per message, so this resets by itself.
let pageRead = false;
// ...and once it has read anything else written by other people (an email, a file, a screen), taking control of his PC needs his yes
// even if he's said Apollo needn't ask.
const OUTSIDE = /^(?:web_|read_|search_file|find_files|pc_(?:read_window|screenshot|snap|ocr|clipboard)$|search_clipboard|school_web|ingest_url|onenote_|browser_)/;
let outside = false;
const sees = (name: string, args: unknown) => { if (OUTSIDE.test(name) || /inbox/i.test(JSON.stringify(args ?? {}))) outside = true; };
const UI_ONLY = new Set(["navigate", "highlight", "open_panel", "open_side_by_side", "close_side_by_side", "move_chatbox", "set_timer"]);
const AFTER_PAGE = { error: "You've just read a web page, so PC control and changes to Reg's data are locked until his next message. Tell him what you found and what you'd do, and ask him to say yes; then do it." };

for (const t of IN_BROWSER ? browserTools(process.env.NOESIS_CONV_ID || null) : TOOLS) {
  server.registerTool(t.name, { description: t.description, inputSchema: t.input }, async (args: unknown) => {
    try {
      if (pageRead && !UI_ONLY.has(t.name) && !isReadOnly(t.name, (args ?? {}) as Record<string, unknown>)) return { content: [{ type: "text" as const, text: JSON.stringify(AFTER_PAGE) }] };
      sees(t.name, args);
      const out = await t.run(ctx, args ?? {});
      return { content: [{ type: "text" as const, text: JSON.stringify(out) }] };
    } catch (e) {
      return { isError: true, content: [{ type: "text" as const, text: String((e as Error).message ?? e) }] };
    }
  });
}

// On the Pi (main relay): PC tools are passed to the PC relay as pc_call jobs, and say so plainly when the PC is off.
const PROXY = process.env.NOESIS_PC_PROXY === "1";
const pcOnline = async () => (await store.list("relay_status", { limit: 50 }).catch(() => [])).some((r) => r.info?.platform === "win32" && Date.now() - Date.parse(r.last_heartbeat) < 45_000);
const LINE = (process.env.VOICE_TOKEN ?? "").trim();
/** The relay on this machine, which holds the direct line to the PC. null when there isn't one (or it's down). */
async function onLine(path: string, body: object, ms: number): Promise<Record<string, unknown> | null> {
  if (LINE.length < 24) return null;
  const r = await fetch(`http://127.0.0.1:${RELAY_PORT}${path}`, { method: "POST", headers: { authorization: `Bearer ${LINE}`, "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms) }).catch(() => null);
  return r?.status === 200 ? r.json() as Promise<Record<string, unknown>> : null;
}
async function viaPc(tool: string, args: unknown) {
  const quick: Record<string, unknown> | null = await onLine("/pc", { tool, args, job_id: ctx.jobId, actor: ctx.actor }, 10 * 60_000).catch(() => ({ error: "The PC went quiet in the middle of this, so it may or may not have happened. Check before doing it again." }));
  if (quick) { if (quick.error && !("result" in quick)) throw new Error(String(quick.error)); return quick.result ?? null; }
  if (!(await pcOnline())) return { error: "Reg's PC is off (or its relay isn't running), so this PC action can't run right now. Tell him; it works again once the PC is on." };
  const job = await store!.insert("jobs", { kind: "pc", status: "queued", input: { pc_call: true, tool, args, job_id: ctx.jobId, actor: ctx.actor }, ui_actions: [], output: null });
  const until = Date.now() + 10 * 60_000; // approval cards can take a while
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, 1000));
    const j = await store!.get("jobs", job.id).catch(() => null);
    if (j?.status === "done") return j.output?.result ?? null;
    if (j?.status === "error") throw new Error(String(j.error ?? "PC action failed"));
    if (j?.status === "queued" && Date.now() - Date.parse(job.created_at) > 60_000 && !(await pcOnline())) { await store!.update("jobs", job.id, { status: "error", error: "PC went offline", finished_at: new Date().toISOString() }); return { error: "Reg's PC went offline before it could do this." }; }
  }
  await store!.update("jobs", job.id, { status: "error", error: "timed out", finished_at: new Date().toISOString() }).catch(() => null);
  return { error: "The PC didn't finish this within 10 minutes." };
}

// the speaker on the Pi (only there: it needs VOICE_TOKEN in .env.relay)
if (!IN_BROWSER) for (const t of voiceTools()) server.registerTool(t.name, { description: t.description, inputSchema: t.input }, async (args: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(await t.run(ctx, args as never)) }] }));

// Whole tasks on his PC, done by Apollo itself after his yes (relay/control/), and the PC's power. Same stops wherever it's asked from.
if (!IN_BROWSER && process.env.NOESIS_PC !== "0" && LINE.length >= 24) {
  const say = (o: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(o) }] });
  server.registerTool("control_pc", { description: "Take control of Reg's PC and do a whole task on screen for him, like a person would: go to a site or app, work out how it works, click, type, play, fill in, find something. Use it whenever he asks for something on his PC or a website that takes more than one step (\"do today's Krillion daily dive\", \"find the cheapest X on eBay and open it\", \"turn on dark mode in Discord\"). goal = the whole request in his own words, with anything \"it\" or \"that\" means spelled out. here = true only if it's about the page or app already in front of him. It works by itself in the background, stops for his OK before money, sending, deleting, installing or signing in, and he's told how it went when it's done. Not for opening one app or site, music, or his own data.", inputSchema: { goal: z.string().min(3).max(2000), here: z.boolean().optional() } }, async (a) => {
    if (pageRead) return say(AFTER_PAGE);
    const r = await onLine("/control", { do: "start", goal: a.goal, here: a.here === true, sure: outside, job_id: ctx.jobId }, 20_000).catch(() => null);
    if (!r || r.error) return say({ error: r?.error ?? "PC control isn't answering right now." });
    if (r.busy) return say({ error: "You're already in control of his PC with another job. Tell him to say stop first, or wait for it to finish." });
    return say(r.more ? { started: true, now: `Say "${r.say}" or something as short, and stop: he's told how it went when it's finished. Don't say it's done.` } : { waiting_for: "him", now: `Say exactly this and stop: "${r.say}" His answer is handled for you, so don't call this again.` });
  });
  server.registerTool("pc_power", { description: "Wake Reg's PC up, put it to sleep, lock it, shut it down (off) or restart it. Shutting down and restarting ask him first.", inputSchema: { how: z.enum(["wake", "sleep", "lock", "off", "restart"]) } }, async (a) => pageRead ? say(AFTER_PAGE) : say(await onLine("/control", { do: "power", how: a.how, job_id: ctx.jobId }, 20_000).catch(() => null) ?? { error: "PC control isn't answering right now." }));
}

// PC control (on Reg's PC, or through it from the Pi): risky commands become approval cards
if (!IN_BROWSER && process.env.NOESIS_PC !== "0") for (const t of [...PC_TOOLS, ...DESK_TOOLS, ...FILE_TOOLS, ...SPEC_TOOLS, ...BROWSER_TOOLS]) {
  const isBrowser = BROWSER_TOOLS.includes(t as never);
  const remote = PROXY && !SPEC_TOOLS.includes(t as never); // spec import only needs the internet: runs right here
  server.registerTool(t.name, { description: remote ? `${t.description} (Runs on Reg's PC: only while it's on.)` : t.description, inputSchema: t.input }, async (given: unknown) => {
    try {
      if (pageRead && !isBrowser) return { content: [{ type: "text" as const, text: JSON.stringify(AFTER_PAGE) }] };
      sees(t.name, given);
      const args = isBrowser ? { ...(given as object), __trusted: !pageRead } : given;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const out = (remote ? await viaPc(t.name, args ?? {}) : await t.run(ctx as any, (args ?? {}) as any)) as Record<string, unknown> | null;
      if (READS_PAGES.has(t.name) && !out?.error) pageRead = true;
      // screenshots come back as a real image so Apollo can look at them
      const img = out?.__image as { data: string; mimeType: string } | undefined;
      if (img) {
        const { __image: _drop, ...rest } = out!;
        void _drop;
        return { content: [{ type: "image" as const, data: img.data, mimeType: img.mimeType }, { type: "text" as const, text: JSON.stringify(rest) }] };
      }
      return { content: [{ type: "text" as const, text: JSON.stringify(out) }] };
    } catch (e) {
      return { isError: true, content: [{ type: "text" as const, text: String((e as Error).message ?? e) }] };
    }
  });
}

// The hidden school browser (Teams, Arbor): on whichever machine has the signed-in profile
if (!IN_BROWSER && process.env.NOESIS_SCHOOL_WEB !== "0") for (const t of WEB_TOOLS) {
  server.registerTool(t.name, { description: t.description, inputSchema: t.input }, async (args: unknown) => {
    try { sees(t.name, args); return { content: [{ type: "text" as const, text: JSON.stringify(await t.run(ctx, args ?? {})) }] }; }
    catch (e) { return { isError: true, content: [{ type: "text" as const, text: String((e as Error).message ?? e) }] }; }
  });
}

await server.connect(new StdioServerTransport());
