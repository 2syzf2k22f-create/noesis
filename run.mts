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
await go("playlist", { q: "today's hits", kind: "playlist", shuffle: true }); await go("mine", { q: "gym", kind: "playlist", mine: true }); await go("after", { q: "Roar" });
const kill = async () => { execFileSync("powershell.exe", ["-NoProfile", "-Command", "Stop-Process -Name AppleMusic -Force"]); await new Promise((r) => setTimeout(r, 2000)); };
await kill(); await go("closed", { q: "Shape of You" });
await kill(); execFileSync("powershell.exe", ["-NoProfile", "-Command", "Set-DisplayResolution -Width 1920 -Height 1080 -Force"]); await new Promise((r) => setTimeout(r, 3000));
await go("wide closed", { q: "Katy Perry" }); await go("wide song", { q: "mr brightside" }); await go("wide playlist", { q: "gym", kind: "playlist" }); await go("wide by", { q: "something by arctic monkeys" }); await go("wide album", { q: "AM by arctic monkeys", kind: "album" }); await go("wide mishear", { q: "sweet caroline neil diamond" });
process.exit(0);
