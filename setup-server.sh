#!/data/data/com.termux/files/usr/bin/bash
# Установка зависимостей и запуск сервера камеры + Telegram.
# Просто выполните: bash setup-server.sh

SCRIPT_DIR="$(cd "$(dirname "$0")" 2>/dev/null && pwd)"

echo "=== Установка Termux Camera Server ==="
pkg update -y || true
pkg install -y nodejs-lts termux-api procps || true

if [ -f "$SCRIPT_DIR/run-camera.sh" ]; then
    bash "$SCRIPT_DIR/run-camera.sh"
else
    echo "❌ run-camera.sh не найден рядом с setup-server.sh"
    exit 1
fi
