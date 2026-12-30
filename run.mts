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
const { writeFileSync } = await import("node:fs"); const wav = Buffer.alloc(44 + 8000 * 60); wav.write("RIFF", 0); wav.writeUInt32LE(36 + 480000, 4); wav.write("WAVEfmt ", 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(8000, 28); wav.writeUInt16LE(1, 32); wav.writeUInt16LE(8, 34); wav.write("data", 36); wav.writeUInt32LE(480000, 40); for (let k = 44; k < wav.length; k++) wav[k] = 128 + Math.round(90 * Math.sin(k / 4)); writeFileSync("out/a.wav", wav);
writeFileSync("out/a.html", `<title>t</title><audio id=a src=a.wav autoplay loop></audio><script>let n=0;const T=["Firework","Roar"];const s=()=>{navigator.mediaSession.metadata=new MediaMetadata({title:T[n%2],artist:"Katy Perry",album:"x"})};s();a.onplay=s;navigator.mediaSession.setActionHandler("nexttrack",()=>{n++;s()});navigator.mediaSession.setActionHandler("previoustrack",()=>{n--;s()});navigator.mediaSession.setActionHandler("play",()=>a.play());navigator.mediaSession.setActionHandler("pause",()=>a.pause())</script>`);
execFileSync("powershell.exe", ["-NoProfile", "-Command", "Start-Process chrome '--no-first-run --user-data-dir=C:\\cprof --autoplay-policy=no-user-gesture-required file:///" + process.cwd().replace(/\\/g, "/") + "/out/a.html'"]); await new Promise((r) => setTimeout(r, 9000));
const P = async (n: string) => { const a = Date.now(); console.log("PLAYER", n, JSON.stringify(await m.now().catch((e) => String(e))), Date.now() - a, "ms"); };
await P("start"); for (const how of ["pause", "resume", "next", "previous"] as const) { const a = Date.now(); console.log(how, JSON.stringify(await m.press(how).catch((e) => String(e))), Date.now() - a, "ms"); await new Promise((r) => setTimeout(r, 900)); await P(how); }
shot("player"); execFileSync("powershell.exe", ["-NoProfile", "-Command", "Stop-Process -Name chrome -Force"]);
await go("roar", { q: "Roar" });
console.log("QUEUE", JSON.stringify(await m.queue("Firework by Katy Perry", "next")));
const kill = async () => { execFileSync("powershell.exe", ["-NoProfile", "-Command", "Stop-Process -Name AppleMusic -Force"]); await new Promise((r) => setTimeout(r, 2000)); };
await kill(); await go("closed", { q: "Shape of You" });
await kill(); execFileSync("powershell.exe", ["-NoProfile", "-Command", "Set-DisplayResolution -Width 1920 -Height 1080 -Force"]); await new Promise((r) => setTimeout(r, 3000));
await go("wide closed", { q: "Katy Perry" }); await go("wide song", { q: "mr brightside" }); await go("wide mood", { q: "chill music", kind: "playlist", loose: true }); await go("wide by", { q: "arctic monkeys", kind: "artist" }); await go("wide album", { q: "AM by arctic monkeys", kind: "album" }); await go("wide apostrophe", { q: "Don't Stop Me Now" }); await go("wide case", { q: "katy perry now" });
process.exit(0);
