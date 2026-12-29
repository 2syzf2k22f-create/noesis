// The private line between the speaker service on the Pi (voice/) and Apollo. Listens on 127.0.0.1 only, needs VOICE_TOKEN.
//   POST /ask    {text, reply} -> lines of JSON: {text} (the reply so far), {thinking}, then {done, text} or {error}
//                                 (reply: said after Apollo's last answer without "Hey Apollo"; {ignored} if it wasn't meant for Apollo)
//   POST /prepare {}           -> he's started talking: load what an answer needs now, while he speaks
//   GET  /budget               -> {used, limit}: characters of the free Azure allowance used this month
//   POST /usage  {items:[...]} -> records what was spoken (Stats > Apollo voice)
import { createServer, type ServerResponse } from "node:http";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { nowIso, type Row, type Store } from "../src/core/store";
import { getHabits } from "../src/core/learned";
import { isRoutine } from "../src/core/routines";
import { forget, loaded, prepare } from "./ahead.mts";
import { getVoiceStats, logVoice, type Engine } from "../src/core/voiceUsage";

export const RELAY_PORT = Number(process.env.VOICE_RELAY_PORT ?? 4517);
const SPEAKER = `http://127.0.0.1:${process.env.VOICE_SPEAKER_PORT ?? 4518}`;
const token = () => (process.env.VOICE_TOKEN ?? "").trim();
const SAME_CHAT_MS = 10 * 60_000;
const LEARN_AFTER_MS = Number(process.env.VOICE_LEARN_MS ?? 4 * 60_000);

/** Live text for voice jobs: straight from Claude to the speaker, without waiting for the database. */
type Listener = { text(t: string): void; thinking(): void; final(t: string): void; saved: Promise<unknown> };
const live = new Map<string, Listener>();
export const voiceText = (jobId: string, t: string) => live.get(jobId)?.text(t);
export const voiceThinking = (jobId: string) => live.get(jobId)?.thinking();

/** The finished reply with its tone tags still in (the saved one has them taken out). */
export const voiceFinal = (jobId: string, t: string) => live.get(jobId)?.final(t);
/** The question is stored while Claude is already working on it: wait for this before writing anything that refers to it. */
export const voiceSaved = (jobId: string) => live.get(jobId)?.saved;

async function voiceChat(s: Store, text: string | null) {
  // carry on the last spoken chat if it was recent, otherwise start a new one
  const last = (await s.list("jobs", { eq: { kind: "apollo" }, order: { col: "created_at", asc: false }, limit: 15, select: ["input", "created_at"] })).find((j) => j.input?.source === "voice");
  const conv = last ? await s.get("conversations", String(last.input.conversation_id)) : null;
  if (conv && !conv.deleted_at && Date.now() - Date.parse(conv.updated_at ?? conv.created_at) < SAME_CHAT_MS) return conv;
  if (text === null) return null;
  return s.insert("conversations", { title: `🔊 ${text.length > 44 ? `${text.slice(0, 43)}…` : text}`, pinned: false, deleted_at: null, updated_at: nowIso() });
}

export function startVoiceLine(store: Store, run: (job: Row) => Promise<void>, log: (...a: unknown[]) => void, nextId: () => string | undefined = () => undefined, build: (s: Store, convId: string) => Promise<unknown> = async () => {}, ended: (convId: string, since: string) => void = () => {}) {
  if (token().length < 24) return null;
  const want = Buffer.from(token());
  let asking: Promise<void> = Promise.resolve(), busy = 0;
  const getReady = () => { if (!busy) prepare(store, async (quiet) => { const c = await voiceChat(quiet, null); await build(quiet, c?.id ?? "00000000-0000-0000-0000-000000000000"); }); };
  // a few minutes after the last word, look back at the chat for anything worth learning
  let quietTimer: NodeJS.Timeout | null = null, chat: { id: string; since: string } | null = null;
  const later = (id: string) => {
    if (chat?.id !== id) { if (chat) ended(chat.id, chat.since); chat = { id, since: new Date(Date.now() - 60_000).toISOString() }; }
    if (quietTimer) clearTimeout(quietTimer);
    quietTimer = setTimeout(() => { const c = chat; chat = null; if (c) ended(c.id, c.since); }, LEARN_AFTER_MS);
  };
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
      if (req.method === "POST" && req.url === "/prepare") { getReady(); return json(200, { ok: true }); }
      if (req.method === "POST" && req.url === "/ask") {
        const text = String(b.text ?? "").trim().slice(0, 4000);
        if (!text) return json(400, { error: "empty" });
        busy++;
        const mine = asking.then(() => ask(store, run, text, res, log, nextId(), b.reply === true, b.leaving === true, later, { ...(isRoutine(b.routine) ? { routine: b.routine, extra: b.extra ?? null } : {}), ...(typeof b.just_said === "string" ? { just_said: b.just_said.slice(0, 600) } : {}) })); // one question at a time
        asking = mine.catch(() => {}).then(() => { busy--; forget(); getReady(); }); // ready for his next one, with this chat in it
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

/** What Apollo writes when he was talking to someone else. */
export const NOT_ME = "[not for me]";
export const isIgnored = (t: string) => t.trim().toLowerCase().startsWith(NOT_ME);

const CARD_MS = 10 * 60_000;
const said = (t: string) => t.toLowerCase().replace(/[^a-z' ]+/g, " ").replace(/\b(?:apollo|please|thanks|thank you|um|uh|oh|well|mate)\b/g, " ").replace(/\s+/g, " ").trim();
const AGREE = /^(?:(?:yes|yeah|yep|yup|sure|ok|okay|allow|allowed|allow it|allow that|go on|go ahead|go for it|do it|do that|run it|that's fine|sounds good|definitely|of course)(?: |$))+$/;
const REFUSE = /^(?:(?:no|nope|nah|don't|do not|deny|denied|cancel|cancel it|cancel that|stop|leave it|don't do it|don't do that|don't run it|don't allow it|never ?mind|not now)(?: |$))+$/;
/** "Yes" or "allow" out loud does what the Allow card does, for the one command Apollo has just asked about. Checked here, never by the AI. */
export async function settleCard(s: Store, convId: string, text: string): Promise<string | null> {
  const t = said(text), yes = AGREE.test(t), no = REFUSE.test(t);
  if (!yes && !no) return null;
  const open = (await s.list("jobs", { eq: { kind: "pc", status: "proposed" }, order: { col: "created_at", asc: false }, limit: 20 }))
    .filter((j) => j.input?.conversation_id === convId && Date.now() - Date.parse(j.created_at) < CARD_MS);
  if (!open.length) return null;
  if (no) {
    for (const j of open) await s.update("jobs", j.id, { status: "cancelled", finished_at: nowIso(), output: { step: "Denied" } });
    return "Okay, I won't.";
  }
  if (open.length > 1) return "There's more than one thing waiting for a yes, so pick on the cards in Noesis.";
  const job = open[0];
  // deleting files, shutting down and the like: a stray "yeah" from the TV mustn't be enough
  if (job.input?.hard && !/\ballow\b/.test(t)) return "That one's a bit risky, so say allow if you're sure.";
  await s.update("jobs", job.id, { status: "queued", input: { ...job.input, approved_by: "reg", approved_at: nowIso(), approved_via: "voice", rule_id: null }, output: { step: "Allowed out loud: running on your PC" } });
  return "Okay, on it.";
}

async function ask(s: Store, run: (job: Row) => Promise<void>, text: string, res: ServerResponse, log: (...a: unknown[]) => void, jobId: string = randomUUID(), reply = false, leaving = false, later: (convId: string) => void = () => {}, more: { routine?: string; extra?: unknown; just_said?: string } = {}) {
  const send = (o: unknown) => { if (!res.writableEnded && !res.destroyed) res.write(`${JSON.stringify(o)}\n`); };
  res.writeHead(200, { "content-type": "application/x-ndjson" });
  const s2 = loaded(s);
  if (leaving) {
    // goodbye is instant, unless he's taught Apollo something about goodbyes
    const [habits, facts] = await Promise.all([getHabits(s2), s2.list("profile_facts", { order: { col: "key", asc: true }, limit: 40 })]);
    if (!BYE_HABIT.test([...habits.map((h) => h.text), ...facts.map((f) => `${f.key} ${f.value}`)].join(" "))) { send({ done: true, text: "", plain: true }); return void res.end(); }
  }
  const conv = (await voiceChat(s2, text))!;
  later(conv.id);
  const settled = more.routine || more.just_said ? null : await settleCard(s, conv.id, text); // his "yes" was to something else
  if (settled) {
    await s.insert("messages", { conversation_id: conv.id, role: "user", content: text });
    await s.insert("messages", { conversation_id: conv.id, role: "assistant", content: settled });
    await s.update("conversations", conv.id, { updated_at: nowIso() });
    send({ done: true, text: settled });
    return void res.end();
  }
  const msgId = randomUUID(), input = { source: "voice", conversation_id: conv.id, message_id: msgId, text, model_pref: "auto", mode: "chat", ...(reply ? { reply: true } : {}), ...(leaving ? { leaving: true } : {}), ...more };
  // already "running": it goes straight to Claude instead of joining the queue behind other jobs. Storing it happens
  // at the same time, so the answer doesn't wait for the database.
  const job: Row = { id: jobId, kind: "apollo", status: "running", started_at: nowIso(), created_at: nowIso(), conversation_id: conv.id, ui_actions: [], output: null, input };
  const { created_at: _made, ...stored } = job;
  const saved = Promise.all([
    s.insert("jobs", stored),
    s.insert("messages", { id: msgId, conversation_id: conv.id, role: "user", content: text }),
    s.update("conversations", conv.id, { updated_at: nowIso() }),
  ]);
  saved.catch(() => {}); // looked at again below
  let answered = false;
  const finish = (o: object) => { if (answered) return; answered = true; send(o); res.end(); };
  live.set(jobId, {
    text: (t) => { if (!NOT_ME.startsWith(t.trim().toLowerCase().slice(0, NOT_ME.length))) send({ text: t }); }, thinking: () => send({ thinking: true }), saved,
    final: (t) => finish(isIgnored(t) ? { done: true, ignored: true } : { done: true, text: t }), // he hears the end at once; saving it carries on
  });
  try { await run(job); await saved; } finally { live.delete(jobId); }
  if (answered) return;
  const end = await s.get("jobs", jobId);
  if (end?.status === "done") return finish({ done: true, text: end.output?.text ?? "" });
  log("voice question failed:", end?.error);
  finish({ error: end?.output?.rate_limited ? "limit" : "failed", retry_at: end?.output?.retry_at ?? null });
}
const BYE_HABIT = /\b(?:bye|goodbye|good ?night|night|leav\w*|sign(?:ing)? off|see you|end (?:of )?(?:the|a|our) (?:chat|conversation))\b/i;

const LONGEST = 700; // characters: past this the rest is easier to read than to listen to
/** What to say of a reply that was written for a screen. Only ever grows as the reply grows, so nothing is said twice. */
export function sayable(t: string, done = false) {
  const plain = t.replace(/```[\s\S]*?(```|$)/g, "\n").replace(/^\s*\|.*$/gm, "").replace(/\$\$[\s\S]*?(\$\$|$)/g, " ");
  if (plain.length <= LONGEST) return { text: plain, done };
  const cut = plain.slice(0, LONGEST), end = Math.max(...[". ", "! ", "? ", ".\n", "\n"].map((x) => cut.lastIndexOf(x)));
  return { text: `${plain.slice(0, end > 200 ? end + 1 : LONGEST).trimEnd()}\nThe rest is on your screen.`, done: true };
}

/** Reads a typed reply (Noesis or Apollo Browser) out on the Pi's speaker as it's written, when Reg has switched that on. */
export function aloud(s: Store, listen = false) {
  if (token().length < 24) return null;
  const id = randomUUID(), began = Date.now();
  let next: { text: string; done: boolean } | null = null, sending = false, finished = false;
  const pump = async () => {
    if (sending) return;
    sending = true;
    while (next) { const n = next; next = null; await speaker("/feed", { id, listen, ...n }).catch(() => null); }
    sending = false;
  };
  // the Stop button in Noesis: checked while it's talking
  const watch = setInterval(async () => {
    const row = await s.get("settings", "speaker").catch(() => null);
    if (Date.parse(row?.data?.stop_at ?? "") > began) { finished = true; next = null; clearInterval(watch); await speaker("/stop", {}); return; }
    if (Date.now() - began > 6 * 60_000) return clearInterval(watch);
    if (finished && !sending && Date.now() - last > 4000 && !(await speaker("/status").catch(() => null))?.talking) clearInterval(watch);
  }, 1000);
  let last = Date.now();
  const give = (t: string, done: boolean) => { if (finished) return; const x = sayable(t, done); finished = x.done; last = Date.now(); next = x; void pump(); };
  return { text: (t: string) => give(t, false), end: (t: string) => give(t, true) };
}
/** Is reading browser replies out switched on? (Set in Noesis, so the browser itself needs no change.) */
export const browserAloud = async (s: Store) => (await s.get("settings", "speaker").catch(() => null))?.data?.browser === true;

/** Apollo's control over its own speaker. Only offered on the machine that has one. */
export async function speaker(path: string, body?: object) {
  const r = await fetch(`${SPEAKER}${path}`, { method: body ? "POST" : "GET", headers: { authorization: `Bearer ${token()}`, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(5000) }).catch(() => null);
  return r ? r.json() : { error: "Apollo's speaker service on the Pi isn't running." };
}
type VoiceTool = { name: string; description: string; input: z.ZodRawShape; run(_: unknown, a: any): Promise<unknown> }; // eslint-disable-line @typescript-eslint/no-explicit-any
export const voiceTools = (): VoiceTool[] => token().length < 24 ? [] : [{
  name: "voice_control",
  description: "Apollo's own speaker in Reg's room (the Juice Boom on the Pi). status = volume and whether it's talking; set_volume (0-100); change_volume (e.g. -10 for 'a bit quieter'); pronounce = remember how a word or name is said, when he corrects you (`word`, and `sounds_like` as a plain respelling an English reader would say right, e.g. Siobhan / Shiv-awn; empty sounds_like undoes it); stop = stop talking; speak_up = whether you bring things up by yourself (gym in ten minutes, homework due, goals, rain): `text` on or off; listen_off / listen_on = stop or start listening for Hey Apollo on its mic (status says which); timer = a timer of `seconds` that he HEARS when it ends (use this, not set_timer, when he asks out loud); alarm = wake him or go off at a clock time (`at` as YYYY-MM-DDTHH:MM, UK time; `text` = what it's for; it rings until he says stop); alarm_demo = play the alarm sound so he can hear it (`text` morning, classic or bells; none = the one he uses); alarm_sound = change it to `text` and play it; timers = list the timers and alarms with ids and time left; cancel_timer = cancel one by `id`, or all of them with no id; waiting_words = the little \"I'll check\" lines while you work: `text` off, on or fewer; say = speak a line out loud (only when Reg asks for something to be said on the speaker, not for normal replies; a tone tag like [cheerful] may start it). This isn't his PC's volume.",
  input: { action: z.enum(["status", "set_volume", "change_volume", "stop", "say", "timer", "alarm", "alarm_demo", "alarm_sound", "timers", "cancel_timer", "waiting_words", "pronounce", "speak_up", "listen_on", "listen_off"]), at: z.string().max(25).optional(), id: z.string().max(12).optional(), word: z.string().max(40).optional(), sounds_like: z.string().max(60).optional(), seconds: z.number().min(1).max(86400).optional(), value: z.number().min(-100).max(100).optional(), text: z.string().max(1500).optional() },
  async run(_: unknown, a: { action: string; value?: number; at?: string; id?: string; text?: string; seconds?: number; word?: string; sounds_like?: string }) {
    if (a.action === "status") return speaker("/status");
    if (a.action === "listen_on" || a.action === "listen_off") return speaker("/ears", { on: a.action === "listen_on" });
    if (a.action === "stop") return speaker("/stop", {});
    if (a.action === "say") return a.text ? speaker("/say", { text: a.text }).then((r: object) => ({ ...r, note: "Queued: it's heard after you stop talking, so don't say it has played." })) : { error: "nothing to say" };
    if (a.action === "timer") return a.seconds ? speaker("/timer", { seconds: a.seconds }) : { error: "seconds missing" };
    if (a.action === "alarm") return a.at ? speaker("/timer", { at: a.at, label: a.text ?? "" }) : { error: "at missing" };
    if (a.action === "alarm_demo" || a.action === "alarm_sound") return speaker("/alarm_sound", { which: a.text ?? "", keep: a.action === "alarm_sound" });
    if (a.action === "timers") return speaker("/timer", { list: true });
    if (a.action === "cancel_timer") return speaker("/timer", { cancel: a.id ?? "all" });
    if (a.action === "speak_up") return speaker("/speak_up", { set: a.text ?? "" });
    if (a.action === "waiting_words") return speaker("/waiting", { set: a.text ?? "" });
    if (a.action === "pronounce") return a.word ? speaker("/sounds", { word: a.word, like: a.sounds_like ?? "" }) : { error: "word missing" };
    if (a.value == null) return { error: "value missing" };
    return speaker("/volume", a.action === "set_volume" ? { set: a.value } : { change: a.value });
  },
}, {
  name: "focus_session",
  description: "Timed work and breaks, called out on the speaker in his room. status = his modes, and the session running now with time left. start: a mode by name (focus is 25/5 x4, deep work 50/10 x3, light 15/5 x4, plus his own), or change work/rest (minutes) and rounds for this one. save_mode: keep a new mode under a name (or change one). stop: end it.",
  input: { action: z.enum(["status", "start", "stop", "save_mode"]), mode: z.string().max(30).optional(), work: z.number().min(5).max(180).optional(), rest: z.number().min(0).max(60).optional(), rounds: z.number().int().min(1).max(12).optional() },
  async run(_: unknown, a: { action: string; mode?: string; work?: number; rest?: number; rounds?: number }) { return speaker("/focus", a); },
}];
