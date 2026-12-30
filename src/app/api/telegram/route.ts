import { connection, type NextRequest } from "next/server";
import { getStore } from "@/core/getStore";
import { chatId, sendTelegram, telegramStatus, telegramTick } from "@/core/telegram";

export async function GET() {
  await connection();
  const s = getStore(); if (!s) return Response.json({ error: "no store" }, { status: 503 });
  return Response.json(await telegramStatus(s));
}

/** { action: "test" | "on" | "off" | "relink" | "tick" } */
export async function POST(req: NextRequest) {
  await connection();
  const s = getStore(); if (!s) return Response.json({ error: "no store" }, { status: 503 });
  const { action } = await req.json().catch(() => ({}));
  const st = await s.get("settings", "main").catch(() => null);
  const save = (patch: object) => s.update("settings", "main", { data: { ...(st?.data ?? {}), ...patch } });
  try {
    if (action === "on" || action === "off") { await save({ telegram_off: action === "off" }); return Response.json({ ok: true }); }
    if (action === "relink") { await save({ telegram_chat_id: null }); const id = await chatId(s); return Response.json({ ok: Boolean(id) }); }
    if (action === "tick") return Response.json(await telegramTick(s));
    const id = await chatId(s); if (!id) return Response.json({ error: "No chat yet. Open your bot in Telegram and send it any message, then try again." }, { status: 400 });
    await sendTelegram(id, "✅ Noesis is connected. You'll get a message here at every change in your timetable, as it happens.");
    return Response.json({ ok: true });
  } catch (e) { return Response.json({ error: (e as Error).message }, { status: 500 }); }
}
