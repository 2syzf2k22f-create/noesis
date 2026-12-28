#!/usr/bin/env bash
# Sends less data over Bluetooth (mono, medium quality), so fewer bits of speech get lost on the way to the speaker.
#   bash voice/bluetooth.sh         try it; it puts everything back if you can't hear her
#   bash voice/bluetooth.sh undo    put it back
set -uo pipefail
SPK="${SPEAKER:-41:42:2F:4B:92:E7}"
DIR="${UNIT_DIR:-/etc/systemd/system}/bluealsa.service.d"
FLAGS="--a2dp-force-mono --sbc-quality=medium"

restart() {
  sudo systemctl daemon-reload
  sudo systemctl restart bluealsa || return 1
  sleep 3
  bluetoothctl disconnect "$SPK" >/dev/null 2>&1 </dev/null; sleep 3
  for _ in 1 2 3; do
    bluetoothctl --timeout 15 connect "$SPK" </dev/null 2>&1 | grep "Connection successful" >/dev/null && { sleep 3; return 0; }
    sleep 3
  done
  echo "Couldn't connect to the speaker. Is it switched on?"; return 1
}
# plays silence: works only if the sound channel to the speaker is really open
channel() { head -c 96000 /dev/zero | timeout 15 aplay -q -t raw -f S16_LE -r 48000 -c 1 -D "bluealsa:DEV=$SPK,PROFILE=a2dp" 2>/dev/null; }
undo() { sudo rm -f "$DIR/apollo.conf"; echo "Putting it back..."; restart && echo "Back to how it was."; }
speak() { apollo say "Merry Christmas, Reg. This is a longer sentence, so you can listen out for any missing letters." >/dev/null; }

if [ "${1:-}" = undo ]; then undo; exit; fi
CMD="$(systemctl cat bluealsa 2>/dev/null </dev/null | grep -m1 '^ExecStart=' | cut -d= -f2-)"
case "$CMD" in ""|*\\) echo "Couldn't read how the Bluetooth sound program starts, so nothing was changed."; exit 1;; esac
echo "Setting it up. This takes about 15 seconds..."
sudo mkdir -p "$DIR"
printf '[Service]\nExecStart=\nExecStart=%s %s\n' "$CMD" "$FLAGS" | sudo tee "$DIR/apollo.conf" >/dev/null
if ! restart || ! channel; then echo "The speaker doesn't work with this setting."; undo; exit 1; fi
speak
read -rp "Did you hear her? Type y or n, then Enter: " A </dev/tty || A=y
case "$A" in [nN]*) undo; exit 1;; esac
echo "Kept. To put it back later:  bash voice/bluetooth.sh undo"
