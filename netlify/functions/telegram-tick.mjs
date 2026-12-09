// Every minute: ask the app to send any timetable-change reminders that are now due (see src/core/telegram.ts).
export default async () => {
  const base = process.env.URL;
  if (!base || !process.env.CRON_SECRET) return new Response("URL or CRON_SECRET missing", { status: 500 });
  const r = await fetch(`${base}/api/cron/telegram`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } });
  return new Response(await r.text(), { status: r.status });
};
export const config = { schedule: "* * * * *" };
