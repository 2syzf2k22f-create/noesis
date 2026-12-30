import { connection } from "next/server";
import { relayOnline, storeOr503 } from "@/core/api";
import { controlSettings } from "@/core/control";
import { nowIso, type Row, type Store } from "@/core/store";

// Apollo in control of the PC: what it's doing, the buttons, and the settings. Everything here is Reg's own click, behind the site lock.
async function state(s: Store) {
  const [set, now, pc, rows] = await Promise.all([s.get("settings", "control").catch(() => null), s.get("settings", "control_now").catch(() => null), s.get("settings", "control_pc").catch(() => null), s.list("relay_status", { limit: 50 }).catch(() => [] as Row[])]);
  const c = controlSettings(set?.data), on = rows.find((r) => r.info?.platform === "win32" && Date.now() - Date.parse(r.last_heartbeat) < 45_000), live = now?.data && now.data.state !== "off" && Date.now() - Date.parse(now.data.at) < (now.data.state === "consent" ? 90_000 : 30 * 60_000) ? now.data : null;
  return { settings: { ok: c.ok, model: c.model, home: c.home, auto_update: c.auto_update }, sites: Object.entries(c.known).map(([name, k]) => ({ name, site: k.site ?? "", notes: k.notes ?? "", at: k.at ?? "" })), now: live, pc: { on: !!on, updated: !!on?.info?.control, line: rows.some((r) => r.info?.pc_line === true && Date.now() - Date.parse(r.last_heartbeat) < 45_000), host: on?.info?.host ?? pc?.data?.host ?? null, health: on?.info?.control ?? null, updates: on?.info?.updates ?? null, commit: on?.info?.commit ?? null, can_wake: !!pc?.data?.mac?.length } };
}
export async function GET() {
  await connection();
  const s = storeOr503();
  if (s instanceof Response) return s;
  return Response.json(await state(s));
}
/** {do: "stop"|"yes"|"no"|"always"|"update"} | {set: {ok?, model?, home?, auto_update?}} | {forget: "site name"} */
export async function POST(req: Request) {
  const s = storeOr503();
  if (s instanceof Response) return s;
  const b = await req.json().catch(() => ({}));
  if (["stop", "yes", "no", "always"].includes(b.do)) {
    if (!(await relayOnline(s)).online) return Response.json({ error: "Apollo is offline" }, { status: 503 });
    await s.insert("jobs", { kind: "control", status: "queued", ui_actions: [], output: null, input: { do: b.do, ...(typeof b.conversation_id === "string" ? { conversation_id: b.conversation_id } : {}) } });
    return Response.json({ ok: true });
  }
  if (b.do === "update") {
    const st = await state(s);
    if (!st.pc.on || !st.pc.updated) return Response.json({ error: "Your PC helper isn't running, or it's too old to update itself." }, { status: 409 });
    const job = await s.insert("jobs", { kind: "pc", status: "queued", ui_actions: [], output: null, input: { line: { do: "update" } } });
    return Response.json({ ok: true, job: job!.id });
  }
  const row = await s.get("settings", "control").catch(() => null), data = { ...(row?.data ?? {}) };
  if (typeof b.forget === "string") { const known = { ...(data.known ?? {}) }; delete known[b.forget]; data.known = known; }
  else if (b.set && typeof b.set === "object") {
    if (["ask", "always", "off"].includes(b.set.ok)) data.ok = b.set.ok;
    if (["haiku", "sonnet"].includes(b.set.model)) data.model = b.set.model;
    if (typeof b.set.auto_update === "boolean") data.auto_update = b.set.auto_update;
    if (Array.isArray(b.set.home)) data.home = b.set.home.map((x: unknown) => String(x).trim().slice(0, 60)).filter(Boolean).slice(0, 8);
  } else return Response.json({ error: "bad request" }, { status: 400 });
  if (row) await s.update("settings", "control", { data, updated_at: nowIso() }); else await s.insert("settings", { id: "control", data });
  return Response.json(await state(s));
}
