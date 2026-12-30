import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { nowIso, withDefaults, type ListOpts, type Row, type Store } from "./store";

/** Server/relay only: uses the secret key, which bypasses RLS. Never import from client code. */
export class SupabaseStore implements Store {
  kind = "supabase" as const;
  private db: SupabaseClient;
  constructor(url: string, secretKey: string) {
    this.db = createClient(url, secretKey, {
      db: { schema: "noesis" },
      auth: { persistSession: false, autoRefreshToken: false },
    }) as unknown as SupabaseClient;
  }

  onJobQueued(cb: () => void) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (this.db as any).channel("noesis-jobs").on("postgres_changes", { event: "INSERT", schema: "noesis", table: "jobs" }, () => cb()).subscribe();
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private apply(q: any, o: ListOpts = {}) {
    if (o.eq) for (const [k, v] of Object.entries(o.eq)) q = v === null ? q.is(k, null) : q.eq(k, v);
    if (o.isNull) for (const k of o.isNull) q = q.is(k, null);
    if (o.since) q = q.gte(o.since.col, o.since.iso);
    return q;
  }
  private ok<T>(r: { data: T; error: { message: string } | null }): T {
    if (r.error) throw new Error(r.error.message);
    return r.data;
  }

  async rpc(fn: string, args: Record<string, unknown>) {
    return this.ok(await this.db.rpc(fn, args));
  }
  async get(table: string, id: string) {
    return this.ok(await this.db.from(table).select("*").eq("id", id).maybeSingle()) as Row | null;
  }
  async list(table: string, o: ListOpts = {}): Promise<Row[]> {
    const cols = o.select?.length ? [...new Set(["id", ...o.select])].join(",") : "*";
    let q = this.apply(this.db.from(table).select(cols), o);
    if (o.order) q = q.order(o.order.col, { ascending: o.order.asc ?? true });
    if (o.limit) q = q.limit(o.limit);
    const r = await q;
    // a column that isn't on this table: ask again for whole rows rather than fail
    if (r.error && cols !== "*" && /column|does not exist/i.test(r.error.message)) return this.list(table, { ...o, select: undefined });
    return (this.ok(r) ?? []) as Row[];
  }
  async count(table: string, o: ListOpts = {}) {
    const q = this.apply(this.db.from(table).select("id", { count: "exact", head: true }), o);
    const r = await q;
    if (r.error) throw new Error(r.error.message);
    return r.count ?? 0;
  }
  async insert(table: string, row: Partial<Row>) {
    return this.ok(await this.db.from(table).upsert(withDefaults(table, row)).select("*").single()) as Row;
  }
  async update(table: string, id: string, patch: Partial<Row>) {
    return this.ok(await this.db.from(table).update(patch).eq("id", id).select("*").maybeSingle()) as Row | null;
  }
  async updateIf(table: string, id: string, status: string, patch: Partial<Row>) {
    return this.ok(await this.db.from(table).update(patch).eq("id", id).eq("status", status).select("*").maybeSingle()) as Row | null;
  }
  async remove(table: string, id: string) {
    this.ok(await this.db.from(table).delete().eq("id", id));
  }
  async claimNextJob(o: { kinds?: string[]; notKinds?: string[] } = {}) {
    const t = nowIso();
    let q = this.db.from("jobs").select("id,status")
      .or(`status.eq.queued,and(status.eq.rate_limited,retry_at.lte.${t})`);
    if (o.kinds) q = q.in("kind", o.kinds);
    if (o.notKinds) q = q.not("kind", "in", `(${o.notKinds.join(",")})`);
    const cand = this.ok(await q.order("created_at", { ascending: true }).limit(1)) as Row[];
    if (!cand?.length) return null;
    // Only one claimer wins: the update is conditional on the status it was read with.
    return this.ok(
      await this.db.from("jobs").update({ status: "running", started_at: t, error: null })
        .eq("id", cand[0].id).eq("status", cand[0].status).select("*").maybeSingle(),
    ) as Row | null;
  }
}
