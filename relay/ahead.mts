// Has everything a spoken question needs loaded before Reg has finished asking it: the Pi says "he's talking" (/prepare),
// the database reads happen while he speaks, and the real question then reuses them.
import type { ListOpts, Row, Store } from "../src/core/store";

const FRESH = 75_000; // covers the 30 seconds he has to reply, and the reply itself
type Ahead = { at: number; reads: Map<string, Promise<unknown>> };
let ahead: Ahead | null = null;
export const forget = () => { ahead = null; };

const once = <T,>(m: Map<string, Promise<unknown>>, k: string, f: () => Promise<T>) => {
  let p = m.get(k) as Promise<T> | undefined;
  if (!p) { p = f(); m.set(k, p); p.catch(() => m.delete(k)); }
  // copies, so one user of a row can't change it for the next
  return p.then((v) => structuredClone(v));
};
function reader(s: Store, a: Ahead, write: boolean): Store {
  const over: Partial<Store> = {
    list: (t: string, o?: ListOpts) => once<Row[]>(a.reads, `l:${t}:${JSON.stringify(o ?? {})}`, () => s.list(t, o)),
    get: (t: string, id: string) => once<Row | null>(a.reads, `g:${t}:${id}`, () => s.get(t, id)),
  };
  // loading ahead only ever reads: building the prompt also ticks off reminders, which must wait for a real question
  if (!write) Object.assign(over, { insert: async (_: string, r: Partial<Row>) => r as Row, update: async (_: string, __: string, r: Partial<Row>) => r as Row, updateIf: async () => null, remove: async () => {} });
  return Object.assign(Object.create(s) as Store, over);
}
/** Load it now, unless that was done a moment ago. */
export function prepare(s: Store, build: (quiet: Store) => Promise<unknown>) {
  if (ahead && Date.now() - ahead.at < FRESH - 30_000) return;
  const mine: Ahead = { at: Date.now(), reads: new Map() };
  ahead = mine;
  void build(reader(s, mine, false)).catch(() => {});
}
/** The store to build this prompt with: already loaded if it was prepared in time. */
export const loaded = (s: Store): Store => (ahead && Date.now() - ahead.at < FRESH ? reader(s, ahead, true) : s);
