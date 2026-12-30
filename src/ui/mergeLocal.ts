// Keep a message he just sent on screen while the conversation is reloaded from the server, until the saved copy
// is there (otherwise a reload that lands before it's saved makes his message vanish until the reply arrives).
type M = { id: string; role: string; content: string; at?: number };
const key = (c: string) => c.replace(/\s*\[(\d+ images?|file: [^\]]+)\]/g, "").replace(/^\[[^\]]+\]\s*/, "").replace(/\s+/g, " ").trim().slice(0, 60);
export function mergeLocal<T extends M>(prev: T[], server: T[], isLocal: (m: T) => boolean): T[] {
  const saved = server.filter((m) => m.role === "user").map((m) => key(m.content));
  const keep = prev.filter((m) => isLocal(m) && m.role === "user" && Date.now() - Number(m.at ?? Date.now()) < 5 * 60000)
    .filter((m) => { const k = key(m.content); return k ? !saved.some((s) => s.includes(k) || k.includes(s) && s.length > 10) : false; });
  return keep.length ? [...server, ...keep] : server;
}
