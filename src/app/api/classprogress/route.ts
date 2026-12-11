import { connection, type NextRequest } from "next/server";
import { storeOr503 } from "@/core/api";
import { classProgress, setClassProgress } from "@/core/classProgress";

export async function GET() {
  await connection();
  const s = storeOr503(); if (s instanceof Response) return s;
  return Response.json(await classProgress(s));
}
/** POST {subject, code, status: "done"|"current"|null, upto?} */
export async function POST(req: NextRequest) {
  const s = storeOr503(); if (s instanceof Response) return s;
  const b = await req.json().catch(() => ({}));
  if (!b.subject || !b.code) return Response.json({ error: "subject and code needed" }, { status: 400 });
  return Response.json(await setClassProgress(s, { subject: b.subject, code: b.code, status: b.status ?? null, upto: !!b.upto }));
}
