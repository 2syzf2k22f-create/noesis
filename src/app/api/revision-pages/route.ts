// Revision pages: GET ?id= one page; GET a list (no section bodies). POST {action: delete, id}.
import { connection, type NextRequest } from "next/server";
import { nowIso, type Row } from "@/core/store";
import { storeOr503 } from "@/core/api";

export async function GET(req: NextRequest) {
  await connection();
  const s = storeOr503();
  if (s instanceof Response) return s;
  const id = req.nextUrl.searchParams.get("id");
  if (id) { const p = await s.get("revision_pages", id); return p && !p.deleted_at ? Response.json(p) : Response.json({ error: "not found" }, { status: 404 }); }
  const rows = (await s.list("revision_pages", { order: { col: "updated_at", asc: false }, limit: 500 }).catch(() => [] as Row[])).filter((p) => !p.deleted_at);
  return Response.json(rows.map((p) => ({ id: p.id, subject: p.subject, topic: p.topic, spec_code: p.spec_code, spec_codes: p.spec_codes, summary: p.summary, updated_at: p.updated_at, sections: (p.sections ?? []).map((x: Row) => ({ heading: x.heading, codes: x.codes ?? [] })) })));
}
export async function POST(req: Request) {
  const s = storeOr503();
  if (s instanceof Response) return s;
  const b = await req.json().catch(() => ({}));
  if (b.action === "delete" && b.id) { await s.update("revision_pages", b.id, { deleted_at: nowIso() }); return Response.json({ ok: true }); }
  return Response.json({ error: "unknown action" }, { status: 400 });
}
