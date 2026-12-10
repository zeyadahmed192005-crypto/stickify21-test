#!/usr/bin/env bash
set -euo pipefail

url=http://127.0.0.1:3000
log=/tmp/stickify21-admin.log
if curl -fsS -o /dev/null "$url/"; then
  exit 0
fi

setsid --fork python3 scripts/server.py 3000 --codespaces-admin </dev/null >"$log" 2>&1
for attempt in {1..50}; do
  if curl -fsS -o /dev/null "$url/" 2>/dev/null; then
    echo "STICKIFY 21 admin is ready at $url/"
    exit 0
  fi
  sleep 0.2
done

cat "$log" >&2
exit 1
