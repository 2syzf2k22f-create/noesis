// Telegram reminders: a message at every change in the day's timetable, as it happens. That covers each
// lesson/block start, each sub-step written inside a block ("Alarm 7:10 · shower 7:25 · leave 7:58"),
// revision sessions and exams/events. The bot token lives only in the TELEGRAM_BOT_TOKEN env var; the
// chat id comes from TELEGRAM_CHAT_ID or is learnt from the first message you send the bot.
import type { Row, Store } from "./store";

const API = "https://api.telegram.org";
const token = () => process.env.TELEGRAM_BOT_TOKEN ?? "";
export const telegramConfigured = () => Boolean(token());

const ukNow = () => {
  const d = new Date();
  const date = d.toLocaleDateString("en-CA", { timeZone: "Europe/London" });
  const time = d.toLocaleTimeString("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit", hour12: false });
  return { date, time, dow: ((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7) + 1 };
};
const mins = (t: string) => { const [h, m] = String(t).split(":").map(Number); return h * 60 + (m || 0); };
const hm = (n: number) => `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export type Change = { at: string; title: string; detail?: string; until?: string; key: string };

/** Every change in a day, in time order: block starts plus the timed sub-steps written in a block's notes. */
export async function changesOn(store: Store, date: string): Promise<Change[]> {
  const [tt, plan, ev, st] = await Promise.all([
    store.list("timetable", { limit: 500 }).catch(() => [] as Row[]),
    store.list("plan_items", { limit: 3000 }).catch(() => [] as Row[]),
    store.list("events", { limit: 1000 }).catch(() => [] as Row[]),
    store.get("settings", "main").catch(() => null),
  ]);
  const { anchorOf, weekOf, normWeek, onDate } = await import("./schoolWeek");
  const wk = weekOf(new Date(`${date}T12:00:00Z`), anchorOf(st?.data));
  const dow = ((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
  const out: Change[] = [];
  for (const l of tt) {
    if (Number(l.day) !== dow || !onDate(l, date)) continue;
    const w = normWeek(l.week); if (w && w !== wk) continue;
    const subject = String(l.subject ?? "Lesson"), room = String(l.room ?? "").trim();
    // sub-steps: "Alarm 7:10 · shower 7:25 · breakfast 7:38" -> one change each
    const steps = room.split("·").map((p) => p.trim().match(/^(.*?)\s+(\d{1,2}):(\d{2})$/)).filter(Boolean) as RegExpMatchArray[];
    if (steps.length) {
      steps.forEach((m, i) => {
        const at = hm(Number(m[2]) * 60 + Number(m[3])), nextAt = steps[i + 1] ? hm(Number(steps[i + 1][2]) * 60 + Number(steps[i + 1][3])) : String(l.end);
        out.push({ at, title: cap(m[1]), detail: subject, until: nextAt, key: `${date}|${at}|${m[1]}` });
      });
      if (!steps.some((m) => hm(Number(m[2]) * 60 + Number(m[3])) === hm(mins(l.start)))) out.push({ at: hm(mins(l.start)), title: subject, until: steps[0] ? hm(Number(steps[0][2]) * 60 + Number(steps[0][3])) : String(l.end), key: `${date}|${l.start}|${subject}` });
    } else {
      const isPlace = room && room.toLowerCase() !== subject.toLowerCase() && !/\d{1,2}:\d{2}/.test(room);
      out.push({ at: hm(mins(l.start)), title: subject, detail: isPlace ? (/^[A-Z]?\d+$/.test(room) ? `room ${room}` : room) : undefined, until: String(l.end), key: `${date}|${l.start}|${subject}` });
    }
  }
  for (const p of plan) {
    if (String(p.date).slice(0, 10) !== date || !p.start_time || !["planned", "proposed"].includes(String(p.status ?? "planned"))) continue;
    out.push({ at: hm(mins(p.start_time)), title: `${p.source === "schoolwork" ? "Schoolwork" : "Revision"}: ${p.subject ? `${p.subject} ` : ""}${p.topic ?? ""}`.trim(), detail: [p.method, p.source === "schoolwork" ? String(p.reason ?? "").split(" · ")[0].replace(/^Schoolwork → /, "for ") : ""].filter(Boolean).join(" · ") || undefined, until: hm(mins(p.start_time) + Number(p.minutes ?? 45)), key: `${date}|${p.start_time}|plan:${p.id}` });
  }
  for (const e of ev) {
    const d = new Date(e.at); if (d.toLocaleDateString("en-CA", { timeZone: "Europe/London" }) !== date) continue;
    const at = d.toLocaleTimeString("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit", hour12: false });
    out.push({ at, title: `${e.kind === "exam" ? "📝 " : ""}${e.title}`, detail: e.location ? String(e.location) : undefined, key: `${date}|${at}|event:${e.id}` });
  }
  // a Schoolwork block that has been given a focus: say what it's for, not just "Schoolwork"
  const focused = new Set(out.filter((c) => c.title.startsWith("Schoolwork: ")).map((c) => c.at));
  for (let i = out.length - 1; i >= 0; i--) if (/^school ?work$/i.test(out[i].title) && focused.has(out[i].at)) out.splice(i, 1);
  // one entry per minute+title (back-to-back blocks of the same thing), keeping the latest end; drop empty "until"s and repeated details
  const seen = new Map<string, Change>();
  for (const c of out) {
    if (c.detail && c.detail.toLowerCase() === c.title.toLowerCase()) c.detail = undefined;
    const k = `${c.at}|${c.title.toLowerCase()}`, prev = seen.get(k);
    if (!prev) seen.set(k, c); else if (c.until && (!prev.until || mins(c.until) > mins(prev.until))) prev.until = c.until;
  }
  const list = [...seen.values()].sort((a, b) => mins(a.at) - mins(b.at));
  // a step that runs on into an identical following block: extend it ("Schoolwork until 22:55")
  for (const c of list) { if (c.until && c.until === c.at) c.until = undefined; const more = list.find((x) => x !== c && x.at === c.until && x.title.toLowerCase() === c.title.toLowerCase()); if (more) { c.until = more.until; list.splice(list.indexOf(more), 1); } }
  return list;
}

export async function sendTelegram(chatId: string, text: string) {
  const r = await fetch(`${API}/bot${token()}/sendMessage`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.ok) throw new Error(`Telegram: ${j.description ?? r.status}`);
}

/** The chat to message: env var, else saved, else learnt from the latest message someone sent the bot. */
export async function chatId(store: Store): Promise<string | null> {
  if (process.env.TELEGRAM_CHAT_ID) return process.env.TELEGRAM_CHAT_ID;
  const st = await store.get("settings", "main").catch(() => null);
  if (st?.data?.telegram_chat_id) return String(st.data.telegram_chat_id);
  if (!token()) return null;
  const j = await fetch(`${API}/bot${token()}/getUpdates`).then((r) => r.json()).catch(() => null);
  const msg = [...(j?.result ?? [])].reverse().find((u: Row) => u.message?.chat?.id);
  if (!msg) return null;
  const id = String(msg.message.chat.id);
  await store.update("settings", "main", { data: { ...(st?.data ?? {}), telegram_chat_id: id } }).catch(() => null);
  return id;
}

const line = (c: Change) => `${c.at} ${c.title}${c.detail ? ` (${c.detail})` : ""}${c.until ? ` until ${c.until}` : ""}`;

/** Run every minute: send each change whose time has arrived (within the last 10 min) and hasn't been sent. */
export async function telegramTick(store: Store) {
  if (!token()) return { skipped: "TELEGRAM_BOT_TOKEN not set" };
  const st = await store.get("settings", "main").catch(() => null);
  if (st?.data?.telegram_off) return { skipped: "turned off" };
  const id = await chatId(store); if (!id) return { skipped: "no chat yet: send the bot any message" };
  const now = ukNow(), n = mins(now.time);
  const all = await changesOn(store, now.date);
  const sent = new Set<string>((st?.data?.telegram_sent as string[] | undefined) ?? []);
  const due = all.filter((c) => mins(c.at) <= n && mins(c.at) > n - 10 && !sent.has(c.key));
  // several changes at the same minute go in one message
  const groups = new Map<string, Change[]>(); for (const c of due) groups.set(c.at, [...(groups.get(c.at) ?? []), c]);
  let count = 0;
  for (const [at, cs] of groups) {
    const next = all.find((c) => mins(c.at) > mins(at));
    const text = `🔔 ${cs.map(line).join("\n🔔 ")}${next ? `\nNext: ${line(next)}` : "\nThat's the last thing today."}`;
    await sendTelegram(id, text); count++;
    for (const c of cs) sent.add(c.key);
  }
  if (count) {
    const fresh = await store.get("settings", "main").catch(() => null);
    await store.update("settings", "main", { data: { ...(fresh?.data ?? {}), telegram_sent: [...sent].filter((k) => k.startsWith(now.date)).slice(-300) } }).catch(() => null);
  }
  return { sent: count, checked: all.length, at: now.time };
}

/** Status for the settings panel. */
export async function telegramStatus(store: Store) {
  const st = await store.get("settings", "main").catch(() => null);
  const id = token() ? await chatId(store) : null;
  const today = ukNow();
  return { configured: Boolean(token()), chat: Boolean(id), off: Boolean(st?.data?.telegram_off), today: (await changesOn(store, today.date)).map((c) => ({ at: c.at, text: line(c) })), now: today.time };
}
