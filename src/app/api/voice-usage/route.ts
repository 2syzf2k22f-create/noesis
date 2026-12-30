import { connection } from "next/server";
import { storeOr503 } from "@/core/api";
import { getVoiceStats, longestReplies, setVoiceLimit } from "@/core/voiceUsage";

export async function GET() {
  await connection();
  const s = storeOr503();
  if (s instanceof Response) return s;
  const [stats, longest] = await Promise.all([getVoiceStats(s), longestReplies(s)]);
  return Response.json({ ...stats, longest });
}

/** {limit}: the cutoff, up to the free 500,000. */
export async function POST(req: Request) {
  const s = storeOr503();
  if (s instanceof Response) return s;
  const b = await req.json().catch(() => ({}));
  const limit = await setVoiceLimit(s, b?.limit);
  return limit ? Response.json({ limit }) : Response.json({ error: "Pick a number from 1,000 to 500,000." }, { status: 400 });
}
