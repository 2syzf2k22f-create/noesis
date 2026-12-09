import type { NextConfig } from "next";

import { execSync } from "node:child_process";
// the build's git commit, shown in the corner of the app (Netlify sets COMMIT_REF; locally we ask git)
const commit = (process.env.COMMIT_REF ?? (() => { try { return execSync("git rev-parse HEAD").toString().trim(); } catch { return ""; } })()).slice(0, 7);

const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_COMMIT: commit, NEXT_PUBLIC_BUILT_AT: new Date().toISOString() },
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // the revision timetable and the lesson timetable were merged into one page
  async redirects() { return [{ source: "/s/school/planner", destination: "/s/school/timetable", permanent: true }]; },
};

export default nextConfig;
