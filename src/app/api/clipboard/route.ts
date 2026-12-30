import { connection, type NextRequest } from "next/server";
import { storeOr503 } from "@/core/api";
import { clipSettings, deleteClip, ingestClip, listClips, pruneClips, saveClipSettings, setClipOcr, withThumbs, type ClipInput } from "@/core/clipboardServer";

/** Clipboard history for the page: ?q= &kind= &days= &pinned=1 &limit= &before= */
export async function GET(req: NextRequest) {
  await connection();
  const s = storeOr503();
  if (s instanceof Response) return s;
  const p = req.nextUrl.searchParams;
  await pruneClips(s).catch(() => {});
  const items = await withThumbs(await listClips(s, { q: p.get("q") ?? undefined, kind: p.get("kind") ?? undefined, days: Number(p.get("days")) || undefined, pinned: p.get("pinned") === "1", limit: Number(p.get("limit")) || 500, before: p.get("before") ?? undefined }));
  const { last_prune: _lp, ...settings } = await clipSettings(s);
  void _lp;
  return Response.json({ items, settings });
}

/** {op:"add", text|image,…} paste or drop · {op:"pin", id, pinned} · {op:"delete", id} · {op:"settings", settings} · {op:"ocr", id, text} */
export async function POST(req: NextRequest) {
  await connection();
  const s = storeOr503();
  if (s instanceof Response) return s;
  const b = await req.json().catch(() => ({}));
  try {
    switch (b.op) {
      case "add": return Response.json(await ingestClip(s, b as ClipInput, b.origin === "drop" ? "drop" : "paste"));
      case "pin": { if (!b.id) break; await s.update("clipboard", String(b.id), { pinned: !!b.pinned }); return Response.json({ ok: true }); }
      case "delete": { if (!b.id) break; await deleteClip(s, String(b.id)); return Response.json({ ok: true }); }
      case "ocr": { if (!b.id) break; return Response.json(await setClipOcr(s, String(b.id), b.text == null ? null : String(b.text), "failed")); }
      case "settings": return Response.json({ ok: true, settings: await saveClipSettings(s, b.settings ?? {}) });
    }
  } catch (e) {
    return Response.json({ ok: false, error: (e as Error).message }, { status: 500 });
  }
  return Response.json({ ok: false, error: "bad request" }, { status: 400 });
}
