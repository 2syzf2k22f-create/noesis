import { connection } from "next/server";
import { relayOnline, storeOr503 } from "@/core/api";
import { nowIso, type Row, type Store } from "@/core/store";

// Apollo's speaker on the Pi: whether browser replies are read out on it, stopping it, and reading out instant answers.
const row = async (s: Store): Promise<Row["data"]> => (await s.get("settings", "speaker").catch(() => null))?.data ?? {};
async function save(s: Store, patch: object) {
  const cur = await s.get("settings", "speaker").catch(() => null);
  const data = { ...(cur?.data ?? {}), ...patch };
  if (cur) await s.update("settings", "speaker", { data, updated_at: nowIso() }); else await s.insert("settings", { id: "speaker", data });
  return data;
}
const available = async (s: Store) => { const { row: r, online } = await relayOnline(s); return online && !!r?.info?.speaker; };

export async function GET() {
  await connection();
  const s = storeOr503();
  if (s instanceof Response) return s;
  return Response.json({ available: await available(s), browser: (await row(s)).browser === true });
}

/** {browser: true|false} | {stop: true} | {say: "text"} */
export async function POST(req: Request) {
  const s = storeOr503();
  if (s instanceof Response) return s;
  const b = await req.json().catch(() => ({}));
  if (typeof b.browser === "boolean") return Response.json({ browser: (await save(s, { browser: b.browser })).browser });
  if (b.stop === true) { await save(s, { stop_at: nowIso() }); return Response.json({ ok: true }); }
  const say = typeof b.say === "string" ? b.say.trim().slice(0, 4000) : "";
  if (!say) return Response.json({ error: "bad request" }, { status: 400 });
  if (!(await available(s))) return Response.json({ error: "offline" }, { status: 503 });
  await s.insert("jobs", { kind: "apollo", status: "queued", ui_actions: [], output: null, input: { source: "speaker", text: say } });
  return Response.json({ ok: true });
}
