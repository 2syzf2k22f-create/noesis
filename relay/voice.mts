// The private line between the speaker service on the Pi (voice/) and Apollo. Listens on 127.0.0.1 only, needs VOICE_TOKEN.
//   POST /ask    {text}        -> lines of JSON: {text} (the reply so far), {thinking}, then {done, text} or {error}
//   GET  /budget               -> {used, limit}: characters of the free Azure allowance used this month
//   POST /usage  {items:[...]} -> records what was spoken (Stats > Apollo voice)
import { createServer, type ServerResponse } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { nowIso, type Row, type Store } from "../src/core/store";
import { getVoiceStats, logVoice, type Engine } from "../src/core/voiceUsage";

export const RELAY_PORT = Number(process.env.VOICE_RELAY_PORT ?? 4517);
const SPEAKER = `http://127.0.0.1:${process.env.VOICE_SPEAKER_PORT ?? 4518}`;
const token = () => (process.env.VOICE_TOKEN ?? "").trim();
const SAME_CHAT_MS = 10 * 60_000;

/** Live text for voice jobs: straight from Claude to the speaker, without waiting for the database. */
type Listener = { text(t: string): void; thinking(): void; final?: string };
const live = new Map<string, Listener>();
export const voiceText = (jobId: string, t: string) => live.get(jobId)?.text(t);
export const voiceThinking = (jobId: string) => live.get(jobId)?.thinking();

/** The finished reply with its tone tags still in (the saved one has them taken out). */
export const voiceFinal = (jobId: string, t: string) => { const l = live.get(jobId); if (l) l.final = t; };

async function voiceChat(s: Store, text: string) {
  // carry on the last spoken chat if it was recent, otherwise start a new one
  const last = (await s.list("jobs", { eq: { kind: "apollo" }, order: { col: "created_at", asc: false }, limit: 30 })).find((j) => j.input?.source === "voice");
  const conv = last ? await s.get("conversations", String(last.input.conversation_id)) : null;
  if (conv && !conv.deleted_at && Date.now() - Date.parse(conv.updated_at ?? conv.created_at) < SAME_CHAT_MS) return conv;
  return s.insert("conversations", { title: `🔊 ${text.length > 44 ? `${text.slice(0, 43)}…` : text}`, pinned: false, deleted_at: null, updated_at: nowIso() });
}

export function startVoiceLine(store: Store, run: (job: Row) => Promise<void>, log: (...a: unknown[]) => void) {
  if (token().length < 24) return null;
  const want = Buffer.from(token());
  let asking: Promise<void> = Promise.resolve();
  const server = createServer(async (req, res) => {
    const json = (code: number, body: unknown) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
    const got = Buffer.from(String(req.headers.authorization ?? "").replace(/^Bearer\s+/i, ""));
    // web pages can't use it either: they'd send an Origin
    if (got.length !== want.length || !timingSafeEqual(got, want) || req.headers.origin) return json(401, { error: "unauthorised" });
    try {
      let raw = "";
      for await (const c of req) { raw += c; if (raw.length > 200_000) return json(413, { error: "too big" }); }
      const b = raw ? JSON.parse(raw) : {};
      if (req.method === "GET" && req.url === "/budget") { const v = await getVoiceStats(store, 1); return json(200, { used: v.used, limit: v.limit, month: v.month }); }
      if (req.method === "POST" && req.url === "/usage") {
        for (const i of (b.items ?? []).slice(0, 200)) await logVoice(store, { id: i.id, at: i.at, engine: (["hd", "neural", "backup"].includes(i.engine) ? i.engine : "neural") as Engine, voice: i.voice, chars: Number(i.chars) || 0, seconds: Number(i.seconds) || undefined, source: "pi", preview: i.preview });
        return json(200, { ok: true });
      }
      if (req.method === "POST" && req.url === "/ask") {
        const text = String(b.text ?? "").trim().slice(0, 4000);
        if (!text) return json(400, { error: "empty" });
        const mine = asking.then(() => ask(store, run, text, res, log)); // one question at a time
        asking = mine.catch(() => {});
        return void (await mine);
      }
      json(404, { error: "not found" });
    } catch (e) {
      log("voice line:", (e as Error).message);
      if (!res.headersSent) json(500, { error: "failed" }); else if (!res.writableEnded) res.end(`${JSON.stringify({ error: "failed" })}\n`);
    }
  });
  server.on("error", (e) => log("voice line off:", e.message));
  server.listen(RELAY_PORT, "127.0.0.1", () => log(`voice line ready on 127.0.0.1:${RELAY_PORT}`));
  return server;
}

async function ask(s: Store, run: (job: Row) => Promise<void>, text: string, res: ServerResponse, log: (...a: unknown[]) => void) {
  const send = (o: unknown) => { if (!res.writableEnded && !res.destroyed) res.write(`${JSON.stringify(o)}\n`); };
  res.writeHead(200, { "content-type": "application/x-ndjson" });
  const conv = await voiceChat(s, text);
  const msg = await s.insert("messages", { conversation_id: conv.id, role: "user", content: text });
  await s.update("conversations", conv.id, { updated_at: nowIso() });
  // already "running": it goes straight to Claude instead of joining the queue behind other jobs
  const job = await s.insert("jobs", { kind: "apollo", status: "running", started_at: nowIso(), conversation_id: conv.id, ui_actions: [], output: null, input: { source: "voice", conversation_id: conv.id, message_id: msg.id, text, model_pref: "auto", mode: "chat" } });
  const mine: Listener = { text: (t) => send({ text: t }), thinking: () => send({ thinking: true }) };
  live.set(job.id, mine);
  try { await run(job); } finally { live.delete(job.id); }
  const end = await s.get("jobs", job.id);
  if (end?.status === "done") send({ done: true, text: mine.final ?? end.output?.text ?? "" });
  else { log("voice question failed:", end?.error); send({ error: end?.output?.rate_limited ? "limit" : "failed", retry_at: end?.output?.retry_at ?? null }); }
  res.end();
}

/** Apollo's control over its own speaker. Only offered on the machine that has one. */
async function speaker(path: string, body?: object) {
  const r = await fetch(`${SPEAKER}${path}`, { method: body ? "POST" : "GET", headers: { authorization: `Bearer ${token()}`, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(5000) }).catch(() => null);
  return r ? r.json() : { error: "Apollo's speaker service on the Pi isn't running." };
}
export const voiceTools = () => token().length < 24 ? [] : [{
  name: "voice_control",
  description: "Apollo's own speaker in Reg's room (the Juice Boom on the Pi). status = volume and whether it's talking; set_volume (0-100); change_volume (e.g. -10 for 'a bit quieter'); stop = stop talking; timer = a timer of `seconds` that he HEARS when it ends (use this, not set_timer, when he asks out loud); say = speak a line out loud (only when Reg asks for something to be said on the speaker, not for normal replies; a tone tag like [cheerful] may start it). This isn't his PC's volume.",
  input: { action: z.enum(["status", "set_volume", "change_volume", "stop", "say", "timer"]), seconds: z.number().min(1).max(86400).optional(), value: z.number().min(-100).max(100).optional(), text: z.string().max(1500).optional() },
  async run(_: unknown, a: { action: string; value?: number; text?: string; seconds?: number }) {
    if (a.action === "status") return speaker("/status");
    if (a.action === "stop") return speaker("/stop", {});
    if (a.action === "say") return a.text ? speaker("/say", { text: a.text }) : { error: "nothing to say" };
    if (a.action === "timer") return a.seconds ? speaker("/timer", { seconds: a.seconds }) : { error: "seconds missing" };
    if (a.value == null) return { error: "value missing" };
    return speaker("/volume", a.action === "set_volume" ? { set: a.value } : { change: a.value });
  },
}];
