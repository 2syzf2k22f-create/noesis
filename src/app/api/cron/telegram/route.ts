import { connection } from "next/server";
import { getStore } from "@/core/getStore";
import { telegramTick } from "@/core/telegram";

/** Optional cron endpoint (the relay normally runs the tick every minute): sends a Telegram message for each timetable change as it happens. Needs CRON_SECRET. */
export async function GET(req: Request) {
  await connection();
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return Response.json({ error: "unauthorised" }, { status: 401 });
  const s = getStore();
  if (!s) return Response.json({ error: "no store" }, { status: 503 });
  return Response.json(await telegramTick(s).catch((e) => ({ error: (e as Error).message })));
}
