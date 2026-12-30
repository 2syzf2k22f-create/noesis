# NOESIS relay (home PC)

The relay is how Apollo answers on your Claude Pro plan instead of a paid API key. It runs on your PC, picks up messages from the database, runs them through Claude Code, and writes the reply back. The website shows it as online or offline.

**What Apollo can do through it:** only the site tools in `src/core/tools.ts` (records, themes, navigation, panels, inbox, memory, undo). Claude Code is started with `--tools ""` (no Bash, no file access, no web) and `--strict-mcp-config` with only the `noesis` tool server. Apollo cannot touch the rest of your PC.

## Raspberry Pi (recommended: the PC can be off)

The Pi runs as the **main** relay: chats, reports, voice notes, scheduled tasks, Microsoft sync, reminders, Telegram. The PC relay, when it's on, switches itself to **PC helper** (PC actions, screen watches, builds) and stops keeping the PC awake. If the Pi goes quiet for a minute, the PC takes everything back over by itself. When Apollo on the Pi needs the PC (open Teams, read a file on it) and the PC is off, it tells you instead.

Needs 64-bit Raspberry Pi OS (Lite is fine), a Pi 4 or 5 (4 GB+ is comfortable), and a network connection.

```
sudo apt-get update && sudo apt-get install -y git
git clone https://github.com/2syzf2k22f-create/noesis ~/noesis
cd ~/noesis && bash relay/pi/setup.sh
```

The script installs Node 22 and Claude Code, runs the relay as its own `noesis` user from `/opt/noesis`, asks you to log Claude Code in once (open the link on your phone), asks for the Supabase secret key on the Pi itself (never paste it into a chat), and installs a service that starts on boot, restarts on crash and pulls new code from GitHub every 10 minutes.

Useful: `journalctl -u noesis-relay -f` (live log), `sudo systemctl restart noesis-relay`.

## One-time setup (Windows)

1. **Install Node.js 22 or newer** from https://nodejs.org (LTS).
2. **Install Claude Code and log in with your Pro account:**
   ```
   npm install -g @anthropic-ai/claude-code
   claude
   ```
   Log in when prompted, then type `/exit`. Don't set `ANTHROPIC_API_KEY`: if it's set, Claude Code bills the API instead of your plan.
3. **Get the code onto the PC:**
   ```
   git clone <your repo URL> C:\noesis
   cd C:\noesis
   npm install
   ```
4. **Create `C:\noesis\.env.relay`** with these two lines:
   ```
   SUPABASE_URL=https://cmczzrrahwnxogueayrd.supabase.co
   SUPABASE_SECRET_KEY=<secret key from Supabase → Project Settings → API Keys>
   ```
   This file is ignored by git. Never paste the secret key into the website or a chat.
5. **Test it:** `npx tsx --env-file=.env.relay relay/index.mts`. You should see `NOESIS relay 0.4.0 · supabase store · claude-code`, and the site's Apollo panel should say "online". Press Ctrl+C to stop.

## Run it at startup, without signing in

1. Open **Task Scheduler**, then choose **Create Task** (not "Basic Task").
2. **General tab:**
   - Name it `NOESIS relay`.
   - Tick **Run whether user is logged on or not**. For PC control choose **Run only when user is logged on** instead, with a trigger **At log on**: Windows gives a signed-out task no screen.
   - Tick **Run with highest privileges** (optional).
3. **Triggers tab:** add a trigger **At startup** with **Delay task for: 1 minute**, which gives the network time to come up.
4. **Actions tab:** add an action.
   - Program: `C:\Program Files\nodejs\npm.cmd`
   - Arguments: `run relay`
   - Start in: `C:\noesis`
5. **Settings tab:**
   - Untick **Stop the task if it runs longer than**.
   - Tick **If the task fails, restart every 1 minute**.
6. Save it. Windows asks for your password, so the task can run while you're signed out.

**Check that Claude Code's login works from the task.** Claude Code stores its login in your user profile. Because the task runs as your account, it normally finds it. To confirm:
- Reboot.
- Don't sign in.
- From your phone, send Apollo a message.
- If the Apollo panel says online but replies fail with an authentication error, sign in once, run `claude` in a terminal, and log in again. Then retry.

## Keep the PC available

- **Never sleep or hibernate:**
  - Settings → System → Power: set **Sleep** to **Never** for "plugged in".
  - In an admin terminal: `powercfg /hibernate off`
- **Screen off is fine.**
- **Windows Update restarts:**
  - Settings → Windows Update → Advanced options: set your **active hours** to the times you use the site.
  - Windows can still restart for updates outside active hours. The startup task brings the relay back afterwards.
- **BitLocker:** if BitLocker asks for a PIN at boot, the PC can't start unattended after a restart (power cut or update). Either be there to type the PIN, or switch to TPM-only unlock. That's a security trade-off, so decide for yourself.

## How it behaves

- **Heartbeat:** every 15 s. The site treats the relay as offline after 45 s without one.
- **While offline:** messages wait in the queue and are answered when the relay comes back.
- **Usage limit hit:** the job is parked until your limit resets, and the site shows "back at HH:MM".
- **Model choice:**
  - **Auto** starts on Haiku and escalates to Sonnet using cheap rules.
  - Haiku can also reply `ESCALATE`, which reruns the request on Sonnet.
- **Pro plan usage:** the site's Apollo panel shows the real 5-hour and weekly usage percentages, which Claude Code reports after each job.

## Scheduled jobs

The relay checks its schedule every 10 minutes (local time):
- **Weekly report:** every Monday from 07:00, for the week before. Scores come from code; Sonnet writes only the commentary. The report is saved to the Library and sent to the Inbox.
- **Opportunities:** every Sunday from 18:00, a web search for competitions, summer schools and similar. This is the only job allowed to use Claude Code's WebSearch and WebFetch; it still has no shell or file access. Results include source links, and deadlines appear only when the source page states one.

To turn either off, ask Apollo to set `settings.data.auto_report` or `settings.data.auto_opportunities` to false. You can also run them by hand: Stats → "Write report", or ask Apollo.

## Switching to the API later

`relay/backend.mts` defines a `Backend` interface. An API backend that implements `run()` can replace `claudeCode()` in `relay/index.mts` without changing anything else.

## Apollo Browser

Two separate connections:

- **Browser to Apollo:** `BROWSER_TOKEN` (24+ random characters) in the site's environment variables, and the same value in the browser under Settings > Apollo > Noesis. It opens only `/api/apollo/browser` (ask, read that answer, approve a proposed change). In these jobs Apollo can look things up and propose changes; it has no PC, file or internet tools, and page text is cleared from the job once it's answered.
- **Apollo to browser:** `browser_*` tools run on the PC (through the PC helper when Apollo is on the Pi) and talk to the browser on 127.0.0.1, using the port and token it writes to `~/.apollo-browser/control.json`. After Apollo reads a page this way, PC control and data changes are locked until Reg's next message.

## Apollo in control of the PC (`relay/control/`)

"Go on the Krillion site and do today's daily dive", out loud or typed, in Noesis or in the browser. Apollo works the site or app itself until it's done.

**How it goes**
1. `src/core/control.ts` recognises it at once, with no Claude (`pcIntent`). One-step things ("open Discord", "scroll down", "snap that left") are simply done. Anything it isn't sure of goes to Apollo as usual, who can start a session with the `control_pc` tool.
2. Wherever Apollo lives (the Pi), `remote.mts` gets Reg's yes, wakes the PC if it's asleep, and tells it to start. It passes on what he says while it works, and tells him how it went, out loud or in the chat he asked from.
3. On the PC, `session.mts` runs the loop: Claude (Haiku, no tools, kept open in `agent.mts`) reads the screen as short text and writes command lines (`words.mts`), and each line runs the moment it's finished. Names in quotes are waited for, so an answer can be written before its box appears. If it gets stuck it hands over to Sonnet once.
4. Afterwards it keeps a short note on how the site works (settings row `control`), so the next time is quicker. See them, and forget them, in Noesis › Settings.

**Where it works**
- *Apollo Browser* (`web.mts`): in a tab of its own with its own pointer, through the browser's `/v1/drive/*` doors. Reg can carry on in his other tabs.
- *Windows apps* (`hands.mts`, `hands.ps1`): through Windows' accessibility tools, with the real mouse borrowed only where an app offers nothing better. `overlay.ps1` draws the glow, the label with Stop, and the pointer. A job that names an installed app goes straight to it, and the browser is only opened if it's needed.

**What it can't do by itself.** One yes starts a session: just this once, or always (Noesis › Settings, "Apollo using your PC"). A session only ever starts from Reg's own words or click; if Apollo has just been reading an email, a file or a web page, he's asked even with "always" on. During it, these stop and wait for another yes, judged by code from the real button (`guard.mts`, and `drive-guard.js` in the browser), never by Claude: paying, sending or posting, deleting, installing or downloading, signing in or out, agreeing to terms, running commands, and putting something private (read on a page like his email, or in one of his apps) onto another site. Out loud, the risky ones need the word "allow". Passwords, card boxes, password managers, private tabs and Windows Security are never touched at all. Writing that was already in a document or a long text box is never typed over: Apollo has to add to it, start a new one, or select it on purpose.

**Stopping it:** "Apollo, stop" (heard by the word spotter itself, so it doesn't wait for the end of the sentence), Esc, the Stop button on the PC or in Noesis, using the page it's on, or moving the mouse while it's in a Windows app.

**The direct line** (`line.mts`): the PC calls the Pi on port 4519 of the home network, encrypted with a key both make from the database key they already have. Without it everything goes through the database, about a second slower to start. When it connects, the PC says what's installed and its network address, which is how the Pi can wake it (Wake-on-LAN must be on in the PC's BIOS and network card; a cable is far more reliable than wifi).

**If something's off:** the PC tries each part once after starting and puts the timings in `relay_status.info.control`. The relay must run signed in to Windows: a task set to "run whether user is logged on or not" has no screen to work on (`session` 0 there). Noesis › Settings says what's wrong in words.

**Updates:** `npm run relay` uses `relay/start.mjs`, which starts the relay again after an update or a crash. The PC checks for new code every 10 minutes and shows an Update button in Noesis › Settings; it only updates by itself if Reg ticks that there.

## Local development without a database

```
npm run build && NOESIS_DEV_STORE=.dev/db.json npx next start
NOESIS_DEV_STORE=.dev/db.json npx tsx relay/index.mts
```

## Build mode (Apollo changing the site's code)

Build jobs only start from your own words: the **Projects › Build NOESIS** page, or a chat message starting `build:`. Apollo's tools can't start one, so text Apollo reads (websites, emails, notes) can't trigger a code change.

For each request the relay:
1. creates a branch `build/<id>` from `origin/main` in `C:\noesis` (or `NOESIS_REPO`),
2. runs Claude Code in the repo (it can read and edit files and run the typecheck, lint and build; it has no git or other shell access),
3. runs `tsc`, `npm run lint` and `npm run build`, giving Claude one chance to fix a failure,
4. commits and pushes the branch, and deploys a Netlify preview,
5. shows it on the Build page with **Ship it** (merge into main and deploy production) and **Discard / Roll back** (delete the branch, or revert a shipped merge and redeploy).

Extra setup for previews and shipping:
- `git push` from `C:\noesis` must work, so sign in to GitHub once (`git push` asks), or use GitHub Desktop.
- Add to `.env.relay`:
  ```
  NETLIFY_SITE_ID=dcd03b8d-b45c-4e5c-94c1-a429c7e713e3
  NETLIFY_AUTH_TOKEN=<Netlify → User settings → Applications → Personal access tokens>
  ```
  Without these, builds still run and push their branch, but no preview is deployed and Ship it only pushes to GitHub.
- Builds run in a separate folder, `C:\noesis-build`, made automatically and reset clean before each build, so files in `C:\noesis` (like relay.log) never block a build.
- The relay handles one job at a time, so Apollo waits while a build runs (usually a few minutes).

Auto-ship (off by default, toggle on the Build page) ships changes of 40 lines or fewer without asking.

## Background lane, schedules, folder watches, phone push (relay 0.6)

The relay now also runs, without blocking chats:
- **Screen watches and background commands** (`pc_watch`, `pc_background`), up to 4 at once.
- **Scheduled PC tasks** (Settings › Scheduled PC tasks), checked every minute.
- **Folder watches** (`pc_watch_folder`), notifying the inbox when files arrive.
- **Phone push** of due inbox items through ntfy (Settings › Phone notifications). Optional: set `NOESIS_SITE_URL=https://your-site` so tapping a notification opens the right page.
- **File index**: a full-text index of Desktop/Documents/Downloads/OneDrive at `%USERPROFILE%\.noesis\fileindex.json`, refreshed every 5 minutes while idle.

Desktop app: see `desktop/README.md`.

## Off-screen Teams & Arbor checks

The relay can read Teams assignments and Arbor (behaviour points, attendance) in a hidden browser — nothing appears on screen.

1. `git pull && npm install`
2. Add `ARBOR_URL=https://<your-school>.uk.arbor.sc` to `.env.relay`.
3. Paste your Arbor calendar (iCal) link in Settings › Microsoft & Arbor — lessons and term dates come from that.
4. Run `npm run school:login` once, sign in to Teams and Arbor in the window that opens, then close it. The sign-in is kept in `.relay-browser/` on this machine only; no password is stored.
5. Restart the relay. Checks run at 16:40 and 20:40 (override with `NOESIS_SCHOOL_WEB_TIMES=HH:MM,HH:MM`). Disable with `NOESIS_SCHOOL_WEB=0`.

Uses Edge on Windows. On Linux/Pi run `npx playwright-core install chromium` or set `NOESIS_BROWSER_BIN`.
If Microsoft signs you out, an inbox item asks you to rerun step 4.
