#!/data/data/com.termux/files/usr/bin/bash
# Не даёт Android усыпить Termux (Wake Lock).
# Экран телефона при этом может гаснуть по системному таймауту.
# Чтобы не гас и экран — откройте http://localhost:3000 в браузере и нажмите «🔆 Не гасить экран»
# (Screen Wake Lock API работает на localhost).

echo "🔒 Включаю Wake Lock для Termux..."
termux-wake-lock 2>/dev/null || echo "⚠️ termux-wake-lock недоступен (установите termux-tools)"
echo "✅ Готово. Сервер продолжит работать в фоне."
echo "ℹ️  Для отключения: termux-wake-unlock"
