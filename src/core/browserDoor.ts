import "server-only";
import { timingSafeEqual } from "node:crypto";

// Apollo Browser's only door into NOESIS. BROWSER_TOKEN can ask Apollo something, read that answer and approve
// a change Apollo proposed in it. It can't reach any other route, and it isn't the database key.
export function browserDenied(req: Request): Response | null {
  const want = Buffer.from((process.env.BROWSER_TOKEN ?? "").trim());
  const got = Buffer.from((req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim());
  // web pages can't use it either: the browser's main process sends no Origin
  const ok = want.length >= 24 && got.length === want.length && timingSafeEqual(got, want) && !req.headers.get("origin");
  return ok ? null : Response.json({ error: "unauthorised" }, { status: 401 });
}
export const isUuid = (x: unknown): x is string => typeof x === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x);
