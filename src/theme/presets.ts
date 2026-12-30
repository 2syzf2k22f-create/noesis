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
  "--subj-maths": "#6CC4FF",
  "--subj-fm": "#F2C94C",
  "--subj-physics": "#8B5CF6",
  "--subj-econ": "#34C27A",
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
  "--chart-1": "#6CC4FF",
  "--chart-2": "#34C27A",
  "--chart-3": "#8B5CF6",
  "--chart-4": "#F2C94C",
};

/** Apollo: the Apollo browser look. Pro's layout, true black (or soft white), one cyan-to-pink gradient, Fraunces titles. */
const apollo = {
  ...pro,
  "--display-weight": "300",
  "--display-tracking": "-0.01em",
  "--radius": "16px",
  "--radius-sm": "10px",
  "--blur": "18px",
  "--font-display": "var(--f-fraunces)",
  "--font-body": "var(--f-inter)",
  "--grad": "linear-gradient(135deg, var(--grad-a), var(--grad-b))",
  "--chart-1": "#5ce1e6",
  "--chart-2": "#ff5fa2",
  "--chart-3": "#ffc857",
  "--chart-4": "#a78bfa",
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
      "--subj-maths": "#2A8FD8",
      "--subj-fm": "#B88A00",
      "--subj-physics": "#6D28D9",
      "--subj-econ": "#13915A",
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
    id: "apollo",
    name: "Apollo",
    note: "True black, cyan to pink, serif titles",
    scheme: "dark",
    frame: "rounded",
    nav: "rail",
    skin: "pro",
    swatch: ["#000000", "#5ce1e6", "#ff5fa2"],
    css: {
      ...apollo,
      "--bg": "#000000",
      "--bg-glow": "transparent",
      "--glow-a": "#0e3b4a",
      "--glow-b": "#4a1032",
      "--surface": "#0a0b10",
      "--surface-2": "#10121a",
      "--surface-3": "#161925",
      "--border": "#1d2130",
      "--border-2": "#23283a",
      "--text": "#eef0f6",
      "--text-dim": "#8d93a6",
      "--text-faint": "#5d6377",
      "--accent": "#5ce1e6",
      "--accent-2": "#5ce1e6",
      "--grad-a": "#5ce1e6",
      "--grad-b": "#ff5fa2",
      "--on-accent": "#000000",
      "--on-grad": "#000000",
      "--good": "#4fd69c",
      "--danger": "#ff6b8a",
      "--warn": "#ffc857",
      "--glass": "rgba(7, 8, 12, 0.9)",
      "--shadow": "0 20px 60px -30px #000",
      "--shadow-pop": "0 0 0 1px #23283a, 0 20px 60px #000, 0 0 40px rgba(92, 225, 230, 0.07)",
      "--subj-maths": "#6CC4FF",
      "--subj-fm": "#F2C94C",
      "--subj-physics": "#8B5CF6",
      "--subj-econ": "#34C27A",
      "--subj-gym": "#ff6b8a",
      "--subj-read": "#5ce1e6",
      "--subj-test": "#ff5fa2",
      "--orb-idle": "#5ce1e6",
      "--orb-rim": "#050814",
    },
    orb: {
      bg: "#000000",
      bloom: 0.3,
      blending: "additive",
      shell: {
        base: "#05060a", rimA: "#5ce1e6", rimB: "#ff5fa2", iri: 0.2,
        coreAlpha: 0.02, filmMix: 1.0, fresPow: 3.0, disp: 0.03, spec: 0.3, shade: 0, scan: 0,
      },
      ribbon: { on: 0.9, a: "#5ce1e6", b: "#ff5fa2" },
      ring: { on: 0.4, a: "#5ce1e6", b: "#ff5fa2" },
      wire: { base: 0, color: "#eef0f6" },
      core: { color: "#5ce1e6", intensity: 0.03, size: 1.0 },
    },
  },
  {
    id: "apollo-light",
    name: "Apollo Light",
    note: "Soft white, teal to pink, serif titles",
    scheme: "light",
    frame: "rounded",
    nav: "rail",
    skin: "pro",
    swatch: ["#f7f8fb", "#0b8a92", "#d63d82"],
    css: {
      ...apollo,
      "--bg": "#f7f8fb",
      "--bg-glow": "transparent",
      "--glow-a": "#c9f3f5",
      "--glow-b": "#ffd6e8",
      "--surface": "#ffffff",
      "--surface-2": "#f2f3f7",
      "--surface-3": "#e9ebf1",
      "--border": "#e3e5ec",
      "--border-2": "#d8dbe4",
      "--text": "#15171e",
      "--text-dim": "#5e6474",
      "--text-faint": "#9096a6",
      "--accent": "#0b8a92",
      "--accent-2": "#0b8a92",
      "--grad-a": "#0b8a92",
      "--grad-b": "#d63d82",
      "--on-accent": "#ffffff",
      "--on-grad": "#ffffff",
      "--good": "#14955f",
      "--danger": "#c2244a",
      "--warn": "#a86b00",
      "--glass": "rgba(255, 255, 255, 0.9)",
      "--shadow": "0 1px 2px rgba(21, 23, 30, 0.04), 0 10px 30px -18px rgba(21, 23, 30, 0.18)",
      "--shadow-pop": "0 0 0 1px #e3e5ec, 0 24px 60px -20px rgba(21, 23, 30, 0.25)",
      "--subj-maths": "#2A8FD8",
      "--subj-fm": "#B88A00",
      "--subj-physics": "#6D28D9",
      "--subj-econ": "#13915A",
      "--subj-gym": "#c2244a",
      "--subj-read": "#0b8a92",
      "--subj-test": "#d63d82",
      "--orb-idle": "#0b8a92",
      "--orb-rim": "#eef2fa",
    },
    orb: {
      bg: "#f7f8fb",
      bloom: 0,
      blending: "normal",
      shell: {
        base: "#f7f8fb", rimA: "#0b8a92", rimB: "#d63d82", iri: 0.2,
        coreAlpha: 0.04, filmMix: 1.0, fresPow: 3.0, disp: 0.03, spec: 0.3, shade: 0, scan: 0,
      },
      ribbon: { on: 1, a: "#0b8a92", b: "#d63d82" },
      ring: { on: 0.6, a: "#0b8a92", b: "#d63d82" },
      wire: { base: 0, color: "#15171e" },
      core: { color: "#0b8a92", intensity: 0, size: 1.0 },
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
