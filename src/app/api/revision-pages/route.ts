// Revision pages: GET ?id= one page; GET a list (no section bodies). POST {action: delete, id}.
import { connection, type NextRequest } from "next/server";
import { nowIso, type Row } from "@/core/store";
import { storeOr503 } from "@/core/api";
import meas from "@/data/revision/meas.json";
import mech from "@/data/revision/mech.json";
import elec from "@/data/revision/elec2.json";
import part from "@/data/revision/part.json";
import quant from "@/data/revision/quant.json";
import wave from "@/data/revision/wave.json";
import mat from "@/data/revision/mat.json";
import osc from "@/data/revision/osc.json";
import therm from "@/data/revision/therm.json";
import field from "@/data/revision/field.json";
import cap from "@/data/revision/cap.json";
import mag from "@/data/revision/mag.json";
import nuc from "@/data/revision/nuc.json";
import e11 from "@/data/revision/e11.json";
import e12a from "@/data/revision/e12a.json";
import e12b from "@/data/revision/e12b.json";
import e13 from "@/data/revision/e13.json";
import e14 from "@/data/revision/e14.json";
import e31 from "@/data/revision/e31.json";
import e33 from "@/data/revision/e33.json";
import e34a from "@/data/revision/e34a.json";
import e34b from "@/data/revision/e34b.json";
import e34c from "@/data/revision/e34c.json";
import e35 from "@/data/revision/e35.json";
import e36 from "@/data/revision/e36.json";
import m21 from "@/data/revision/m21.json";
import m22 from "@/data/revision/m22.json";
import m23 from "@/data/revision/m23.json";
import m25 from "@/data/revision/m25.json";
import m26 from "@/data/revision/m26.json";
import m41a from "@/data/revision/m41a.json";
import m41b from "@/data/revision/m41b.json";
import m42 from "@/data/revision/m42.json";
import m43 from "@/data/revision/m43.json";
import m44 from "@/data/revision/m44.json";
import m45 from "@/data/revision/m45.json";
import eskills from "@/data/revision/eskills.json";

// Pages written with the app (not by Apollo): added, or brought up to date, the first time the list loads.
// Matched by subject + topic; `sources` holds a version tag so each page is written once per version.
const BUNDLED = [meas, mech, elec, part, quant, wave, mat, osc, therm, field, cap, mag, nuc, e11, e12a, e12b, e13, e14, e31, e33, e34a, e34b, e34c, e35, e36, m21, m22, m23, m25, m26, m41a, m41b, m42, m43, m44, m45, eskills] as unknown as Row[];
let seeded = false;
async function seed(s: Exclude<ReturnType<typeof storeOr503>, Response>) {
  if (seeded) return;
  const rows = await s.list("revision_pages", { limit: 500 }).catch(() => [] as Row[]);
  for (const b of BUNDLED) {
    const cur = rows.find((r) => r.subject === b.subject && r.topic === b.topic && !r.deleted_at);
    if (cur?.sources === b.sources) continue;
    const data = { subject: b.subject, topic: b.topic, spec_code: b.spec_code, spec_codes: b.spec_codes, summary: b.summary, sections: b.sections, sources: b.sources };
    if (cur) await s.update("revision_pages", cur.id, { ...data, updated_at: nowIso() });
    else await s.insert("revision_pages", { ...data, deleted_at: null });
  }
  seeded = true;
}

export async function GET(req: NextRequest) {
  await connection();
  const s = storeOr503();
  if (s instanceof Response) return s;
  await seed(s).catch(() => null);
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
