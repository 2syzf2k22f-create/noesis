// Stale-while-revalidate for page data: a page you've opened before shows its last data straight away and
// refreshes in the background. Kept in memory and in sessionStorage (this tab only, cleared when it closes).
const mem = new Map<string, unknown>();
const PREFIX = "noesis.swr:";
const MAX_BYTES = 400_000; // one entry; bigger answers stay in memory only

export function cached<T>(key: string): T | undefined {
  if (mem.has(key)) return mem.get(key) as T;
  try {
    const s = sessionStorage.getItem(PREFIX + key);
    if (s) { const v = JSON.parse(s) as T; mem.set(key, v); return v; }
  } catch {}
  return undefined;
}

export function remember(key: string, value: unknown) {
  mem.set(key, value);
  try {
    const s = JSON.stringify(value);
    if (s.length <= MAX_BYTES) sessionStorage.setItem(PREFIX + key, s);
  } catch {
    // storage full: drop older entries and carry on with memory only
    try { for (const k of Object.keys(sessionStorage)) if (k.startsWith(PREFIX)) sessionStorage.removeItem(k); } catch {}
  }
}
