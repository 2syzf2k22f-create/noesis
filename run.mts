import { execFileSync } from "node:child_process";
import { theMusic, type Want } from "./relay/control/music.mts"; import { Hands } from "./relay/control/hands.mts";
const m = theMusic(), h = new Hands(); const t0 = Date.now(); m.warm(); await h.start(); console.log("helper up", Date.now() - t0);
const shot = (n: string) => { try { execFileSync("powershell.exe", ["-NoProfile", "-File", "shot.ps1", n]); } catch (e) { console.log("shot", (e as Error).message.slice(0, 200)); } };
const front = async () => (await h.do<{ app: string }>("front")).app;
const wins = async () => (await h.do<{ windows: { app: string; min: boolean; h: number; title: string }[] }>("tops")).windows;
const go = async (n: string, w: Want) => { const np = (await wins()).find((x) => /notepad/i.test(x.app)); if (np) await h.do("focus", { h: np.h }); const a = await front(), r = await m.play(w); console.log(`\n## ${n}: ok ${r.ok} ${r.ms}ms | ${r.what} | ${r.why ?? ""} | front ${a} -> ${await front()}`); for (const x of r.trace) console.log("   ", x); shot(n);
  // Apple's pop-up: closed with its own X, nothing accepted
  for (const x of await wins()) if (x.app === "AppleMusic") console.log("    window", x.title, x.min); execFileSync("powershell.exe", ["-NoProfile", "-File", "shut.ps1"]); };
console.log("now", JSON.stringify(await m.now().catch((e) => String(e))), JSON.stringify(await m.press("pause").catch((e) => String(e))));
const tpl = () => wins().then((w) => w.filter((x) => x.app === "AppleMusic").sort((a, b) => Number(/popup/i.test(a.title)) - Number(/popup/i.test(b.title)))[0]);
await go("artist", { q: "Katy Perry" }); await go("song", { q: "firework by katy perry" }); await go("song2", { q: "bohemian rhapsody" }); await go("album", { q: "the dark side of the moon", kind: "album" }); await go("playlist", { q: "today's hits", kind: "playlist", shuffle: true }); await go("rare song", { q: "pearl by katy perry" }); await go("nonsense", { q: "zxqv blorptang fnord" });
const am = await tpl(); if (am) { await h.do("arrange", { h: am.h, how: "min" }); await new Promise((r) => setTimeout(r, 1500)); } await go("minimised", { q: "Roar Katy Perry" }); console.log(JSON.stringify((await wins()).map((x) => [x.app, x.min])));
await go("mine", { q: "gym", kind: "playlist", mine: true });
execFileSync("powershell.exe", ["-NoProfile", "-Command", "Stop-Process -Name AppleMusic -Force"]); await new Promise((r) => setTimeout(r, 2000)); await go("closed", { q: "Shape of You" });
process.exit(0);
