#!/data/data/com.termux/files/usr/bin/bash
# Псевдоним для run-camera.sh
SCRIPT_DIR="$(cd "$(dirname "$0")" 2>/dev/null && pwd)"
exec bash "$SCRIPT_DIR/run-camera.sh" "$@"
