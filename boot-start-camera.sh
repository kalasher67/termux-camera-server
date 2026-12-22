#!/data/data/com.termux/files/usr/bin/bash
# Автозапуск сервера камеры при включении телефона через Termux:Boot.
# Установка:
#   mkdir -p ~/.termux/boot
#   cp ~/my-server/boot-start-camera.sh ~/.termux/boot/start-camera.sh
#   chmod 700 ~/.termux/boot/start-camera.sh
# Termux:Boot должен быть установлен и хотя бы раз открыт вручную.

export HOME=/data/data/com.termux/files/home
export PREFIX=/data/data/com.termux/files/usr
export PATH="$PREFIX/bin:$PATH"
export LD_LIBRARY_PATH="$PREFIX/lib"
export TMPDIR="$PREFIX/tmp"
export LANG=en_US.UTF-8

# Сразу берём wake lock, чтобы телефон не уснул во время загрузки
termux-wake-lock 2>&1 || true

# Дать Android завершить загрузку и поднять Wi-Fi
sleep 20
mkdir -p "$HOME/my-server"
{
  echo "=== boot $(date) ==="
  # Открыть Termux: приложение становится foreground, и Android/MIUI разрешает камере работать
  am start -n com.termux/.app.TermuxActivity 2>&1 || true
  bash "$HOME/my-server/run-camera.sh"
  echo "=== done rc=$? $(date) ==="
} >> "$HOME/my-server/boot.log" 2>&1
