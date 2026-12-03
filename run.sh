#!/usr/bin/env bash
# 相变 · 雪线 —— 本地起服（不需要 npm / 不联网）
cd "$(dirname "$0")" || exit 1
PORT="${1:-8123}"
echo "→ http://127.0.0.1:$PORT"
( sleep 1; command -v open >/dev/null && open "http://127.0.0.1:$PORT" ) &
exec python3 -m http.server "$PORT"
