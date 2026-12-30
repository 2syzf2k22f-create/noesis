import { connection } from "next/server";
import { getStore } from "@/core/getStore";
import { pruneClips } from "@/core/clipboardServer";

/** Daily: delete unpinned clipboard items older than the retention setting (default 30 days), images included. */
export async function GET(req: Request) {
  await connection();
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return Response.json({ error: "unauthorised" }, { status: 401 });
  const s = getStore();
  if (!s) return Response.json({ error: "no store" }, { status: 503 });
  return Response.json(await pruneClips(s, true).catch((e) => ({ error: (e as Error).message })));
}
