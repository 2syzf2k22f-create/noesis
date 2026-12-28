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
import { voiceTools } from "./voice.mts";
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
const UI_ONLY = new Set(["navigate", "highlight", "open_panel", "open_side_by_side", "close_side_by_side", "move_chatbox", "set_timer"]);
const AFTER_PAGE = { error: "You've just read a web page, so PC control and changes to Reg's data are locked until his next message. Tell him what you found and what you'd do, and ask him to say yes; then do it." };

for (const t of IN_BROWSER ? browserTools(process.env.NOESIS_CONV_ID || null) : TOOLS) {
  server.registerTool(t.name, { description: t.description, inputSchema: t.input }, async (args: unknown) => {
    try {
      if (pageRead && !UI_ONLY.has(t.name) && !isReadOnly(t.name, (args ?? {}) as Record<string, unknown>)) return { content: [{ type: "text" as const, text: JSON.stringify(AFTER_PAGE) }] };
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
async function viaPc(tool: string, args: unknown) {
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

// PC control (on Reg's PC, or through it from the Pi): risky commands become approval cards
if (!IN_BROWSER && process.env.NOESIS_PC !== "0") for (const t of [...PC_TOOLS, ...DESK_TOOLS, ...FILE_TOOLS, ...SPEC_TOOLS, ...BROWSER_TOOLS]) {
  const isBrowser = BROWSER_TOOLS.includes(t as never);
  const remote = PROXY && !SPEC_TOOLS.includes(t as never); // spec import only needs the internet: runs right here
  server.registerTool(t.name, { description: remote ? `${t.description} (Runs on Reg's PC: only while it's on.)` : t.description, inputSchema: t.input }, async (given: unknown) => {
    try {
      if (pageRead && !isBrowser) return { content: [{ type: "text" as const, text: JSON.stringify(AFTER_PAGE) }] };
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
    try { return { content: [{ type: "text" as const, text: JSON.stringify(await t.run(ctx, args ?? {})) }] }; }
    catch (e) { return { isError: true, content: [{ type: "text" as const, text: String((e as Error).message ?? e) }] }; }
  });
}

await server.connect(new StdioServerTransport());
