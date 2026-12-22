#!/data/data/com.termux/files/usr/bin/bash
# Показать адрес сервера в Wi-Fi сети

IP=""
if command -v ip >/dev/null 2>&1; then
    IP="$(ip -4 addr show wlan0 2>/dev/null | awk '/inet /{print $2; exit}' | cut -d/ -f1)"
fi
if [ -z "$IP" ] && command -v ifconfig >/dev/null 2>&1; then
    IP="$(ifconfig wlan0 2>/dev/null | awk '/inet /{print $2; exit}')"
fi

if [ -n "$IP" ]; then
    echo "http://$IP:3000"
else
    echo "http://localhost:3000"
fi
