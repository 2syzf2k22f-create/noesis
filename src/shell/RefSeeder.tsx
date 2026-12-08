"use client";
// Quietly loads the bundled past papers into reference material the first time the app opens after an update.
import { useEffect } from "react";

export function RefSeeder() {
  useEffect(() => {
    let stop = false;
    (async () => {
      try { if (localStorage.getItem("noesis.refseed") === "v1") return; } catch {}
      const st = await fetch("/api/reference/seed").then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (!st?.total) return;
      for (const key of st.todo as string[]) {
        if (stop) return;
        const r = await fetch("/api/reference/seed", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key }) }).catch(() => null);
        if (!r?.ok) return; // try again next load
      }
      try { localStorage.setItem("noesis.refseed", "v1"); } catch {}
    })();
    return () => { stop = true; };
  }, []);
  return null;
}
