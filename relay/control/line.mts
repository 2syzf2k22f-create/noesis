// The direct line between Apollo on the Pi and the helper on Reg's PC, over the home network. Going through the database takes
// 2 to 4 seconds for each thing; this takes a few milliseconds. The PC calls the Pi, so Windows never asks about its firewall.
//
// Private and safe on a shared network: both ends already hold the database's secret key, and a key made from it (never the key
// itself) locks the line with TLS. Anyone without it can't connect, read it or send anything. If the line isn't there, the
// same messages go through the database instead, so everything still works, just slower.
import { hkdfSync, randomUUID } from "node:crypto";
import { networkInterfaces } from "node:os";
import tls, { type TLSSocket } from "node:tls";

export const LINE_PORT = Number(process.env.APOLLO_LINE_PORT ?? 4519);
export type Msg = { id?: string; re?: string; do?: string; [k: string]: unknown };
const secret = () => (process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NOESIS_DEV_LINE || "").trim();
const key = () => Buffer.from(hkdfSync("sha256", secret(), "noesis", "apollo pc line v1", 32));
export const canLine = () => secret().length >= 20;
const CIPHERS = "ECDHE-PSK-CHACHA20-POLY1305:PSK-AES256-GCM-SHA384";
const MAX = 12 * 1024 * 1024; // a picture of the screen fits

/** This machine's addresses at home. */
export function homeAddresses() {
  return Object.values(networkInterfaces()).flat().filter((i): i is NonNullable<typeof i> => !!i && i.family === "IPv4" && !i.internal && /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(i.address)).map((i) => ({ address: i.address, netmask: i.netmask, mac: i.mac }));
}

/** One end of an open line: questions with answers, and news that needs none. */
export class Line {
  private buf = "";
  private asked = new Map<string, (m: Msg) => void>();
  readonly since = Date.now();
  heard = Date.now();
  constructor(private sock: TLSSocket, private on: (m: Msg, line: Line) => Promise<unknown> | unknown, private closed: (l: Line) => void) {
    sock.setEncoding("utf8"); sock.setNoDelay(true); sock.setKeepAlive(true, 10_000);
    sock.on("data", (d: string) => {
      this.heard = Date.now(); this.buf += d; if (this.buf.length > MAX) return this.close();
      for (let nl; (nl = this.buf.indexOf("\n")) >= 0;) { const l = this.buf.slice(0, nl); this.buf = this.buf.slice(nl + 1); if (l) void this.take(l); }
    });
    const end = () => { if (!this.open) return; this.open = false; clearInterval(this.beat); for (const f of this.asked.values()) f({ error: "the line dropped" }); this.asked.clear(); this.closed(this); };
    sock.on("close", end); sock.on("error", end);
    this.beat = setInterval(() => { if (Date.now() - this.heard > 25_000) return this.close(); this.tell({ do: "beat" }); }, 8_000);
  }
  private beat: NodeJS.Timeout;
  open = true;
  private async take(l: string) {
    let m: Msg; try { m = JSON.parse(l); } catch { return; }
    if (m.re) { const f = this.asked.get(m.re); this.asked.delete(m.re); return f?.(m); }
    if (m.do === "beat") return;
    try { const r = await this.on(m, this); if (m.id) this.tell({ re: m.id, ok: true, r }); }
    catch (e) { if (m.id) this.tell({ re: m.id, ok: false, error: (e as Error).message }); }
  }
  tell(m: Msg) { if (this.open) this.sock.write(`${JSON.stringify(m)}\n`); }
  ask<T = unknown>(m: Msg, ms = 20_000): Promise<T> {
    const id = randomUUID();
    return new Promise<T>((ok, no) => {
      const t = setTimeout(() => { this.asked.delete(id); no(new Error("The PC didn't answer in time.")); }, ms);
      this.asked.set(id, (a) => { clearTimeout(t); if (a.ok) ok(a.r as T); else no(new Error(String(a.error ?? "failed"))); });
      if (!this.open) return this.asked.get(id)?.({ error: "the line dropped" });
      this.tell({ ...m, id });
    });
  }
  close() { this.sock.destroy(); }
}

/** The Pi's end: waits for the PC to call. */
export function listen(o: { on: (m: Msg, line: Line) => Promise<unknown> | unknown; joined: (l: Line) => void; left: (l: Line) => void; log: (...a: unknown[]) => void }) {
  if (!canLine()) return null;
  const k = key();
  const server = tls.createServer({ ciphers: CIPHERS, minVersion: "TLSv1.2", maxVersion: "TLSv1.2", pskCallback: (_s, id) => (id === "apollo-pc" ? k : null), pskIdentityHint: "apollo", handshakeTimeout: 5000 }, (sock) => { const l = new Line(sock, o.on, o.left); o.joined(l); });
  server.maxConnections = 8;
  server.on("tlsClientError", () => {}); server.on("error", (e) => o.log("direct line off:", e.message));
  server.listen(LINE_PORT, "0.0.0.0", () => o.log(`direct line ready on port ${LINE_PORT}`));
  return server;
}

/** The PC's end: keeps a line open to the Pi, trying again whenever it drops. where() gives the addresses to try. */
export function call(o: { where: () => Promise<string[]>; on: (m: Msg, line: Line) => Promise<unknown> | unknown; joined: (l: Line) => void; left: () => void; log: (...a: unknown[]) => void }) {
  let line: Line | null = null, stopped = false, wait = 1500, told = false, soon = 300;
  const k = canLine() ? key() : null;
  const reach = (host: string) => new Promise<Line | null>((done) => {
    const sock = tls.connect({ host, port: LINE_PORT, ciphers: CIPHERS, minVersion: "TLSv1.2", maxVersion: "TLSv1.2", checkServerIdentity: () => undefined, pskCallback: () => ({ psk: k!, identity: "apollo-pc" }), timeout: 3000 });
    const fail = () => { sock.destroy(); done(null); };
    sock.once("error", fail); sock.once("timeout", fail);
    sock.once("secureConnect", () => { sock.removeListener("error", fail); sock.setTimeout(0); const began = Date.now(); done(new Line(sock, o.on, () => { line = null; o.left(); soon = Date.now() - began > 15_000 ? 300 : Math.min(30_000, soon * 2); again(soon); })); }); // one that keeps dropping is tried less and less often
  });
  const again = (ms: number) => { if (!stopped) setTimeout(() => void go(), ms).unref?.(); };
  const go = async () => {
    if (stopped || line || !k) return;
    const hosts = [...new Set(await o.where().catch(() => [] as string[]))];
    for (const h of hosts) { const l = await reach(h); if (l) { line = l; wait = 1500; told = false; o.log(`direct line to the Pi (${h})`); return o.joined(l); } }
    if (!told) { told = true; o.log("no direct line to the Pi yet: using the database"); }
    wait = Math.min(60_000, wait * 1.6); again(wait);
  };
  void go();
  return { get line() { return line; }, stop() { stopped = true; line?.close(); }, retry() { wait = 1500; void go(); } };
}
