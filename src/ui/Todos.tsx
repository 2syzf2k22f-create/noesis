"use client";
// To-do list: the To-do page (TodoBoard), the dashboard card (TodoCard) and the to-do lane in the week grids (TodoLane).
// A to-do is general (no date), on a day, or over a period. Quick add understands "tomorrow", "by Friday", "this week"…
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useApollo } from "@/shell/apollo";
import { addDays, parseQuick, whenLabel, type Todo, type TodoKind } from "@/core/todos";
import { subjCol } from "./weekLook";
import t from "./todos.module.css";

const SUBJECTS = ["Maths", "Further Maths", "Physics", "Economics"];
const ukToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
const kindOf = (date: string | null, end: string | null): TodoKind => (date ? (end && end !== date ? "range" : "day") : "general");

/** Save a change (logged, so Undo covers it) and tell every to-do view to reload. */
export async function writeTodo(op: "create" | "update" | "delete", data?: Record<string, unknown>, id?: string) {
  const r = await fetch("/api/records", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op, table: "todos", data, id }) });
  window.dispatchEvent(new Event("noesis:todos"));
  window.dispatchEvent(new Event("noesis:command-refresh"));
  return r.ok ? r.json().catch(() => null) : null;
}

export function useTodos() {
  const { changes } = useApollo();
  const [d, setD] = useState<{ today: string; items: Todo[] } | null>(null);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((x) => x + 1), []);
  useEffect(() => { window.addEventListener("noesis:todos", reload); return () => window.removeEventListener("noesis:todos", reload); }, [reload]);
  useEffect(() => { fetch("/api/todos").then((r) => (r.ok ? r.json() : null)).then((j) => j && setD(j)).catch(() => {}); }, [changes, tick]);
  return { d, reload, setD };
}

/** Tick a to-do now (optimistic), save in the background. */
function useToggle(setD?: (f: (x: { today: string; items: Todo[] } | null) => { today: string; items: Todo[] } | null) => void) {
  return (it: { id: string; done: boolean }) => {
    setD?.((x) => x && { ...x, items: x.items.map((y) => (y.id === it.id ? { ...y, done: !it.done, status: !it.done ? "done" : y.status } : y)) });
    void writeTodo("update", { done: !it.done }, it.id);
  };
}

function Check({ done, onClick, col, label }: { done: boolean; onClick: () => void; col?: string; label: string }) {
  return (
    <button type="button" className={t.check} data-done={done} onClick={(e) => { e.preventDefault(); e.stopPropagation(); onClick(); }} aria-pressed={done} aria-label={done ? `Mark "${label}" not done` : `Mark "${label}" done`} style={col ? { ["--tc" as string]: col } : undefined}>
      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 8.5l2.6 2.5L12 5.5" /></svg>
    </button>
  );
}

/** Text that says when: "Today", "by Fri · 3 days left", "overdue since Tue"… */
function when(it: Todo, today: string) {
  if (it.status === "overdue") return { text: `Overdue · ${it.kind === "range" ? `ended ${whenLabel({ kind: "day", date: it.end_date, end_date: null }, today)}` : whenLabel(it, today)}`, tone: "bad" };
  if (it.kind === "range") {
    const left = it.days_left ?? 0;
    if (it.status === "active") return { text: `by ${whenLabel({ kind: "day", date: it.end_date, end_date: null }, today)}${left > 1 ? ` · ${left} days left` : left === 1 ? " · 1 day left" : " · last day"}`, tone: left <= 1 ? "warn" : "" };
    return { text: whenLabel(it, today), tone: "" };
  }
  if (it.kind === "day") return { text: whenLabel(it, today), tone: it.status === "today" ? "warn" : "" };
  return { text: "", tone: "" };
}

/** How far through a period we are (0–1), for the thin bar under a running period. */
const through = (it: Todo, today: string) => {
  if (it.kind !== "range" || !it.date || !it.end_date) return null;
  const span = (Date.parse(it.end_date) - Date.parse(it.date)) / 864e5 + 1, gone = (Date.parse(today) - Date.parse(it.date)) / 864e5 + 1;
  return Math.max(0, Math.min(1, gone / span));
};

/* ─────────────────────────── the composer ─────────────────────────── */

type Draft = { title: string; kind: TodoKind; date: string; end: string; subject: string; priority: boolean; minutes: string; notes: string };
const blank = (): Draft => ({ title: "", kind: "general", date: "", end: "", subject: "", priority: false, minutes: "", notes: "" });

function Composer({ today, compact, onAdded }: { today: string; compact?: boolean; onAdded?: () => void }) {
  const [f, setF] = useState<Draft>(blank);
  const [touched, setTouched] = useState(false); // once you pick a "when" yourself, typing stops overriding it
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const parsed = useMemo(() => parseQuick(f.title, today), [f.title, today]);
  const kind = touched ? f.kind : kindOf(parsed.date, parsed.end_date);
  const date = touched ? f.date : parsed.date ?? "";
  const end = touched ? f.end : parsed.end_date ?? "";
  const title = touched ? f.title.trim() : parsed.title;
  const setKind = (k: TodoKind) => {
    setTouched(true);
    setF({ ...f, title: parsed.title || f.title, kind: k, date: k === "general" ? "" : date || today, end: k === "range" ? end || addDays(date || today, 6) : "" });
  };
  const add = async () => {
    if (!title || busy) return;
    setBusy(true);
    await writeTodo("create", {
      title, kind, date: kind === "general" ? null : date || today, end_date: kind === "range" ? end || null : null,
      subject: f.subject || null, priority: f.priority ? 1 : 0, minutes: f.minutes ? Number(f.minutes) : null, notes: f.notes.trim() || null, done: false,
    });
    setF(blank()); setTouched(false); setMore(false); setBusy(false); onAdded?.();
    input.current?.focus();
  };
  const preview = kind === "general" ? null : whenLabel({ kind, date: date || today, end_date: kind === "range" ? end : null }, today);
  return (
    <form className={t.composer} data-compact={compact || undefined} onSubmit={(e) => { e.preventDefault(); void add(); }}>
      <div className={t.addRow}>
        <span className={t.plus} aria-hidden="true">+</span>
        <input ref={input} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder={compact ? "Add a to-do… (e.g. essay by Fri)" : "Add a to-do… try “essay by Friday”, “gym tomorrow”, “read ch. 3 this week”"} aria-label="New to-do" />
        {preview && !compact && <span className={t.whenChip}>{kind === "range" ? "↔ " : ""}{preview}</span>}
        <button type="submit" className={t.addBtn} disabled={!title || busy}>Add</button>
      </div>
      {compact ? (preview && <div className={t.hint}>{kind === "range" ? "Over a period: " : "On "}{preview}</div>) : (
        <div className={t.opts}>
          <div className={t.seg} role="radiogroup" aria-label="When">
            {([["general", "Anytime"], ["day", "On a day"], ["range", "Over a period"]] as [TodoKind, string][]).map(([k, l]) => (
              <button key={k} type="button" role="radio" aria-checked={kind === k} data-on={kind === k} onClick={() => setKind(k)}>{l}</button>
            ))}
          </div>
          {kind !== "general" && (
            <label className={t.field}>{kind === "range" ? "From" : "Day"}
              <input type="date" value={date || today} onChange={(e) => { setTouched(true); setF({ ...f, title: title, kind, date: e.target.value, end: kind === "range" ? (end && end >= e.target.value ? end : addDays(e.target.value, 6)) : "" }); }} />
            </label>
          )}
          {kind === "range" && (
            <label className={t.field}>Until
              <input type="date" value={end} min={date || today} onChange={(e) => { setTouched(true); setF({ ...f, title: title, kind, date: date || today, end: e.target.value }); }} />
            </label>
          )}
          <select className={t.select} value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} aria-label="Subject">
            <option value="">No subject</option>
            {SUBJECTS.map((s) => <option key={s}>{s}</option>)}
          </select>
          <button type="button" className={t.star} data-on={f.priority} onClick={() => setF({ ...f, priority: !f.priority })} aria-pressed={f.priority} title="Important">★</button>
          <button type="button" className={t.link} onClick={() => setMore(!more)}>{more ? "Less" : "More"}</button>
          {more && (
            <div className={t.more}>
              <label className={t.field}>Time it&apos;ll take (min)<input type="number" min={5} step={5} value={f.minutes} onChange={(e) => setF({ ...f, minutes: e.target.value })} /></label>
              <label className={t.field} style={{ flex: 1 }}>Notes<input value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="Anything to remember" /></label>
            </div>
          )}
        </div>
      )}
    </form>
  );
}

/* ─────────────────────────── one row, and its editor ─────────────────────────── */

function Item({ it, today, onToggle, compact }: { it: Todo; today: string; onToggle: (it: Todo) => void; compact?: boolean }) {
  const [edit, setEdit] = useState(false);
  const w = when(it, today), p = through(it, today), col = it.subject ? subjCol(it.subject) : undefined;
  const inner = <>
    <span className={t.title}>{it.priority > 0 && <span className={t.prio} title="Important">★</span>}{it.title}</span>
    <span className={t.meta}>
      {w.text && <span data-tone={w.tone}>{it.kind === "range" && it.status !== "overdue" ? "↔ " : ""}{w.text}</span>}
      {it.subject && <span><i className={t.sdot} style={{ background: col }} />{it.subject}</span>}
      {it.minutes ? <span>~{it.minutes >= 60 ? `${Math.floor(it.minutes / 60)}h${it.minutes % 60 ? ` ${it.minutes % 60}m` : ""}` : `${it.minutes}m`}</span> : null}
      {!compact && it.notes && <span className={t.note}>{it.notes}</span>}
    </span>
    {p != null && it.status === "active" && <span className={t.prog}><i style={{ width: `${p * 100}%` }} /></span>}
  </>;
  return (
    <li className={t.item} data-done={it.done || undefined} data-status={it.status}>
      <Check done={it.done} onClick={() => onToggle(it)} col={col} label={it.title} />
      {compact
        ? <Link href="/s/todo" className={t.body}>{inner}</Link>
        : <button type="button" className={t.body} onClick={() => setEdit(!edit)} aria-expanded={edit}>{inner}</button>}
      {edit && !compact && <Editor it={it} today={today} onClose={() => setEdit(false)} />}
    </li>
  );
}

function Editor({ it, today, onClose }: { it: Todo; today: string; onClose: () => void }) {
  const [f, setF] = useState({ title: it.title, kind: it.kind, date: it.date ?? today, end: it.end_date ?? addDays(it.date ?? today, 6), subject: it.subject ?? "", priority: it.priority > 0, minutes: it.minutes ? String(it.minutes) : "", notes: it.notes ?? "" });
  const save = async () => {
    await writeTodo("update", { title: f.title.trim() || it.title, kind: f.kind, date: f.kind === "general" ? null : f.date, end_date: f.kind === "range" ? f.end : null, subject: f.subject || null, priority: f.priority ? 1 : 0, minutes: f.minutes ? Number(f.minutes) : null, notes: f.notes.trim() || null }, it.id);
    onClose();
  };
  return (
    <div className={t.editor}>
      <input className={t.editTitle} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} aria-label="Title" autoFocus onKeyDown={(e) => e.key === "Enter" && void save()} />
      <div className={t.opts}>
        <div className={t.seg} role="radiogroup" aria-label="When">
          {([["general", "Anytime"], ["day", "On a day"], ["range", "Over a period"]] as [TodoKind, string][]).map(([k, l]) => (
            <button key={k} type="button" role="radio" aria-checked={f.kind === k} data-on={f.kind === k} onClick={() => setF({ ...f, kind: k })}>{l}</button>
          ))}
        </div>
        {f.kind !== "general" && <label className={t.field}>{f.kind === "range" ? "From" : "Day"}<input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value, end: f.end < e.target.value ? addDays(e.target.value, 6) : f.end })} /></label>}
        {f.kind === "range" && <label className={t.field}>Until<input type="date" value={f.end} min={f.date} onChange={(e) => setF({ ...f, end: e.target.value })} /></label>}
        <select className={t.select} value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} aria-label="Subject">
          <option value="">No subject</option>{SUBJECTS.map((s) => <option key={s}>{s}</option>)}
        </select>
        <button type="button" className={t.star} data-on={f.priority} onClick={() => setF({ ...f, priority: !f.priority })} aria-pressed={f.priority} title="Important">★</button>
      </div>
      <div className={t.more}>
        <label className={t.field}>Time it&apos;ll take (min)<input type="number" min={5} step={5} value={f.minutes} onChange={(e) => setF({ ...f, minutes: e.target.value })} /></label>
        <label className={t.field} style={{ flex: 1 }}>Notes<input value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></label>
      </div>
      <div className={t.editBtns}>
        <button type="button" className={t.addBtn} onClick={() => void save()}>Save</button>
        <button type="button" className={t.ghost} onClick={onClose}>Cancel</button>
        <span style={{ flex: 1 }} />
        <button type="button" className={t.danger} onClick={() => { void writeTodo("delete", undefined, it.id); onClose(); }}>Delete</button>
      </div>
    </div>
  );
}

/* ─────────────────────────── the To-do page ─────────────────────────── */

type Filter = "open" | "today" | "upcoming" | "anytime" | "done";
export function TodoBoard() {
  const { d, setD } = useTodos();
  const toggle = useToggle(setD);
  const [filter, setFilter] = useState<Filter>("open");
  const today = d?.today ?? ukToday();
  const items = useMemo(() => d?.items ?? [], [d]);
  const open = items.filter((x) => !x.done);
  const groups: [string, Todo[], string?][] = useMemo(() => {
    const by = (s: Todo["status"][]) => open.filter((x) => s.includes(x.status));
    const up = by(["upcoming"]);
    const upByDay = new Map<string, Todo[]>();
    for (const x of up) { const k = x.date!; upByDay.set(k, [...(upByDay.get(k) ?? []), x]); }
    const all: [string, Todo[], string?][] = [
      ["Overdue", by(["overdue"]), "bad"],
      ["Today", by(["today"])],
      ["Running now", by(["active"]), "Over a period that includes today"],
      ...[...upByDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k === addDays(today, 1) ? "Tomorrow" : whenLabel({ kind: "day", date: k, end_date: null }, today), v] as [string, Todo[]]),
      ["Anytime", by(["general"]), "No date"],
    ];
    if (filter === "today") return all.filter(([n]) => ["Overdue", "Today", "Running now"].includes(n));
    if (filter === "upcoming") return all.filter(([n]) => !["Overdue", "Today", "Running now", "Anytime"].includes(n));
    if (filter === "anytime") return all.filter(([n]) => n === "Anytime");
    if (filter === "done") return [["Done in the last 30 days", items.filter((x) => x.done).sort((a, b) => String(b.done_at).localeCompare(String(a.done_at)))]];
    return all;
  }, [open, items, filter, today]);
  const counts = { open: open.length, today: open.filter((x) => ["overdue", "today", "active"].includes(x.status)).length, upcoming: open.filter((x) => x.status === "upcoming").length, anytime: open.filter((x) => x.status === "general").length, done: items.filter((x) => x.done).length };
  const shown = groups.filter(([, v]) => v.length);
  return (
    <div className={t.board}>
      <Composer today={today} />
      <div className={t.tabs} role="tablist">
        {([["open", "All"], ["today", "Today"], ["upcoming", "Upcoming"], ["anytime", "Anytime"], ["done", "Done"]] as [Filter, string][]).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={filter === k} data-on={filter === k} onClick={() => setFilter(k)}>{l}<span>{counts[k]}</span></button>
        ))}
      </div>
      {!d ? <div className={t.skel} /> : !shown.length ? (
        <div className={t.empty}>{filter === "done" ? "Nothing ticked off in the last 30 days." : filter === "open" ? "Nothing to do. Add one above, or ask Apollo (“remind me to email Mr Smith by Friday”)." : "Nothing here."}</div>
      ) : shown.map(([name, list, sub]) => (
        <section key={name} className={t.group} data-tone={sub === "bad" ? "bad" : undefined}>
          <h3>{name}<span>{list.length}</span>{sub && sub !== "bad" && <small>{sub}</small>}</h3>
          <ul>{list.map((it) => <Item key={it.id} it={it} today={today} onToggle={toggle} />)}</ul>
        </section>
      ))}
    </div>
  );
}

/* ─────────────────────────── the dashboard card ─────────────────────────── */

export function TodoCard({ todos, counts, today, className, style }: { todos: Todo[]; counts?: { open: number; overdue: number; today: number }; today: string; className?: string; style?: React.CSSProperties }) {
  const [local, setLocal] = useState<Todo[] | null>(null);
  useEffect(() => { const x = setTimeout(() => setLocal(null), 0); return () => clearTimeout(x); }, [todos]);
  const list = local ?? todos;
  const toggle = (it: Todo) => { setLocal(list.map((y) => (y.id === it.id ? { ...y, done: !it.done } : y))); void writeTodo("update", { done: !it.done }, it.id); };
  const top = list.filter((x) => x.status !== "upcoming" || (x.date ?? "") <= addDays(today, 2)).slice(0, 6);
  const rest = list.length - top.length;
  return (
    <section className={`${className ?? ""} ${t.card}`} style={style}>
      <div className={t.cardHead}>
        <h2><Link href="/s/todo">To do</Link></h2>
        {counts && counts.overdue > 0 && <span className={t.badgeBad}>{counts.overdue} overdue</span>}
        {counts && counts.today > 0 && <span className={t.badge}>{counts.today} today</span>}
        <Link href="/s/todo" className={t.all}>All{counts ? ` ${counts.open}` : ""}</Link>
      </div>
      <Composer today={today} compact />
      {top.length ? <ul className={t.cardList}>{top.map((it) => <Item key={it.id} it={it} today={today} onToggle={toggle} compact />)}</ul>
        : <div className={t.emptySm}>{list.length ? "Nothing due in the next couple of days." : "All clear."}</div>}
      {rest > 0 && <Link href="/s/todo" className={t.moreLink}>+{rest} more</Link>}
    </section>
  );
}

/* ─────────────────────────── the lane in the week grids ─────────────────────────── */

export type LaneTodo = { id: string; title: string; subject: string | null; priority: number; done: boolean; date: string; end_date: string | null };
/** To-dos above the hours, like all-day events: a day's to-do sits in its column, a period spans its days. */
export function TodoLane({ days, todos: all }: { days: string[]; todos: LaneTodo[] }) {
  const [local, setLocal] = useState<Record<string, boolean>>({});
  const first = days[0], last = days[days.length - 1];
  const todos = all.filter((x) => x.date && x.date <= last && (x.end_date ?? x.date) >= first);
  if (!todos.length) return null;
  const col = (d: string) => days.indexOf(d < first ? first : d > last ? last : d) + 1;
  return (
    <div className={t.lane} style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}>
      {todos.map((it) => {
        const done = local[it.id] ?? it.done;
        const a = col(it.date), b = col(it.end_date ?? it.date);
        const c = it.subject ? subjCol(it.subject) : "var(--accent)";
        return (
          <div key={it.id} className={t.bar} data-done={done || undefined} data-range={it.end_date ? true : undefined} data-cut-l={it.date < first || undefined} data-cut-r={(it.end_date ?? it.date) > last || undefined}
            style={{ gridColumn: `${a} / ${b + 1}`, ["--tc" as string]: c }} title={`${it.title}${it.end_date ? ` (${whenLabel({ kind: "range", date: it.date, end_date: it.end_date }, "")})` : ""}`}>
            <Check done={done} label={it.title} col={c} onClick={() => { setLocal({ ...local, [it.id]: !done }); void writeTodo("update", { done: !done }, it.id); }} />
            <Link href="/s/todo">{it.priority > 0 ? "★ " : ""}{it.title}</Link>
          </div>
        );
      })}
    </div>
  );
}
