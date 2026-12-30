import { connection } from "next/server";
import { storeOr503 } from "@/core/api";
import { browserDenied, isUuid } from "@/core/browserDoor";
import { settleProposal } from "@/core/browserTools";

/** {proposalId, approve}: Reg's click on a change Apollo proposed in the browser. */
export async function POST(req: Request) {
  await connection();
  const no = browserDenied(req);
  if (no) return no;
  const s = storeOr503();
  if (s instanceof Response) return s;
  const b = await req.json().catch(() => null);
  if (!isUuid(b?.proposalId) || typeof b.approve !== "boolean") return Response.json({ ok: false, message: "Bad request." }, { status: 400 });
  const { status, ...r } = await settleProposal(s, b.proposalId, b.approve);
  return Response.json(r, { status });
}
