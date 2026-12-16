"use client";

import { useCallback, useEffect, useState } from "react";
import { useApollo } from "@/shell/apollo";
import { DEFAULT_SPECS } from "./defaultSpecs";
import { parseSpec, type PageSpec } from "./spec";
import { SpecView } from "./SpecView";
import s from "@/shell/shell.module.css";
import { PageHead } from "@/shell/PageHead";
import { SubNav } from "@/shell/SubNav";
import { LayoutToolbar } from "./LayoutEditor";
import type { Block } from "./spec";
import { cached, remember } from "./swr";

/**
 * A space or generated page. Spaces use Apollo's stored layout when there is one,
 * otherwise their built-in layout. Refetches when Apollo changes something.
 */
export function PageLoader({ slug, fallbackTitle, blurb, space, crumb, children }: { slug: string; fallbackTitle: string; blurb?: string; space?: string; crumb?: string; children?: React.ReactNode }) {
  const { changes } = useApollo();
  const [draft, setDraft] = useState<PageSpec | null>(null);
  const [saving, setSaving] = useState(false);
  const [tick, setTick] = useState(0);
  type Stored = { spec: PageSpec; version: number } | null | "missing";
  // remembered per page, so switching tabs never shows the previous tab's layout
  const [st, setSt] = useState<{ slug: string; v: Stored }>({ slug, v: null });
  const stored: Stored = st.slug === slug ? st.v : null;
  const setStored = useCallback((f: Stored | ((cur: Stored) => Stored)) => setSt((prev) => {
    const cur = prev.slug === slug ? prev.v : null;
    return { slug, v: typeof f === "function" ? f(cur) : f };
  }), [slug]);

  // Don't hold the page back for the saved-layout check: show the layout from last time (or the built-in one
  // after a moment) and swap in a custom layout if one turns up.
  useEffect(() => {
    let live = true;
    const hit = cached<{ spec: unknown; version: number } | "missing">(`page:${slug}`);
    const fromCache = hit === undefined ? null : hit === "missing" ? "missing" as const : (() => { const p = parseSpec(hit.spec); return p.ok ? { spec: p.spec, version: hit.version } : "missing" as const; })();
    const early = setTimeout(() => { if (live) setStored((cur) => cur ?? fromCache ?? "missing"); }, fromCache ? 0 : 250);
    fetch(`/api/pages/${slug}`)
      .then(async (r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!live) return;
        const p = j?.spec ? parseSpec(j.spec) : null;
        remember(`page:${slug}`, p?.ok ? { spec: j.spec, version: j.version } : "missing");
        setStored(p?.ok ? { spec: p.spec, version: j.version } : "missing");
      })
      .catch(() => live && setStored((cur) => cur ?? "missing"));
    return () => { live = false; clearTimeout(early); };
  }, [slug, changes, tick, setStored]);

  const base = stored && stored !== "missing" ? stored.spec : DEFAULT_SPECS[slug];
  const spec = draft ?? base;
  const custom = !!(stored && stored !== "missing");
  const save = async () => {
    if (!draft) return;
    setSaving(true);
    const r = await fetch(`/api/pages/${slug}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ spec: draft }) }).catch(() => null);
    setSaving(false);
    if (r?.ok) { setDraft(null); setTick((t) => t + 1); }
    else alert(r?.status === 503 ? "Saving layouts needs the database, which isn't connected yet." : "Couldn't save the layout.");
  };
  return (
    <article className={s.space} data-ui="page">
      <div data-ui="page-top">
        <PageHead slug={space ?? slug} title={spec?.title ?? fallbackTitle} sub={spec?.subtitle ?? blurb}
          kicker={`${crumb ?? "Space"}${stored && stored !== "missing" ? ` · custom layout v${stored.version}` : ""}`} />
        {space && <SubNav space={space} />}
        {spec && !draft && (
          <details data-ui="page-menu">
            <summary title="Page options" aria-label="Page options">⋯</summary>
            <div>
              <button className={s.editLayout} data-ui="edit-layout" onClick={(e) => { (e.currentTarget.closest("details") as HTMLDetailsElement).open = false; setDraft(JSON.parse(JSON.stringify(spec))); }} title="Rearrange, resize, add or remove boxes">
                Edit layout
              </button>
            </div>
          </details>
        )}
      </div>
      {children}
      {draft && (
        <LayoutToolbar saving={saving} custom={custom}
          onAdd={(b: Block) => setDraft({ ...draft, blocks: [...draft.blocks, b] })}
          onSave={save} onCancel={() => setDraft(null)}
          onReset={async () => { await fetch(`/api/pages/${slug}`, { method: "DELETE" }).catch(() => null); setDraft(null); setTick((t) => t + 1); }} />
      )}
      {stored === null ? null : spec ? <div className={s.spaceBody}><SpecView spec={spec} edit={draft ? { onChange: (blocks) => setDraft({ ...draft, blocks }) } : undefined} /></div> : (
        <div className={s.spaceEmpty}><span className="label">Status</span><span>This page doesn&apos;t exist (yet). Ask Apollo to make it.</span></div>
      )}
    </article>
  );
}
