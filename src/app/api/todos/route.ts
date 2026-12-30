// To-dos for the To-do page, the dashboard card and the timetables. Writes go through /api/records (logged, undoable).
// GET → { today, items }: every open to-do plus those finished in the last 30 days, most pressing first.
import { connection } from "next/server";
import { storeOr503 } from "@/core/api";
import { addDays, shapeTodo, sortTodos, ukToday } from "@/core/todos";

export async function GET() {
  await connection();
  const s = storeOr503();
  if (s instanceof Response) return s;
  const today = ukToday(), since = addDays(today, -30);
  const rows = await s.list("todos", { limit: 2000, order: { col: "created_at", asc: false } }).catch(() => []);
  const items = sortTodos(rows.filter((r) => !r.deleted_at && (!r.done || String(r.done_at ?? r.updated_at ?? "").slice(0, 10) >= since)).map((r) => shapeTodo(r, today)));
  return Response.json({ today, items });
}
