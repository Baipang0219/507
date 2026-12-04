#!/bin/bash
# 展场启动器：以「允许自动播放」的 kiosk 模式打开，开场视频与展厅音乐都无需任何操作
# 用法： ./run-kiosk.sh          （默认 8125 端口，展厅入口）
#        ./run-kiosk.sh 8125 /  （首页入口）
DIR="$(cd "$(dirname "$0")" && pwd)"
PORT="${1:-8125}"
ENTRY="${2:-/?view=exhibition}"
cd "$DIR" || exit 1

if ! curl -s -o /dev/null "http://127.0.0.1:$PORT/"; then
  echo "启动本地服务 :$PORT ..."
  nohup python3 -m http.server "$PORT" >/tmp/gongxue-kiosk.log 2>&1 &
  sleep 1.5
fi

open -na "Google Chrome" --args \
  --autoplay-policy=no-user-gesture-required \
  --kiosk \
  --app="http://127.0.0.1:$PORT$ENTRY" \
  --user-data-dir=/tmp/gongxue-kiosk-profile
