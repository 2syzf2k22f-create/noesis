import { connection, type NextRequest } from "next/server";
import { storeOr503 } from "@/core/api";
import { getForm, saveForm } from "@/core/dailyForm";

/** GET ?day=YYYY-MM-DD: the day's form, its context and anything carried over from earlier forms. */
export async function GET(req: NextRequest) {
  await connection();
  const s = storeOr503(); if (s instanceof Response) return s;
  const day = req.nextUrl.searchParams.get("day") ?? undefined;
  return Response.json(await getForm(s, day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : undefined));
}
/** POST {day, answers, skipped, submit?, carried?} */
export async function POST(req: NextRequest) {
  const s = storeOr503(); if (s instanceof Response) return s;
  const b = await req.json().catch(() => ({}));
  if (b.action === "book") { // put a homework session in a chosen slot
    const r = await s.insert("plan_items", { date: b.date, start_time: b.start, end_time: b.end, minutes: Number(b.minutes ?? 45), subject: b.subject ?? null, topic: `Homework: ${b.title}`, method: "homework", kind: "homework", source: "manual", status: "planned", done: false, locked: true, notes: b.homework_id ? `homework:${b.homework_id}` : null, reason: b.free_time ? "booked from the daily form (uses free time)" : "booked from the daily form" });
    return Response.json({ id: r.id });
  }
  return Response.json(await saveForm(s, b));
}
