import { connection } from "next/server";
import { relayOnline, storeOr503, titleFrom } from "@/core/api";
import { browserDenied, isUuid } from "@/core/browserDoor";
import { proposalsFor } from "@/core/browserTools";
import { nowIso } from "@/core/store";

// Apollo Browser talks to the central Apollo here. The page text only lives in the job while it's being answered
// (relay/index.mts clears it afterwards); the chat itself is saved under the "browser:" space.
const MAX_BODY = 4_300_000;
const str = (x: unknown, max: number) => (typeof x === "string" && x ? x.slice(0, max) : null);

export async function POST(req: Request) {
  await connection();
  const no = browserDenied(req);
  if (no) return no;
  const s = storeOr503();
  if (s instanceof Response) return s;
  const raw = await req.text();
  if (raw.length > MAX_BODY) return Response.json({ error: "too_large" }, { status: 413 });
  let b; try { b = JSON.parse(raw); } catch { b = null; }
  const text = typeof b?.text === "string" ? b.text.trim() : "";
  if (!text || !isUuid(b.requestId)) return Response.json({ error: "bad_request" }, { status: 400 });
  if (text.length > 20_000 || (typeof b.page === "string" && b.page.length > 80_000)) return Response.json({ error: "too_large" }, { status: 413 });

  // the same request sent again (a retry after a timeout) returns the same job, never a second answer
  const jobId = b.requestId.toLowerCase();
  const seen = await s.get("jobs", jobId);
  if (seen) return seen.input?.source === "browser" ? Response.json({ jobId, conversationId: seen.conversation_id }) : Response.json({ error: "bad_request" }, { status: 400 });
  if (!(await relayOnline(s)).online) return Response.json({ error: "offline" }, { status: 503 });

  let conv = isUuid(b.conversationId) ? await s.get("conversations", b.conversationId) : null;
  if (!conv || conv.deleted_at || !String(conv.space ?? "").startsWith("browser:")) {
    const title = text.split("My question about the highlighted text:").pop()!.trim() || text;
    conv = await s.insert("conversations", { title: titleFrom(title), space: "browser:chat", pinned: false, deleted_at: null, updated_at: nowIso() });
  }
  const images = (Array.isArray(b.images) ? b.images : []).filter((x: unknown) => typeof x === "string" && /^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(x)).slice(0, 4);
  // turns the browser answered on its own while Noesis was away, in order
  const missed = (Array.isArray(b.catchUp) ? b.catchUp : []).filter((m: { role?: unknown; content?: unknown }) => (m?.role === "user" || m?.role === "assistant") && typeof m.content === "string" && m.content).slice(-20);
  const t0 = Date.now() - missed.length - 1;
  for (const [i, m] of missed.entries()) await s.insert("messages", { conversation_id: conv.id, role: m.role, content: m.content.slice(0, 20_000), created_at: new Date(t0 + i).toISOString() });
  const msg = await s.insert("messages", { conversation_id: conv.id, role: "user", content: text });
  await s.insert("jobs", {
    id: jobId, kind: "apollo", status: "queued", conversation_id: conv.id, ui_actions: [], output: null,
    input: {
      source: "browser", conversation_id: conv.id, message_id: msg.id, text, images,
      mode: ["summary", "tabs"].includes(b.mode) ? b.mode : "chat", model_pref: ["haiku", "sonnet", "opus"].includes(b.model) ? b.model : "haiku",
      page: str(b.page, 80_000), page_url: str(b.pageMeta?.url, 2000), page_title: str(b.pageMeta?.title, 300), manual: str(b.manual, 80_000), state: str(b.state, 6000),
    },
  });
  await s.update("conversations", conv.id, { updated_at: nowIso() });
  return Response.json({ jobId, conversationId: conv.id });
}

async function jobOf(req: Request) {
  await connection();
  const no = browserDenied(req);
  if (no) return no;
  const s = storeOr503();
  if (s instanceof Response) return s;
  const id = new URL(req.url).searchParams.get("job");
  const j = isUuid(id) ? await s.get("jobs", id) : null;
  return j?.input?.source === "browser" ? { s, j } : Response.json({ error: "not_found" }, { status: 404 });
}

export async function GET(req: Request) {
  const r = await jobOf(req);
  if (r instanceof Response) return r;
  const { s, j } = r;
  const done = j.status === "done";
  return Response.json({
    status: j.status === "error" && j.output?.rate_limited ? "rate_limited" : j.status,
    text: j.output?.text ?? "", usedMemory: !!j.output?.used_memory,
    proposals: done ? await proposalsFor(s, j.id, j.conversation_id) : [],
    usage: j.output?.usage ?? null, model: j.output?.model ?? null, error: j.error ?? null, retryAt: j.output?.retry_at ?? null,
  });
}

/** Cancels only a job nobody has started, atomically, so the browser can safely answer it itself. */
export async function DELETE(req: Request) {
  const r = await jobOf(req);
  if (r instanceof Response) return r;
  const { page: _p, images: _i, manual: _m, state: _s, ...input } = r.j.input;
  void _p; void _i; void _m; void _s;
  const hit = await r.s.updateIf("jobs", r.j.id, "queued", { status: "cancelled", finished_at: nowIso(), input });
  // the browser answers it instead and sends both turns back as catchUp
  if (hit && input.message_id) await r.s.remove("messages", input.message_id);
  return Response.json({ cancelled: !!hit });
}
