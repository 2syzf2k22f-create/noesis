// Liverpool's matches, from ESPN's open scoreboard (no key). It isn't an official service, so everything here copes with it going away.
const BASE = "https://site.api.espn.com/apis/site/v2/sports/soccer", LFC = "364";
type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
export type Match = { id: string; at: string; league: string; opponent: string; home: boolean; state: "pre" | "in" | "post"; clock: string; us: number; them: number; goals: { ours: boolean; who: string | null; minute: string; own: boolean; pen: boolean }[] };

const getJson = async (url: string): Promise<J> => {
  const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`scores service said ${r.status}`);
  return r.json();
};
const num = (v: unknown) => Number(typeof v === "object" && v ? (v as J).value ?? (v as J).displayValue : v) || 0;
export function readMatch(e: J, league?: string): Match | null {
  const c = e?.competitions?.[0], t = c?.competitors as J[] | undefined;
  const us = t?.find((x) => String(x.team?.id ?? x.id) === LFC), them = t?.find((x) => String(x.team?.id ?? x.id) !== LFC);
  if (!us || !them) return null;
  const st = c.status ?? e.status ?? {};
  return {
    id: String(e.id), at: String(e.date), league: league ?? String(e.league?.slug ?? "eng.1"), opponent: String(them.team?.shortDisplayName ?? them.team?.displayName ?? "them"), home: us.homeAway === "home",
    state: ["in", "post"].includes(st.type?.state) ? st.type.state : "pre", clock: String(st.displayClock ?? ""), us: num(us.score), them: num(them.score),
    goals: ((c.details ?? []) as J[]).filter((d) => d.scoringPlay && !d.shootout).map((d) => ({ ours: String(d.team?.id) === LFC, who: d.athletesInvolved?.[0]?.displayName ?? null, minute: String(d.clock?.displayValue ?? ""), own: !!d.ownGoal, pen: !!d.penaltyKick })),
  };
}
export async function fixtures(): Promise<Match[]> {
  return (((await getJson(`${BASE}/all/teams/${LFC}/schedule?fixture=true`)).events ?? []) as J[]).map((e) => readMatch(e)).filter((m): m is Match => !!m);
}
export async function liveMatch(m: Pick<Match, "id" | "league" | "at">): Promise<Match | null> {
  const day = m.at.slice(0, 10).replace(/-/g, "");
  const e = (((await getJson(`${BASE}/${m.league}/scoreboard?dates=${day}`)).events ?? []) as J[]).find((x) => String(x.id) === m.id);
  return e ? readMatch(e, m.league) : null;
}
const COUNT = ["nil", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
export function goalLine(m: Match): string {
  const g = [...m.goals].reverse().find((x) => x.ours);
  const score = `${COUNT[m.us] ?? m.us} ${COUNT[m.them] ?? m.them}`;
  const now = m.us > m.them ? `${score} to Liverpool` : m.us === m.them ? `${COUNT[m.us] ?? m.us} all` : `it's ${COUNT[m.them] ?? m.them} ${COUNT[m.us] ?? m.us} to ${m.opponent}`;
  const who = g?.own ? "An own goal" : g?.who ? `${g.who}${g.pen ? " from the spot" : ""}` : "";
  return `Liverpool have scored! ${who ? `${who}. ` : ""}${now[0].toUpperCase()}${now.slice(1)}.`;
}
