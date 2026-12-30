import { relayOnline, storeOr503, titleFrom } from "@/core/api";
import { MODEL_PREFS, type ModelPref } from "@/core/routing";
import { nowIso } from "@/core/store";
import { isMode } from "@/core/modes";
import { pickConversation } from "@/core/threads";

export async function POST(req: Request) {
  const s = storeOr503();
  if (s instanceof Response) return s;
  const body = await req.json().catch(() => ({}));
  const text = String(body.text ?? "").trim().slice(0, 8000);
  // up to 4 images (pasted screenshots or a picture of the page), JPEG/PNG data URLs, ~2 MB each max
  const images: string[] = (Array.isArray(body.images) ? body.images : []).filter((x: unknown) => typeof x === "string" && /^data:image\/(jpeg|png|webp);base64,/.test(x) && x.length < 2_800_000).slice(0, 4);
  // up to 5 attached documents, already turned into text in the browser (PDF, DOCX, CSV, TXT…)
  let budget = 120_000;
  const files: { name: string; kind: string; text: string }[] = (Array.isArray(body.files) ? body.files : [])
    .filter((f: { name?: unknown; text?: unknown }) => typeof f?.name === "string" && typeof f?.text === "string").slice(0, 5)
    .map((f: { name: string; kind?: string; text: string }) => { const text = f.text.slice(0, Math.max(0, budget)); budget -= text.length; return { name: f.name.slice(0, 200), kind: String(f.kind ?? "text").slice(0, 10), text }; })
    .filter((f: { text: string }) => f.text.length > 0);
  if (!text) return Response.json({ error: "empty" }, { status: 400 });
  const model: ModelPref = MODEL_PREFS.includes(body.model) ? body.model : "auto";

  let convId: string | null = typeof body.conversationId === "string" ? body.conversationId : null;
  if (convId) {
    const c = await s.get("conversations", convId);
    if (!c || c.deleted_at) convId = null;
  }
  // new topic -> new chat; a message about an earlier chat continues it (unless you chose a chat yourself)
  let switched: { how: "new" | "continued" | null; title?: string } = { how: null };
  if (!body.thread && body.autoThread !== false) {
    const p = await pickConversation(s, text, convId).catch(() => null);
    if (p) { switched = { how: p.how, title: "title" in p ? p.title : undefined }; convId = p.id; }
  }
  // a named thread (e.g. "project:Touchline", "tutor:Physics") keeps its own ongoing chat
  const thread = typeof body.thread === "string" ? body.thread.slice(0, 80) : null;
  // a page's own chat (tutor room, notes, timetable...): its own saved conversations under that space
  const space = typeof body.space === "string" && /^(tutor|revise|lesson|notes|plan|doc|study):/.test(body.space) ? body.space.slice(0, 120) : null;
  if (space && convId) { const c = await s.get("conversations", convId); if (!c || !String(c.space ?? "").startsWith(space.split(":")[0])) convId = null; }
  if (space && !convId) convId = (await s.insert("conversations", { title: titleFrom(text), space, pinned: false, deleted_at: null, updated_at: nowIso() })).id;
  if (thread && !space) {
    convId = (await s.list("conversations", { eq: { space: thread }, isNull: ["deleted_at"], order: { col: "updated_at", asc: false }, limit: 1 }))[0]?.id ?? null;
  }
  if (!convId) {
    convId = (await s.insert("conversations", { title: thread ? thread.replace(/^\w+:/, "").trim() + " · chat" : titleFrom(text), space: thread, pinned: false, deleted_at: null, updated_at: nowIso() })).id;
  }
  const msg = await s.insert("messages", { conversation_id: convId, role: "user", content: `${thread?.startsWith("project:") ? `[Project: ${thread.slice(8)}] ` : ""}${text}${images.length ? ` [${images.length} image${images.length > 1 ? "s" : ""}]` : ""}${files.map((f) => ` [file: ${f.name}]`).join("")}` });
  // keep each file in Library › Files
  for (const f of files) await s.insert("files", { name: f.name, mime: f.kind, size_bytes: f.text.length, content: f.text, source: "chat" }).catch(() => null);
  const job = await s.insert("jobs", {
    kind: "apollo", status: "queued", conversation_id: convId,
    input: { conversation_id: convId, text, model_pref: model, context: typeof body.context === "string" ? body.context.slice(0, 12000) : null, message_id: msg.id, ...(space ?? thread ? { room: space ?? thread } : {}), speaker: body.speaker === true, mode: isMode(body.mode) ? body.mode : "chat", images, files, screen: typeof body.screen === "string" ? body.screen.slice(0, 10000) : null },
    ui_actions: [], output: null,
  });
  await s.update("conversations", convId, { updated_at: nowIso() });
  const { online } = await relayOnline(s);
  return Response.json({ jobId: job.id, conversationId: convId, relayOnline: online, switched: switched.how === "new" && body.conversationId ? "new" : switched.how === "continued" ? "continued" : null, switchedTitle: switched.title ?? null });
}
