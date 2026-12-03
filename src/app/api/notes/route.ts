import { connection, type NextRequest } from "next/server";
import { storeOr503 } from "@/core/api";
import { nowIso, type Row } from "@/core/store";

const lite = (n: Row) => ({ id: n.id, title: n.title, subject: n.subject, topic: n.topic, kind: n.kind, spec_code: n.spec_code, tags: n.tags ?? [], pinned: !!n.pinned, color: n.color, lesson_date: n.lesson_date, review: !!n.review_at, updated_at: n.updated_at ?? n.created_at, source: n.source, preview: String(n.body ?? "").replace(/[#*`>$\\]/g, "").slice(0, 160), words: String(n.body ?? "").split(/\s+/).filter(Boolean).length, links: (n.links ?? []).length });

/** GET: list (lite, searchable by ?q= in title+body) | ?id= one note with body, links, versions count, topic resources. */
export async function GET(req: NextRequest) {
  await connection();
  const s = storeOr503();
  if (s instanceof Response) return s;
  const id = req.nextUrl.searchParams.get("id");
  if (id) {
    const n = await s.get("notes", id);
    if (!n) return Response.json({ error: "not found" }, { status: 404 });
    const res = (await s.list("resource_links", { limit: 500 }).catch(() => [] as Row[])).filter((r) => (r.subject ?? null) === (n.subject ?? null) && ((n.spec_code && r.spec_code && String(r.spec_code).startsWith(String(n.spec_code))) || (n.topic && String(r.topic ?? "").toLowerCase() === String(n.topic).toLowerCase())));
    return Response.json({ ...n, versions: (n.versions ?? []).length, resources: res });
  }
  const q = (req.nextUrl.searchParams.get("q") ?? "").toLowerCase().trim();
  const rows = (await s.list("notes", { order: { col: "updated_at", asc: false }, limit: 3000 })).filter((n) => !n.deleted_at && (!q || `${n.title} ${n.body} ${n.topic ?? ""} ${(n.tags ?? []).join(" ")}`.toLowerCase().includes(q)));
  return Response.json(rows.map(lite));
}

/** POST {action: create|update|delete|restore_version|versions} */
export async function POST(req: Request) {
  const s = storeOr503();
  if (s instanceof Response) return s;
  const b = await req.json().catch(() => ({}));
  const fields = ["title", "body", "subject", "topic", "kind", "spec_code", "tags", "pinned", "links", "template", "lesson_date", "color", "canvas"];
  const pick = (o: Record<string, unknown>) => Object.fromEntries(fields.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));
  switch (b.action) {
    case "create": { const n = await s.insert("notes", { title: "Untitled note", body: "", kind: "topic", tags: [], links: [], versions: [], ...pick(b), source: "noesis", updated_at: nowIso() }); return Response.json(n); }
    case "update": {
      const cur = await s.get("notes", b.id);
      if (!cur) return Response.json({ error: "not found" }, { status: 404 });
      const patch: Record<string, unknown> = { ...pick(b), updated_at: nowIso() };
      // keep a version when the text changes meaningfully (at most one every 5 minutes)
      const vs: Row[] = Array.isArray(cur.versions) ? cur.versions : [];
      if (b.body !== undefined && b.body !== cur.body && (!vs.length || Date.now() - Date.parse(vs[vs.length - 1].at) > 5 * 60e3)) patch.versions = [...vs, { at: nowIso(), title: cur.title, body: cur.body }].slice(-25);
      if (b.review !== undefined) patch.review_at = b.review ? cur.review_at ?? nowIso() : null;
      await s.update("notes", b.id, patch);
      return Response.json({ ok: true });
    }
    case "versions": { const n = await s.get("notes", b.id); return Response.json({ versions: (n?.versions ?? []).map((v: Row, i: number) => ({ i, at: v.at, preview: String(v.body ?? "").slice(0, 140), words: String(v.body ?? "").split(/\s+/).length })).reverse() }); }
    case "restore_version": { const n = await s.get("notes", b.id); const v = n?.versions?.[b.i]; if (!v) return Response.json({ error: "no such version" }, { status: 400 }); await s.update("notes", b.id, { body: v.body, versions: [...n!.versions, { at: nowIso(), title: n!.title, body: n!.body }].slice(-25), updated_at: nowIso() }); return Response.json({ ok: true }); }
    case "analyse": { // Apollo proposes where each part of the note belongs (shown to Reg to confirm before filing)
      const n = await s.get("notes", b.id);
      if (!n) return Response.json({ error: "not found" }, { status: 404 });
      const busy = (await s.list("jobs", { order: { col: "created_at", asc: false }, limit: 50 })).some((j) => j.input?.analyse_note === b.id && ["queued", "running"].includes(j.status));
      if (busy) return Response.json({ queued: false });
      if (b.finished) await s.update("notes", n.id, { allocation: { ...(n.allocation ?? {}), finished_at: nowIso(), status: "analysing" } });
      const img = typeof b.snapshot === "string" && /^data:image\/(png|jpeg);base64,/.test(b.snapshot) && b.snapshot.length < 2_800_000 ? [b.snapshot] : [];
      const conv = await s.insert("conversations", { title: `Filing note: ${n.title}`, space: "study:filing", pinned: false, deleted_at: null, updated_at: nowIso() });
      await s.insert("jobs", { kind: "apollo_bg", status: "queued", ui_actions: [], output: null, conversation_id: conv.id, input: { conversation_id: conv.id, model_pref: "sonnet", mode: "chat", analyse_note: n.id, images: img,
        text: `[Background task, not typed by Reg] Analyse his note ${n.id} ("${n.title}", ${n.subject ?? "no subject"}${n.topic ? `, topic ${n.topic}` : ""})${img.length ? " and the attached picture of the whole page (handwriting, drawings, diagrams, pasted images)" : ""}. Text:\n<note>\n${String(n.body ?? "").replace(/!\[[^\]]*\]\(data:[^)]+\)/g, "[image]").slice(0, 12000)}\n</note>\nHe has marked it FINISHED, so do this properly:
1. Read the whole thing first (text AND picture) and work out what it's actually about: the topic, the key ideas, definitions, worked examples, diagrams, and any exam technique.
2. Load the spec for this subject with get_spec (and the neighbouring topics if the note crosses over). Match on MEANING, not keywords: a part belongs to a statement only if it genuinely teaches or practises what that statement asks (check the statement's exam scope / variations where relevant). Prefer the most specific statement; a part can belong to several (e.g. a diagram used in two topics, or a cross-topic synoptic point).
3. Split the note into parts by idea, not by line. Write each part as a clean, self-contained excerpt (transcribe handwriting, write maths in LaTeX, describe diagrams fully in words so they're useful without the picture). Leave out filler (dates, "homework:", doodles).
4. Give each part a one-line reason and a confidence (high/medium/low). If something doesn't fit any statement, say so rather than forcing it. Flag anything in the note that looks wrong against the spec (a misconception) in the reason.
Then call propose_note_allocation ONCE with all parts. Don't file anything else: he confirms first.` } });
      return Response.json({ queued: true });
    }
    case "allocate": { // Reg confirmed (some of) the proposal: file each excerpt under each chosen statement
      const n = await s.get("notes", b.id);
      for (const it of (b.items ?? []) as { excerpt: string; codes: { subject: string; code: string }[] }[]) for (const c of it.codes ?? []) await s.insert("note_links", { note_id: b.id, subject: c.subject, spec_code: c.code, excerpt: String(it.excerpt).slice(0, 6000), source: b.auto ? "auto" : "confirmed" });
      await s.update("notes", b.id, { allocation: { ...(n?.allocation ?? {}), status: "filed", filed_at: nowIso() } });
      return Response.json({ ok: true });
    }
    case "allocation_dismiss": { const n = await s.get("notes", b.id); await s.update("notes", b.id, { allocation: { ...(n?.allocation ?? {}), status: "dismissed" } }); return Response.json({ ok: true }); }
    case "links": return Response.json((await s.list("note_links", { eq: { note_id: b.id }, limit: 200 })));
    case "unlink": await s.remove("note_links", b.link_id); return Response.json({ ok: true });
    case "pull_onenote": { // manual refresh: same task as the scheduled pull, now
      const sched = (await s.list("pc_schedules", { limit: 50 })).find((x) => String(x.title).startsWith("Pull OneNote"));
      const running = (await s.list("jobs", { order: { col: "created_at", asc: false }, limit: 50 })).some((j) => j.input?.onenote_pull && ["queued", "running"].includes(j.status));
      if (running) return Response.json({ queued: false, note: "Already pulling." });
      const conv = await s.insert("conversations", { title: "OneNote pull", space: "study:onenote", pinned: false, deleted_at: null, updated_at: nowIso() });
      await s.insert("jobs", { kind: "apollo_bg", status: "queued", ui_actions: [], output: null, conversation_id: conv.id, input: { conversation_id: conv.id, model_pref: "sonnet", mode: "chat", onenote_pull: true, text: !b.full && sched?.prompt ? sched.prompt : `${b.full ? "[OneNote FULL SCAN] Go through EVERY page of every section of the Content Library in my 4 subject class notebooks (Maths, Further Maths, Physics, Economics; open OneNote on my PC, I'm signed in there), including pages you've already got (pass fp = the page fingerprint described in onenote_known_pages' use: text length|image+ink count|first 40 chars). " : "[OneNote pull] Changed and new Content Library pages only. "}For EACH page: read the text, then screenshot the WHOLE page (screenshot, scroll down a screen, screenshot again, until the bottom; scroll right too if content is off to the side) and LOOK at every screenshot: pictures, diagrams, graphs, handwriting/ink drawings, and text or drawings inside images. Save with save_onenote_page: text = the typed text (LaTeX for maths), visual = a full transcription and description of everything visual. Subject from the notebook. Keep going section by section until all are done; at the end tell me how many pages were new, changed and unchanged.` } });
      return Response.json({ queued: true });
    }
    case "delete": await s.update("notes", b.id, { deleted_at: nowIso() }); return Response.json({ ok: true });
    case "restore": await s.update("notes", b.id, { deleted_at: null }); return Response.json({ ok: true });
    case "link": { // a resource link for the note's topic (YouTube, websites)
      const n = await s.get("notes", b.id);
      const r = await s.insert("resource_links", { title: b.title || b.url, url: b.url, subject: n?.subject ?? null, topic: n?.topic ?? null, spec_code: n?.spec_code ?? null });
      return Response.json(r);
    }
    default: return Response.json({ error: "unknown action" }, { status: 400 });
  }
}
