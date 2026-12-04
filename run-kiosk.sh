#!/bin/bash
# 展场专用启动器：以「允许自动播放」的 kiosk 模式打开，开场视频直接带声音
DIR="$(cd "$(dirname "$0")" && pwd)"
PORT=8130
cd "$DIR"
if ! curl -s -o /dev/null "http://127.0.0.1:$PORT/"; then
  nohup python3 -m http.server $PORT >/tmp/gongxue-kiosk.log 2>&1 &
  sleep 1
fi
open -na "Google Chrome" --args \
  --autoplay-policy=no-user-gesture-required \
  --kiosk --app="http://127.0.0.1:$PORT/" \
  --user-data-dir=/tmp/gongxue-kiosk-profile
