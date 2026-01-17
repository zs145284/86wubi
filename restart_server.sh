#!/usr/bin/env bash
set -euo pipefail

PORT="${1:-8000}"
BIND_ADDR="${BIND_ADDR:-127.0.0.1}"
SERVE_DIR="${SERVE_DIR:-$(pwd)}"

if [[ ! "$PORT" =~ ^[0-9]+$ ]]; then
  echo "port 必须是数字: $PORT" >&2
  exit 2
fi

list_listen_pids() {
  lsof -n -P -tiTCP:"$PORT" -sTCP:LISTEN 2>/dev/null || true
}

kill_port_listeners() {
  local pids
  pids="$(list_listen_pids)"
  if [[ -z "$pids" ]]; then
    return 0
  fi

  echo "端口 $PORT 已被占用，准备退出占用进程: $pids" >&2

  kill -TERM $pids 2>/dev/null || true
  for _ in $(seq 1 30); do
    sleep 0.1
    pids="$(list_listen_pids)"
    if [[ -z "$pids" ]]; then
      return 0
    fi
  done

  pids="$(list_listen_pids)"
  if [[ -n "$pids" ]]; then
    kill -KILL $pids 2>/dev/null || true
  fi

  for _ in $(seq 1 20); do
    sleep 0.1
    pids="$(list_listen_pids)"
    if [[ -z "$pids" ]]; then
      return 0
    fi
  done

  echo "端口 $PORT 仍被占用，无法继续启动: $pids" >&2
  return 1
}

kill_port_listeners

exec python3 run_server.py --bind "$BIND_ADDR" --directory "$SERVE_DIR" "$PORT"

