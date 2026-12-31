// Music on his PC: finds what he asked for in the Apple Music app, presses play, and checks with Windows that it really started.
import { Hands } from "./hands.mts";

import type { MusicWant as Want } from "../../src/core/control";
export type { Want };
export type Played = { ok: boolean; /** where it's coming out, if that isn't where it was meant to */ at?: "pc"; /** what was picked */ what?: string; now?: Now | null; why?: string; ms: number; trace: string[] };
export type Now = { app: string; title: string; artist: string; album: string; state: string };
export type Item = { sec: string; name: string };
type Found = { i: number; kind: "song" | "artist" | "album" | "playlist" | "video" | "station"; title: string; by: string; points: number };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const plain = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/['’`]/g, "").replace(/&/g, " and ").replace(/\$/g, "s").replace(/[^\p{L}\p{N}]+/gu, " ").replace(/\b(?:the|a)\b/g, " ").replace(/\s+/g, " ").trim();
const KINDS: Record<string, Found["kind"]> = { song: "song", artist: "artist", album: "album", ep: "album", single: "album", playlist: "playlist", "music video": "video", station: "station", "radio station": "station" };
/** "Firework Song · Katy Perry" -> a song called Firework by Katy Perry. */
export function readItem(x: Item): Omit<Found, "i" | "points"> | null {
  const m = /^(.*\S)\s+(Song|Artist|Album|EP|Single|Playlist|Music Video|Station|Radio Station)(?:\s*·\s*(.*))?$/i.exec(x.name.replace(/\s+Explicit(?=\s|$)/g, ""));
  if (m) return { kind: KINDS[m[2].toLowerCase()], title: m[1].trim(), by: (m[3] ?? "").split(" · ").pop()!.trim() };
  if (x.sec === "Artists") return { kind: "artist", title: x.name, by: "" };
  if (x.sec === "Mine") return { kind: "playlist", title: x.name, by: "" };
  return null; // (the lower rows run the title and the artist together: the top results say which is which)
}
const VERSION = /\b(?:remix|mixed|live|karaoke|instrumental|acoustic|sped up|slowed|cover|tribute|remaster(?:ed)?|edit|version|demo|commentary|lullaby|8 bit)\b/;
/** The best match for what he asked for, or null if none of them is it. */
export function choose(want: Want, items: Item[]): Found | null {
  const by = /^(.+?) (?:by|from) (.+)$/i.exec(want.q), q = plain(want.q), qw = new Set(q.split(" ")), title = plain(by?.[1] ?? want.q), artist = plain(by?.[2] ?? "");
  let best: Found | null = null;
  items.forEach((x, i) => {
    const r = readItem(x); if (!r) return;
    const t = plain(r.title), core = plain(r.title.replace(/[([].*?[)\]]/g, " ")) || t, a = plain(r.by), all = new Set(`${t} ${a}`.split(" "));
    const covered = [...qw].filter((w) => w && w !== "by" && w !== "from" && all.has(w)).length / Math.max(1, [...qw].filter((w) => w !== "by" && w !== "from").length);
    let p = 0;
    if (r.kind === "artist" && !artist && t !== q && ` ${q} `.includes(` ${t} `) && t !== q.replace(/s$/, "")) p = 45 * covered + 8;
    else if (r.kind === "artist") p = !artist && t === q ? 92 : artist && t === artist && /^(?:something|anything|some|music|songs?)$/.test(title) ? 120 : t === q.replace(/s$/, "") ? 100 : 0;
    else if (core === title || t === title) p = artist ? (a === artist || a.includes(artist) || artist.includes(a) && !!a ? 115 : 45) : 90;
    else if (a && `${core} ${a}` === q || a && `${a} ${core}` === q) p = 115;
    else if (covered === 1) p = 75; else if (covered >= 0.6) p = 45 * covered;
    if (!p) return;
    if (want.kind) p += r.kind === want.kind ? 60 : -50; else p += { song: 8, artist: 6, album: 3, playlist: 0, station: -10, video: -25 }[r.kind];
    if (VERSION.test(plain(r.title)) && !VERSION.test(q)) p -= 30;
    p -= Math.min(i, 12) * 2.5;                                   // Apple puts the likeliest first
    if (!best || p > best.points) best = { i, ...r, points: Math.round(p) };
  });
  if (best && (best as Found).points >= 30) return best;
  if (want.loose) for (const [i, x] of items.entries()) { const r = readItem(x); if (r && r.kind === want.kind) return { ...r, i, points: 30 }; }
  return null;
}
/** Which line of an album is the song. "Track 4 Firework 3 minutes, 48 seconds" */
export function trackOf(title: string, tracks: string[]) {
  const names = tracks.map((t) => t.replace(/^Track \d+\s+/, "").replace(/\s+(?:\d+ hours?,? )?(?:\d+ minutes?)?,? ?(?:\d+ seconds?)?$/, "").replace(/\s+Explicit$/, "")), want = plain(title);
  let i = names.findIndex((n) => plain(n) === want); if (i < 0) i = names.findIndex((n) => plain(n).startsWith(want) || (plain(n).length > 3 && want.startsWith(plain(n))));
  return i;
}
const WHY: Record<string, string> = { AM_MISSING: "Apple Music isn't installed on your PC.", AM_CLOSED: "Apple Music didn't open.", AM_SETUP: "Apple Music needs you to finish setting it up first.", AM_NOBOX: "I couldn't find Apple Music's search box.", AM_NOPAGE: "Apple Music's search didn't load. Is the internet all right?", SLOW: "Apple Music has got stuck.", BEHIND: "I couldn't get to Apple Music." };
const NOTICE = "Apple Music wants you to sign in or subscribe. It's on your PC screen.";

export class Music {
  private hands = new Hands();
  private busy: Promise<unknown> = Promise.resolve();
  warm() { if (Hands.available()) void this.hands.start().catch(() => {}); }
  stop() { this.hands.stop(); }
  async now() { const r = await this.hands.do<{ now: Now | null; all?: Now[] }>("playing", {}, 9000); return r.now ?? null; }
  /** pause, resume, next, previous: whatever's playing, Apple Music first. */
  async press(how: "pause" | "resume" | "next" | "previous"): Promise<{ ok: boolean; why?: string }> {
    const r = await this.hands.do<{ ok?: boolean; none?: boolean }>("player", { how }, 9000).catch(() => ({ ok: false, none: true })); if (!r.none) return { ok: r.ok !== false };
    const b = await this.hands.do<{ ok: boolean }>("am_button", { how }, 6000).catch(() => null); return b?.ok ? { ok: true } : { ok: false, why: "Nothing's playing." };
  }
  /** What a search brings up. */
  async find(q: string) { await this.hands.start(); await this.hands.do("am_open", {}, 45_000); const go = (last: boolean) => this.hands.do<{ items: Item[] }>("am_search", { q, last }, 25_000).then((r) => r.items); const a = await go(false).catch(() => []); return a.length ? a : go(true); }
  /** Lines a song up: straight after this one, or at the end. */
  async queue(q: string, when: "next" | "later"): Promise<{ ok: boolean; what?: string; why?: string }> {
    try {
      const items = await this.find(q.replace(/ by /i, " ")), c = choose({ q, kind: "song" }, items); if (!c || c.kind !== "song") return { ok: false, why: `I couldn't find ${q} on Apple Music.` };
      const row = items.findIndex((x) => x.sec === "Songs" && plain(x.name.replace(/\s+Explicit(?=\s|$)/g, "")) === plain(`${c.title} ${c.by}`)), what = `${c.title} by ${c.by}`;
      let r = row >= 0 ? await this.hands.do<{ pressed?: string }>("am_song", { i: row, when }, 9000) : null;
      if (!r?.pressed) { const page = await this.hands.do<{ tracks?: string[] }>("am_go", { i: c.i, tracks: true }, 15_000), track = trackOf(c.title, page.tracks ?? []); if (track >= 0) r = await this.hands.do<{ pressed?: string }>("am_song", { track, when }, 9000); }
      return r?.pressed ? { ok: true, what } : { ok: false, what, why: `I found ${what}, but couldn't line it up.` };
    } catch (e) { const m = (e as Error).message; return { ok: false, why: Object.entries(WHY).find(([k]) => m.includes(k))?.[1] ?? "Something went wrong with Apple Music." }; }
  }
  /** Apple Music's own speaker list: "Apollo" is the one in his room (voice/airplay.py). */
  private expect = false;
  private async speaker(on: "pc" | "speaker", sure: boolean, mark: (s: string) => void): Promise<boolean> {
    if (sure) this.expect = true;
    const r = await this.hands.do<{ ok?: boolean; already?: boolean; none?: string; all?: string[]; was?: string[] }>("am_speaker", { name: on === "pc" ? "My Computer" : "Apollo", ...(this.expect && on === "speaker" ? { wait: 4000 } : {}) }, 20_000).catch((e) => ({ none: (e as Error).message, ok: false, all: [], was: [] as string[], already: false }));
    mark(`speaker ${on}: ${r.already ? "already" : r.ok ? "chosen" : `no (${r.none ?? "wouldn't connect"})`}${r.all?.length ? `, of ${r.all.join(", ")}` : ""}`); return !!r.ok || (on === "pc" && r.none === "button");
  }
  /** Moves what's playing to his room or back to the PC. */
  async move(on: "pc" | "speaker") { const trace: string[] = []; await this.hands.start(); const o = await this.hands.do<{ min: boolean }>("am_open", {}, 45_000); try { return { ok: await this.speaker(on, on === "speaker", (s) => trace.push(s)), trace }; } finally { if (o.min) await this.hands.do("am_hide").catch(() => {}); } }
  /** One at a time: a second request waits for the first to finish pressing things. */
  play(w: Want, ready = false): Promise<Played> { const go = this.busy.then(() => this.go(w, ready)); this.busy = go.catch(() => null); return go; }
  private async go(w: Want, ready: boolean): Promise<Played> {
    const t0 = Date.now(), trace: string[] = [], mark = (s: string) => trace.push(`${Date.now() - t0}ms ${s}`.slice(0, 400)), end = (o: Omit<Played, "ms" | "trace">): Played => ({ ...o, ms: Date.now() - t0, trace });
    if (!Hands.available()) return end({ ok: false, why: "That only works on your Windows PC." });
    const h = this.hands; let hidden = false, what = "", front = 0;
    try {
      await h.start(); const before = await this.now().catch((e) => { mark(`now: ${(e as Error).message}`); return null; });
      front = (await h.do<{ h: number }>("am_front").catch(() => ({ h: 0 }))).h; const o = await h.do<{ fresh: boolean; min: boolean }>("am_open", {}, 45_000); hidden = o.min; mark(`open${o.fresh ? " (was closed)" : ""}${o.min ? " (was minimised)" : ""}`);
      let there = await this.speaker(w.on ?? "speaker", ready, mark), want = w.on !== "pc" && (w.on === "speaker" || ready);
      // (it may only connect once something's playing)
      const settle = async () => { if (!there && want) there = await this.speaker("speaker", false, mark); return !there && want ? { at: "pc" as const } : {}; };
      let done = false;
      if (w.mine || w.kind === "playlist") {
        const { lists } = await h.do<{ lists: string[] }>("am_lists", {}, 9000), q = plain(w.q), at = lists.map(plain), i = [at.indexOf(q), at.findIndex((n) => n.startsWith(q)), at.findIndex((n) => ` ${n} `.includes(` ${q} `))].find((n) => n >= 0) ?? -1; mark(`${lists.length} playlists of his, ${i < 0 ? "none" : lists[i]}`);
        if (i >= 0) { what = lists[i]; const r = await h.do<{ play: boolean }>("am_list", { i }, 12_000); if (!r.play) return end({ ok: false, what, why: `I found ${what}, but it has no play button. It might be empty.` }); await h.do("am_press", { shuffle: !!w.shuffle }); done = true; }
        else if (w.mine) return end({ ok: false, why: `I can't see a playlist called ${w.q}.` });
      }
      if (!done) {
        const ask = w.q.replace(/ by /i, " "), find = (last: boolean) => h.do<{ how: string; items: Item[] }>("am_search", { q: ask, last }, 25_000);
        let r = await find(false).catch((e) => { if (!/AM_NOPAGE|AM_NOBOX/.test((e as Error).message)) throw e; return null; });
        if (!r?.items.length) { mark("nothing came up: once more"); r = await find(true); }          // just opened, or it missed the first go
        mark(`${r.how}: ${r.items.slice(0, 9).map((x) => x.name).join(" | ")}`);
        const c = choose(w, r.items); if (!c) return end({ ok: false, why: `I couldn't find ${w.q} on Apple Music.` });
        what = c.kind === "artist" || !c.by ? c.title : `${c.title} by ${c.by}`; mark(`picked ${c.kind} ${what} (${c.points})`);
        // the same song in the Songs row can be played from there, without opening its album
        const row = c.kind === "song" ? r.items.findIndex((x) => x.sec === "Songs" && plain(x.name.replace(/\s+Explicit(?=\s|$)/g, "")) === plain(`${c.title} ${c.by}`)) : -1;
        const quick = row >= 0 ? await h.do<{ pressed?: string; none?: string }>("am_song", { i: row }, 9000) : null; if (row >= 0) mark(`from its row: ${quick?.pressed ?? `no ${quick?.none}`}`);
        if (!quick?.pressed) {
        const page = await h.do<{ play?: boolean; none?: boolean; notice?: boolean; tracks?: string[] }>("am_go", { i: c.i, tracks: c.kind === "song" }, 15_000); if (page.notice) return end({ ok: false, what, why: NOTICE });
        const track = c.kind === "song" ? trackOf(c.title, page.tracks ?? []) : -1; mark(`page: ${page.play ? "play" : "no play button"}, ${page.tracks?.length ?? 0} tracks${c.kind === "song" ? `, song is ${track + 1}` : ""}`);
        if (page.none) return end({ ok: false, what, why: `I found ${what}, but couldn't open it.` });
        if (c.kind === "song" && track < 0) return end({ ok: false, what, why: `I found ${what}, but not where to press play on it.` });
        if (track >= 0) { const s = await h.do<{ pressed?: string; none?: string }>("am_song", { track }, 9000); mark(`from the album: ${s.pressed ?? `no ${s.none}`}`); if (!s.pressed) return end({ ok: false, what, why: `I found ${what}, but its play button wasn't there.` }); }
        else { await h.do("am_press", { shuffle: !!w.shuffle }); mark("pressed"); }
        }
      }
      if (front) await h.do("am_back", { h: front }).catch(() => {});
      // Windows knows what's really playing
      for (const until = Date.now() + 9000; Date.now() < until;) {
        await sleep(200); const n = await this.now().catch(() => null);
        if (n && /applemusic/i.test(n.app) && n.state === "Playing" && n.title && (n.title !== before?.title || before?.state !== "Playing" || Date.now() > until - 5000)) { mark(`playing ${n.title} by ${n.artist}`); return end({ ok: true, what, now: n, ...(await settle()) }); }
        if (Date.now() > until - 7500) {
          const st = await h.do<{ notice: boolean; button: string; enabled: boolean }>("am_state").catch(() => null);
          if (st?.notice) { mark("Apple's message came up"); hidden = false; return end({ ok: false, what, why: NOTICE }); }
          // its own button says pause: it's playing, even if Windows hasn't been told
          if (Date.now() > until - 4500 && st?.enabled && /^(?:pause|stop)$/i.test(st.button)) { mark(`its button says ${st.button}${n ? `; Windows says ${n.app} ${n.state} ${n.title}` : "; Windows says nothing"}`); return end({ ok: true, what, now: null, ...(await settle()) }); }
        }
      }
      const s = await h.do<{ button: string; enabled: boolean }>("am_state").catch(() => null); mark(`not playing: button ${s?.button} ${s?.enabled}`);
      return end({ ok: false, what, why: `I pressed play on ${what}, but nothing started.` });
    } catch (e) { const m = (e as Error).message; mark(`stopped: ${m}`); return end({ ok: false, what, why: Object.entries(WHY).find(([k]) => m.includes(k))?.[1] ?? "Something went wrong with Apple Music." }); }
    finally { if (hidden) await h.do("am_hide").catch(() => {}); if (front) await h.do("am_back", { h: front }).catch(() => {}); }
  }
}
let one: Music | null = null;
export const theMusic = () => (one ??= new Music());
