// Understanding "do this on my PC" the instant he says or types it, without waiting for Claude to work it out first.
// Only clear cases are taken here. Everything else goes to Apollo as usual, who can start a control session with control_pc.

export type Step =
  | { do: "open"; what: string; as?: "site" | "app" }
  | { do: "url"; url: string }
  | { do: "scroll"; dir: "up" | "down" | "top" | "bottom" }
  | { do: "nav"; how: "back" | "forward" | "reload" | "newtab" | "closetab" | "nexttab" | "prevtab" | "reopen" }
  | { do: "window"; how: "left" | "right" | "max" | "min" | "close" | "other" | "desktop"; what?: string }
  | { do: "media"; key: "play_pause" | "next" | "previous" | "stop" | "mute" | "volume_up" | "volume_down"; times?: number }
  | { do: "volume"; to: number }
  | { do: "click"; what: string }
  | { do: "type"; text: string; enter: boolean }
  | { do: "key"; keys: string };
export type Intent =
  | { kind: "quick"; steps: Step[]; say: string }
  | { kind: "goal"; goal: string; here: boolean }
  | { kind: "power"; how: "wake" | "sleep" | "lock" | "off" | "restart" }
  | { kind: "routine"; which: "home" | "bed" }
  | { kind: "music"; do: "play"; want: MusicWant }
  | { kind: "music"; do: "pause" | "resume" | "next" | "previous" | "now" }
  | { kind: "music"; do: "move"; on: "pc" | "speaker" }
  | null;
export type MusicWant = { q: string; /** what he said it was */ kind?: "song" | "artist" | "album" | "playlist"; /** one of his own playlists */ mine?: boolean; shuffle?: boolean; /** a mood or style: anything close will do */ loose?: boolean; /** where it should come out, if he says */ on?: "pc" | "speaker" };
/** What came before: nothing, a control session that has just finished, or one that's still going. */
export type Around = { busy?: boolean; recent?: boolean; /** app = installed on his PC, site = one he's been to */ known?: (name: string) => "app" | "site" | null; /** names of sites he's had it work on */ sites?: string[]; /** he's had music on lately, so "skip" and "pause" mean that */ music?: boolean };

const SITES: Record<string, string> = { youtube: "https://www.youtube.com/results?search_query=", google: "https://www.google.co.uk/search?q=", amazon: "https://www.amazon.co.uk/s?k=", ebay: "https://www.ebay.co.uk/sch/i.html?_nkw=", wikipedia: "https://en.wikipedia.org/w/index.php?search=", reddit: "https://www.reddit.com/search/?q=", "google images": "https://www.google.co.uk/search?udm=2&q=", "google maps": "https://www.google.com/maps/search/", spotify: "https://open.spotify.com/search/", tiktok: "https://www.tiktok.com/search?q=", ebuyer: "https://www.ebuyer.com/search?q=", twitch: "https://www.twitch.tv/search?term=", netflix: "https://www.netflix.com/search?q=", "bbc iplayer": "https://www.bbc.co.uk/iplayer/search?q=" };
export const FAMOUS_NAMES = new Set(["youtube", "google", "gmail", "amazon", "ebay", "reddit", "twitter", "instagram", "tiktok", "facebook", "whatsapp", "netflix", "twitch", "wikipedia", "bbc", "bbc news", "bbc sport", "bbc iplayer", "iplayer", "chess com", "chess.com", "lichess", "wordle", "connections", "github", "chatgpt", "sky sports", "google maps", "google docs", "google drive", "google images", "linkedin", "pinterest", "physics and maths tutor", "save my exams", "dr frost", "krillion", "noesis", "claude"]);
/** Apps most people have: his PC's own list decides whether they're there. */
const COMMON_APPS = new Set(["spotify", "discord", "steam", "notepad", "calculator", "file explorer", "task manager", "word", "excel", "powerpoint", "outlook", "teams", "onenote", "vs code", "visual studio code", "paint", "apple music", "itunes", "obs", "blender", "roblox", "roblox studio", "minecraft", "epic games", "snipping tool", "terminal", "powershell", "chrome", "google chrome", "edge", "microsoft edge", "firefox", "photos", "camera", "telegram", "zoom", "slack", "figma", "photoshop", "capcut"]);
const POLITE = /^(?:(?:hey|hi|ok|okay|yo|oi|right|so|um|uh|er|well|now|and|then|also|alright|please|just|quickly|apollo|mate|can you|could you|can we|could we|would you|will you|i want you to|i d like you to|i want to|i need you to|i need to|let s|lets|go ahead and|try and|try to|do me a favour and)\s+)+/;
const TAIL = /(?:\s+(?:please|for me|now|quickly|thanks|thank you|cheers|mate|apollo|real quick|when you can|would you|will you))+$/;
/** Lower case, no punctuation (dots inside addresses stay), no politeness. */
export function plainAsk(text: string) {
  let t = text.toLowerCase().replace(/[’‘]/g, "'").replace(/["“”]/g, "").replace(/(\w)\.(?=\w)/g, "$1\u0001").replace(/[^\w\s'\u0001&+/:%£-]/g, " ").replace(/\u0001/g, ".").replace(/'/g, " ").replace(/\s+/g, " ").trim();
  for (let i = 0; i < 3; i++) t = t.replace(POLITE, "").replace(TAIL, "").trim();
  return t;
}
const apart = (a: string, b: string) => { let row = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); row = next; } return row[b.length]; };
/** A site he's been to before, named in passing and maybe misheard: "do the Krillian daily dive", "play Far Flung". */
export function siteNamed(text: string, names: string[]): string | null {
  const w = plainAsk(text).split(" "); let best: { n: string; d: number } | null = null;
  for (const n of names) {
    const want = n.toLowerCase().replace(/[^a-z0-9]/g, ""); if (want.length < 5) continue;
    for (let i = 0; i < w.length; i++) for (let k = 1; k <= 3 && i + k <= w.length; k++) {
      const got = w.slice(i, i + k).join("").replace(/[^a-z0-9]/g, ""); if (Math.abs(got.length - want.length) > 2 || got[0] !== want[0]) continue;
      const d = apart(got, want); if (d <= (want.length >= 8 ? 2 : want.length >= 6 ? 1 : 0) && (!best || d < best.d)) best = { n, d };
    }
  }
  return best?.n ?? null;
}
const PC = "(?:pc|computer|desktop|laptop|machine)";
const ON_PC = new RegExp(`\\s+(?:up\\s+)?(?:on|in) (?:my |the )?(?:${PC}|browser|screen|monitor)$`);
const NUM: Record<string, number> = { ten: 10, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, full: 100, max: 100, half: 50 };
const cap = (s: string) => s.replace(/\b[a-z]/, (c) => c.toUpperCase());
const NAMES: Record<string, string> = { youtube: "YouTube", bbc: "BBC", iplayer: "iPlayer", tiktok: "TikTok", ebay: "eBay", vs: "VS", pc: "PC", whatsapp: "WhatsApp", linkedin: "LinkedIn", github: "GitHub", chatgpt: "ChatGPT" };
export const niceName = (s: string) => s.split(" ").map((w) => NAMES[w] ?? cap(w)).join(" ");
/** Words that mean Apollo itself or Noesis, not something on the PC. */
const MINE = /\b(?:timer|alarm|reminder|timetable|homework|calendar|schedule|to ?dos?|notes?|flashcards?|workout|gym|report|settings page|journal|briefing|recap|focus|session|music|song|playlist|album|podcast|radio|lights?|leds?)\b/;
const QUESTION = /^(?:what|when|who|whose|why|how|which|where|is|are|am|was|were|did|does|do i|do you|have i|have you|has|should|would it|tell me|explain|remind|set|cancel|add|remember|log|quiz|test me)\b/;

function target(raw: string, a: Around): { what: string; as?: "site" | "app"; sure: boolean } | null {
  let what = raw.trim().replace(ON_PC, "").replace(/^(?:the|my|up)\s+/, "").trim(), as: "site" | "app" | undefined;
  const m = /^(.+?) (?:official )?(website|web site|site|web page|webpage|homepage|app|application|program)$/.exec(what);
  if (m) { what = m[1].replace(/^(?:the|my)\s+/, ""); as = /app|program/.test(m[2]) ? "app" : "site"; }
  if (!what || what.split(" ").length > 5 || /\b(?:and|then|that|this|it|a|an|some|something|anything|page|tab|window|file|folder|door|email|message)\b/.test(what)) return null;
  const addr = /^[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/\S*)?$/.test(what), k = a.known?.(what) ?? null;
  return { what, as: as ?? (addr ? "site" : k ?? (what === "apple music" ? "app" : undefined)), sure: !!as || addr || !!k || FAMOUS_NAMES.has(what) || COMMON_APPS.has(what) };
}

const NOT_MUSIC = /\b(?:games?|chess|wordle|connections|quiz|videos?|clips?|youtube|netflix|twitch|iplayer|spotify|tiktok|films?|movie|episodes?|series|podcasts?|radio|stations?|news|sounds?|noises?|alarm|timer|trailer|highlights|match|level|round|streams?|against|roblox|minecraft|steam|fifa|football|cards|poker|darts|tomorrow|tonight|every|when|until|wake|latest|newest|new|liked|favou?rites?|recently|queue|playlists|then)\b|\b(?:in|at|after) (?:\d|a (?:minute|few)|an? hour|half|one|two|three|four|five|six|seven|eight|nine|ten)\b/;
const TUNES = "(?:music|songs?|tunes?|tracks?|playlist|album)";
/** Music, when that's clearly what he means. */
export function musicIntent(text: string, a: Around = {}): Extract<Intent, { kind: "music" }> | null {
  const t = plainAsk(text); if (!t || t.split(" ").length > 14) return null;
  const is = (d: "pause" | "resume" | "next" | "previous" | "now") => ({ kind: "music" as const, do: d });
  if (new RegExp(`^(?:pause|stop|turn off|switch off|kill|cut) (?:the |this |that |my )?${TUNES}$`).test(t) || (a.music && /^(?:stop|stop it|enough|turn it off)$|^pause(?: it| that| this)?$/.test(t))) return is("pause");
  if (new RegExp(`^(?:resume|unpause|un pause|continue|carry on with|carry on|restart|play|start|put) (?:the |my |some )?(?:music|tunes)(?: on| again| back on)?$|^(?:play|put on) (?:some )?(?:music|tunes)$|^(?:put|stick|turn) (?:the |some |my )?(?:music|tunes) (?:back )?on$`).test(t) || (a.music && /^(?:resume|unpause)(?: it)?$/.test(t))) return is("resume");
  if (/^(?:skip|next|change)(?: to)?(?: (?:the|this|that))?(?: next)? (?:song|track|tune)$|^(?:play |put on )(?:the )?next (?:song|track|one)$/.test(t) || (a.music && /^(?:skip|next|skip (?:it|this|that|this one|that one)|next one)$/.test(t))) return is("next");
  if (/^(?:play |go back to |go back a |back a )?(?:the )?(?:previous|last) (?:song|track|tune)(?: again)?$|^(?:go )?back a (?:song|track)$/.test(t)) return is("previous");
  if (/^(?:what|which) (?:song|track|tune) (?:is|s) (?:this|that|playing|on)(?: now)?$|^(?:what s|what is|whats) (?:this|that|the) (?:song|track|tune)(?: called)?$|^(?:what s|what is|whats) (?:playing|on)(?: (?:right )?now)?$|^who (?:sings|sang|is singing|s singing) (?:this|that)(?: song)?$|^who (?:is|s) (?:this|that) (?:song )?by$/.test(t) && (a.music || !/^(?:what s|what is|whats) on\b/.test(t))) return is("now");

  const mv = /^(?:play|put|move|switch|send|have) (?:it|this|that|the music|my music|the song|this song)(?: back| over)? (?:on|onto|on to|to|through|out of|from) (?:the |my |your )?(speakers?|apollo|pi|pc|computer|laptop|headphones|headset)(?: instead)?$/.exec(plainAsk(text.replace(/\bapollo['’]?s? speaker/i, "your speaker")));
  if (mv) return { kind: "music", do: "move", on: /speaker|apollo|pi/.test(mv[1]) ? "speaker" : "pc" };
  const where = / (?:on|through|from|out of) (?:the |your |my )?speakers?$/.test(t) ? "speaker" as const : / (?:on|through|from) (?:the |my )?(?:pc|computer|laptop|headphones|headset)$/.test(t) ? "pc" as const : null;
  const m = /^(play|shuffle|listen to|put on|stick on|throw on|whack on|bang on) (.+)$/.exec(t); if (!m) return null;
  const x = m[2].replace(/ (?:on|in|from|using|through|out of) (?:my |the |your )?(?:pc|computer|apple music|laptop|headphones|headset|speakers?)$/, "").replace(/ on shuffle$| shuffled$/, "");
  if (NOT_MUSIC.test(x.replace(/\bnew (?=order|york|jeans|kids|radicals|rules|edition|found)/, "")) || /^(?:it|that|this|them|him|her|me|us|again|back|along|with|for|around|up|one|another|dead|hard|nice|here|now|a|an|both|all|everything)\b|^the (?:next|last|previous|first|second|third|other|same)\b|^(?:something|anything|some)$/.test(x)) return null;
  if (a.known?.(x) || FAMOUS_NAMES.has(x) || siteNamed(x, a.sites ?? [])) return null;
  // "put on my coat": only when it's plainly something to listen to
  if (!/^(?:play|shuffle|listen)/.test(m[1]) && !(/^some /.test(x) || / by /.test(x) || new RegExp(`\\b${TUNES}\\b`).test(x))) return null;
  // his own words, with their apostrophes, for the search
  const raw = new RegExp(`\\b${m[1].replace(" ", "\\s+")}\\s+(.+)$`, "i").exec(text.replace(/[’‘]/g, "'"))?.[1] ?? x;
  let q = raw.replace(/[.!?]+\s*$/, ""); for (let i = 0; i < 4; i++) q = q.replace(/[,\s]+(?:please|for me|right now|quickly|thanks|thank you|cheers|mate|apollo|would you|will you|on shuffle|shuffled|(?:on|in|from|using|through|out of) (?:my |the |your )?(?:pc|computer|apple music|laptop|headphones|headset|speakers?))\s*$/i, "").trim();
  const want: MusicWant = { q, ...(where ? { on: where } : {}), ...(m[1] === "shuffle" || / (?:on shuffle|shuffled)\b/.test(t) ? { shuffle: true } : {}) };
  let k: RegExpExecArray | null;
  if ((k = /^(my |the |a |our )?(.+?) playlist$/i.exec(q)) || (k = /^(my |the |a )?playlist (?:called |named )?(.+)$/i.exec(q))) return { kind: "music", do: "play", want: { ...want, q: k[2], kind: "playlist", ...(/my|our/i.test(k[1] ?? "") ? { mine: true } : {}) } };
  if ((k = /^(?:the )?album (.+)$/i.exec(q)) || (k = /^(?:the )?(.+?) album$/i.exec(q)) || (k = /^(?:the )?(.+?) album (by .+)$/i.exec(q))) return { kind: "music", do: "play", want: { ...want, q: k[2] ? `${k[1]} ${k[2]}` : k[1], kind: "album" } };
  if ((k = /^(?:the )?(?:song|track) (.+)$/i.exec(q))) return { kind: "music", do: "play", want: { ...want, q: k[1], kind: "song" } };
  if ((k = /^(?:some|something|anything|any) (?:songs? |music |stuff )?(?:by|from) (.+)$/i.exec(q))) return { kind: "music", do: "play", want: { ...want, q: k[1], kind: "artist" } };
  if ((k = /^(?:something|anything) (.+)$/i.exec(q)) || (k = /^(?:some )?(.+? (?:music|songs|tunes|beats|vibes|bangers|classics))$/i.exec(q))) return { kind: "music", do: "play", want: { ...want, q: k[1], kind: "playlist", loose: true } };
  return { kind: "music", do: "play", want: { ...want, q: q.replace(/^some /i, "") } };
}

export function pcIntent(text: string, a: Around = {}): Intent {
  const t = plainAsk(text); if (!t || t.length > 600) return null;
  const tune = musicIntent(text, a); if (tune) return tune;
  const onPc = ON_PC.test(t) || new RegExp(`^(?:on|in|use|using|with) (?:my |the )?(?:${PC}|browser)\\b|\\b(?:control|take over|take control of|use) (?:my |the )?(?:${PC}|browser|screen|mouse)\\b`).test(t);
  const words = t.split(" ").length;
  const one = (s: Step, say: string): Intent => ({ kind: "quick", steps: [s], say });

  // ---- the PC itself
  if (new RegExp(`^(?:wake|turn on|switch on|start|boot|power on|fire up)(?: up)? (?:my |the )?${PC}(?: up| on)?$|^(?:turn|switch|power) (?:my |the )?${PC} (?:back )?on$|^wake (?:my |the )?${PC}(?: up)?$`).test(t)) return { kind: "power", how: "wake" };
  if (new RegExp(`^(?:put|send|set) (?:my |the )?${PC} (?:to |into )?sleep(?: mode)?$|^sleep (?:my |the )?${PC}$`).test(t)) return { kind: "power", how: "sleep" };
  if (new RegExp(`^lock (?:up )?(?:my |the )?(?:${PC}|screen)$`).test(t)) return { kind: "power", how: "lock" };
  if (new RegExp(`^(?:turn off|switch off|shut down|power off|shutdown) (?:my |the )?${PC}$|^(?:turn|switch|shut|power) (?:my |the )?${PC} (?:off|down)$`).test(t)) return { kind: "power", how: "off" };
  if (new RegExp(`^(?:restart|reboot) (?:my |the )?${PC}$`).test(t)) return { kind: "power", how: "restart" };

  // ---- coming home and going to bed
  if (/^(?:i m|im|i am|i ve|ive|we re|i just|just)(?: just| finally)? (?:got |gotten |came )?(?:back |in )?(?:home|back|in)(?: home)?(?: from (?:school|sixth form|college|work|the gym|gym|training|practice|football|town|uni|holiday|there))?$|^(?:home|back) from (?:school|sixth form|college|work|the gym|training)$|^home routine$|^(?:start|run|do) (?:my |the )?(?:home|after school) routine$/.test(t) && !/^(?:i m|im|i am) (?:in|back in)$/.test(t)) return { kind: "routine", which: "home" };
  if (/^(?:good ?night|nighty? night|night night|night)$|^(?:i m|im|i am)(?: just)?(?: going| off| heading| gonna go| about to go)(?: off)? to (?:bed|sleep)$|^(?:i m|im|i am) (?:turning in|calling it a night)$|^(?:time for|off to) bed$|^bed ?time(?: routine)?$|^(?:start|run|do) (?:my |the )?(?:bed ?time|night) routine$|^(?:i m|im) going to bed good ?night$|^good ?night i m (?:going|off) to (?:bed|sleep)$/.test(t)) return { kind: "routine", which: "bed" };

  // ---- one thing, done at once
  let m: RegExpExecArray | null;
  if ((m = /^(?:scroll|page) (up|down)(?: a (?:bit|little|lot)| some)?(?: more| further)?$/.exec(t))) return one({ do: "scroll", dir: m[1] as "up" }, "");
  if ((m = /^(?:scroll|go)(?: all the way| right)?(?: back)?(?: up| down)? to the (top|bottom)(?: of (?:the |this )?page)?$/.exec(t))) return one({ do: "scroll", dir: m[1] as "top" }, "");
  if (/^(?:go )?back (?:a |one |to the (?:last|previous) )?page$|^(?:previous|last) page$/.test(t) || ((a.recent || a.busy) && /^(?:go )?back$/.test(t))) return one({ do: "nav", how: "back" }, "");
  if (/^(?:go )?forwards? (?:a |one )?page$/.test(t)) return one({ do: "nav", how: "forward" }, "");
  if (/^(?:refresh|reload)(?: (?:the|this|that) (?:page|tab|site))?(?: again)?$/.test(t) && (a.recent || / /.test(t))) return one({ do: "nav", how: "reload" }, "");
  if (/^(?:open )?(?:up )?(?:a |me a )?new tab$/.test(t)) return one({ do: "nav", how: "newtab" }, "");
  if (/^(?:close|shut) (?:this|that|the|my|the current) tab$/.test(t)) return one({ do: "nav", how: "closetab" }, "Closed.");
  if (/^(?:go to the |switch to the )?next tab$/.test(t)) return one({ do: "nav", how: "nexttab" }, "");
  if (/^(?:go to the |switch to the )?(?:previous|last) tab$/.test(t)) return one({ do: "nav", how: "prevtab" }, "");
  if (/^(?:reopen|bring back|get back)(?: (?:the|that|my))?(?: last| closed)? tab(?: i (?:just )?closed)?$/.test(t)) return one({ do: "nav", how: "reopen" }, "");
  if (/^(?:show (?:me )?(?:the |my )?desktop|minimi[sz]e (?:everything|all(?: (?:the|my) windows)?))$/.test(t)) return one({ do: "window", how: "desktop" }, "");
  if ((m = /^(minimi[sz]e|maximi[sz]e|close|shut|quit|full ?screen) (?:the |my )?(.+?)(?: window| app)?$/.exec(t)) && !MINE.test(m[2]) && !/\bdoor|curtain|window s\b/.test(m[2])) {
    const how = /^mini/.test(m[1]) ? "min" : /^maxi|full/.test(m[1]) ? "max" : "close", it = /^(?:this|that|it|current|this one|window|app|program)$/.test(m[2]), k = it ? null : target(m[2], a);
    if (it || k?.sure) return one({ do: "window", how, ...(it ? {} : { what: k!.what }) }, how === "close" ? (it ? "Closed." : `${niceName(k!.what)}'s closed.`) : "");
  }
  if ((m = /^(?:snap|move|put|throw|send|stick) (?:the |my )?(.+?)(?: window)? (?:on |to |onto |over to )?(?:the |my )?(left|right|other (?:screen|monitor)|second (?:screen|monitor))(?: side| half)?(?: of the screen)?$/.exec(t)) && words < 13) {
    const it = /^(?:this|that|it)$/.test(m[1]), k = it ? null : target(m[1], a); if (it || k?.sure) return one({ do: "window", how: /left|right/.test(m[2]) ? m[2] as "left" : "other", ...(it ? {} : { what: k!.what }) }, "");
  }
  if ((m = /^turn (?:the |this |my )?(?:music|song)(?: volume)? (up|down)(?: a (?:bit|little|lot))?$|^turn (up|down) (?:the |this |my )?(?:music|song)(?: a (?:bit|little|lot))?$|^(?:the )?music (up|down)(?: a (?:bit|little|lot))?$/.exec(t))) return one({ do: "media", key: (m[1] ?? m[2] ?? m[3]) === "up" ? "volume_up" : "volume_down", times: /lot/.test(t) ? 12 : 5 }, "");
  if ((m = new RegExp(`^(?:turn |set |put )?(?:my |the )?${PC}(?: s)?(?: volume)? (up|down)(?: a (?:bit|little|lot))?$|^turn (up|down) (?:my |the )?${PC}(?: s)?(?: volume)?(?: a (?:bit|little))?$`).exec(t))) { const up = (m[1] ?? m[2]) === "up"; return one({ do: "media", key: up ? "volume_up" : "volume_down", times: /lot/.test(t) ? 12 : 5 }, up ? "PC's up a bit." : "PC's down a bit."); }
  if ((m = new RegExp(`^(?:turn |set |put )?(?:my |the )?${PC}(?: s)?(?: volume)? (?:to|at) (\\d{1,3}|${Object.keys(NUM).join("|")})(?: ?%| percent)?$`).exec(t))) { const n = Math.min(100, NUM[m[1]] ?? Number(m[1])); return one({ do: "volume", to: n }, `PC volume's at ${n}.`); }
  if (new RegExp(`^(?:un)?mute (?:my |the )?${PC}$`).test(t)) return one({ do: "media", key: "mute" }, /^un/.test(t) ? "Sound's back on." : "Muted.");
  if ((m = /^(pause|resume|unpause|skip|next|previous)(?: (?:the|this|that))?(?: (video|clip|film|movie|episode|youtube|netflix))$/.exec(t))) return one({ do: "media", key: /skip|next/.test(m[1]) ? "next" : m[1] === "previous" ? "previous" : "play_pause" }, "");
  if ((m = /^(?:press|hit) (?:the )?(enter|escape|esc|space(?: ?bar)?|tab|backspace|delete|f\d{1,2}|up|down|left|right|page up|page down|home|end)(?: key)?$/.exec(t))) return one({ do: "key", keys: m[1].replace(/ ?bar/, "").replace(/^page /, "page") }, "");
  if ((m = /^(?:click|press|tap|hit|select) (?:on )?(?:the )?(.+?)(?: button| link| icon| option)?$/.exec(t)) && words <= 9 && !/^(?:it|that|this|here|there|snooze)$/.test(m[1]) && !/\b(?:and|then)\b/.test(m[1])) return one({ do: "click", what: m[1] }, "");
  if ((m = /^\W*(?:(?:hey |ok |okay )?apollo\W+)?(?:(?:can|could) you )?(?:please )?type(?: in| out)?[:,]?\s+["“]?(.+?)["”]?(,? (?:and|then)(?: then)? (?:press|hit) enter)?[.!]?$/i.exec(text.trim())) && !/^(?:up|a |an |me |of )/i.test(m[1])) return one({ do: "type", text: m[1].trim(), enter: !!m[2] }, "");
  if ((m = /^(?:take|grab|get)(?: me)? a screen ?shot(?: of (?:this|my screen|the screen|my pc))?$/.exec(t))) return one({ do: "key", keys: "win+printscreen" }, "Got it, it's in your Pictures.");
  // searching a site he names goes straight to its results
  if ((m = new RegExp(`^(?:search|look|find|google)(?: up)?(?: for)? (.+?) (?:on|in) (${Object.keys(SITES).join("|")}|the (?:web|internet)|my browser)$|^(?:search|look on|look in|go on|go to|open) (${Object.keys(SITES).join("|")})(?: and)? (?:for|search(?: for)?|look(?: up| for)|find) (.+)$|^google (.+)$`).exec(t))) {
    const q = m[1] ?? m[4] ?? m[5], where = m[2] ?? m[3] ?? "google", base = SITES[where] ?? SITES.google;
    if (q && !/\b(?:and|then) (?:play|click|open|buy|add|order|watch|pick|choose|tell|read|find|put|send|book|go)\b/.test(q) && !/^(?:me |the cheapest|the best|out )/.test(q)) return one({ do: "url", url: base + encodeURIComponent(q) }, `${niceName(q)}, on ${where === "google" || !SITES[where] ? "Google" : niceName(where)}.`);
  }
  // opening things, one or several
  if ((m = /^(?:open|launch|start|load|run|bring|pull|fire|boot|get|put|switch to|go to|go on|go onto|go on to|take me to|jump to|head to|jump on|hop on|show me)(?: up)? (.+)$/.exec(/,/.test(text) ? plainAsk(text.replace(/,(?! *(?:please|apollo|mate))/g, " and ")) : t))) {
    const verb = m[0].slice(0, m[0].length - m[1].length).trim(), parts = m[1].replace(ON_PC, "").split(/\s*(?:\band and\b|\band then\b|\band\b|\bthen\b|\bplus\b|&)\s*(?:open |launch |start |load )?(?:up )?/).filter(Boolean);
    const all = parts.map((p) => target(p, a)), weak = /^(?:start|run|get|put|show me|bring|pull|load)/.test(verb);
    if (all.length <= 6 && all.every((x) => x && (x.sure || (onPc && !weak))) && !(all.length === 1 && MINE.test(all[0]!.what) && !onPc && all[0]!.as !== "app")) {
      const names = all.map((x) => niceName(x!.what));
      return { kind: "quick", steps: all.map((x) => ({ do: "open", what: x!.what, ...(x!.as ? { as: x!.as } : {}) })), say: `Opening ${names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0]}.` };
    }
  }

  // ---- something that takes a few steps: a control session
  if (QUESTION.test(t) && !onPc) return null;
  const site = /\b(?:web ?site|site|web ?page|homepage)\b/.test(t) || /\b[a-z0-9-]+\.(?:com|co\.uk|org|net|io|gg|tv|app|dev|ai|uk|games?)\b/.test(t);
  const named = [...FAMOUS_NAMES].some((n) => new RegExp(`\\b(?:on|onto|to|open|from|in|into|use|up|check) (?:the |my )?${n.replace(".", "\\.")}\\b`).test(t)) || (!!a.known && t.split(/\b(?:on|onto|to|open|in|into|use)\b/).slice(1).some((p) => { const w = p.trim().split(" "); return [3, 2, 1].some((n) => w.length >= n && a.known!(w.slice(0, n).join(" ").replace(/^(?:the|my) /, "")) !== null); }));
  const doing = /^(?:go|open|load|visit|get|log|hop|jump|head|play|do|find|search|look|book|order|buy|fill|click|download|watch|put|start|sign|message|dm|text|email|post|upload|create|make|write|type|change|move|close|check|see|pull|bring|take|navigate|complete|finish|solve|beat|try|show|pick|choose|select|sort|organise|organize|rename|copy|screenshot|use|control|run|launch|carry|continue|set up|turn)\b/.test(t.replace(new RegExp(`^(?:on|in|using|with) (?:my |the )?(?:${PC}|browser) `), ""));
  // a site it has worked on before, by name alone. School work isn't assumed to be a job for control: Apollo hears those first.
  const again = /^(?:do|play|start|finish|complete|go|open|carry|continue|try|run)\b/.test(t) && !MINE.test(t) && !/\b(?:quiz|test|exam|assessment|assignment|question|questions|worksheet|coursework)\b/.test(t) && !!siteNamed(t, a.sites ?? []);
  if (again && words >= 2) return { kind: "goal", goal: text.trim().replace(/^\W*(?:hey |ok |okay )?apollo\W+/i, ""), here: false };
  const onIt = /^(?:check|see|look|show|find)\b/.test(t) && !site && !onPc && /\b(?:email|inbox|gmail|outlook|teams|homework|messages?)\b/.test(t);      // Apollo can look at those itself
  if (doing && !onIt && words >= 4 && (site || onPc || named) && !(MINE.test(t) && !site && !onPc && !named)) return { kind: "goal", goal: text.trim().replace(/^\W*(?:hey |ok |okay )?apollo\W+/i, ""), here: /\b(?:this|the current|that) (?:page|site|tab|video|article|form|game|window|app)\b|\bhere\b/.test(t) && !/\b(?:go to|go on|open)\b/.test(t) };
  return null;
}

/** Said while a session is running or has just finished: is it for that, or for Apollo in general? */
export function forSession(text: string, a: { busy: boolean }): "stop" | "more" | null {
  const t = plainAsk(text);
  if (/^(?:no )*(?:stop|stop it|stop that|stop there|stop now|cancel|cancel it|cancel that|enough|leave it|that ll do|that s enough|never ?mind|abort|halt|quit it|quit|forget it|don t|hold on stop|stop stop|stop controlling(?: my pc)?|give me (?:back )?control|i ll take over|i ll do it|let me do it)$/.test(t)) return "stop";
  if (a.busy) return QUESTION.test(t) && !/\b(?:one|that|this|it|page|button|tab|there)\b/.test(t) ? null : "more";
  return /^(?:again|do it again|one more|another(?: one| go)?|same again|next one|the (?:next|other|first|second|third|last|previous) one|carry on|keep going|go on|continue|no the|not that|try again|do (?:the |another |yesterday|tomorrow|one more)|play (?:it |another |again|the next)|click|press|scroll|go back|now (?:do|go|click|open|play|try|find|search|the))\b/.test(t) || /^(?:now|then|and then|and now|next|okay now|also)\b/.test(text.toLowerCase().replace(/^\W*(?:hey |ok |okay )?apollo\W+/i, "")) ? "more" : null;
}

/* ---------- settings (row "control") ---------- */
export type ControlSettings = {
  /** ask = Reg says yes to each session; always = he's said it can start by itself; off = not at all. The stops stay whatever this says. */
  ok: "ask" | "always" | "off";
  model: "haiku" | "sonnet";
  /** Sites by name: where they are, and Apollo's notes on how they work. */
  known: Record<string, { site?: string; notes?: string; at?: string }>;
  /** What "I'm home" opens. */
  home: string[];
  /** The PC helper takes updates by itself (otherwise it waits for Reg to press Update). */
  auto_update: boolean;
};
export const CONTROL_DEFAULTS: ControlSettings = { ok: "ask", model: "haiku", known: {}, home: ["claude", "noesis", "apollo browser"], auto_update: false };
export const controlSettings = (data: unknown): ControlSettings => {
  const d = (data ?? {}) as Partial<ControlSettings>;
  return { ok: d.ok === "always" || d.ok === "off" ? d.ok : "ask", model: d.model === "sonnet" ? "sonnet" : "haiku", known: d.known && typeof d.known === "object" ? d.known : {}, home: Array.isArray(d.home) && d.home.length ? d.home.map(String).slice(0, 8) : CONTROL_DEFAULTS.home, auto_update: d.auto_update === true };
};
