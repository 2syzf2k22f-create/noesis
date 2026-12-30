// One-time sign-in for the hidden school browser: opens a normal window with Teams and Arbor. Sign in to both
// (tick "stay signed in" if offered), then close the window. Apollo then reads them in the background.
//   npm run school:login
import { ARBOR_URL, openProfile, PROFILE_DIR, TEAMS_URL } from "./web.mts";

const ctx = await openProfile(false);
const first = ctx.pages()[0] ?? (await ctx.newPage());
await first.goto(TEAMS_URL).catch(() => null);
if (ARBOR_URL()) await (await ctx.newPage()).goto(ARBOR_URL()).catch(() => null);
else console.log("No ARBOR_URL in .env.relay: add your school's Arbor address (e.g. https://yourschool.uk.arbor.sc) and run this again to sign in to Arbor too.");
console.log(`Sign in to Teams${ARBOR_URL() ? " and Arbor" : ""} in the window that opened, then close it. The sign-in is kept in ${PROFILE_DIR} on this machine only.`);
await new Promise<void>((r) => ctx.on("close", () => r()));
console.log("Saved. Apollo can now check Teams and Arbor in the background.");
