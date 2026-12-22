#!/data/data/com.termux/files/usr/bin/bash
# Остановить сервер камеры

APP_DIR="$HOME/my-server"

if [ -f "$APP_DIR/server.pid" ]; then
    PID="$(cat "$APP_DIR/server.pid" 2>/dev/null)"
    if [ -n "${PID:-}" ]; then
        kill "$PID" 2>/dev/null || true
    fi
    rm -f "$APP_DIR/server.pid"
fi

if command -v pkill >/dev/null 2>&1; then
    pkill -f "node camera-server.js" 2>/dev/null || true
fi

echo "🛑 Сервер остановлен"
