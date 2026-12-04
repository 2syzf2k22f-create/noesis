// Teacher OneNote pulls (run on his PC by the relay), in CHUNKS: a first run lists the Content Library sections of
// the 4 subject notebooks, then each section is its own run (fresh, small context) that queues the next one, so a
// scan never gives up for being "too big". Every scan reads only NEW or CHANGED pages; "reread" (monthly, or when he
// asks) reads every page again whatever the fingerprint says.
import { nowIso, type Row, type Store } from "./store";

export type How = "scan" | "full" | "reread";
const NOTEBOOKS = "Maths, Further Maths, Physics, Economics";
const RULES = `How to read a page (never edit anything in OneNote; the PC is his, OneNote is already signed in):
- Open it (pc_click_element on the page name) and pc_read_window ONCE. Fingerprint fp = "<characters of text>|<each image/ink/printout/attachment object as WxH, in order>|<first 40 characters>|<last 40 characters>".
- Known page with the same fp (from onenote_known_pages): SKIP it, say nothing. Known page with NO fp, or not known: it's new.
- New or changed: capture EVERYTHING on it. Teacher pages are often printouts (knowledge organisers, worksheets, slides) packed with definitions, diagrams and examples: that IS the useful content.
  * Printouts and pictures: first right-click the printout/picture and use OneNote's "Copy Text from This Page of the Printout" (or "Copy Text from Picture"), then pc_clipboard to read it; do this for EVERY printout page. That gives the exact words.
  * Then zoom in so text is readable (pc_keys "ctrl+alt+shift+=" a few times, or the View tab's Zoom In via pc_click_element, to about 150-200%) and screenshot piece by piece (scroll down and across) so every box, label, axis and annotation is legible. Use pc_ocr on a region if needed.
  * NEVER write "text too small", "not legible" or a vague overview: zoom further until you can read it, and transcribe it. If something truly can't be read after zooming, say exactly which part.
  * Save with save_onenote_page (notebook, section, page, subject, text = ALL the words on the page incl. printout text, LaTeX for maths, visual = every diagram/graph described precisely: axes, curves, shifts, labels, shaded areas, what it shows; and any handwriting transcribed), fp. Long is fine: completeness matters more than brevity. Reset zoom afterwards (View tab > 100%).
- Scrolling: pc_mouse action "click" once on an empty part of the page body, then pc_keys "pagedown" (repeat; pc_keys "ctrl+end" jumps to the bottom). If that fails: pc_mouse action "scroll" (amount -5) with x,y over the page body. Then pc_scroll. Try all three before giving up. Never conclude a page is just its cover because one scroll method failed.
- Navigating notebooks: if the notebook list toggles or won't open, use the notebook drop-down at the top-left, or Ctrl+G (navigation pane), or search the page title with Ctrl+E. Don't skip a notebook because one click misbehaved.
- Don't summarise pages back; this runs in the background.`;

const running = async (store: Store) => (await store.list("jobs", { order: { col: "created_at", asc: false }, limit: 50 }).catch(() => [] as Row[])).some((j) => j.input?.onenote_pull && ["queued", "running"].includes(j.status));

async function job(store: Store, title: string, text: string) {
  const conv = await store.insert("conversations", { title, space: "study:onenote", pinned: false, deleted_at: null, updated_at: nowIso() });
  await store.insert("jobs", { kind: "apollo_bg", status: "queued", ui_actions: [], output: null, conversation_id: conv.id, input: { conversation_id: conv.id, model_pref: "sonnet", mode: "chat", onenote_pull: true, text } });
}

/** Start a scan: the first run only lists sections and hands them to onenote_next_section. */
export async function queueOneNotePull(store: Store, how: How = "scan") {
  if (await running(store)) return { queued: false, note: "Already pulling." };
  await job(store, how === "reread" ? "OneNote re-read" : "OneNote pull", `[OneNote ${how} — LIST SECTIONS] Background job: never stop to ask, never decide it's too big (the work is split into one run per section). Open OneNote (pc_open "onenote"). In each of the 4 subject class notebooks (${NOTEBOOKS}; ignore all others), open the Content Library section group and list its SECTIONS with pc_read_window (no screenshots, don't open pages). Then call onenote_next_section with how="${how}" and every section in order: sections for a subject with a test coming up first (check get_upcoming_tests), then the rest. Reply with one line: how many sections.`);
  if (how === "reread") { const st = await store.get("settings", "main").catch(() => null); await store.update("settings", "main", { data: { ...(st?.data ?? {}), onenote_reread_at: nowIso() } }); }
  return { queued: true };
}

/** Scan just one section now (e.g. "rescan my electricity pages"): reread = every page again, else new/changed + badly captured. */
export async function queueOneNoteOneSection(store: Store, notebook: string, section: string, reread = true) {
  if (await running(store)) return { queued: false, note: "A OneNote scan is already running; try again when it's finished." };
  await queueOneNoteSection(store, reread ? "reread" : "scan", [{ notebook, section }]);
  return { queued: true };
}

/** The sections already known (from pages on file), for the section picker. */
export async function knownSections(store: Store) {
  const m = new Map<string, { notebook: string; section: string; pages: number }>();
  for (const n of await store.list("notes", { limit: 3000 }).catch(() => [] as Row[])) {
    const k = String(n.external_id ?? ""); if (!k.startsWith("onenote-screen:") || n.deleted_at) continue;
    const [notebook, section] = k.slice(15).split("/"); const key = `${notebook}/${section}`;
    m.set(key, { notebook, section, pages: (m.get(key)?.pages ?? 0) + 1 });
  }
  return [...m.values()].sort((a, b) => `${a.notebook}${a.section}`.localeCompare(`${b.notebook}${b.section}`, undefined, { numeric: true }));
}

/** The next section of a chunked scan, in its own run. */
export async function queueOneNoteSection(store: Store, how: How, remaining: { notebook: string; section: string }[]) {
  const [cur, ...rest] = remaining;
  // pages already on file that were captured badly (or before fingerprints): these MUST be read properly this run
  const st = await store.get("settings", "main").catch(() => null);
  const fps: Record<string, string> = st?.data?.onenote_fp ?? {};
  const mustRead = (await store.list("notes", { limit: 3000 }).catch(() => [] as Row[])).filter((n) => {
    const k = String(n.external_id ?? "");
    if (!k.startsWith(`onenote-screen:${cur.notebook}/${cur.section}/`) || n.deleted_at) return false;
    const body = String(n.body ?? "");
    return !fps[k.slice(15)] || body.length < 1500 || /too small|not legible|illegible|unreadable|only the cover/i.test(body);
  }).map((n) => n.title);
  const rule = how === "reread" ? "Read, screenshot and save EVERY page in this section, ignoring fingerprints (still pass fp)." : "Only screenshot and save pages that are NEW or CHANGED (call onenote_known_pages first, with notebook set).";
  await job(store, `OneNote: ${cur.notebook} › ${cur.section}`, `[OneNote ${how} — ONE SECTION] Background job: never stop to ask. Do ONLY the section "${cur.section}" in the "${cur.notebook}" notebook's Content Library: every page in it, in order. ${rule}${mustRead.length ? `\nThese ${mustRead.length} pages are on file but were NOT captured properly (or have no fingerprint), so you MUST read them in full now, whatever the fingerprint rule says: ${mustRead.map((t) => `"${t}"`).join(", ")}.` : ""}\n${RULES}\nWhen this section is done, call onenote_next_section with how="${how}" and remaining = ${JSON.stringify(rest)} (keep the order). Then reply with one line: section, new N, changed N, unchanged N.`);
}

/** Monthly: a full re-read 30 days after the last one, on a weekday from 16:30 (after the 16:10 pull). */
export async function monthlyOneNoteReread(store: Store) {
  const t = new Date().toLocaleTimeString("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit" });
  const dow = new Date().toLocaleDateString("en-GB", { timeZone: "Europe/London", weekday: "short" });
  if (t < "16:30" || t > "20:00" || dow === "Sat" || dow === "Sun") return false;
  const st = await store.get("settings", "main").catch(() => null);
  const last = st?.data?.onenote_reread_at;
  if (last && Date.now() - Date.parse(last) < 30 * 864e5) return false;
  if (!last) { await store.update("settings", "main", { data: { ...(st?.data ?? {}), onenote_reread_at: nowIso() } }); return false; }
  return (await queueOneNotePull(store, "reread")).queued;
}
