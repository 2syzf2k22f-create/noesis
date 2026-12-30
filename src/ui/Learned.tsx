"use client";
// Stats > Apollo voice: what Apollo has learned about how Reg likes things done. He can add to it or make it forget.
import { useEffect, useState } from "react";
import type { Habit } from "@/core/learned";
import k from "./voiceUsage.module.css";

export function Learned() {
  const [list, setList] = useState<Habit[] | null>(null);
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  useEffect(() => {
    let on = true;
    fetch("/api/learned").then((r) => (r.ok ? r.json() : null)).then((r) => { if (on) { if (r) setList(r.habits); else setErr("Couldn't load what Apollo has learned."); } }).catch(() => on && setErr("Couldn't load what Apollo has learned."));
    return () => { on = false; };
  }, []);
  const send = async (body: object) => {
    const r = await fetch("/api/learned", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((x) => x.json()).catch(() => null);
    if (r?.habits) { setList(r.habits); setErr(""); return true; }
    setErr(r?.error ?? "Couldn't save that.");
    return false;
  };
  return (
    <section>
      <h3 className={k.h}>What Apollo has learned</h3>
      <p className={k.dim}>Tell Apollo how you like things and it adds them here. It also picks up a few from your spoken chats.</p>
      {err && <p className={k.bad} role="alert">{err}</p>}
      {list?.length === 0 && <p className={k.dim}>Nothing yet.</p>}
      {list?.map((h) => (
        <div key={h.id} className={k.row}>
          <span className={k.habit}>{h.text}{h.from === "noticed" && <em> (picked up)</em>}</span>
          <button className="pill" onClick={() => void send({ forget: h.id })} aria-label={`Forget: ${h.text}`}>Forget</button>
        </div>
      ))}
      <form className={k.add} onSubmit={(e) => { e.preventDefault(); if (text.trim()) void send({ add: text }).then((ok) => { if (ok) setText(""); }); }}>
        <input aria-label="New habit" placeholder="Say goodnight if I say bye after 10pm" maxLength={300} value={text} onChange={(e) => setText(e.target.value)} />
        <button className="pill" type="submit">Add</button>
      </form>
    </section>
  );
}
