// AI backends. Today: Claude Code headless on the Pro plan. Swap in an API backend later
// by implementing the same interface.
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export type PlanWindow = { utilization: number; resetsAt: number; status: string };
export type RunResult = {
  text: string;
  model: string;
  tokensIn: number;
  tokensOut: number;
  isError: boolean;
  rateLimited: { resetsAt: number | null } | null;
  /** Answered on extra-usage credits (plan limit reached). */
  overage?: boolean;
  plan: Record<string, PlanWindow> | null;
  /** Tools Apollo called in this run, with counts. */
  tools?: Record<string, number>;
};
export type RunOpts = {
  model: string;
  system: string;
  prompt: string;
  /** Path to an MCP config JSON; omit for a run with no tools at all. */
  mcpConfig?: string;
  /** Built-in Claude Code tools to allow (only research jobs use this: "WebSearch,WebFetch"). */
  builtins?: string[];
  /** Claude Code's own WebSearch + WebFetch (read-only internet). */
  web?: boolean;
  onText?: (soFar: string) => void;
  timeoutMs?: number;
  /** Build mode only: run inside the repo with file edits auto-accepted. */
  cwd?: string;
  permissionMode?: "acceptEdits";
  /** Pictures sent with the question (data URLs): passed to Claude as image content. */
  images?: string[];
  /** How much Claude thinks first. Low for spoken replies: Haiku can't turn thinking off, only down. */
  effort?: "low" | "medium" | "high";
  /** A Claude started earlier with warm() and the same model, system prompt and tools: it answers without the start-up wait. */
  ready?: Ready | null;
};
export type Ready = { child: ChildProcessWithoutNullStreams; key: string; at: number };
const keyOf = (o: RunOpts) => JSON.stringify([o.model, o.system, o.mcpConfig, o.web, o.effort]);
export interface Backend {
  name: string;
  /** Start Claude now and leave it waiting for its question. */
  warm(o: Omit<RunOpts, "prompt">): Ready;
  run(o: RunOpts): Promise<RunResult>;
}

/** Empty working directory so no CLAUDE.md or project settings leak into Apollo jobs. */
const SANDBOX = join(import.meta.dirname, ".sandbox");
const PROMPTS = join(import.meta.dirname, ".prompts");
/** One file per distinct system prompt (named by content), reused across jobs. */
function sysFile(text: string) {
  mkdirSync(PROMPTS, { recursive: true });
  let h = 0; for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0;
  const f = join(PROMPTS, `system-${(h >>> 0).toString(36)}-${text.length}.txt`);
  if (!existsSync(f)) writeFileSync(f, text, "utf8");
  return f;
}

/**
 * Find Claude Code's real executable so it can be started WITHOUT a shell. On Windows the npm
 * "claude" command is a .cmd wrapper, and going through cmd.exe mangles arguments (empty values
 * vanish, newlines in the system prompt break), which silently re-enabled Claude Code's own tools.
 */
export function resolveClaude() {
  if (process.env.CLAUDE_BIN) return process.env.CLAUDE_BIN;
  if (process.platform === "win32") {
    const cands = [
      join(process.env.APPDATA ?? "", "npm", "node_modules", "@anthropic-ai", "claude-code", "bin", "claude.exe"),
      join(process.env.USERPROFILE ?? "", ".local", "bin", "claude.exe"),
      join(process.env.LOCALAPPDATA ?? "", "Programs", "claude", "claude.exe"),
    ];
    const hit = cands.find((c) => existsSync(c));
    if (hit) return hit;
    throw new Error(`Couldn't find claude.exe (looked in ${cands.join("; ")}). Set CLAUDE_BIN in .env.relay to its full path.`);
  }
  return "claude";
}

/** Defer MCP tool definitions (Claude Code tool search). NOESIS_TOOL_SEARCH=0 turns it off. */
const TOOL_SEARCH = process.env.NOESIS_TOOL_SEARCH !== "0";
export const claudeCode = (bin = resolveClaude()): Backend => {
  const start = (o: RunOpts, structured: boolean) => {
    mkdirSync(SANDBOX, { recursive: true });
    const args = [
      "-p", "--model", o.model,
      "--output-format", "stream-json", "--verbose", "--include-partial-messages",
      "--no-session-persistence",
      // via a file: exact text, no quoting problems, and the same file content keeps prompt caching
      "--system-prompt-file", sysFile(o.system),
      // No built-in tools at all (no Bash, no files, no web). Only the site's MCP tools.
      // ToolSearch: the site's ~100 tools are loaded on demand instead of sent with every step (far fewer tokens, faster)
      "--tools", [...new Set([...(o.builtins ?? []), ...(o.web ? ["WebSearch", "WebFetch"] : []), ...(o.mcpConfig && TOOL_SEARCH ? ["ToolSearch"] : [])].map((b) => b.replace(/\(.*$/, "")))].join(","),
      "--strict-mcp-config",
    ];
    // with images (or when it starts before the question exists), the question goes in as a structured message on stdin
    if (structured) args.push("--input-format", "stream-json");
    if (o.effort) args.push("--effort", o.effort);
    const allowed = [...(o.mcpConfig ? ["mcp__noesis", ...(TOOL_SEARCH ? ["ToolSearch"] : [])] : []), ...(o.builtins ?? []), ...(o.web ? ["WebSearch", "WebFetch"] : [])];
    if (o.mcpConfig) args.push("--mcp-config", o.mcpConfig);
    if (allowed.length) args.push("--allowedTools", ...allowed);
    if (o.permissionMode) args.push("--permission-mode", o.permissionMode);
    // belt and braces: Apollo jobs never get Claude Code's own file, shell or agent tools
    if (!o.builtins?.length) args.push("--disallowedTools", "Bash", "Read", "Edit", "Write", "Glob", "Grep", "NotebookEdit", ...(o.web ? [] : ["WebFetch", "WebSearch"]), "Task", "TodoWrite");
    // never through a shell (see resolveClaude)
    return spawn(bin, args, { cwd: o.cwd ?? SANDBOX, stdio: ["pipe", "pipe", "pipe"], shell: false, windowsHide: true, env: { ...process.env, ...(TOOL_SEARCH ? { ENABLE_TOOL_SEARCH: process.env.ENABLE_TOOL_SEARCH ?? "auto:5" } : {}) } }) as ChildProcessWithoutNullStreams;
  };
  return {
  name: "claude-code",
  warm(o) {
    const child = start({ ...o, prompt: "" }, true);
    child.on("error", () => {}); // it's checked again before it's used
    child.stdin.on("error", () => {});
    return { child, key: keyOf({ ...o, prompt: "" }), at: Date.now() };
  },
  run(o) {
    const imgs = (o.images ?? []).map((d) => /^data:(image\/[a-z]+);base64,(.+)$/.exec(d)).filter((m): m is RegExpExecArray => !!m);
    const ready = o.ready && o.ready.key === keyOf(o) && o.ready.child.exitCode === null && !o.ready.child.killed && o.ready.child.stdin.writable ? o.ready.child : null;
    if (o.ready && !ready) o.ready.child.kill();
    const structured = !!ready || imgs.length > 0;

    return new Promise((resolve, reject) => {
      const child = ready ?? start(o, structured);
      const res: RunResult = { text: "", model: o.model, tokensIn: 0, tokensOut: 0, isError: false, rateLimited: null, plan: null };
      let limitSeen: { resetsAt: number | null } | null = null;
      let buf = "", errBuf = "", turnText = "";
      const timer = setTimeout(() => child.kill(), o.timeoutMs ?? 5 * 60_000);

      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (chunk: string) => {
        buf += chunk;
        let nl;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, nl);
          buf = buf.slice(nl + 1);
          if (!line.trim()) continue;
          let ev;
          try { ev = JSON.parse(line); } catch { continue; }
          if (ev.type === "stream_event") {
            const e = ev.event;
            if (e?.type === "message_start") turnText = ""; // text before a tool call is replaced by the final turn
            if (e?.type === "content_block_delta" && e.delta?.type === "text_delta") {
              turnText += e.delta.text;
              o.onText?.(turnText);
            }
            if (e?.type === "message_start" && e.message?.model) res.model = e.message.model;
            if (e?.type === "content_block_start" && e.content_block?.type === "tool_use") {
              const n = String(e.content_block.name ?? "?").replace(/^mcp__noesis__/, "");
              res.tools = { ...(res.tools ?? {}), [n]: (res.tools?.[n] ?? 0) + 1 };
            }
          } else if (ev.type === "rate_limit_event") {
            const info = ev.rate_limit_info ?? {};
            res.plan = info.unifiedWindows ?? res.plan;
            // the plan window can say "rejected" while extra-usage credits still pay for the answer: only count it as
            // limited if the run actually fails (checked when it ends), never throw away an answer that came back
            if (info.status && info.status !== "allowed" && info.status !== "allowed_warning") limitSeen = { resetsAt: info.resetsAt ?? null };
            if (info.isUsingOverage || info.overageStatus === "allowed") res.overage = true;
          } else if (ev.type === "result") {
            res.text = (ev.result ?? turnText).trim();
            res.isError = !!ev.is_error;
            const u = ev.usage ?? {};
            res.tokensIn = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
            res.tokensOut = u.output_tokens ?? 0;
            const m = Object.keys(ev.modelUsage ?? {})[0];
            if (m) res.model = m;
          }
        }
      });
      child.stderr.setEncoding("utf8");
      child.stderr.on("data", (c: string) => { errBuf += c; });
      child.on("error", (e) => { clearTimeout(timer); reject(e); });
      child.on("close", (code) => {
        clearTimeout(timer);
        if (limitSeen && (res.isError || !res.text.trim())) res.rateLimited = limitSeen;
        if (!res.text && !res.rateLimited && code !== 0) return reject(new Error(errBuf.trim().slice(-500) || `claude exited ${code}`));
        if (!res.rateLimited && /usage limit|rate limit|limit reached/i.test(res.text) && res.isError) res.rateLimited = { resetsAt: null };
        resolve(res);
      });
      if (structured) {
        const content = [...imgs.map((m) => ({ type: "image", source: { type: "base64", media_type: m[1], data: m[2] } })), { type: "text", text: o.prompt }];
        child.stdin.end(`${JSON.stringify({ type: "user", message: { role: "user", content } })}\n`);
      } else child.stdin.end(o.prompt);
    });
  },
  };
};
