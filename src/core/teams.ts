// Teams homework <-> Noesis, through his PC (the Microsoft connection isn't available for his school account):
// - Teams -> Noesis: a scheduled run reads Teams > Assignments (Upcoming and Completed) and ticks off what he's handed in.
// - Noesis -> Teams: ticking homework off in Noesis queues a run that turns it in on Teams, ONLY if his work is attached.
import { nowIso, type Row, type Store } from "./store";

export async function queueTeamsTurnIn(store: Store, hw: Row) {
  const conv = await store.insert("conversations", { title: `Turn in on Teams: ${hw.title}`, space: "study:teams", pinned: false, deleted_at: null, updated_at: nowIso() });
  await store.insert("jobs", { kind: "apollo_bg", status: "queued", ui_actions: [], output: null, conversation_id: conv.id, input: { conversation_id: conv.id, model_pref: "sonnet", mode: "chat",
    text: `[Background task] Reg just marked the homework "${hw.title}"${hw.class_name ? ` (${hw.class_name})` : ""}${hw.subject ? `, ${hw.subject}` : ""} as done in Noesis. Hand it in on Teams for him:
1. Open Teams on his PC (pc_open "teams"), go to Assignments, and open that assignment (match the title; if two match, pick the one due ${hw.due_at ? String(hw.due_at).slice(0, 10) : "soonest"}).
2. If it already says Turned in / Handed in / Completed: do nothing.
3. If his own work is ATTACHED (a file or a filled-in document under "My work"): click "Turn in" (or "Hand in") once, then check it now says turned in.
4. If NOTHING of his is attached: do NOT turn it in. Instead create an inbox item (create on inbox_items: title "Teams: attach your work for ${hw.title.replace(/"/g, "'")}", body "Marked done in Noesis but nothing is attached on Teams, so it wasn't handed in.", link to Teams) and set the homework back to "to do" (update homework ${hw.id} status "to do").
Never change, upload or delete files, and don't touch any other assignment. Reply with one line.` } });
}
