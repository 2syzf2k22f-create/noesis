// Design tokens. One preset = CSS variables (UI) + an orb theme object (three.js).
// Apollo creates/edits presets by editing these tokens — nothing else is hard-coded.

export type RGB = string; // hex

export type OrbTheme = {
  bg: RGB; // must equal css --bg so the canvas blends into the page
  bloom: number; // 0 disables the bloom pass
  blending: "additive" | "normal";
  shell: {
    base: RGB;
    rimA: RGB;
    rimB: RGB;
    iri: number; // 0..1 how much thin-film rainbow replaces the rim colours
    coreAlpha: number; // opacity at the centre of the sphere (glass = low)
    filmMix: number;
    fresPow: number;
    disp: number; // idle surface displacement
    spec: number;
    shade: number;
    scan: number; // 0..1 scanline cut-out (Signal)
  };
  ribbon: { on: number; a: RGB; b: RGB };
  ring: { on: number; a: RGB; b: RGB };
  wire: { base: number; color: RGB };
  core: { color: RGB; intensity: number; size: number };
};

export type ThemePreset = {
  id: string;
  name: string;
  note: string;
  scheme: "dark" | "light";
  frame: "rounded" | "chamfer" | "square";
  nav: "rail" | "top";
  /** UI skin: layout of nav, menus, page headers, panels and icons. Custom themes use their base's. */
  skin?: string;
  swatch: [RGB, RGB, RGB];
  css: Record<string, string>;
  orb: OrbTheme;
};

const base = {
  "--good": "#4ade80",
  "--danger": "#f87171",
  "--display-transform": "none",
  "--display-tracking": "-0.03em",
  "--display-weight": "500",
  "--label-transform": "uppercase",
  "--label-tracking": "0.14em",
  "--border-w": "1px",
  "--subj-maths": "#4B8FE8",
  "--subj-fm": "#8E7CF0",
  "--subj-physics": "#E5A03B",
  "--subj-econ": "#3DB07D",
  "--subj-gym": "#E46A6C",
  "--subj-read": "#2DADA8",
  "--subj-test": "#E5484D",
};

/** Pro: flat neutral surfaces, colour reserved for meaning (subjects, status). */
const pro = {
  ...base,
  "--display-transform": "none",
  "--display-tracking": "-0.03em",
  "--display-weight": "600",
  "--label-transform": "none",
  "--label-tracking": "0",
  "--radius": "12px",
  "--radius-sm": "8px",
  "--blur": "0px",
  "--glow": "none",
  "--font-display": "var(--f-geist)",
  "--font-body": "var(--f-geist)",
  "--font-mono": "var(--f-geist-mono)",
  "--chart-1": "#4B8FE8",
  "--chart-2": "#3DB07D",
  "--chart-3": "#E5A03B",
  "--chart-4": "#8E7CF0",
};

export const PRESETS: ThemePreset[] = [
  {
    id: "pro",
    name: "Pro",
    note: "Graphite, flat, colour means subject",
    scheme: "dark",
    frame: "rounded",
    nav: "rail",
    skin: "pro",
    swatch: ["#0d0d0f", "#ededef", "#3db07d"],
    css: {
      ...pro,
      "--bg": "#0d0d0f",
      "--bg-glow": "transparent",
      "--surface": "#141417",
      "--surface-2": "#1c1c20",
      "--surface-3": "#25252a",
      "--border": "#26262b",
      "--border-2": "#323238",
      "--text": "#ededef",
      "--text-dim": "#8e8e97",
      "--text-faint": "#64646c",
      "--accent": "#ededef",
      "--accent-2": "#4b8fe8",
      "--on-accent": "#0d0d0f",
      "--good": "#3dd68c",
      "--danger": "#f2555a",
      "--warn": "#e5a03b",
      "--shadow": "inset 0 1px 0 rgba(255, 255, 255, 0.03), 0 10px 30px -18px rgba(0, 0, 0, 0.9)",
      "--shadow-pop": "0 0 0 1px #2c2c32, 0 24px 60px -20px rgba(0, 0, 0, 0.85)",
      "--orb-idle": "#4b8fe8",
      "--orb-rim": "#050814",
    },
    orb: {
      bg: "#0d0d0f",
      bloom: 0.22,
      blending: "additive",
      shell: {
        base: "#101014", rimA: "#4b8fe8", rimB: "#3db07d", iri: 0.25,
        coreAlpha: 0.02, filmMix: 1.0, fresPow: 3.0, disp: 0.03, spec: 0.3, shade: 0, scan: 0,
      },
      ribbon: { on: 0.85, a: "#4b8fe8", b: "#e5a03b" },
      ring: { on: 0.35, a: "#3db07d", b: "#8e7cf0" },
      wire: { base: 0, color: "#ededef" },
      core: { color: "#4b8fe8", intensity: 0.03, size: 1.0 },
    },
  },
  {
    id: "pro-light",
    name: "Pro Light",
    note: "Paper, flat, colour means subject",
    scheme: "light",
    frame: "rounded",
    nav: "rail",
    skin: "pro",
    swatch: ["#f7f7f5", "#18181b", "#3db07d"],
    css: {
      ...pro,
      "--bg": "#f7f7f5",
      "--bg-glow": "transparent",
      "--surface": "#ffffff",
      "--surface-2": "#f2f2ef",
      "--surface-3": "#e9e9e5",
      "--border": "#e4e4e0",
      "--border-2": "#d6d6d1",
      "--text": "#18181b",
      "--text-dim": "#66666e",
      "--text-faint": "#9a9aa1",
      "--accent": "#18181b",
      "--accent-2": "#2f6fd6",
      "--on-accent": "#ffffff",
      "--good": "#1e9e61",
      "--danger": "#d9363e",
      "--warn": "#c7861f",
      "--shadow": "0 1px 2px rgba(16, 16, 20, 0.04), 0 6px 20px -12px rgba(16, 16, 20, 0.12)",
      "--shadow-pop": "0 0 0 1px #e1e1dc, 0 24px 60px -20px rgba(16, 16, 20, 0.25)",
      "--orb-idle": "#4b8fe8",
      "--orb-rim": "#eef2fa",
    },
    orb: {
      bg: "#f7f7f5",
      bloom: 0,
      blending: "normal",
      // Pro's glass orb (clear body, thin rim, ribbons inside) in Pro Light's inks: deeper subject tones so they read on paper.
      shell: {
        base: "#f7f7f5", rimA: "#2f6fd6", rimB: "#1e9e61", iri: 0.25,
        coreAlpha: 0.04, filmMix: 1.0, fresPow: 3.0, disp: 0.03, spec: 0.3, shade: 0, scan: 0,
      },
      ribbon: { on: 1, a: "#2f6fd6", b: "#d9822b" },
      ring: { on: 0.65, a: "#1e9e61", b: "#7a68e0" },
      wire: { base: 0, color: "#18181b" },
      core: { color: "#2f6fd6", intensity: 0, size: 1.0 },
    },
  },
  {
    id: "midnight",
    name: "Midnight Glass",
    note: "Navy glass, cyan to violet",
    scheme: "dark",
    frame: "rounded",
    nav: "rail",
    swatch: ["#070a1c", "#3fe0ff", "#8b5cff"],
    css: {
      ...base,
      "--bg": "#070a1c",
      "--bg-glow": "rgba(88, 101, 255, 0.10)",
      "--surface": "rgba(120, 140, 255, 0.06)",
      "--surface-2": "rgba(120, 140, 255, 0.11)",
      "--border": "rgba(150, 170, 255, 0.16)",
      "--text": "#eef1ff",
      "--text-dim": "#8d95bd",
      "--accent": "#3fe0ff",
      "--accent-2": "#8b5cff",
      "--on-accent": "#04061a",
      "--radius": "18px",
      "--radius-sm": "10px",
      "--blur": "18px",
      "--shadow": "0 20px 60px rgba(0, 0, 0, 0.45)",
      "--glow": "0 0 24px rgba(63, 224, 255, 0.35)",
      "--font-display": "var(--f-grotesk)",
      "--font-body": "var(--f-inter)",
      "--font-mono": "var(--f-mono)",
      "--chart-1": "#3fe0ff",
      "--chart-2": "#8b5cff",
      "--chart-3": "#ff5fd2",
      "--chart-4": "#5b8cff",
    },
    orb: {
      bg: "#070a1c",
      bloom: 0.38,
      blending: "additive",
      shell: {
        base: "#0b1030", rimA: "#7fd8ff", rimB: "#a070ff", iri: 0.15,
        coreAlpha: 0.02, filmMix: 1.0, fresPow: 3.2, disp: 0.03, spec: 0.35, shade: 0, scan: 0,
      },
      ribbon: { on: 1, a: "#35e6ff", b: "#8a4dff" },
      ring: { on: 0.45, a: "#2fd6d6", b: "#7a55ff" },
      wire: { base: 0, color: "#7fd8ff" },
      core: { color: "#5b6cff", intensity: 0.03, size: 1.0 },
    },
  },
  {
    id: "iridescent",
    name: "Iridescent",
    note: "Light editorial, pearl orb",
    scheme: "light",
    frame: "rounded",
    nav: "top",
    swatch: ["#f1efea", "#111111", "#c58bff"],
    css: {
      ...base,
      "--bg": "#f1efea",
      "--bg-glow": "rgba(197, 139, 255, 0.10)",
      "--surface": "rgba(255, 255, 255, 0.62)",
      "--surface-2": "rgba(255, 255, 255, 0.9)",
      "--border": "rgba(17, 17, 17, 0.10)",
      "--text": "#111111",
      "--text-dim": "#6d6a64",
      "--accent": "#111111",
      "--accent-2": "#9b6bff",
      "--on-accent": "#f1efea",
      "--good": "#15803d",
      "--danger": "#c2410c",
      "--radius": "22px",
      "--radius-sm": "12px",
      "--blur": "14px",
      "--shadow": "0 18px 50px rgba(40, 30, 60, 0.10)",
      "--glow": "none",
      "--font-display": "var(--f-wide)",
      "--font-body": "var(--f-inter)",
      "--font-mono": "var(--f-mono)",
      "--display-weight": "700",
      "--display-tracking": "-0.05em",
      "--chart-1": "#111111",
      "--chart-2": "#9b6bff",
      "--chart-3": "#ff6fb5",
      "--chart-4": "#28b8c8",
    },
    orb: {
      bg: "#f1efea",
      bloom: 0,
      blending: "normal",
      shell: {
        base: "#f4f2fa", rimA: "#39d5f0", rimB: "#ff4fc8", iri: 0.8,
        coreAlpha: 1, filmMix: 1.0, fresPow: 2.1, disp: 0.085, spec: 0.22, shade: 0.14, scan: 0,
      },
      ribbon: { on: 0, a: "#39d5f0", b: "#ff4fc8" },
      ring: { on: 0.5, a: "#32bcd6", b: "#b46bff" },
      wire: { base: 0, color: "#111111" },
      core: { color: "#ffffff", intensity: 0, size: 1.0 },
    },
  },
  {
    id: "ember",
    name: "Ember HUD",
    note: "Technical HUD, ember orange",
    scheme: "dark",
    frame: "chamfer",
    nav: "rail",
    swatch: ["#0d0504", "#ff5a2a", "#ffb37a"],
    css: {
      ...base,
      "--bg": "#0d0504",
      "--bg-glow": "rgba(255, 90, 42, 0.10)",
      "--surface": "rgba(255, 110, 60, 0.05)",
      "--surface-2": "rgba(255, 110, 60, 0.10)",
      "--border": "rgba(255, 120, 70, 0.28)",
      "--text": "#ffe9df",
      "--text-dim": "#b07a66",
      "--accent": "#ff5a2a",
      "--accent-2": "#ffb37a",
      "--on-accent": "#140503",
      "--radius": "2px",
      "--radius-sm": "2px",
      "--blur": "6px",
      "--shadow": "none",
      "--glow": "0 0 18px rgba(255, 90, 42, 0.45)",
      "--font-display": "var(--f-mono)",
      "--font-body": "var(--f-mono)",
      "--font-mono": "var(--f-mono)",
      "--display-weight": "300",
      "--display-tracking": "-0.04em",
      "--chart-1": "#ff5a2a",
      "--chart-2": "#ffb37a",
      "--chart-3": "#ff2e4d",
      "--chart-4": "#ffd9a0",
    },
    orb: {
      bg: "#0d0504",
      bloom: 0.4,
      blending: "additive",
      shell: {
        base: "#3a0d04", rimA: "#ffb98a", rimB: "#ff5a2a", iri: 0,
        coreAlpha: 0.1, filmMix: 1.0, fresPow: 2.2, disp: 0.02, spec: 0.2, shade: 0, scan: 0,
      },
      ribbon: { on: 0.35, a: "#ff8a4a", b: "#ff3b1f" },
      ring: { on: 0.2, a: "#ff7a3a", b: "#ffb37a" },
      wire: { base: 0.8, color: "#ffc9a8" },
      core: { color: "#ff4416", intensity: 0.55, size: 1.0 },
    },
  },
  {
    id: "mono",
    name: "Mono",
    note: "Black and white line art",
    scheme: "dark",
    frame: "rounded",
    nav: "top",
    swatch: ["#000000", "#ffffff", "#7a7a7a"],
    css: {
      ...base,
      "--bg": "#000000",
      "--bg-glow": "rgba(255, 255, 255, 0.05)",
      "--surface": "rgba(255, 255, 255, 0.04)",
      "--surface-2": "rgba(255, 255, 255, 0.09)",
      "--border": "rgba(255, 255, 255, 0.14)",
      "--text": "#ffffff",
      "--text-dim": "#8a8a8a",
      "--accent": "#ffffff",
      "--accent-2": "#bdbdbd",
      "--on-accent": "#000000",
      "--radius": "999px",
      "--radius-sm": "14px",
      "--blur": "10px",
      "--shadow": "none",
      "--glow": "0 0 22px rgba(255, 255, 255, 0.28)",
      "--font-display": "var(--f-inter)",
      "--font-body": "var(--f-inter)",
      "--font-mono": "var(--f-mono)",
      "--display-weight": "600",
      "--display-tracking": "-0.045em",
      "--chart-1": "#ffffff",
      "--chart-2": "#b0b0b0",
      "--chart-3": "#787878",
      "--chart-4": "#4a4a4a",
    },
    orb: {
      bg: "#000000",
      bloom: 0.7,
      blending: "additive",
      shell: {
        base: "#000000", rimA: "#ffffff", rimB: "#cfcfcf", iri: 0,
        coreAlpha: 0.0, filmMix: 0.8, fresPow: 3.4, disp: 0.03, spec: 0.25, shade: 0, scan: 0,
      },
      ribbon: { on: 0.8, a: "#ffffff", b: "#9a9a9a" },
      ring: { on: 0.7, a: "#ffffff", b: "#8c8c8c" },
      wire: { base: 0, color: "#ffffff" },
      core: { color: "#ffffff", intensity: 0.05, size: 1.0 },
    },
  },
];

export const DEFAULT_THEME = "pro";
export const THEME_KEY = "noesis.theme";

export function getPreset(id: string | null | undefined): ThemePreset {
  return PRESETS.find((p) => p.id === id) ?? PRESETS[0];
}

/** All presets as CSS, keyed by html[data-theme]. Rendered once in the layout. */
export function presetsToCss(presets: ThemePreset[] = PRESETS): string {
  return presets
    .map((p) => {
      const vars = Object.entries(p.css)
        .map(([k, v]) => `${k}:${v};`)
        .join("");
      const sel =
        p.id === DEFAULT_THEME
          ? `:root,html[data-theme="${p.id}"]`
          : `html[data-theme="${p.id}"]`;
      return `${sel}{color-scheme:${p.scheme};${vars}}`;
    })
    .join("\n");
}
