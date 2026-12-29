import { dayView } from "./day";
import { openHomework } from "./voicePrompt";
import { todayUk } from "./schoolWeek";
import type { Row, Store } from "./store";
import { forecast, homePlace, weatherBrief } from "./weather";

// The morning briefing and the night recap: everything they need is looked up first, so Apollo only has to talk.
export type Routine = "briefing" | "recap";
export const isRoutine = (x: unknown): x is Routine => x === "briefing" || x === "recap";

const RULES: Record<Routine, string> = {
  briefing: `Give him his morning briefing. Spoken, warm, about 45 to 70 words, no list. In this order, skipping anything empty: the weather in half a sentence (and a coat if it'll rain), the shape of his day, anything due or tested today or tomorrow, one thing worth doing first. If it's the school holidays say so and leave lessons out. If there's no home town saved, skip the weather and end by asking which town he's nearest to, so you can add it. Don't end with any other question.`,
  recap: `Give him his night recap. Spoken, relaxed, about 45 to 70 words, no list. What he actually got done today (only what's in done_today; if it's empty don't pretend, and don't nag), then tomorrow in a sentence, and anything due tomorrow he hasn't finished. Then ONE question at the end: if no alarm is set, what time he wants one (offer the time he usually has if you know it); if one is set, just say when it's for and wish him a good night.`,
};
export async function routinePrompt(s: Store, which: Routine, extra: unknown) {
  const today = todayUk(), tomorrow = new Date(Date.parse(`${today}T12:00:00Z`) + 864e5).toISOString().slice(0, 10);
  const uk = (iso: unknown) => iso ? new Date(String(iso)).toLocaleDateString("en-CA", { timeZone: "Europe/London" }) : "";
  const list = (t: string, limit = 300) => s.list(t, { order: { col: "created_at", asc: false }, limit }).catch(() => [] as Row[]);
  const [a, b, hw, place] = await Promise.all([dayView(s, today), dayView(s, tomorrow), openHomework(s), homePlace(s)]);
  const wx = place ? await forecast(place).then((f) => weatherBrief(f)).catch(() => null) : null;
  let done: object | undefined;
  if (which === "recap") {
    const [todos, home, study, sets, plan] = await Promise.all([list("todos", 1000), list("homework", 1000), list("study_sessions"), list("sets"), list("plan_items", 2000)]);
    done = {
      todos: todos.filter((t) => t.done && !t.deleted_at && uk(t.done_at ?? t.updated_at) === today).map((t) => t.title).slice(0, 12),
      homework: home.filter((h) => h.status === "done" && !h.deleted_at && uk(h.done_at ?? h.updated_at) === today).map((h) => h.title).slice(0, 12),
      minutes_studied: study.filter((x) => !x.deleted_at && uk(x.created_at) === today).reduce((n, x) => n + (Number(x.minutes) || 0), 0),
      gym_sets: sets.filter((x) => !x.deleted_at && uk(x.created_at) === today).length,
      revision_done: plan.filter((p) => String(p.date).slice(0, 10) === today && p.status === "done").map((p) => `${p.subject ?? ""} ${p.topic}`.trim()),
    };
  }
  return `<routine name="${which}">\n${RULES[which]}\nEverything is already looked up: use no tools unless he asks for something else.\n${JSON.stringify({ today: a, tomorrow: b, weather: wx ?? (place ? "unavailable right now: don't mention it" : "no home town saved"), ...(done ? { done_today: done } : {}), on_the_speaker: extra ?? null })}\n${hw}</routine>\n\n`;
}
