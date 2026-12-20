// Clipboard history: shared rules (safe for the browser, the server and the tests).
// The PC helper applies the same rules before anything leaves the PC; the server checks again.

export type ClipKind = "text" | "link" | "image";
export type ClipOrigin = "pc" | "paste" | "drop";
export type ClipSettings = { paused: boolean; exclude_apps: string[]; retention_days: number };
export type Clip = {
  id: string; created_at: string; copied_at: string; kind: ClipKind;
  text: string | null; url: string | null; domain: string | null;
  ocr_text: string | null; ocr_status: "done" | "pending" | "failed" | "none" | null;
  image_path: string | null; thumb_path: string | null; mime: string | null; width: number | null; height: number | null; bytes: number | null;
  source_app: string | null; origin: ClipOrigin; hash: string; pinned: boolean;
  thumb_url?: string | null;
};

/** Password managers that don't already mark their copies as private. Process names, lower case, no ".exe". */
export const DEFAULT_EXCLUDE = ["1password", "bitwarden", "keepass", "keepassxc", "lastpass", "dashlane", "nordpass", "keeperpasswordmanager", "enpass", "roboform", "proton pass"];
export const CLIP_DEFAULTS: ClipSettings = { paused: false, exclude_apps: DEFAULT_EXCLUDE, retention_days: 30 };
export const MAX_TEXT = 50_000;
export const MAX_IMAGE_BYTES = 1_500_000;

export function clipSettingsFrom(raw: unknown): ClipSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<ClipSettings>;
  const days = Number(r.retention_days);
  return {
    paused: !!r.paused,
    exclude_apps: Array.isArray(r.exclude_apps) ? r.exclude_apps.map((a) => appKey(String(a))).filter(Boolean).slice(0, 100) : DEFAULT_EXCLUDE,
    retention_days: Number.isFinite(days) && days >= 1 ? Math.min(3650, Math.round(days)) : 30,
  };
}
/** "KeePassXC.exe" -> "keepassxc" */
export const appKey = (a: string) => a.trim().toLowerCase().replace(/\.exe$/, "");
export const excluded = (app: string | null | undefined, s: ClipSettings) => !!app && s.exclude_apps.includes(appKey(app));

/* ---------- secrets ---------- */
function luhn(d: string) {
  let sum = 0, alt = false;
  for (let i = d.length - 1; i >= 0; i--) { let n = d.charCodeAt(i) - 48; if (alt) { n *= 2; if (n > 9) n -= 9; } sum += n; alt = !alt; }
  return sum % 10 === 0;
}
const KEYS: [RegExp, string][] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "private key"],
  [/\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}/, "API key"],
  [/\bgh[pousr]_[A-Za-z0-9]{30,}|\bgithub_pat_[A-Za-z0-9_]{30,}/, "GitHub token"],
  [/\bAKIA[0-9A-Z]{16}\b/, "AWS key"],
  [/\bxox[baprs]-[A-Za-z0-9-]{10,}/, "Slack token"],
  [/\beyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,}/, "access token"],
  [/\bsb_(?:secret|publishable)_[A-Za-z0-9_-]{10,}/, "Supabase key"],
  [/\bAIza[0-9A-Za-z_-]{35}\b/, "Google key"],
  [/\b\d{8,10}:[A-Za-z0-9_-]{35}\b/, "bot token"],
  [/\b(?:password|passwd|pwd|passcode|pin)\s*[:=]\s*\S{4,}/i, "password"],
];
/** Why this text must never be stored (card number, key, password), or null if it's fine. */
export function secretReason(text: string, opts: { passwordShape?: boolean } = {}): string | null {
  if (!text) return null;
  for (const m of text.matchAll(/(?<![\d])(?:\d[ -]?){12,18}\d(?![\d])/g)) {
    const d = m[0].replace(/[ -]/g, "");
    if (d.length >= 13 && d.length <= 19 && !/^(\d)\1+$/.test(d) && luhn(d)) return "card number";
  }
  for (const [re, why] of KEYS) if (re.test(text)) return why;
  if (opts.passwordShape !== false && looksLikePassword(text)) return "password";
  return null;
}
/** One short token with upper case, lower case and a digit, like "Hunter2025!". Misses passphrases; sometimes catches product codes. */
export function looksLikePassword(text: string) {
  const t = text.trim();
  if (t.length < 8 || t.length > 64 || /\s/.test(t)) return false;
  if (/^(https?:\/\/|www\.)/i.test(t) || /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(t) || /[\\/]/.test(t)) return false;
  return /[a-z]/.test(t) && /[A-Z]/.test(t) && /\d/.test(t);
}

/* ---------- kinds ---------- */
export function classifyText(raw: string): { kind: "text" | "link"; url: string | null; domain: string | null } {
  const t = raw.trim();
  if (/^\S+$/.test(t) && /^(https?:\/\/|www\.)[^\s]+\.[^\s]+/i.test(t)) {
    const url = /^www\./i.test(t) ? `https://${t}` : t;
    try { return { kind: "link", url, domain: new URL(url).hostname.replace(/^www\./, "") }; } catch { /* not a URL after all */ }
  }
  return { kind: "text", url: null, domain: null };
}
