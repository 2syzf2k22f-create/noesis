#!/usr/bin/env bash
# NOESIS relay on a Raspberry Pi: run once from the noesis folder:  bash relay/pi/setup.sh
# Installs Node 22 and Claude Code, writes .env.relay (asks for the keys here, on the Pi), and runs the
# relay as a service that starts on boot, restarts if it crashes, and updates itself from GitHub.
set -euo pipefail
cd "$(dirname "$0")/../.."
SRC="$(pwd)"
DIR=/opt/noesis          # the code the service runs
HOMEDIR=/var/lib/noesis  # Claude login, npm cache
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

say "A separate user for Apollo (no password, no sudo)"
id noesis >/dev/null 2>&1 || sudo useradd --system --create-home --home-dir "$HOMEDIR" --shell /usr/sbin/nologin noesis
sudo chmod 700 "$HOMEDIR"
sudo install -d -o noesis -g noesis -m 755 "$DIR"
as_noesis() { (cd "$DIR" && sudo -u noesis -H env PATH="$HOMEDIR/.local/bin:/usr/local/bin:/usr/bin:/bin" "$@"); }

say "Code in $DIR"
if ! as_noesis test -d .git; then
  SLUG="$(git -C "$SRC" remote get-url origin | sed -E 's#^(https://[^/]+/|git@[^:]+:)##; s#\.git$##')"
  if as_noesis env GIT_TERMINAL_PROMPT=0 git ls-remote "https://github.com/$SLUG.git" HEAD >/dev/null 2>&1; then
    REMOTE="https://github.com/$SLUG.git"   # public repo: no login needed
  else
    # private repo: a read-only deploy key, so your own GitHub login never goes to the service
    as_noesis mkdir -p -m 700 "$HOMEDIR/.ssh"
    as_noesis test -f "$HOMEDIR/.ssh/id_ed25519" || as_noesis ssh-keygen -q -t ed25519 -N "" -f "$HOMEDIR/.ssh/id_ed25519"
    echo "Add this at github.com/$SLUG/settings/keys (leave 'Allow write access' unticked):"
    as_noesis cat "$HOMEDIR/.ssh/id_ed25519.pub"
    read -rp "Press Enter once it's added: " _
    REMOTE="git@github.com:$SLUG.git"
    as_noesis git config --global core.sshCommand "ssh -o StrictHostKeyChecking=accept-new"
  fi
  as_noesis git clone -q "$REMOTE" .
fi

say "Installing the relay's packages (a few minutes the first time)"
as_noesis npm install --no-audit --no-fund

say "Claude Code"
CLAUDE_BIN="$HOMEDIR/.local/bin/claude"
if ! as_noesis test -x "$CLAUDE_BIN"; then
  as_noesis bash -c 'curl -fsSL https://claude.ai/install.sh | bash'
fi
if [ -n "${ANTHROPIC_API_KEY:-}" ]; then echo "ANTHROPIC_API_KEY is set: unset it, or Claude Code bills the API instead of your Pro plan."; exit 1; fi
if ! as_noesis "$CLAUDE_BIN" -p "Reply with just: ok" --model haiku >/dev/null 2>&1; then
  echo
  echo "Claude Code needs logging in to your Claude account (once). Run:"
  echo "    cd $DIR && sudo -u noesis -H $CLAUDE_BIN"
  echo "pick 'Claude account', open the link it shows on your phone or laptop, sign in, paste the code back, then type /exit."
  echo "Then run this script again:  bash relay/pi/setup.sh"
  exit 0
fi
echo "Logged in: OK"

say ".env.relay (keys stay on this Pi)"
if ! as_noesis test -f .env.relay; then
  read -rp "Supabase URL [https://cmczzrrahwnxogueayrd.supabase.co]: " URL; URL=${URL:-https://cmczzrrahwnxogueayrd.supabase.co}
  read -rsp "Supabase secret key (Supabase > Project Settings > API Keys; not shown as you type): " KEY; echo
  read -rsp "Telegram bot token (optional, Enter to skip): " TG; echo
  { echo "SUPABASE_URL=$URL"; echo "SUPABASE_SECRET_KEY=$KEY"; if [ -n "$TG" ]; then echo "TELEGRAM_BOT_TOKEN=$TG"; fi; } | as_noesis sh -c 'umask 077; cat > .env.relay'
  echo "Wrote $DIR/.env.relay (readable only by the noesis user)."
else
  echo ".env.relay already exists: keeping it."
fi
as_noesis grep -q '^NOESIS_RELAY_ROLE=' .env.relay || echo "NOESIS_RELAY_ROLE=main" | as_noesis tee -a .env.relay >/dev/null
as_noesis grep -q '^CLAUDE_BIN=' .env.relay || echo "CLAUDE_BIN=$CLAUDE_BIN" | as_noesis tee -a .env.relay >/dev/null

say "Service (starts on boot, restarts on crash, updates itself)"
# PrivateDevices hides the microphone and speaker: fine for the relay, but a voice program will need its own service.
sudo tee /etc/systemd/system/noesis-relay.service >/dev/null <<UNIT
[Unit]
Description=NOESIS relay (Apollo)
Wants=network-online.target
After=network-online.target

[Service]
User=noesis
Group=noesis
WorkingDirectory=$DIR
Environment=TZ=Europe/London
Environment=HOME=$HOMEDIR
Environment=SHELL=/bin/bash
Environment=NOESIS_AUTO_UPDATE=1
Environment=NOESIS_BUILD_DIR=$HOMEDIR/build
Environment=PATH=$HOMEDIR/.local/bin:/usr/local/bin:/usr/bin:/bin
ExecStartPre=/usr/bin/npm install --no-audit --no-fund --loglevel=error
ExecStart=$(command -v npx) tsx --env-file=.env.relay relay/index.mts
Restart=always
RestartSec=10
TimeoutStartSec=600

# Hardening: it can only write to its code and home folders.
NoNewPrivileges=true
ProtectSystem=strict
ReadWritePaths=$DIR $HOMEDIR
ProtectHome=true
PrivateTmp=true
PrivateDevices=true
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectKernelLogs=true
ProtectControlGroups=true
ProtectClock=true
ProtectHostname=true
ProtectProc=invisible
RestrictSUIDSGID=true
RestrictRealtime=true
RestrictNamespaces=true
RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6 AF_NETLINK
LockPersonality=true
CapabilityBoundingSet=
RemoveIPC=true
UMask=0077

[Install]
WantedBy=multi-user.target
UNIT
sudo systemctl daemon-reload
sudo systemctl enable noesis-relay
sudo systemctl restart noesis-relay
sleep 20
sudo systemctl --no-pager --lines=15 status noesis-relay || true

say "Done"
echo "Live log:     journalctl -u noesis-relay -f"
echo "Restart:      sudo systemctl restart noesis-relay"
echo "Stop:         sudo systemctl stop noesis-relay"
echo "The site should show Apollo online within a minute. The PC relay (if running) switches itself to PC-helper mode."
