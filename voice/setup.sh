#!/usr/bin/env bash
# Apollo's voice on the Raspberry Pi. Run once from the noesis folder:  bash voice/setup.sh
# Safe to run again: it keeps your key, volume and timers.
set -euo pipefail
cd "$(dirname "$0")/.."
ME="$(id -un)"; MYHOME="$HOME"
VHOME=/var/lib/apollo-voice
RELAY=/opt/noesis
VOICE="${VOICE:-en-US-JaneNeural}"
SPEAKER="${SPEAKER:-41:42:2F:4B:92:E7}"
MODELS=https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0
say() { printf '\n\033[1;36m== %s\033[0m\n' "$*"; }
[ "$ME" != root ] || { echo "Run this as your normal user, without sudo."; exit 1; }
sudo test -f "$RELAY/.env.relay" || { echo "Apollo isn't set up on this Pi yet: run  bash relay/pi/setup.sh  first."; exit 1; }

say "1 of 6: Packages"
sudo apt-get update -qq
sudo apt-get install -y -qq git curl python3-venv alsa-utils bluez bluez-alsa-utils shairport-sync >/dev/null
sudo systemctl disable --now shairport-sync >/dev/null 2>&1 || true   # Apollo runs its own copy, so it can talk over the music

say "2 of 6: A separate user for the voice (no password, no admin rights)"
id apollo-voice >/dev/null 2>&1 || sudo useradd --system --create-home --home-dir "$VHOME" --shell /usr/sbin/nologin apollo-voice
sudo usermod -aG audio,bluetooth apollo-voice
sudo chmod 700 "$VHOME"
as_voice() { (cd / && sudo -u apollo-voice -H "$@"); }

say "3 of 6: Code"
URL="https://github.com/$(git config --get remote.origin.url | sed -E 's#^(https://[^/]+/|git@[^:]+:)##; s#\.git$##').git"
if as_voice test -d "$VHOME/code/.git"; then
  as_voice git -C "$VHOME/code" fetch -q origin main
  as_voice git -C "$VHOME/code" merge -q --ff-only origin/main
else
  as_voice git clone -q --depth 1 --filter=blob:none --sparse -b main "$URL" "$VHOME/code"
  as_voice git -C "$VHOME/code" sparse-checkout set voice
fi

say "4 of 6: Backup voice (about 200 MB, a few minutes the first time)"
as_voice test -x "$VHOME/venv/bin/python" || as_voice python3 -m venv "$VHOME/venv"
as_voice "$VHOME/venv/bin/pip" install -q --disable-pip-version-check -r "$VHOME/code/voice/requirements.txt"
as_voice mkdir -p "$VHOME/models"
fetch() { # name, checksum
  if ! echo "$2  $VHOME/models/$1" | as_voice sha256sum -c --status 2>/dev/null; then
    as_voice curl -fL --progress-bar -o "$VHOME/models/$1.part" "$MODELS/$1"
    echo "$2  $VHOME/models/$1.part" | as_voice sha256sum -c --status || { echo "$1 didn't download properly. Run this again."; exit 1; }
    as_voice mv "$VHOME/models/$1.part" "$VHOME/models/$1"
  fi
}
fetch kokoro-v1.0.int8.onnx 6e742170d309016e5891a994e1ce1559c702a2ccd0075e67ef7157974f6406cb
fetch voices-v1.0.bin bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d

say "5 of 6: Keys (they stay on this Pi)"
if ! as_voice test -s "$VHOME/config.json"; then
  if [ -s "$MYHOME/.apollo-voice.json" ]; then
    echo "Using the Azure key you gave the voice tester."
    AZURE="$(cat "$MYHOME/.apollo-voice.json")"
  else
    read -rp "Azure region [uksouth]: " R; read -rsp "Azure KEY 1 (not shown): " K; echo
    AZURE="$(R="${R:-uksouth}" K="$K" python3 -c 'import json,os; print(json.dumps({"region": os.environ["R"], "key": os.environ["K"]}))')"
  fi
  # through a pipe, so the key never shows up in the list of running programs
  printf '%s' "$AZURE" | as_voice python3 -c '
import json, os, secrets, sys
a = json.load(sys.stdin)
os.umask(0o077)
json.dump({"region": a["region"], "key": a["key"].strip(), "token": secrets.token_hex(24), "voice": sys.argv[1], "backup_voice": "bf_emma", "volume": 60, "speaker": sys.argv[2]}, open(sys.argv[3], "w"), indent=1)
' "$VOICE" "$SPEAKER" "$VHOME/config.json"
else echo "Keeping the ones already here."; fi
# the same token goes to Apollo, so only these two programs can talk to each other
as_voice python3 -c 'import json,sys; print("VOICE_TOKEN=" + json.load(open(sys.argv[1]))["token"])' "$VHOME/config.json" | (cd / && sudo -u noesis python3 -c '
import os, sys
p, line = sys.argv[1], sys.stdin.read().strip()
keep = [x for x in open(p).read().splitlines() if x.strip() and not x.startswith("VOICE_TOKEN=")]
fd = os.open(p + ".new", os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
with os.fdopen(fd, "w") as f: f.write("\n".join(keep + [line]) + "\n")
os.replace(p + ".new", p)
' "$RELAY/.env.relay")

say "6 of 6: Service (starts on boot, restarts if it crashes, updates itself)"
sudo tee /etc/systemd/system/apollo-voice.service >/dev/null <<UNIT
[Unit]
Description=Apollo's voice
Wants=network-online.target bluetooth.service
After=network-online.target bluetooth.service noesis-relay.service

[Service]
User=apollo-voice
Group=apollo-voice
Environment=TZ=Europe/London
Environment=HOME=$VHOME
Environment=APOLLO_VOICE_HOME=$VHOME
Environment=APOLLO_AUTO_UPDATE=1
Environment=PYTHONDONTWRITEBYTECODE=1
WorkingDirectory=$VHOME
ExecStartPre=-$VHOME/venv/bin/pip install -q --disable-pip-version-check --retries 0 --timeout 5 -r $VHOME/code/voice/requirements.txt
ExecStart=$VHOME/venv/bin/python $VHOME/code/voice/apollo_voice.py
Restart=always
RestartSec=5
TimeoutStartSec=300
NoNewPrivileges=true
ProtectSystem=strict
ReadWritePaths=$VHOME
ProtectHome=true
PrivateTmp=true
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectControlGroups=true
RestrictSUIDSGID=true
RestrictNamespaces=true
LockPersonality=true
CapabilityBoundingSet=
UMask=0077

[Install]
WantedBy=multi-user.target
UNIT
sudo tee /usr/local/bin/apollo >/dev/null <<CMD
#!/bin/sh
cd / && exec sudo -u apollo-voice env APOLLO_VOICE_HOME=$VHOME PYTHONDONTWRITEBYTECODE=1 $VHOME/venv/bin/python $VHOME/code/voice/apollo_voice.py cmd "\$@"
CMD
sudo chmod 755 /usr/local/bin/apollo
sudo systemctl daemon-reload
sudo systemctl enable -q apollo-voice
# Apollo itself needs the new code and the token
(cd "$RELAY" && sudo -u noesis -H git fetch -q origin main && sudo -u noesis -H git merge -q --ff-only origin/main) || echo "Couldn't update Apollo just now: it updates itself within 10 minutes."
sudo systemctl restart noesis-relay
sudo systemctl restart apollo-voice
echo "Waiting for both to start..."
for _ in $(seq 1 60); do
  sleep 2
  if sudo journalctl -u noesis-relay --since "-3min" --no-pager 2>/dev/null | grep "voice line ready" >/dev/null && apollo status 2>/dev/null | grep "\"volume\"" >/dev/null; then OK=1; break; fi
done
if [ "${OK:-}" = 1 ]; then
  say "Done"
  echo 'Switch the speaker on, then try:   apollo say "Hello Reg, this is my new voice."'
  echo 'To talk by typing:                 apollo chat'
else
  say "Something didn't start"
  sudo systemctl --no-pager --lines=8 status apollo-voice || true
  sudo journalctl -u noesis-relay --no-pager -n 8 || true
fi
