"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLayoutEffect, useRef, useState } from "react";
import { getSpace, pageHref } from "./spaces";
import { useWindowNav } from "./winNav";
import s from "./shell.module.css";

/** Tabs inside a space: its dashboard, then each subpage. Styled per skin via [data-ui]. */
export function SubNav({ space }: { space: string }) {
  const sp = getSpace(space);
  const routePath = usePathname();
  const win = useWindowNav();
  // inside a side window, the window's own page is "current" (each window navigates on its own)
  const pathname = win?.href ?? routePath;
  const ref = useRef<HTMLElement>(null);
  const [fit, setFit] = useState(99);
  const items = sp?.subs?.length ? [{ href: pageHref(space), name: "Overview" }, ...sp.subs.map((x) => ({ href: pageHref(space, x.id), name: x.name }))] : [];
  // tabs that don't fit go into "More ▾" (measured, so it works at any width)
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const links = [...el.querySelectorAll<HTMLElement>("[data-measure]")];
      const room = el.clientWidth - 90;
      let used = 0, n = 0;
      for (const a of links) { used += a.offsetWidth + 4; if (used > room) break; n++; }
      setFit(n >= links.length ? 99 : Math.max(1, n));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [items.length]);
  if (!items.length) return null;
  const shown = items.slice(0, fit), extra = items.slice(fit);
  const extraCurrent = extra.find((it) => it.href === pathname);
  return (
    <nav ref={ref} className={s.subnav} data-ui="subnav" aria-label={`${sp!.name} pages`} style={{ overflow: "visible", position: "relative" }}>
      {/* hidden copy used only for measuring */}
      <div aria-hidden style={{ position: "absolute", visibility: "hidden", pointerEvents: "none", display: "flex", gap: 4, height: 0, overflow: "hidden" }}>
        {items.map((it) => <span key={it.href} data-measure data-ui="subnav-item" style={{ whiteSpace: "nowrap" }}><span>{it.name}</span></span>)}
      </div>
      {shown.map((it, i) => (
        <Link key={it.href} href={it.href} data-ui="subnav-item" aria-current={pathname === it.href ? "page" : undefined}>
          <b data-ui="idx">{String(i).padStart(2, "0")}</b>
          <span>{it.name}</span>
        </Link>
      ))}
      {extra.length > 0 && (
        <details data-ui="subnav-more">
          <summary data-ui="subnav-item" aria-current={extraCurrent ? "page" : undefined}>{extraCurrent ? extraCurrent.name : "More"} ▾</summary>
          <div>
            {extra.map((it) => (
              <Link key={it.href} href={it.href} aria-current={pathname === it.href ? "page" : undefined}
                onClick={(e) => { (e.currentTarget.closest("details") as HTMLDetailsElement).open = false; }}>{it.name}</Link>
            ))}
          </div>
        </details>
      )}
    </nav>
  );
}
