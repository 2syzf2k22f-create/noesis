import "katex/dist/katex.min.css";
import { VersionBadge } from "@/shell/VersionBadge";
import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Inter, JetBrains_Mono, Space_Grotesk, Syne, VT323 } from "next/font/google";
import { ThemeProvider } from "@/theme/ThemeProvider";
import { DEFAULT_THEME, PRESETS, presetsToCss, THEME_KEY } from "@/theme/presets";
import { CUSTOM_CSS_KEY } from "@/theme/ThemeProvider";
import { SwRegister } from "@/components/SwRegister";
import { AppShell } from "@/shell/AppShell";
import "./globals.css";
import "../theme/skins.css";
import "../theme/pro.css";

const inter = Inter({ subsets: ["latin"], variable: "--f-inter", display: "swap" });
const grotesk = Space_Grotesk({ subsets: ["latin"], variable: "--f-grotesk", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--f-mono", display: "swap" });
const wide = Syne({ subsets: ["latin"], variable: "--f-wide", display: "swap" });
const geist = Geist({ subsets: ["latin"], variable: "--f-geist", display: "swap" });
const geistMono = Geist_Mono({ subsets: ["latin"], variable: "--f-geist-mono", display: "swap" });
const pixel = VT323({ subsets: ["latin"], weight: "400", variable: "--f-pixel", display: "swap" });

export const metadata: Metadata = {
  title: "NOESIS",
  description: "Personal site, run by Apollo.",
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: "NOESIS", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0d0d0f" },
    { media: "(prefers-color-scheme: light)", color: "#f7f7f5" },
  ],
};

// Applies the saved preset before first paint so there is no flash.
const meta = Object.fromEntries(PRESETS.map((p) => [p.id, [p.frame, p.nav, p.skin ?? p.id]]));
const themeBoot = `(function(){try{var m=${JSON.stringify(meta)};var t=localStorage.getItem(${JSON.stringify(
  THEME_KEY,
)});if(!localStorage.getItem("noesis.pro-v1")){t=matchMedia("(prefers-color-scheme: light)").matches?"pro-light":"pro";localStorage.setItem(${JSON.stringify(THEME_KEY)},t);localStorage.setItem("noesis.pro-v1","1");}var c=JSON.parse(localStorage.getItem(${JSON.stringify(CUSTOM_CSS_KEY)})||"null");if(c){var s=document.createElement("style");s.id="noesis-custom";s.textContent=c.css;document.head.appendChild(s);c.ids.forEach(function(x){m[x[0]]=[x[1],x[2],x[3]||x[0]]})}if(!m[t])t=${JSON.stringify(DEFAULT_THEME)};var d=document.documentElement;d.dataset.theme=t;d.dataset.frame=m[t][0];d.dataset.nav=m[t][1];d.dataset.skin=m[t][2];}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const def = PRESETS.find((p) => p.id === DEFAULT_THEME)!;
  return (
    <html
      lang="en"
      data-theme={def.id}
      data-frame={def.frame}
      data-nav={def.nav}
      data-skin={def.skin ?? def.id}
      suppressHydrationWarning
      className={`${inter.variable} ${grotesk.variable} ${mono.variable} ${wide.variable} ${pixel.variable} ${geist.variable} ${geistMono.variable}`}
    >
      <head>
        <style id="noesis-presets" dangerouslySetInnerHTML={{ __html: presetsToCss() }} />
        <script dangerouslySetInnerHTML={{ __html: themeBoot }} />
      </head>
      <body>
        <ThemeProvider>
          <AppShell>{children}</AppShell>
        </ThemeProvider>
        <SwRegister />
        <VersionBadge />
      </body>
    </html>
  );
}
