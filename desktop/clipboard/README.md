# NOESIS clipboard helper (Windows)

A small PowerShell script that sends what you copy on your PC to the **Clipboard** page in NOESIS
(`/s/clipboard`). It starts hidden when you sign in, like the Downloads filer, and needs nothing installed:
it uses Windows PowerShell 5.1 and Windows' own OCR.

## What it does

- Watches the clipboard (a cheap check every 0.4 s) and sends each new **text, link or image**, with the
  time and the app it came from.
- Reads the text inside images with **Windows' built-in OCR**, on the PC. No image leaves the PC
  for OCR. For handwriting or maths, press **Read properly** on the Clipboard page to have Apollo read it.
- Shrinks images to at most 1600 px (whichever of PNG or JPEG is smaller, under 1 MB) and makes a thumbnail.
- Skips:
  - anything the app marks as private (1Password, Bitwarden, KeePass and most banking apps do this);
  - apps on your exclude list (set on the Clipboard page);
  - anything that looks like a password, card number or API key;
  - a repeat of the last item;
  - copied files and formatting.
- When the internet is down, items wait in `%LOCALAPPDATA%\NOESIS\clip-queue` (up to 300) and are sent later.
- Every 30 s it picks up the **pause switch** and exclude list from the Clipboard page. It also reads the
  text in images you pasted into the website from another device.
- Its log (`%LOCALAPPDATA%\NOESIS\clip.log`) records only what happened, never what you copied.

It talks to one address, `/api/clipboard/agent`, with its own token. That token can only add clipboard
items and read the clipboard settings. It does not use the relay's database key.

## Install (once)

1. Get the latest code: `cd C:\noesis` then `git pull`.
2. Run the installer:
   ```
   cd C:\noesis\desktop\clipboard
   powershell -NoProfile -ExecutionPolicy Bypass -File install.ps1
   ```
   It asks for your NOESIS address, makes a random token, saves both in `%APPDATA%\NOESIS\clipboard.json`
   (readable only by you), registers the **NOESIS clipboard helper** task (at logon, hidden, restarts if it
   stops) and starts it. **The token is put on your clipboard; it is not shown on screen.**
3. Add the token in Vercel: NOESIS project, then **Settings**, then **Environment Variables**. Add
   `CLIPBOARD_TOKEN` and paste the token. Save, then redeploy (**Deployments**, then **Redeploy**).
   Never paste the token into a chat.
4. Check it end to end:
   ```
   powershell -NoProfile -ExecutionPolicy Bypass -STA -File noesis-clip.ps1 -Test
   ```
   It should say that NOESIS is reachable, that OCR read "NOESIS clipboard test 42", and that both the
   image and text uploads are ok. Two test items appear at the top of the Clipboard page; delete them
   whenever you like.

## Day to day

- **Pause**: the switch on the Clipboard page. The PC follows within about 30 s.
- **Exclude an app**: add its name on the Clipboard page (e.g. `chrome`, `KeePass.exe`). The "from" app
  shown on each item is the name to use.
- **Stop or remove**: `powershell -ExecutionPolicy Bypass -File uninstall.ps1` (add `-RemoveConfig` to
  delete the token file and queue too).
- **New token**: `install.ps1 -NewToken`, then update `CLIPBOARD_TOKEN` in Vercel and redeploy.

## Honest limits

- Nothing is captured while the PC is off, and nothing from school PCs or your phone, except what you
  paste into the Clipboard page yourself.
- The "from" app is the app that owned the clipboard, falling back to the window in front. It is
  usually right, but a few apps copy through a helper process with another name.
- The password check is a guess. It blocks single words that mix upper case, lower case and digits
  (so `iPhone15Pro` is skipped too) and misses passphrases made of plain words. The private flag that
  password managers set is what really protects you.
- Windows OCR is good on screenshots and typed text and poor on handwriting and maths.
- If Defender or another antivirus complains about PowerShell compiling code at start-up, tell Apollo.
  The fallback is a small compiled helper.
- When the helper starts, it ignores whatever is already on the clipboard.
