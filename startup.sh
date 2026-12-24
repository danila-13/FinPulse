#!/bin/sh
set -eu
cd "$(dirname "$0")"
if curl -sf -o /dev/null --max-time 2 http://127.0.0.1:8081/; then exit 0; fi
npm run dev >>.finpulse.log 2>&1 &
