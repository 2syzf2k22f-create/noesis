import { connection } from "next/server";
import { relayOnline, storeOr503 } from "@/core/api";
import { browserDenied } from "@/core/browserDoor";

export async function GET(req: Request) {
  await connection();
  const no = browserDenied(req);
  if (no) return no;
  const s = storeOr503();
  if (s instanceof Response) return s;
  return Response.json({ ok: true, online: (await relayOnline(s)).online });
}
