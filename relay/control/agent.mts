// One Claude, kept open for a whole control session. It has no tools, no files and no internet: it reads the screen as text and
// writes command lines (words.mts). Each line is handed over the moment it's finished, while the rest is still being written.
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { resolveClaude } from "../backend.mts";

export type Reply = { text: string; model: string; firstMs: number; ms: number; tokensIn: number; tokensOut: number; error?: string; limitedUntil?: number | null; plan?: Record<string, { utilization: number; resetsAt: number; status: string }> | null };
type Block = { type: "text"; text: string } | { type: "image"; source: { type: "base64"; media_type: string; data: string } };

const DIR = join(import.meta.dirname, "..", ".sandbox", "control");
/** Older versions of Claude Code don't know --safe-mode (start without his plugins and hooks): found out once, then remembered. */
let safeMode = true;

export class Agent {
  readonly born = Date.now();
  turns = 0;
  /** Size of the conversation so far, as Claude last read it. */
  size = 0;
  private child: ChildProcessWithoutNullStreams;
  private buf = "";
  private hear: ((ev: Record<string, unknown>) => void) | null = null;
  private err = "";
  private gone = false;
  private again: (() => void) | null = null;

  constructor(readonly model: string, private readonly sys: string) { this.child = this.start(); }

  private start() {
    mkdirSync(DIR, { recursive: true });
    const file = join(DIR, `system-${createHash("sha1").update(this.sys).digest("hex").slice(0, 10)}.txt`);
    writeFileSync(file, this.sys, "utf8");
    const args = ["-p", "--model", this.model, "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--include-partial-messages", "--no-session-persistence", "--system-prompt-file", file,
      "--tools", "", "--strict-mcp-config", "--effort", "low", "--setting-sources", "", ...(safeMode ? ["--safe-mode"] : []),
      "--disallowedTools", "Bash", "Read", "Edit", "Write", "Glob", "Grep", "NotebookEdit", "WebFetch", "WebSearch", "Task"];
    const child = spawn(resolveClaude(), args, { cwd: DIR, stdio: ["pipe", "pipe", "pipe"], shell: false, windowsHide: true,
      env: { ...process.env, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", DISABLE_AUTOUPDATER: "1", MAX_THINKING_TOKENS: "0" } }) as ChildProcessWithoutNullStreams;
    child.stdin.on("error", () => {}); child.on("error", (e) => { this.err += String(e); this.end(); });
    child.stdout.setEncoding("utf8"); child.stderr.setEncoding("utf8");
    child.stdout.on("data", (d: string) => {
      this.buf += d;
      for (let nl; (nl = this.buf.indexOf("\n")) >= 0;) { const l = this.buf.slice(0, nl); this.buf = this.buf.slice(nl + 1); if (l.trim()) try { this.hear?.(JSON.parse(l)); } catch { /* not JSON */ } }
    });
    child.stderr.on("data", (d: string) => { this.err = (this.err + d).slice(-2000); });
    child.on("close", () => {
      if (safeMode && /unknown option/i.test(this.err) && this.turns <= 1) { safeMode = false; this.err = ""; this.child = this.start(); this.again?.(); return; }
      this.end();
    });
    return child;
  }
  private end() { if (this.gone) return; this.gone = true; this.hear?.({ type: "gone" }); }
  alive() { return !this.gone && this.child.exitCode === null; }
  kill() { this.gone = true; this.hear?.({ type: "gone" }); try { this.child.kill(); } catch { /* already gone */ } }

  /** Say something and act on the reply line by line. */
  turn(text: string, onLine: (line: string) => void, picture?: string | null, ms = 60_000): Promise<Reply> {
    const t0 = Date.now(), r: Reply = { text: "", model: this.model, firstMs: 0, ms: 0, tokensIn: 0, tokensOut: 0 };
    this.turns++;
    return new Promise((resolve) => {
      let part = "", whole = "", limit: number | null | undefined, over = false;
      const lines = (last: boolean) => { for (let nl; (nl = part.indexOf("\n")) >= 0;) { onLine(part.slice(0, nl)); part = part.slice(nl + 1); } if (last && part.trim()) { onLine(part); part = ""; } };
      const finish = (error?: string) => { if (over) return; over = true; clearTimeout(timer); this.hear = null; this.again = null; if (!error) lines(true); r.text = whole; r.ms = Date.now() - t0; if (error) r.error = error; if (limit !== undefined && (error || !whole.trim())) r.limitedUntil = limit; resolve(r); };
      const timer = setTimeout(() => { finish("too slow"); this.kill(); }, ms);
      this.hear = (ev) => {
        if (ev.type === "gone") return finish(this.err.trim().slice(-300) || "Claude stopped");
        if (ev.type === "stream_event") {
          const e = ev.event as { type: string; delta?: { type: string; text?: string }; message?: { model?: string }; content_block?: { type: string } };
          if (e.type === "message_start" && e.message?.model) r.model = e.message.model;
          if (e.type === "content_block_delta" && e.delta?.type === "text_delta") { r.firstMs ||= Date.now() - t0; part += e.delta.text; whole += e.delta.text; lines(false); }
          if (e.type === "content_block_stop") lines(true);
        } else if (ev.type === "rate_limit_event") {
          const i = (ev.rate_limit_info ?? {}) as { unifiedWindows?: Reply["plan"]; status?: string; resetsAt?: number };
          r.plan = i.unifiedWindows ?? r.plan; if (i.status && !/^allowed/.test(i.status)) limit = i.resetsAt ?? null;
        } else if (ev.type === "result") {
          const u = (ev.usage ?? {}) as Record<string, number>;
          r.tokensIn = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0); r.tokensOut = u.output_tokens ?? 0;
          this.size = r.tokensIn + r.tokensOut;
          if (!whole && typeof ev.result === "string" && !ev.is_error) { whole = ev.result; part = ev.result; }
          if (ev.is_error && /limit/i.test(String(ev.result ?? "")) && limit === undefined) limit = null;
          finish(ev.is_error ? String(ev.result ?? "failed").slice(0, 300) : undefined);
        }
      };
      const content: Block[] = [...(picture ? [{ type: "image" as const, source: { type: "base64" as const, media_type: "image/jpeg", data: picture } }] : []), { type: "text", text }];
      const say = () => { try { this.child.stdin.write(`${JSON.stringify({ type: "user", message: { role: "user", content } })}\n`); } catch (e) { finish((e as Error).message); } };
      this.again = say; // if it had to be started again without --safe-mode
      if (this.gone) return finish("Claude isn't running");
      say();
    });
  }
}
