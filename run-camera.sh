#!/data/data/com.termux/files/usr/bin/bash
# Установка/обновление и запуск сервера камеры + Telegram в Termux.
#
# Использование:
#   bash run-camera.sh        — установить зависимости, скопировать файлы в ~/my-server и запустить в фоне
#   bash run-camera.sh --fg   — то же, но сервер в текущем окне (Ctrl+C — остановить)
#   bash run-camera.sh --stop — остановить запущенный сервер

set -u

APP_DIR="$HOME/my-server"
SCRIPT_DIR="$(cd "$(dirname "$0")" 2>/dev/null && pwd)"
FOREGROUND=0
STOP=0

for arg in "$@"; do
    case "$arg" in
        --fg|-f) FOREGROUND=1 ;;
        --stop|-s) STOP=1 ;;
        --help|-h)
            sed -n '2,8p' "$0" | sed 's/^# \{0,1\}//'
            exit 0
            ;;
    esac
done

stop_server() {
    if [ -f "$APP_DIR/server.pid" ]; then
        OLD_PID="$(cat "$APP_DIR/server.pid" 2>/dev/null)"
        if [ -n "${OLD_PID:-}" ]; then
            kill "$OLD_PID" 2>/dev/null || true
        fi
        rm -f "$APP_DIR/server.pid"
    fi
    if command -v pkill >/dev/null 2>&1; then
        pkill -f "node camera-server.js" 2>/dev/null || true
    fi
    sleep 1
}

if [ "$STOP" = "1" ]; then
    stop_server
    echo "🛑 Сервер остановлен"
    exit 0
fi

echo "=== 📹 Termux Camera Server ==="

# 1. Зависимости
ensure_pkg() {
    local cmd="$1" pkgname="$2"
    if ! command -v "$cmd" >/dev/null 2>&1; then
        echo "📦 Установка $pkgname..."
        pkg update -y >/dev/null 2>&1 || true
        if ! pkg install -y "$pkgname"; then
            echo "❌ Не удалось установить $pkgname"
            return 1
        fi
    fi
    return 0
}

ensure_pkg node nodejs-lts || exit 1
ensure_pkg termux-camera-photo termux-api || true
ensure_pkg pkill procps || true

# 2. Проверка приложения Termux:API (без него камера не работает)
if command -v pm >/dev/null 2>&1; then
    if ! pm list packages 2>/dev/null | grep -q "package:com.termux.api"; then
        echo "⚠️  Приложение Termux:API не установлено!"
        echo "   Установите termux-api.apk (тот же источник, что и Termux) и выдайте ему разрешение на камеру."
    fi
fi

# 3. Копируем файлы приложения в ~/my-server
mkdir -p "$APP_DIR" || exit 1
for f in camera-server.js index.html app.js package.json get-ip.sh stop-server.sh autostart.sh keep-screen-on.sh boot-start-camera.sh; do
    if [ -f "$SCRIPT_DIR/$f" ]; then
        if [ "$SCRIPT_DIR" != "$APP_DIR" ]; then
            cp -f "$SCRIPT_DIR/$f" "$APP_DIR/$f" || { echo "❌ Не удалось скопировать $f"; exit 1; }
        fi
    elif [ ! -f "$APP_DIR/$f" ]; then
        echo "❌ Не найден файл $f (запустите скрипт из папки termux-server)"
        exit 1
    fi
done
echo "📁 Файлы готовы: $APP_DIR"

# 3b. Автозапуск через Termux:Boot (если addon установлен)
if command -v pm >/dev/null 2>&1 && pm list packages 2>/dev/null | grep -q "package:com.termux.boot"; then
    if [ -f "$APP_DIR/boot-start-camera.sh" ] && [ ! -f "$HOME/.termux/boot/start-camera.sh" ]; then
        mkdir -p "$HOME/.termux/boot"
        cp -f "$APP_DIR/boot-start-camera.sh" "$HOME/.termux/boot/start-camera.sh"
        chmod 700 "$HOME/.termux/boot/start-camera.sh"
        echo "🔁 Автозапуск Termux:Boot настроен"
    fi
fi

# 4. Останавливаем старый экземпляр
stop_server

# 5. Wake Lock — процесс не будет усыплён
termux-wake-lock 2>/dev/null || true

cd "$APP_DIR" || exit 1

if [ "$FOREGROUND" = "1" ]; then
    echo "🚀 Запуск в текущем окне (Ctrl+C — остановить)..."
    exec node camera-server.js
fi

# 6. Запуск в фоне
nohup node camera-server.js >> "$APP_DIR/server.log" 2>&1 &
PID=$!
echo "$PID" > "$APP_DIR/server.pid"
sleep 2

if kill -0 "$PID" 2>/dev/null; then
    echo "✅ Сервер запущен (PID $PID)"
    echo "📱 На телефоне: http://localhost:3000"
    IP_URL="$(bash "$APP_DIR/get-ip.sh" 2>/dev/null)"
    echo "🌐 С другого устройства: $IP_URL"
    echo "📜 Лог: tail -f $APP_DIR/server.log"
    echo "🛑 Остановить: bash $APP_DIR/stop-server.sh"
else
    echo "❌ Сервер не запустился. Последние строки лога:"
    tail -n 20 "$APP_DIR/server.log" 2>/dev/null
    exit 1
fi
