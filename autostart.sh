#!/data/data/com.termux/files/usr/bin/bash
# Автозапуск сервера камеры при открытии Termux.
# Добавьте в ~/.bashrc:
#   bash ~/my-server/autostart.sh
# Скрипт запускает сервер в фоне (если он ещё не запущен) и сразу возвращает управление.

APP_DIR="$HOME/my-server"

if [ -f "$APP_DIR/camera-server.js" ] && command -v node >/dev/null 2>&1; then
    RUNNING=0
    if command -v pgrep >/dev/null 2>&1; then
        if pgrep -f "node camera-server.js" >/dev/null 2>&1; then
            RUNNING=1
        fi
    elif [ -f "$APP_DIR/server.pid" ]; then
        PID="$(cat "$APP_DIR/server.pid" 2>/dev/null)"
        if [ -n "${PID:-}" ] && kill -0 "$PID" 2>/dev/null; then
            RUNNING=1
        fi
    fi

    if [ "$RUNNING" = "0" ]; then
        (
            cd "$APP_DIR" || exit 0
            nohup node camera-server.js >> "$APP_DIR/server.log" 2>&1 &
            echo $! > "$APP_DIR/server.pid"
        )
        echo "📹 Сервер камеры запущен в фоне: http://localhost:3000"
    fi
    termux-wake-lock 2>/dev/null || true
fi
