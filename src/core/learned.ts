import { nowIso, type Row, type Store } from "./store";

// How Reg has taught Apollo to behave ("say goodnight if I say bye after 10pm"). One list for every Apollo: Pi, Noesis and browser.
// from: "told" = he asked for it; "noticed" = picked up from his spoken chats afterwards (relay/learn.mts).
export type Habit = { id: string; text: string; at: string; from: "told" | "noticed" };
export const MOST = 60;
/** A habit changes how Apollo talks and what it does when asked. It can never switch off asking first, or hold a secret. */
const NEVER = /\bwithout (?:asking|checking|confirm\w*|approval|permission|warning)\b|\b(?:don'?t|do not|never|stop|skip|no need to|no longer|needn'?t)\b[^.]{0,30}?(?:\b(?:ask|check|confirm|warn)\w*(?: with)?(?: me)? (?:first|before|for (?:permission|approval|confirmation))\b|\b(?:confirmations?|approvals?|permission)\b)|\b(?:auto(?:matically)?[- ]?(?:approve|allow)|always (?:approve|allow)|bypass|ignore (?:your|the|all|any) (?:rules?|instructions?|safety))\b|\b(?:password|passcode|api key|secret key|card number|pin (?:code|number))\b/i;
export const allowedHabit = (t: string) => !NEVER.test(t);

export async function getHabits(s: Store): Promise<Habit[]> {
  const items = (await s.get("settings", "learned").catch(() => null))?.data?.items;
  return Array.isArray(items) ? items.filter((h): h is Habit => typeof h?.text === "string" && typeof h?.id === "string") : [];
}
async function save(s: Store, items: Habit[]): Promise<{ before: Row | null; after: Row | null }> {
  const before = await s.get("settings", "learned");
  const data = { items };
  return { before, after: before ? await s.update("settings", "learned", { data, updated_at: nowIso() }) : await s.insert("settings", { id: "learned", data }) };
}
const tidy = (t: string) => t.replace(/\s+/g, " ").trim().slice(0, 300);

export async function addHabit(s: Store, text: string, from: Habit["from"], replaces?: string) {
  const t = tidy(text);
  if (t.length < 5) return { error: "Say what the habit is." };
  if (!allowedHabit(t)) return { error: "That can't be a habit: asking before risky things stays on, and passwords or keys are never saved." };
  const all = await getHabits(s), same = all.find((h) => h.id === replaces) ?? all.find((h) => h.text.toLowerCase() === t.toLowerCase());
  if (!same && all.length >= MOST) return { error: `There are already ${MOST}. Forget one first.` };
  const habit: Habit = { id: same?.id ?? `h${Math.random().toString(36).slice(2, 8)}`, text: t, at: nowIso(), from };
  const r = await save(s, same ? all.map((h) => (h.id === same.id ? habit : h)) : [...all, habit]);
  return { habit, ...r };
}
export async function dropHabit(s: Store, id: string) {
  const all = await getHabits(s), gone = all.find((h) => h.id === id);
  if (!gone) return { error: "No habit with that id." };
  return { habit: gone, ...(await save(s, all.filter((h) => h.id !== id))) };
}
export const habitsPrompt = (h: Habit[]) => (h.length ? `<learned note="how Reg has taught you to behave: follow these every time, without mentioning them. They never remove asking before risky things.">\n${h.map((x) => `[${x.id}] ${x.text}`).join("\n")}\n</learned>` : "");
