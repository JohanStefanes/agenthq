#!/bin/zsh
# Keeps Agent Mail reachable for the Vercel board. Run by launchd (scripts/dev.agenthq.tunnel.plist), which
# restarts it whenever cloudflared exits. A quick tunnel gets a new URL each start, so when it changes this
# points Vercel's AGENT_MAIL_URL at it and redeploys production.
# shortcut: quick tunnel URL changes on restart (~1 min of downtime while Vercel redeploys); a named tunnel
# with your own domain would keep one URL forever.
set -u
DIR=${0:A:h:h}
SITE=https://agent-dashboard-orcin-psi.vercel.app
STATE=$HOME/.agenthq
mkdir -p $STATE
OUT=$STATE/cloudflared.log
: > $OUT

cloudflared tunnel --no-autoupdate --url http://localhost:8765 --http-host-header localhost:8765 >> $OUT 2>&1 &
PID=$!
trap 'kill $PID 2>/dev/null' INT TERM

URL=""
for i in {1..60}; do
  URL=$(grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' $OUT | head -1)
  [[ -n $URL ]] && break
  kill -0 $PID 2>/dev/null || exit 1
  sleep 1
done
[[ -z $URL ]] && { kill $PID; exit 1; }
echo "$(date '+%F %T') tunnel $URL"

if [[ $URL != "$(cat $STATE/url 2>/dev/null)" ]]; then
  cd $DIR
  vercel env rm AGENT_MAIL_URL production --yes >/dev/null 2>&1
  if printf %s "$URL" | vercel env add AGENT_MAIL_URL production >/dev/null 2>&1 \
    && vercel redeploy $SITE --target production >/dev/null 2>&1; then
    echo $URL > $STATE/url
    sed -i '' "s|^AGENT_MAIL_URL=.*|AGENT_MAIL_URL=$URL|" $DIR/.env.local
    echo "$(date '+%F %T') Vercel now uses $URL"
  else
    echo "$(date '+%F %T') could not update Vercel; the board stays on the old URL"
  fi
fi

wait $PID
