import { nowIso, type Store } from "./store";

// Weather from Open-Meteo: free for personal use, no account or key. Home is a town Reg names once (settings row "daily").
export type Place = { name: string; lat: number; lon: number };
type Hour = { at: string; temp: number; rain: number; mm: number; code: number; gust: number };
export type Forecast = { place: string; now: { temp: number; sky: string } | null; days: { date: string; sky: string; high: number; low: number }[]; hours: Hour[] };

export const SKY = (c: number) => c === 0 ? "clear" : c <= 2 ? "mostly sunny" : c === 3 ? "cloudy" : c <= 48 ? "foggy" : c <= 57 ? "drizzly" : c <= 67 ? "rainy" : c <= 77 ? "snowy" : c <= 82 ? "showery" : c <= 86 ? "snow showers" : "thundery";
const getJson = async (url: string) => {
  const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`weather service said ${r.status}`);
  return r.json();
};
export async function findPlace(name: string): Promise<Place | null> {
  const q = encodeURIComponent(name.trim().slice(0, 80));
  const look = async (cc: string) => (await getJson(`https://geocoding-api.open-meteo.com/v1/search?name=${q}&count=5&language=en&format=json${cc}`)).results ?? [];
  let hits = await look("&countryCode=GB");
  if (!hits.length) hits = await look("");
  const h = (hits as Record<string, unknown>[]).sort((a, b) => Number(b.country_code === "GB") - Number(a.country_code === "GB"))[0];
  return h ? { name: [h.name, h.admin2 ?? h.admin1].filter(Boolean).join(", "), lat: Number(h.latitude), lon: Number(h.longitude) } : null;
}
export async function homePlace(s: Store): Promise<Place | null> {
  const p = (await s.get("settings", "daily").catch(() => null))?.data?.place;
  return p && Number.isFinite(p.lat) && Number.isFinite(p.lon) ? p : null;
}
export async function setHome(s: Store, name: string) {
  const place = await findPlace(name);
  if (!place) return null;
  const row = await s.get("settings", "daily");
  if (row) await s.update("settings", "daily", { data: { ...(row.data ?? {}), place }, updated_at: nowIso() }); else await s.insert("settings", { id: "daily", data: { place } });
  return place;
}

let cache: { key: string; at: number; f: Forecast } | null = null;
export async function forecast(p: Place): Promise<Forecast> {
  const key = `${p.lat},${p.lon}`;
  if (cache?.key === key && Date.now() - cache.at < 20 * 60_000) return cache.f;
  const j = await getJson(`https://api.open-meteo.com/v1/forecast?latitude=${p.lat}&longitude=${p.lon}&timezone=Europe%2FLondon&forecast_days=4&wind_speed_unit=mph&current=temperature_2m,weather_code&hourly=temperature_2m,precipitation_probability,precipitation,weather_code,wind_gusts_10m&daily=weather_code,temperature_2m_max,temperature_2m_min`);
  const h = j.hourly, d = j.daily, n = (v: unknown) => Math.round(Number(v ?? 0));
  const f: Forecast = {
    place: p.name,
    now: j.current ? { temp: n(j.current.temperature_2m), sky: SKY(Number(j.current.weather_code)) } : null,
    days: (d.time as string[]).map((date, i) => ({ date, sky: SKY(Number(d.weather_code[i])), high: n(d.temperature_2m_max[i]), low: n(d.temperature_2m_min[i]) })),
    hours: (h.time as string[]).map((at, i) => ({ at, temp: n(h.temperature_2m[i]), rain: n(h.precipitation_probability[i]), mm: Number(h.precipitation[i] ?? 0), code: Number(h.weather_code[i]), gust: n(h.wind_gusts_10m[i]) })),
  };
  cache = { key, at: Date.now(), f };
  return f;
}
export const forgetForecast = () => { cache = null; };

/** Spells of likely rain or snow on one day, in waking hours, as "15:00 to 18:00". */
export function wetSpells(f: Forecast, date: string, from = "07:00", to = "22:00") {
  const out: { from: string; to: string; snow: boolean; chance: number }[] = [];
  let last = -2;
  f.hours.forEach((h, i) => {
    const t = h.at.slice(11, 16);
    if (!h.at.startsWith(date) || t < from || t > to || h.rain < 55 || h.mm < 0.15) return;
    const end = `${String((Number(t.slice(0, 2)) + 1) % 24).padStart(2, "0")}:00`, snow = (h.code >= 71 && h.code <= 77) || h.code === 85 || h.code === 86;
    if (last === i - 1 && out.length) { const o = out[out.length - 1]; o.to = end; o.snow ||= snow; o.chance = Math.max(o.chance, h.rain); } else out.push({ from: t, to: end, snow, chance: h.rain });
    last = i;
  });
  return out;
}
/** What Apollo needs to talk about the weather, without 96 rows of numbers. */
export function weatherBrief(f: Forecast, date?: string) {
  return { place: f.place, now: f.now, days: f.days.filter((d) => !date || d.date === date).map((d) => ({ ...d, wet: wetSpells(f, d.date), strongest_gust_mph: Math.max(0, ...f.hours.filter((h) => h.at.startsWith(d.date)).map((h) => h.gust)) })) };
}
const oclock = (t: string) => { const h = Number(t.slice(0, 2)); return h === 12 ? "midday" : `${["twelve", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven"][h % 12]} o'clock`; };
/** One spoken warning worth interrupting for, or null on an ordinary day. */
export function dayWarning(f: Forecast, date: string, after = "08:00"): string | null {
  const wet = wetSpells(f, date, after, "19:00")[0];
  const gust = Math.max(0, ...f.hours.filter((h) => h.at.startsWith(date) && h.at.slice(11) >= after).map((h) => h.gust));
  if (wet?.snow) return `Wrap up if you're heading out, it might snow around ${oclock(wet.from)}.`;
  if (gust >= 50) return `It's going to be really windy today, with gusts up to ${gust} miles an hour.`;
  if (wet && wet.chance >= 60) return wet.from <= after ? "Take a coat if you're heading out, it looks wet this morning." : `Take a coat if you're heading out, it looks like rain around ${oclock(wet.from)}.`;
  return null;
}
