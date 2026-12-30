import { timingSafeEqual } from "node:crypto";
import { connection } from "next/server";
import { storeOr503 } from "@/core/api";
import { clipSettings, ingestClip, setClipOcr, type ClipInput } from "@/core/clipboardServer";
import { signMany } from "@/core/storage";

// The Windows clipboard helper's only door into NOESIS. It needs CLIPBOARD_TOKEN and can add clipboard
// items, fill in OCR text and read the clipboard settings. Nothing else.
function authorised(req: Request) {
  const want = (process.env.CLIPBOARD_TOKEN ?? "").trim();
  const got = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (want.length < 24 || got.length !== want.length) return false;
  return timingSafeEqual(Buffer.from(got), Buffer.from(want));
}
const deny = () => Response.json({ error: "unauthorised" }, { status: 401 });

/** Settings for the helper, plus up to 5 pasted images still waiting for OCR. */
export async function GET(req: Request) {
  await connection();
  if (!authorised(req)) return deny();
  const s = storeOr503();
  if (s instanceof Response) return s;
  const { paused, exclude_apps, retention_days } = await clipSettings(s);
  const waiting = (await s.list("clipboard", { eq: { ocr_status: "pending" }, order: { col: "copied_at", asc: false }, limit: 5 })).filter((r) => r.image_path);
  const urls = await signMany(waiting.map((r) => r.image_path), 600).catch(() => ({} as Record<string, string>));
  return Response.json({ paused, exclude_apps, retention_days, pending: waiting.filter((r) => urls[r.image_path]).map((r) => ({ id: r.id, url: urls[r.image_path] })) });
}

/** {op:"add", …item} or {op:"ocr", id, text, status} */
export async function POST(req: Request) {
  await connection();
  if (!authorised(req)) return deny();
  const s = storeOr503();
  if (s instanceof Response) return s;
  const b = await req.json().catch(() => null);
  if (!b) return Response.json({ ok: false, error: "bad json" }, { status: 400 });
  try {
    if (b.op === "ocr" && b.id) return Response.json(await setClipOcr(s, String(b.id), b.text == null ? null : String(b.text), b.status === "failed" ? "failed" : "done"));
    if (b.op === "add") return Response.json(await ingestClip(s, b as ClipInput, "pc"));
  } catch (e) {
    return Response.json({ ok: false, error: (e as Error).message }, { status: 500 });
  }
  return Response.json({ ok: false, error: "bad request" }, { status: 400 });
}
