#!/usr/bin/env bash
# NOESIS relay on a Raspberry Pi: run once from the noesis folder:  bash relay/pi/setup.sh
# Installs Node 22 and Claude Code, writes .env.relay (asks for the keys here, on the Pi), and runs the
# relay as a service that starts on boot, restarts if it crashes, and updates itself from GitHub.
set -euo pipefail
cd "$(dirname "$0")/../.."
DIR="$(pwd)"
say() { printf '\n\033[1;36m== %s\033[0m\n' "$*"; }

say "Checking the Pi"
if [ "$(uname -m)" != "aarch64" ]; then
  echo "This needs 64-bit Raspberry Pi OS (uname -m says $(uname -m)). Reflash with Raspberry Pi OS (64-bit) Lite, then run this again."; exit 1
fi
MEM=$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)
echo "Memory: ${MEM} MB"; [ "$MEM" -lt 1800 ] && echo "Under 2 GB: it'll work, but chats will be slow. A Pi 4/5 with 4 GB+ is comfortable."

say "Time zone (scheduled tasks run on UK time)"
sudo timedatectl set-timezone Europe/London || true

say "Packages"
sudo apt-get update -qq
sudo apt-get install -y -qq git curl ca-certificates build-essential >/dev/null
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 22 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - >/dev/null
  sudo apt-get install -y -qq nodejs >/dev/null
fi
echo "Node $(node -v)"

say "Swap (so builds of packages don't run out of memory)"
if [ "$MEM" -lt 4000 ] && [ -f /etc/dphys-swapfile ]; then
  sudo sed -i 's/^CONF_SWAPSIZE=.*/CONF_SWAPSIZE=2048/' /etc/dphys-swapfile && sudo systemctl restart dphys-swapfile || true
fi

say "Installing the relay's packages (a few minutes the first time)"
npm install --no-audit --no-fund

say "Claude Code"
if ! command -v claude >/dev/null && [ ! -x "$HOME/.local/bin/claude" ]; then
  curl -fsSL https://claude.ai/install.sh | bash
fi
export PATH="$HOME/.local/bin:$PATH"
CLAUDE_BIN="$(command -v claude)"
echo "Claude Code at $CLAUDE_BIN"
if [ -n "${ANTHROPIC_API_KEY:-}" ]; then echo "ANTHROPIC_API_KEY is set: unset it, or Claude Code bills the API instead of your Pro plan."; exit 1; fi
if ! "$CLAUDE_BIN" -p "Reply with just: ok" --model haiku >/dev/null 2>&1; then
  echo
  echo "Claude Code needs logging in to your Pro account (once). Run:"
  echo "    claude"
  echo "pick 'Claude account', open the link it shows on your phone or laptop, sign in, paste the code back, then type /exit."
  echo "Then run this script again:  bash relay/pi/setup.sh"
  exit 0
fi
echo "Logged in: OK"

say ".env.relay (keys stay on this Pi)"
if [ ! -f .env.relay ]; then
  read -rp "Supabase URL [https://cmczzrrahwnxogueayrd.supabase.co]: " URL; URL=${URL:-https://cmczzrrahwnxogueayrd.supabase.co}
  read -rsp "Supabase secret key (Supabase > Project Settings > API Keys; not shown as you type): " KEY; echo
  read -rsp "Telegram bot token (optional, Enter to skip): " TG; echo
  umask 077
  { echo "SUPABASE_URL=$URL"; echo "SUPABASE_SECRET_KEY=$KEY"; if [ -n "$TG" ]; then echo "TELEGRAM_BOT_TOKEN=$TG"; fi; } > .env.relay
  echo "Wrote .env.relay (readable only by you)."
else
  echo ".env.relay already exists: keeping it."
fi
grep -q '^NOESIS_RELAY_ROLE=' .env.relay || echo "NOESIS_RELAY_ROLE=main" >> .env.relay
grep -q '^CLAUDE_BIN=' .env.relay || echo "CLAUDE_BIN=$CLAUDE_BIN" >> .env.relay

say "Service (starts on boot, restarts on crash, updates itself)"
sudo tee /etc/systemd/system/noesis-relay.service >/dev/null <<EOF
[Unit]
Description=NOESIS relay (Apollo)
Wants=network-online.target
After=network-online.target

[Service]
User=$USER
WorkingDirectory=$DIR
Environment=TZ=Europe/London
Environment=NOESIS_AUTO_UPDATE=1
Environment=PATH=$HOME/.local/bin:/usr/local/bin:/usr/bin:/bin
ExecStartPre=/usr/bin/npm install --no-audit --no-fund --loglevel=error
ExecStart=$(command -v npx) tsx --env-file=.env.relay relay/index.mts
Restart=always
RestartSec=10
TimeoutStartSec=600

[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload
sudo systemctl enable --now noesis-relay
sleep 20
sudo systemctl --no-pager --lines=15 status noesis-relay || true

say "Done"
echo "Live log:     journalctl -u noesis-relay -f"
echo "Restart:      sudo systemctl restart noesis-relay"
echo "Stop:         sudo systemctl stop noesis-relay"
echo "The site should show Apollo online within a minute. The PC relay (if running) switches itself to PC-helper mode."
