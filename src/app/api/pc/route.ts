import { connection } from "next/server";
import { storeOr503 } from "@/core/api";

/** PC commands waiting for Reg's OK (and the last few results). */
export async function GET() {
  await connection();
  const s = storeOr503();
  if (s instanceof Response) return s;
  // (tool calls the Pi passes to the PC share this kind; they aren't commands to approve)
  const jobs = (await s.list("jobs", { eq: { kind: "pc" }, order: { col: "created_at", asc: false }, limit: 300 })).filter((j) => !j.input?.pc_call && !j.input?.line).slice(0, 30);
  const c = (await s.get("settings", "control_now").catch(() => null))?.data, fresh = c && c.state !== "off" && Date.now() - Date.parse(c.at) < (c.state === "consent" ? 90_000 : 30 * 60_000);
  return Response.json({ control: fresh ? c : null, items: jobs.map((j) => ({ id: j.id, status: j.status, command: j.input?.command, why: j.input?.why, risk: j.input?.risk, allowable: j.input?.hard ? null : j.input?.allowable ?? null, at: j.created_at, out: j.output?.out ?? null })) });
}
