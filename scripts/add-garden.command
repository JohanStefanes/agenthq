#!/bin/zsh
# Double-click to add a garden: pick a folder and its repo appears in the board's garden dropdown. Mac only, for Johan.
# Uses the same project key as the session sign-in in ~/.claude/CLAUDE.md, the repo's root path, so sessions land in this garden.
# With a GitHub remote it also links the repo's PRs, which changes GARDEN_REPOS in production and redeploys (about a minute).
# shortcut: GARDEN_REPOS can't be read back from Vercel, so ~/.agenthq/garden-repos is its source of truth; entries added by hand elsewhere get overwritten.
set -u
# Finder starts this with a bare PATH.
export PATH=$PATH:/opt/homebrew/bin:$HOME/.local/bin
DIR=${0:A:h:h}
SITE=https://agent-dashboard-orcin-psi.vercel.app
LIST=$HOME/.agenthq/garden-repos

fail() { print -r -- "❌ $1"; exit 1; }

if (( $# )); then
  folder=$1
else
  folder=$(osascript -e 'POSIX path of (choose folder with prompt "Which folder becomes a garden?")' 2>/dev/null) || exit 0 # cancelled
fi
[[ -d $folder ]] || fail "Not a folder: $folder"
root=$(git -C "$folder" rev-parse --show-toplevel 2>/dev/null) || root=${folder:A}

config() { plutil -extract "mcpServers.mcp-agent-mail.$1" raw -o - "$HOME/.claude.json" 2>/dev/null; }
url=$(config url) && auth=$(config headers.Authorization) || fail "Agent Mail isn't set up in ~/.claude.json."

key=${root//\\/\\\\}
key=${key//\"/\\\"}
# The token goes through a file descriptor, so it never shows up in the process list.
out=$(curl -sS -m 15 -K <(print -r -- "header = \"Authorization: $auth\"") -H 'Content-Type: application/json' -H 'Accept: application/json' -X POST "$url" \
  -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/call\",\"params\":{\"name\":\"ensure_project\",\"arguments\":{\"human_key\":\"$key\"}}}") || fail "Can't reach Agent Mail. Is it running?"
slug=$(print -r -- "$out" | plutil -extract result.content.0.text raw -o - - 2>/dev/null | plutil -extract slug raw -o - - 2>/dev/null) || fail "Agent Mail refused it: $out"
[[ $slug =~ '^[a-z0-9][a-z0-9_-]*$' ]] || fail "Agent Mail sent an odd project name: $slug"
print -r -- "🌱 Garden ready: ${root:t}"

remote=$(git -C "$root" remote get-url origin 2>/dev/null)
if [[ ${remote:-} =~ '^((https|ssh)://([^/@]+@)?|git@)github\.com[:/]([A-Za-z0-9_-][A-Za-z0-9._-]*/[A-Za-z0-9_-][A-Za-z0-9._-]*)/?$' ]]; then
  repo=${match[4]%.git}
else
  print "No GitHub remote, so this garden shows no PRs."
  exit 0
fi

mkdir -p ${LIST:h}
touch $LIST
if ! grep -qxF "$slug=$repo" $LIST; then
  next=$(grep -v "^$slug=" $LIST; print -r -- "$slug=$repo")
  print "🔗 Linking PRs of $repo, this redeploys the board…"
  cd $DIR || fail "Can't open $DIR"
  vercel env rm GARDEN_REPOS production --yes >/dev/null 2>&1 # fails the first time, when it doesn't exist yet
  if print -rn -- "${next//$'\n'/,}" | vercel env add GARDEN_REPOS production >/dev/null 2>&1 && vercel redeploy $SITE --target production >/dev/null 2>&1; then
    print -r -- "$next" > $LIST
  else
    # The env var may be gone by now, and the next deploy would drop every garden's PRs until it is back.
    fail "Couldn't update Vercel, so GARDEN_REPOS may be missing there. Run this again before the next deploy: it restores all links."
  fi
fi
print "✅ Done. Reload the board and pick it in the 🌱 dropdown (it can take a minute to show up)."
