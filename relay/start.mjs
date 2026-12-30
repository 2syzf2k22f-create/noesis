// `npm run relay`: runs the relay, and starts it again when it has updated itself (it leaves with code 75) or fallen over.
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const root = join(import.meta.dirname, ".."), env = join(root, ".env.relay"), box = join(import.meta.dirname, ".sandbox"), seen = join(box, "packages.txt");
const tsx = createRequire(import.meta.url).resolve("tsx/cli");
const RESTART = 75;
let child = null, leaving = false, falls = [];

/** New packages came with an update: fetched here, while the relay isn't using the old ones. */
function packages() {
  try {
    mkdirSync(box, { recursive: true });
    const now = createHash("sha1").update(readFileSync(join(root, "package-lock.json"))).digest("hex"), was = existsSync(seen) ? readFileSync(seen, "utf8") : null;
    if (was === now) return;
    if (was) { console.log("Fetching new packages…"); const r = spawnSync("npm install --no-audit --no-fund", { cwd: root, shell: true, windowsHide: true, stdio: "ignore", timeout: 10 * 60_000 }); if (r.status !== 0) return console.log("That didn't finish. If something's missing, run: npm install"); }
    writeFileSync(seen, now);
  } catch (e) { console.log("Couldn't check the packages:", e.message); }
}
function run() {
  packages();
  const began = Date.now();
  child = spawn(process.execPath, [tsx, ...(existsSync(env) ? [`--env-file=${env}`] : []), join(import.meta.dirname, "index.mts"), ...process.argv.slice(2)], { cwd: root, stdio: "inherit", windowsHide: true, env: { ...process.env, NOESIS_RESTARTS: "1" } });
  child.on("exit", (code) => {
    child = null;
    if (leaving) process.exit(code ?? 0);
    if (code === RESTART) return void setTimeout(run, 400);
    falls = [...falls.filter((t) => Date.now() - t < 10 * 60_000), Date.now()];
    // stopped on purpose, couldn't start at all, or keeps falling over: leave it
    if (code === 0 || code === null || Date.now() - began < 20_000 || falls.length > 4) process.exit(code ?? 0);
    console.log(`The relay stopped by itself (code ${code}). Starting it again in 3 seconds.`);
    setTimeout(run, 3000);
  });
}
for (const s of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(s, () => { leaving = true; if (child) child.kill(s); else process.exit(0); });
setTimeout(run, Number(process.env.NOESIS_WAIT) || 0); // (after an update: once the old one has gone)
delete process.env.NOESIS_WAIT;
