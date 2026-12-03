// Teacher OneNote pulls (run on his PC by the relay). Every scan reads only NEW or CHANGED pages; "full" walks every
// section; "reread" (monthly, or when he asks) reads every page again whatever the fingerprint says.
import { nowIso, type Row, type Store } from "./store";

export async function queueOneNotePull(store: Store, how: "scan" | "full" | "reread" = "scan") {
  const jobs = await store.list("jobs", { order: { col: "created_at", asc: false }, limit: 50 }).catch(() => [] as Row[]);
  if (jobs.some((j) => j.input?.onenote_pull && ["queued", "running"].includes(j.status))) return { queued: false, note: "Already pulling." };
  const sched = (await store.list("pc_schedules", { limit: 50 })).find((x) => String(x.title).startsWith("Pull OneNote"));
  const base = sched?.prompt ?? "[OneNote pull] New and changed Content Library pages only, using onenote_known_pages fingerprints and save_onenote_page.";
  const lead = how === "full" ? "[OneNote FULL SCAN] Walk EVERY section and page of the Content Library in all 4 subject notebooks (don't stop early, don't skip sections), but still only screenshot and save pages that are NEW or CHANGED by the fingerprint rule below.\n"
    : how === "reread" ? "[OneNote FULL RE-READ] This time IGNORE the fingerprints: read, screenshot (the whole page) and save EVERY page of the Content Library in all 4 subject notebooks, so edits the fingerprint can't see are caught. Still pass the fp so later scans can skip unchanged pages.\n" : "";
  const conv = await store.insert("conversations", { title: how === "reread" ? "OneNote re-read" : "OneNote pull", space: "study:onenote", pinned: false, deleted_at: null, updated_at: nowIso() });
  await store.insert("jobs", { kind: "apollo_bg", status: "queued", ui_actions: [], output: null, conversation_id: conv.id, input: { conversation_id: conv.id, model_pref: "sonnet", mode: "chat", onenote_pull: true, text: lead + base } });
  if (how === "reread") { const st = await store.get("settings", "main").catch(() => null); await store.update("settings", "main", { data: { ...(st?.data ?? {}), onenote_reread_at: nowIso() } }); }
  return { queued: true };
}

/** Monthly: a full re-read 30 days after the last one, on a weekday at 16:30 (after the 16:10 pull). */
export async function monthlyOneNoteReread(store: Store) {
  const t = new Date().toLocaleTimeString("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit" });
  const dow = new Date().toLocaleDateString("en-GB", { timeZone: "Europe/London", weekday: "short" });
  if (t < "16:30" || t > "20:00" || dow === "Sat" || dow === "Sun") return false;
  const st = await store.get("settings", "main").catch(() => null);
  const last = st?.data?.onenote_reread_at;
  if (last && Date.now() - Date.parse(last) < 30 * 864e5) return false;
  if (!last) { await store.update("settings", "main", { data: { ...(st?.data ?? {}), onenote_reread_at: nowIso() } }); return false; } // the first month starts now
  return (await queueOneNotePull(store, "reread")).queued;
}
