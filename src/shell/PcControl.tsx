"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useApollo } from "./apollo";
import s from "./pccontrol.module.css";

/** What the PC is waiting for or doing, looked up once for every part of the page that shows it. */
export type PcItem = { id: string; status: string; command: string; why?: string; risk?: string; allowable?: { label: string } | null };
export type ControlNow = { state: "consent" | "working" | "asking" | "waiting"; goal?: string; step?: string; text?: string; need?: { kind: string; what: string } | null; at: string } | null;
let snap: { items: PcItem[]; control: ControlNow } = { items: [], control: null };
const nothing = snap;
const subs = new Set<() => void>();
let timer = 0, turn = 0, quickUntil = 0;
async function look() {
  try { const j = await fetch("/api/pc").then((r) => (r.ok ? r.json() : null)); if (j) { const next = { items: (j.items ?? []) as PcItem[], control: (j.control ?? null) as ControlNow }; if (JSON.stringify(next) !== JSON.stringify(snap)) { snap = next; subs.forEach((f) => f()); } } } catch { /* next time */ }
}
const tick = () => { window.clearTimeout(timer); if (!subs.size) return; const mine = ++turn; void look().finally(() => { if (mine === turn) timer = window.setTimeout(tick, document.hidden ? 15_000 : Date.now() < quickUntil ? 450 : snap.control ? 900 : 5000); }); };
const seen = () => { if (!document.hidden) tick(); };
const subscribe = (f: () => void) => { subs.add(f); if (subs.size === 1) { document.addEventListener("visibilitychange", seen); tick(); } return () => { subs.delete(f); if (!subs.size) document.removeEventListener("visibilitychange", seen); }; };
/** Look now, and keep looking closely for a few seconds: something has just been asked or pressed. */
export const pcRefresh = (ms = 6000) => { quickUntil = Math.max(quickUntil, Date.now() + ms); if (subs.size) tick(); };
export const usePc = () => useSyncExternalStore(subscribe, () => snap, () => nothing);

/** While Apollo is working his PC: what it's doing, its question if it has one, and Stop. On every page, and on his phone too. */
export function ControlBar() {
  const { control } = usePc(), { reply, activeConv, chatId } = useApollo();
  const [sent, setSent] = useState("");
  useEffect(() => { pcRefresh(); }, [reply?.pending]);
  const key = control ? `${control.state}:${control.text ?? ""}:${control.goal ?? ""}` : "";
  if (!control) return null;
  const busy = sent === key;
  const press = async (what: "stop" | "yes" | "no" | "always") => {
    setSent(key);
    const r = await fetch("/api/control", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ do: what, conversation_id: activeConv ?? chatId ?? undefined }) }).catch(() => null);
    if (!r?.ok) setSent("");
    pcRefresh();
  };
  const b = (what: "stop" | "yes" | "no" | "always", label: string, main = false) => <button className="pill" data-active={main || undefined} disabled={busy} onClick={() => void press(what)}>{label}</button>;
  const c = control;
  return (
    <aside className={s.bar} data-state={c.state} role="status" aria-live="polite">
      <i className={s.dot} aria-hidden />
      <div className={s.words}>
        {c.state === "consent" ? <><b>Take control of your PC for this?</b><span>{c.goal}</span></>
          : c.state === "working" ? <><b>Apollo is in control of your PC</b><span>{c.step ? `${c.step[0].toUpperCase()}${c.step.slice(1)}` : c.goal}</span></>
            : <><b>{c.state === "waiting" ? "Your turn on the PC" : "Apollo needs an answer"}</b><span>{c.text}{!c.need && c.state === "asking" ? " Answer in the chat, or out loud." : c.state === "waiting" ? " Tell Apollo to carry on when you're done." : ""}</span></>}
      </div>
      <div className={s.buttons}>
        {c.state === "consent" ? <>{b("yes", "Just this once", true)}{b("always", "Always")}{b("no", "No")}</>
          : c.need ? <>{b("yes", ["send", "signin"].includes(c.need.kind) ? "Yes" : "Allow", true)}{b("no", "Don't")}</>
            : b("stop", "■ Stop", true)}
      </div>
    </aside>
  );
}
