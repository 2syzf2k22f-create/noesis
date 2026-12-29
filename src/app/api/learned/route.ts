import { connection } from "next/server";
import { storeOr503 } from "@/core/api";
import { addHabit, dropHabit, getHabits } from "@/core/learned";

// What Apollo has learned about how Reg likes things done (Stats > Apollo voice).
export async function GET() {
  await connection();
  const s = storeOr503();
  if (s instanceof Response) return s;
  return Response.json({ habits: await getHabits(s) });
}
/** {add: "text", id?: "replace this one"} | {forget: id} */
export async function POST(req: Request) {
  const s = storeOr503();
  if (s instanceof Response) return s;
  const b = await req.json().catch(() => ({}));
  const r = typeof b.add === "string" ? await addHabit(s, b.add, "told", typeof b.id === "string" ? b.id : undefined) : typeof b.forget === "string" ? await dropHabit(s, b.forget) : { error: "bad request" };
  return "error" in r ? Response.json({ error: r.error }, { status: 400 }) : Response.json({ habits: await getHabits(s) });
}
