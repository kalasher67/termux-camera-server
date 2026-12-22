#!/data/data/com.termux/files/usr/bin/bash
# Быстрый запуск уже установленного сервера (в текущем окне).
cd "$HOME/my-server" || exit 1
exec node camera-server.js
