// A control session asked for by typing: its progress and result go into that chat, like any other reply.
import { nowIso, type Row, type Store } from "../../src/core/store";
import type { Heard, Sink } from "./remote.mts";

type Out = { text(t: string): void; end(t: string): void } | null;
/** A session Apollo started from a chat it has already replied in: what there is to say arrives as new messages. */
export function noteSink(s: Store, convId: string, out: Out = null): Sink {
  const add = (t: string) => { if (!t) return; out?.end(t); void s.insert("messages", { conversation_id: convId, role: "assistant", content: t }).then(() => s.update("conversations", convId, { updated_at: nowIso() })).catch(() => null); };
  return { kind: "chat", step: () => {}, say: () => {}, ask: add, end: add };
}
/** job: the message he sent. done(): runs once its reply is finished. */
export function chatSink(s: Store, job: Row, o: { convId: string; out?: Out; keep?: object; model?: string }): Sink & { begin(h: Heard): Promise<void> } {
  let head = "", now = "", over = false, timer: NodeJS.Timeout | null = null; const steps: string[] = [];
  const body = () => [head, steps.length ? steps.slice(-7).map((x) => `- ${x[0].toUpperCase()}${x.slice(1)}`).join("\n") : "", now].filter(Boolean).join("\n\n");
  const push = () => { if (over || timer) return; timer = setTimeout(() => { timer = null; if (!over) void s.update("jobs", job.id, { output: { text: body() || "On it.", streaming: true, control: true } }).catch(() => null); }, 200); };
  const finish = async (text: string, say = true) => {
    if (over) return; over = true; if (timer) clearTimeout(timer);
    if (say && text) o.out?.end(text);
    const m = text ? await s.insert("messages", { conversation_id: o.convId, role: "assistant", content: text }).catch(() => null) : null;
    await s.update("conversations", o.convId, { updated_at: nowIso() }).catch(() => null);
    await s.update("jobs", job.id, { status: "done", finished_at: nowIso(), ...(o.keep ? { input: o.keep } : {}), output: { text: text || "Okay.", message_id: m?.id ?? null, control: true, ...(o.model ? { model: o.model } : {}) } }).catch(() => null);
  };
  return {
    kind: "chat",
    step(t) { steps.push(t); now = ""; push(); },
    say(t) { now = t; push(); },
    ask(t) { now = `**${t}**`; push(); o.out?.end(t); },
    end(t) { void finish(t); },
    passed() { void finish(now.replace(/\*\*/g, "") || head || "Okay.", false); },
    async begin(h) { head = h.say; if (h.more) { await s.update("jobs", job.id, { output: { text: head || "On it.", streaming: true, control: true } }).catch(() => null); if (over) return; } else await finish(h.say || "Done."); },
  };
}
