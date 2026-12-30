"use client";
// Tiny corner label: which version of Noesis this page is, and which version the relay on the PC is running.
// Green when they match, amber when the PC needs a git pull + relay restart.
import { useEffect, useState } from "react";

const APP = process.env.NEXT_PUBLIC_COMMIT || "dev";
const BUILT = process.env.NEXT_PUBLIC_BUILT_AT;
export function VersionBadge() {
  const [relay, setRelay] = useState<{ online: boolean; commit: string | null; version: string | null } | null>(null);
  useEffect(() => {
    const load = () => fetch("/api/status").then((r) => r.json()).then((j) => setRelay(j?.relay ?? null)).catch(() => {});
    void load(); const t = setInterval(load, 60_000); return () => clearInterval(t);
  }, []);
  const same = relay?.commit && APP !== "dev" && relay.commit === APP;
  const dot = !relay?.online ? "#888" : same ? "#30a46c" : "#f5a524";
  const tip = `Noesis ${APP}${BUILT ? ` (built ${new Date(BUILT).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })})` : ""}\nPC relay: ${relay ? (relay.online ? `${relay.commit ?? "unknown"}${relay.version ? ` · v${relay.version}` : ""}` : "offline") : "…"}${relay?.online && !same ? "\nThe PC is on a different version: git pull, then restart the relay." : ""}`;
  return (
    <div title={tip} data-ui="version-badge" style={{ position: "fixed", right: 8, bottom: 4, zIndex: 5, fontSize: 10.5, fontFamily: "var(--font-mono, monospace)", color: "var(--text-dim)", opacity: 0.75, display: "flex", gap: 6, alignItems: "center", pointerEvents: "auto", userSelect: "text" }}>
      <span data-ui="vb-text">Noesis {APP}</span>
      <span style={{ display: "inline-flex", gap: 3, alignItems: "center" }}><i style={{ width: 7, height: 7, borderRadius: 99, background: dot, display: "inline-block" }} /><span data-ui="vb-text">PC {relay ? (relay.online ? relay.commit ?? "?" : "offline") : "…"}</span></span>
    </div>
  );
}
