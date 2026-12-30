// Decides what's worth saying out loud without being asked, and hands it to the speaker on the Pi. The Pi remembers what it has
// already said (by key), so sending the same thing twice is harmless. must = waits until he's heard it; otherwise it lapses.
import { fixtures, goalLine, liveMatch, type Match } from "../src/core/football";
import { reminderItems } from "../src/core/prompt";
import { nowIso, type Store } from "../src/core/store";
import { dayWarning, forecast, homePlace } from "../src/core/weather";

export type Nudge = { key: string; text: string; must?: boolean; urgent?: boolean; until: number };
export const ukNow = (d = new Date()) => ({ date: d.toLocaleDateString("en-CA", { timeZone: "Europe/London" }), hm: d.toLocaleTimeString("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit" }) });
const listed = (a: string[]) => a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`;
const inMinutes = (n: number) => n <= 1 ? "now" : n === 10 ? "in ten minutes" : `in ${n} minutes`;

/** Things from his day: ten minutes before anything timed, and tomorrow's tests and homework once, after school. */
export async function dayNudges(s: Store, now = Date.now()): Promise<{ out: Nudge[]; keys: string[] }> {
  const { hm } = ukNow(new Date(now)), out: Nudge[] = [], keys: string[] = [];
  if (hm < "08:00" || hm >= "22:00") return { out, keys };
  const { items, eve } = await reminderItems(s);
  for (const x of items) {
    const mins = Math.round((x.at - now) / 60_000);
    if (mins > 10 || mins < -2) continue;
    out.push({ key: x.key, text: `Heads up, ${x.name} ${inMinutes(mins)}.`, until: x.at + 20 * 60_000 });
    keys.push(x.key);
  }
  if (hm >= "17:00" && hm < "21:30" && eve.length) {
    const say = eve.slice(0, 3).map((x) => x.name), more = eve.length - say.length;
    out.push({ key: `eve:${ukNow(new Date(now)).date}:${eve.map((x) => x.key).sort().join("|").slice(0, 160)}`, text: `Just so you know, for tomorrow you've got ${listed([...say, ...(more ? [`${more} more`] : [])])}.`, until: now + 4 * 3600_000 });
    keys.push(...eve.map((x) => x.key));
  }
  return { out, keys };
}
/** Reminders he asked for. These wait until he's actually there. */
export async function askedFor(s: Store, now = Date.now(), ahead = 0): Promise<(Nudge & { at: number; id: string })[]> {
  const rows = await s.list("inbox_items", { eq: { source: "Apollo reminder" }, order: { col: "created_at", asc: false }, limit: 500 });
  return rows.filter((r) => String(r.external_id ?? "").startsWith("say:") && !r.deleted_at && !r.read_at && r.deliver_at && Date.parse(r.deliver_at) <= now + ahead && Date.parse(r.deliver_at) > now - 2 * 864e5)
    .map((r) => ({ id: String(r.id), key: String(r.external_id), at: Date.parse(r.deliver_at), text: String(r.body ?? r.title), must: true, until: now + 2 * 864e5 }));
}

let next: { at: number; m: Match | null } = { at: 0, m: null }, seen: { id: string; us: number; them: number } | null = null, lastLook = 0;
/** During a Liverpool game: one line when they score, and one if it's taken away again. */
export async function goals(now = Date.now()): Promise<Nudge[]> {
  if (now - next.at > 30 * 60_000) {
    next = { at: now, m: next.m }; // a failure waits its turn too
    next.m = (await fixtures()).find((m) => m.state !== "post" && Date.parse(m.at) > now - 3 * 3600_000) ?? null;
  }
  const m = next.m;
  if (!m || now < Date.parse(m.at) - 60_000 || now > Date.parse(m.at) + 3 * 3600_000 || now - lastLook < 25_000) return [];
  lastLook = now;
  const live = await liveMatch(m);
  if (!live) return [];
  const was = seen?.id === live.id ? seen : null;
  seen = { id: live.id, us: live.us, them: live.them };
  if (live.state === "post") next.at = 0;
  if (!was) return []; // just started watching: earlier goals aren't news
  const key = `goal:${live.id}:${live.us}-${live.them}`, until = now + 4 * 60_000;
  if (live.us > was.us) return [{ key, text: goalLine(live), urgent: true, until }];
  if (live.us < was.us) return [{ key: `${key}:off:${live.clock}`, text: "Ah, that Liverpool goal's been ruled out.", urgent: true, until }];
  return [];
}

export async function weatherNudge(s: Store, now = Date.now()): Promise<Nudge[]> {
  const { date, hm } = ukNow(new Date(now));
  if (hm < "08:00" || hm >= "11:00") return [];
  const p = await homePlace(s);
  const text = p && dayWarning(await forecast(p), date, `${hm.slice(0, 2)}:00`);
  return text ? [{ key: `weather:${date}`, text, until: Date.parse(`${date}T12:00:00Z`) }] : [];
}

/** Everything, twice a minute. Each source can fail without stopping the others. */
export function startNudges(s: Store, isMain: () => boolean, speaker: (path: string, body?: object) => Promise<Record<string, unknown>>, log: (...a: unknown[]) => void) {
  const timers = new Map<string, NodeJS.Timeout>(), quiet = new Map<string, number>();
  const send = async (n: Nudge) => (await speaker("/nudge", n)) as { new?: boolean; error?: string };
  const safely = async <T,>(what: string, f: () => Promise<T>, or: T) => f().catch((e) => { if (Date.now() - (quiet.get(what) ?? 0) > 3600_000) { quiet.set(what, Date.now()); log(`speaking up (${what}):`, (e as Error).message.slice(0, 120)); } return or; });
  let n = 0;
  const tick = async () => {
    if (!isMain()) return;
    for (const r of await safely("reminders", () => askedFor(s, Date.now(), 45_000), [])) {
      const wait = r.at - Date.now();
      if (wait <= 0) await safely("speaker", () => send(r), {});
      else if (!timers.has(r.key)) timers.set(r.key, setTimeout(() => { timers.delete(r.key); void askedFor(s).then((due) => { const x = due.find((d) => d.key === r.key); if (x) return send(x); }).catch(() => {}); }, wait)); // to the second, and only if it's still wanted
    }
    for (const g of await safely("football", () => goals(), [])) await safely("speaker", () => send(g), {});
    if (n++ % 2) return; // the rest once a minute
    const day = await safely("your day", () => dayNudges(s), { out: [], keys: [] });
    let told = false;
    for (const x of day.out) told = !!(await safely("speaker", () => send(x), {} as { new?: boolean })).new || told;
    // said out loud: the next chat needn't bring it up again
    if (told) await safely("marking", async () => { const st = await s.get("settings", "main"); await s.update("settings", "main", { data: { ...(st?.data ?? {}), reminded: { ...(st?.data?.reminded ?? {}), ...Object.fromEntries(day.keys.map((k) => [k, Date.now()])) } }, updated_at: nowIso() }); }, undefined);
    if (n % 10 === 1) for (const x of await safely("weather", () => weatherNudge(s), [])) await safely("speaker", () => send(x), {});
  };
  let busy = false;
  return setInterval(() => { if (busy) return; busy = true; void tick().finally(() => { busy = false; }); }, 30_000);
}
