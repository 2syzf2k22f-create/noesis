// What Apollo may do when Reg is talking to it from Apollo Browser. A web page may be in the conversation, so:
//  - it can look things up in a fixed list of tables (never settings, jobs, logs or sign-ins)
//  - every change becomes a proposal that Reg approves with a click in the browser
//  - there are no PC, file or internet tools at all (see relay/mcp.mts and runBrowserApollo)
import { z } from "zod";
import { TOOLS, type ToolCtx, type ToolDef } from "./tools";
import type { Row, Store } from "./store";

const READ = new Set(["get_day", "get_voice_usage", "list_records", "get_record", "query_data", "get_scores", "get_week_summary", "get_spec", "search_notes", "search_past_papers", "search_clipboard", "get_upcoming_tests", "get_revision_week", "get_sr_status", "get_school_analysis"]);
const WRITE = new Set(["create_record", "update_record", "delete_record", "remember_fact", "add_upcoming_test", "add_flashcards", "add_to_note", "add_inbox_item", "log_practice", "set_spec_confidence", "plan_revision"]);
const PLAN_READ = new Set(["clash", "slots"]);
const PLAN_WRITE = new Set(["add", "move", "status", "delete", "timetable_once"]);
const HIDDEN = new Set(["settings", "jobs", "action_log", "trash", "page_versions", "relay_status", "usage_log", "ms_auth", "journal_entries"]);
const NO_WRITE = new Set([...HIDDEN, "themes", "pages", "widgets", "conversations", "files", "sources"]);
/** Tools that only read: also what the main Apollo keeps once it has read a web page in the browser (relay/mcp.mts). */
export const isReadOnly = (tool: string, args: Record<string, unknown> = {}) => READ.has(tool) || (tool === "plan_revision" && PLAN_READ.has(String(args.action)));
export const PROPOSAL_TTL_MS = 60 * 60_000;

const NAMES: Record<string, string> = { events: "calendar events", todos: "to-do list", homework: "homework", timetable: "timetable", plan_items: "revision plan", notes: "notes", profile_facts: "facts about you", inbox_items: "reminders" };
const nice = (t: string) => NAMES[t] ?? t.replace(/_/g, " ");
const show = (v: unknown): string => {
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)) { const d = new Date(v); if (!isNaN(+d)) return d.toLocaleString("en-GB", { timeZone: "Europe/London", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); }
  return v === null || v === "" ? "(empty)" : typeof v === "object" ? JSON.stringify(v) : String(v);
};
const fields = (o: Record<string, unknown>) => Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== "").map(([k, v]) => `${k.replace(/_/g, " ")}: ${show(v)}`).join("; ");
const nameOf = (r: Row) => String(r.title ?? r.name ?? r.subject ?? r.topic ?? r.key ?? r.front ?? r.question ?? "this item").slice(0, 120);

/** The card's wording comes from the real arguments, never from what Apollo says it is doing. */
export async function summarise(store: Store, tool: string, a: Record<string, unknown>): Promise<string> {
  const row = async (table: string) => (typeof a.id === "string" ? await store.get(table, a.id).catch(() => null) : null);
  const table = String(a.table ?? "");
  if (tool === "create_record") return `Add to ${nice(table)}: ${fields((a.data ?? {}) as Record<string, unknown>)}`;
  if (tool === "update_record") {
    const cur = await row(table), d = (a.data ?? {}) as Record<string, unknown>;
    return `Change "${cur ? nameOf(cur) : a.id}" in ${nice(table)}: ${Object.entries(d).map(([k, v]) => `${k.replace(/_/g, " ")}: ${show(cur?.[k] ?? null)} → ${show(v)}`).join("; ")}`;
  }
  if (tool === "delete_record") { const cur = await row(table); return `Delete "${cur ? nameOf(cur) : a.id}" from ${nice(table)}${cur ? ` (${fields(Object.fromEntries(["date", "at", "due_at", "start", "start_time"].map((k) => [k, cur[k]])))})` : ""}`.replace(" ()", ""); }
  if (tool === "remember_fact") return `Remember about you: ${a.key} = ${a.value}`;
  if (tool === "add_flashcards") { const c = (a.cards ?? []) as { front: string; back: string }[]; return `Add ${c.length} flashcard${c.length === 1 ? "" : "s"}:\n${c.map((x) => `• ${x.front} → ${x.back}`).join("\n")}`; }
  if (tool === "plan_revision") {
    const cur = await row(a.action === "timetable_once" ? "timetable" : "plan_items");
    const what = { add: "Add a revision session", move: "Move a revision session", status: "Mark a revision session", delete: "Delete a revision session", timetable_once: a.remove ? "Cancel one lesson" : "Change one lesson" }[String(a.action)];
    return `${what}${cur ? ` "${nameOf(cur)}"` : ""}: ${fields({ ...a, action: undefined, id: undefined, ...(typeof a.patch === "object" ? { patch: undefined, ...(a.patch as object) } : {}) })}`;
  }
  return `${tool.replace(/_/g, " ")}: ${fields(a)}`;
}

function refuse(tool: string, a: Record<string, unknown>): string | null {
  const bind = a.bind as { table?: unknown } | undefined;
  const t = String(a.table ?? bind?.table ?? "");
  if (READ.has(tool)) return HIDDEN.has(t) ? `The ${t} table isn't available from the browser.` : null;
  if (!WRITE.has(tool)) return "That isn't available from the browser. Tell Reg to ask you in Noesis.";
  if (NO_WRITE.has(t)) return `The ${t} table can't be changed from the browser. Tell Reg to ask you in Noesis.`;
  if (tool === "plan_revision" && !PLAN_READ.has(String(a.action)) && !PLAN_WRITE.has(String(a.action))) return "Big timetable changes aren't available from the browser. Tell Reg to ask you in Noesis.";
  return null;
}

/** The browser's tool list: reads run, changes wait for Reg's click. */
export const browserTools = (conversationId: string | null): ToolDef[] => TOOLS.filter((t) => READ.has(t.name) || WRITE.has(t.name)).map((t) => ({
  ...t,
  description: READ.has(t.name) ? t.description : `${t.description} (From the browser this only PROPOSES the change${t.name === "plan_revision" ? "; clash and slots run at once" : ""}.)`,
  async run(ctx: ToolCtx, a: Record<string, unknown>) {
    const no = refuse(t.name, a);
    if (no) return { error: no };
    if (isReadOnly(t.name, a)) return t.run(ctx, a);
    const summary = await summarise(ctx.store, t.name, a);
    if (summary.length > 6000) return { error: "Too much for one card: split it into smaller changes." };
    await ctx.store.insert("jobs", { kind: "apollo", status: "proposed", conversation_id: conversationId, ui_actions: [], output: null, input: { source: "browser_proposal", from_job: ctx.jobId ?? null, tool: t.name, args: a, summary } });
    return { proposed: true, summary, note: "NOT done yet: Reg sees a card with Approve and Dismiss. Say you've proposed it, never that it's done." };
  },
}));

export async function proposalsFor(store: Store, jobId: string, conversationId: string) {
  return (await store.list("jobs", { eq: { conversation_id: conversationId, status: "proposed" }, order: { col: "created_at", asc: true }, limit: 50 }))
    .filter((j) => j.input?.source === "browser_proposal" && j.input?.from_job === jobId).map((j) => ({ id: j.id, summary: String(j.input.summary) }));
}

/** Reg pressed Approve or Dismiss. Claimed atomically, so a double click can't do it twice. */
export async function settleProposal(store: Store, id: string, approve: boolean): Promise<{ ok: boolean; message: string; status: number }> {
  const p = await store.get("jobs", id);
  if (!p || p.input?.source !== "browser_proposal") return { ok: false, message: "That change no longer exists.", status: 404 };
  if (p.status !== "proposed") return { ok: false, message: "That was already dealt with.", status: 409 };
  const at = new Date().toISOString();
  const expired = Date.now() - Date.parse(p.created_at) > PROPOSAL_TTL_MS;
  if (!approve || expired) {
    await store.updateIf("jobs", id, "proposed", { status: "cancelled", finished_at: at });
    return expired && approve ? { ok: false, message: "That's over an hour old. Ask Apollo again.", status: 410 } : { ok: true, message: "Dismissed.", status: 200 };
  }
  const tool = TOOLS.find((t) => t.name === p.input.tool);
  const args = tool && z.object(tool.input).safeParse(p.input.args);
  if (!tool || !args?.success || refuse(tool.name, args.data)) return { ok: false, message: "That change isn't valid.", status: 400 };
  // for edits and deletes, what's on the card must still be what happens
  if (await summarise(store, tool.name, args.data) !== p.input.summary) return { ok: false, message: "That item has changed since. Ask Apollo again.", status: 409 };
  if (!(await store.updateIf("jobs", id, "proposed", { status: "done", finished_at: at }))) return { ok: false, message: "That was already dealt with.", status: 409 };
  try {
    const out = (await tool.run({ store, jobId: id, actor: "apollo" }, args.data)) as { error?: unknown } | null;
    if (out?.error) throw new Error(String(out.error));
    if (p.conversation_id) await store.insert("messages", { conversation_id: p.conversation_id, role: "assistant", content: `[Approved by Reg and done] ${String(p.input.summary).slice(0, 1000)}` }).catch(() => null);
    return { ok: true, message: "Done.", status: 200 };
  } catch (e) {
    await store.update("jobs", id, { status: "error", error: (e as Error).message.slice(0, 500) });
    return { ok: false, message: `That didn't work: ${(e as Error).message.slice(0, 200)}`, status: 500 };
  }
}
