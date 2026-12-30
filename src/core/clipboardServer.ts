import { createHash, randomUUID } from "node:crypto";
import { nowIso, type Row } from "./store";
import type { Store } from "./store";
import { putObject, removeObjects, signMany, storageReady } from "./storage";
import { matcher } from "./searchTerms";
import { CLIP_DEFAULTS, MAX_IMAGE_BYTES, MAX_TEXT, classifyText, clipSettingsFrom, excluded, secretReason, type Clip, type ClipOrigin, type ClipSettings } from "./clipboard";

export async function clipSettings(s: Store): Promise<ClipSettings & { last_prune?: string }> {
  const st = await s.get("settings", "main").catch(() => null);
  const raw = (st?.data as Row | undefined)?.clipboard;
  return { ...clipSettingsFrom(raw ?? CLIP_DEFAULTS), last_prune: (raw as Row | undefined)?.last_prune };
}
export async function saveClipSettings(s: Store, patch: Partial<ClipSettings> & { last_prune?: string }) {
  const st = await s.get("settings", "main").catch(() => null);
  const cur = ((st?.data as Row | undefined)?.clipboard ?? {}) as Row;
  const next = { ...cur, ...clipSettingsFrom({ ...cur, ...patch }), ...(patch.last_prune ? { last_prune: patch.last_prune } : {}) };
  const data = { ...((st?.data as Row) ?? {}), clipboard: next };
  if (st) await s.update("settings", "main", { data, updated_at: nowIso() }); else await s.insert("settings", { id: "main", data });
  return clipSettingsFrom(next);
}

export type ClipInput = {
  text?: string; image?: string; thumb?: string; mime?: string; width?: number; height?: number;
  ocr_text?: string; ocr_status?: "done" | "failed" | "pending"; source_app?: string; copied_at?: string;
};
export type IngestResult = { ok: true; id: string; bumped?: boolean } | { ok: false; skipped: string };

const sha = (b: string | Uint8Array) => createHash("sha256").update(b).digest("hex");
const b64 = (s: string) => Uint8Array.from(Buffer.from(s.replace(/^data:[^,]+,/, ""), "base64"));
const extOf = (mime: string) => (mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg");

/** Add one item. Never stores secrets; skips a repeat of the newest item; a re-copy of an older one moves it to the top. */
export async function ingestClip(s: Store, input: ClipInput, origin: ClipOrigin): Promise<IngestResult> {
  const set = await clipSettings(s);
  if (origin === "pc" && set.paused) return { ok: false, skipped: "paused" };
  if (excluded(input.source_app, set)) return { ok: false, skipped: "excluded app" };
  const source_app = input.source_app ? String(input.source_app).slice(0, 80) : null;
  const when = input.copied_at && !Number.isNaN(Date.parse(input.copied_at)) && Date.parse(input.copied_at) <= Date.now() + 60_000 ? new Date(input.copied_at).toISOString() : nowIso();

  let row: Partial<Row>;
  let img: Uint8Array | null = null, thumb: Uint8Array | null = null;
  if (input.image) {
    if (!storageReady()) return { ok: false, skipped: "storage not configured" };
    const mime = /^image\/(png|jpeg|webp)$/.test(String(input.mime)) ? String(input.mime) : "image/jpeg";
    img = b64(input.image);
    if (!img.length) return { ok: false, skipped: "empty image" };
    if (img.length > MAX_IMAGE_BYTES) return { ok: false, skipped: "image too large" };
    thumb = input.thumb ? b64(input.thumb) : null;
    if (thumb && thumb.length > 300_000) thumb = null;
    const ocr = input.ocr_text ? String(input.ocr_text).slice(0, MAX_TEXT) : null;
    if (ocr && secretReason(ocr, { passwordShape: false })) return { ok: false, skipped: "secret" };
    row = { kind: "image", mime, width: num(input.width), height: num(input.height), bytes: img.length, ocr_text: ocr,
      ocr_status: ocr != null ? "done" : input.ocr_status === "failed" ? "failed" : "pending", hash: sha(img) };
  } else {
    const text = String(input.text ?? "").slice(0, MAX_TEXT);
    if (!text.trim()) return { ok: false, skipped: "empty" };
    if (secretReason(text)) return { ok: false, skipped: "secret" };
    const c = classifyText(text);
    row = { kind: c.kind, text, url: c.url, domain: c.domain, ocr_status: "none", hash: sha(`t:${text.trim()}`) };
  }

  const recent = await s.list("clipboard", { order: { col: "copied_at", asc: false }, limit: 1 });
  if (recent[0]?.hash === row.hash) return { ok: false, skipped: "duplicate" };
  const same = (await s.list("clipboard", { eq: { hash: row.hash as string }, limit: 1 }))[0];
  if (same) {
    await s.update("clipboard", same.id, { copied_at: when, ...(source_app ? { source_app } : {}) });
    return { ok: true, id: same.id, bumped: true };
  }

  const id = randomUUID();
  if (img) {
    const month = when.slice(0, 7);
    row.image_path = `clipboard/${month}/${id}.${extOf(row.mime as string)}`;
    await putObject(row.image_path as string, img, row.mime as string);
    if (thumb) { row.thumb_path = `clipboard/${month}/${id}.thumb.jpg`; await putObject(row.thumb_path as string, thumb, "image/jpeg").catch(() => { row.thumb_path = null; }); }
  }
  await s.insert("clipboard", { id, ...row, source_app, origin, copied_at: when, created_at: nowIso(), pinned: false });
  return { ok: true, id };
}
const num = (x: unknown) => (Number.isFinite(Number(x)) && Number(x) > 0 ? Math.round(Number(x)) : null);

/** Save OCR text for an image. If the text holds a card number or key, the whole item is deleted. */
export async function setClipOcr(s: Store, id: string, text: string | null, status: "done" | "failed" = "done") {
  const row = await s.get("clipboard", id);
  if (!row || row.kind !== "image") return { ok: false as const, error: "not found" };
  const t = text ? String(text).slice(0, MAX_TEXT) : null;
  if (t && secretReason(t, { passwordShape: false })) { await deleteClip(s, id); return { ok: true as const, deleted: "secret" }; }
  await s.update("clipboard", id, { ocr_text: t, ocr_status: t != null ? "done" : status });
  return { ok: true as const };
}

export async function deleteClip(s: Store, id: string) {
  const row = await s.get("clipboard", id);
  if (!row) return;
  await removeObjects([row.image_path, row.thumb_path].filter(Boolean) as string[]).catch(() => {});
  await s.remove("clipboard", id);
}

/** Delete unpinned items older than the retention period (images too). */
export async function pruneClips(s: Store, force = false) {
  const set = await clipSettings(s);
  if (!force && set.last_prune && Date.now() - Date.parse(set.last_prune) < 6 * 3600e3) return { pruned: 0, skipped: true };
  const cutoff = new Date(Date.now() - set.retention_days * 864e5).toISOString();
  const all = await s.list("clipboard", { order: { col: "copied_at", asc: true }, limit: 5000 });
  const old = all.filter((r) => !r.pinned && String(r.copied_at) < cutoff);
  const files = old.flatMap((r) => [r.image_path, r.thumb_path]).filter(Boolean) as string[];
  for (let i = 0; i < files.length; i += 100) await removeObjects(files.slice(i, i + 100)).catch(() => {});
  for (const r of old) await s.remove("clipboard", r.id).catch(() => {});
  await saveClipSettings(s, { last_prune: nowIso() });
  return { pruned: old.length };
}

export type ClipQuery = { q?: string; kind?: string; days?: number; pinned?: boolean; limit?: number; before?: string };
/** Newest first. `q` searches text, OCR text, link, domain and app, with the site's synonym matching. */
export async function listClips(s: Store, o: ClipQuery = {}): Promise<Clip[]> {
  let rows = await s.list("clipboard", { order: { col: "copied_at", asc: false }, limit: 5000 });
  if (o.kind && ["text", "link", "image"].includes(o.kind)) rows = rows.filter((r) => r.kind === o.kind);
  if (o.pinned) rows = rows.filter((r) => r.pinned);
  if (o.days) { const since = new Date(Date.now() - o.days * 864e5).toISOString(); rows = rows.filter((r) => String(r.copied_at) >= since); }
  if (o.before) rows = rows.filter((r) => String(r.copied_at) < o.before!);
  if (o.q?.trim()) { const hit = matcher(o.q); rows = rows.filter((r) => hit([r.text, r.ocr_text, r.url, r.domain, r.source_app].filter(Boolean).join("\n"))); }
  return rows.slice(0, Math.min(Math.max(o.limit ?? 200, 1), 1000)) as Clip[];
}
/** Adds short-lived thumbnail links. */
export async function withThumbs(rows: Clip[]): Promise<Clip[]> {
  const paths = rows.map((r) => r.thumb_path ?? r.image_path).filter(Boolean) as string[];
  const urls = storageReady() ? await signMany(paths).catch(() => ({} as Record<string, string>)) : {};
  return rows.map((r) => ({ ...r, thumb_url: urls[(r.thumb_path ?? r.image_path) as string] ?? null }));
}

/** Compact results for Apollo. */
export async function searchClipsForApollo(s: Store, q: string, kind?: string, days?: number, limit = 10) {
  const rows = await listClips(s, { q, kind, days, limit: Math.min(limit, 25) });
  return rows.map((r) => ({
    id: r.id, kind: r.kind, copied_at: r.copied_at, app: r.source_app,
    text: (r.kind === "image" ? r.ocr_text ?? "(image, no text read yet)" : r.text ?? "").slice(0, 1200),
    url: r.url, link: "/s/clipboard",
  }));
}
