import { connection, type NextRequest } from "next/server";
import { storeOr503 } from "@/core/api";
import { readObject } from "@/core/storage";

/** The full image of a clipboard item (same-origin, so the page can copy it back to the clipboard). */
export async function GET(req: NextRequest) {
  await connection();
  const s = storeOr503();
  if (s instanceof Response) return s;
  const row = await s.get("clipboard", req.nextUrl.searchParams.get("id") ?? "").catch(() => null);
  if (!row?.image_path) return new Response("not found", { status: 404 });
  const bytes = await readObject(row.image_path).catch(() => null);
  if (!bytes) return new Response("not found", { status: 404 });
  return new Response(bytes as unknown as BodyInit, { headers: { "content-type": row.mime ?? "image/jpeg", "cache-control": "private, max-age=3600" } });
}
