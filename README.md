# 📹 Termux Camera + Telegram

Камера наблюдения на старом Android-телефоне через Termux: веб-интерфейс, снимки,
выбор задней/передней камеры, Live-режим с онлайн-просмотром в браузере (MJPEG-поток,
кадр примерно каждые 2 секунды), обнаружение движения и отправка фото в Telegram.
Работает на чистом Node.js **без npm-зависимостей**.

---

## 🇬🇧 English Overview

**Termux Camera + Telegram** turns an old Android phone into a self-hosted LAN security camera.
It runs entirely inside Termux with plain Node.js and has **zero npm dependencies**.

### Features

- 📹 **Live online view** — MJPEG stream in the browser (`/api/stream`), refreshed roughly every
  2 seconds (limited by `termux-camera-photo` on the phone).
- 📷 **Front / back camera switch** — select the active camera in the web UI or from Telegram;
  the choice is saved in `config.json`.
- 🖼️ **Snapshots and gallery** — one-tap capture, newest-first gallery, automatic cleanup
  (up to 200 photos by default).
- 🕵️ **Motion detection** — lightweight JPEG-size heuristic with an adjustable threshold;
  motion photos can be sent to Telegram automatically.
- 🤖 **Telegram bot** — incoming commands and inline buttons: start/stop Live, take a photo,
  switch cameras, show status. Bot only accepts commands from the configured Chat ID.
- 🔐 **Password protection** — the entire web UI, photos, MJPEG stream and `/api/*` endpoints
  are protected with HTTP Basic Auth. First-run credentials: **`admin` / `admin`**.
  The password can be changed in the UI.
- 🔋 **Background reliability** — Termux wake lock, autostart helper for Termux, and a
  `termux-wake-lock` integration; a mobile-friendly dark UI with an optional Screen Wake Lock button.
- 🧩 **Zero npm dependencies** — only Node.js built-in modules (`http`, `https`, `fs`, `os`,
  `crypto`, `child_process`).

### Requirements

1. **Termux** and **Termux:API** installed from the **same source** (both from F-Droid/GitHub
   Releases, or the compatible APKs attached to the GitHub Releases page).
   Termux from Google Play is **not compatible** with GitHub/F-Droid Termux:API builds.
2. Camera permission granted to **Termux:API**.
3. Battery optimization disabled for Termux (and Termux:API), especially on Xiaomi/MIUI.
4. Internet access on the phone for `pkg install` (Node.js is installed by the setup script).

### Quick install

```bash
termux-setup-storage
bash /sdcard/termux-server/run-camera.sh
```

The script installs `nodejs-lts`, `termux-api` and `procps` if needed, copies the app to
`~/my-server`, enables the Termux wake lock and starts the server in the background.

Open **http://localhost:3000** on the phone, or **`http://<PHONE_IP>:3000`** from another device
on the same Wi-Fi network. Log in with **`admin` / `admin`** and change the password in the
**🔐 Сменить пароль** panel.

### Telegram bot

1. Create a bot with **@BotFather** and copy the Bot Token.
2. Get your numeric Chat ID from **@userinfobot**.
3. Open your bot in Telegram and press **Start**.
4. In the web UI open **🤖 Telegram**, paste Token and Chat ID, save and test.

Bot commands: `/start` (start Live), `/stop`, `/photo`, `/back`, `/front`, `/status`, `/menu`, `/help`.
The bot also provides inline buttons for all of these actions.

### Security notes

- Default login is `admin` / `admin` — change it immediately after the first login.
- HTTP Basic Auth does not encrypt traffic: use the app only on a trusted local network and
  never expose port `3000` to the public internet (use a VPN/SSH tunnel for remote access).
- Secrets (`botToken`, `chatId`, `webPassword`) live only in `~/my-server/config.json`
  with mode `0600`; this file is ignored by git and never committed.
- For AI agents installing the project on another phone, use **`AGENTS.md`** in the repository root.

---

## ✅ Требования

1. **Termux** и **Termux:API** — обязательно из **одного источника**:
   - либо оба из F-Droid / GitHub Releases (совместимые APK `termux.apk` и `termux-api.apk` лежат в папке `apk/` установочного комплекта или в GitHub Releases);
   - либо оба из Google Play (но Termux:API там нет).
   
   ⚠️ Termux из Google Play **несовместим** с Termux:API с GitHub/F-Droid (разные подписи).
   Если установлен Termux из Play Store — удалите его и поставьте `apk/termux.apk`,
   затем `apk/termux-api.apk`.

2. После установки **Termux:API** выдайте ему разрешение **Камера**
   (Системные настройки → Приложения → Termux:API → Разрешения → Камера → Разрешить).
   Можно также открыть Termux:API и разрешить доступ при первом запросе.

3. Отключите оптимизацию батареи для **Termux** и **Termux:API**, разрешите автозапуск
   (особенно важно на Xiaomi/MIUI).

---

## 📦 Установка на другой телефон

1. Скопируйте папку проекта (или распакуйте `termux-camera-server-install-kit.zip`) на телефон
   в `/sdcard/termux-server/` (например, через USB/ADB или скачайте архив прямо на телефоне).
2. Установите `apk/termux.apk`, затем `apk/termux-api.apk` (разрешите установку из этого источника).
3. Выдайте **Termux:API** разрешение **Камера**.
4. Откройте Termux, выполните:
   ```bash
   termux-setup-storage
   bash /sdcard/termux-server/run-camera.sh
   ```
5. Откройте `http://localhost:3000` (или `http://<IP-телефона>:3000` с ПК) и войдите:
   логин **`admin`**, пароль **`admin`**. Сразу смените пароль в панели **🔐 Сменить пароль**.

Telegram на новом телефоне настраивается заново (свой Bot Token / Chat ID) — см. раздел ниже.

🤖 Если установку выполняет AI-агент, передай ему файл **`AGENTS.md`** из корня проекта —
там пошаговая инструкция с командами ADB/Termux, проверками и правилами безопасности.

---

## 🚀 Быстрый старт

Файлы проекта скопированы на телефон в `/sdcard/termux-server/`.
В Termux выполните:

```bash
# один раз — дать доступ к памяти телефона (появится системное окно)
termux-setup-storage

# установка зависимостей + запуск сервера в фоне
bash /sdcard/termux-server/run-camera.sh
```

Скрипт сам:
- установит `nodejs-lts`, `termux-api`, `procps` (если их нет);
- скопирует файлы в `~/my-server`;
- включит Wake Lock (`termux-wake-lock`);
- запустит сервер в фоне, лог — `~/my-server/server.log`.

Откройте в браузере телефона: **http://localhost:3000**
С другого устройства в той же Wi-Fi сети: **http://<IP-телефона>:3000**
(узнать IP: `bash ~/my-server/get-ip.sh`).

### Управление сервером

```bash
bash ~/my-server/run-camera.sh          # запустить/перезапустить в фоне
bash ~/my-server/run-camera.sh --fg     # запустить в текущем окне (Ctrl+C — стоп)
bash ~/my-server/stop-server.sh         # остановить
tail -f ~/my-server/server.log          # смотреть лог
```

### Автозапуск при включении телефона (Termux:Boot)

Сам Termux не умеет стартовать при загрузке Android — для этого нужен официальный addon
**Termux:Boot** (`apk/termux-boot.apk` в install-kit / GitHub Releases).

1. Установи `termux-boot.apk` (подпись совместима с Termux и Termux:API) и **один раз открой**
   приложение Termux:Boot (это обязательно, иначе Android не разрешит ему boot-receiver).
2. Скопируй готовый скрипт в `~/.termux/boot/`:

```bash
mkdir -p ~/.termux/boot
cp ~/my-server/boot-start-camera.sh ~/.termux/boot/start-camera.sh
chmod 700 ~/.termux/boot/start-camera.sh
```

3. Разреши Termux:Boot автозапуск и работу в фоне (Настройки → Приложения → Termux:Boot →
   Батарея → Без ограничений; Автозапуск → разрешить).
4. Перезагрузи телефон. Скрипт через 20 секунд после загрузки сам запустит `run-camera.sh`;
   лог загрузки — `~/my-server/boot.log`.

### Автозапуск при открытии Termux

```bash
echo 'bash ~/my-server/autostart.sh' >> ~/.bashrc
```

Теперь сервер будет подниматься сам при каждом открытии Termux (в фоне, без бесконечного цикла).

---

### 🔐 Пароль на веб-интерфейс

Веб-интерфейс, фото, MJPEG-поток и все `/api/*` защищены **HTTP Basic Auth**.
При открытии `http://<IP>:3000` браузер запросит логин и пароль (один раз на сессию браузера).

- Логин и пароль по умолчанию при первой установке: **`admin` / `admin`**
  (логин меняется через `WEB_USER`, пароль — через `WEB_PASSWORD`).
- Пароль хранится в `~/my-server/config.json` (права `600`, поле `webPassword`).
  Переменные окружения `WEB_USER` / `WEB_PASSWORD` имеют приоритет.
- Обязательно смените пароль после первого входа: панель **🔐 Сменить пароль** →
  текущий пароль, новый пароль (минимум 6 символов), подтверждение → **💾 Сменить пароль**.
  После смены браузер попросит войти заново с новым паролем.
- Пример запроса с паролем:

```bash
curl -u admin:ВАШ_ПАРОЛЬ http://localhost:3000/api/status
```

⚠️ HTTP Basic Auth передаёт пароль в base64 без шифрования — используйте только в доверенной
домашней Wi-Fi сети и не открывайте порт 3000 в интернет (для внешнего доступа — VPN/SSH-туннель).

---

## 🤖 Настройка Telegram

1. В Telegram создайте бота через **@BotFather** → `/newbot` → скопируйте **Bot Token**
   (выглядит как `123456789:AAH...`).
2. Узнайте свой **Chat ID** через **@userinfobot** (или отправьте боту сообщение и посмотрите
   `getUpdates`).
3. Откройте веб-интерфейс → разверните панель **🤖 Telegram** → вставьте Token и Chat ID → **💾 Сохранить**.
4. Нажмите **📨 Тест** — в Telegram должно прийти тестовое сообщение.

Настройки сохраняются в `~/my-server/config.json` (права `600`) и переживают перезапуск.

- Кнопка **📤 В Telegram** — снимок + отправка в чат.
- При **движении** (если Telegram настроен) фото автоматически уходит в чат.

### 📷 Выбор камеры и Live онлайн

- В веб-интерфейсе под кнопками есть переключатель **Задняя / Передняя**.
  Выбранная камера сохраняется в `config.json` и используется для снимков, Live и команд бота.
- Кнопка **🔴 Live** включает серверный Live-режим: в просмотрщике открывается
  онлайн-поток `/api/stream` (MJPEG, обновление примерно каждые 2 секунды — быстрее
  `termux-camera-photo` на этой прошивке не успевает). В углу горит красный значок **● LIVE**.
- Смотреть можно с любого устройства в той же Wi-Fi сети: открой `http://<IP-телефона>:3000`,
  выбери камеру и нажми **🔴 Live** (Chrome/Edge/Firefox).
- Пока Live включён, кадры в галерею и в Telegram сохраняются каждые 5 секунд
  (настраивается `LIVE_SAVE_INTERVAL_MS`), а сам поток идёт чаще (`LIVE_INTERVAL_MS`, по умолчанию 2000 мс).
- Переключение камеры во время Live применяется со следующего кадра.

### Управление камерой из Telegram-бота

Сервер сам слушает команды и кнопки бота (только из чата, указанного в **Chat ID**).
В чате есть кнопки: **▶️ Старт**, **⏹ Стоп**, **📸 Снимок**, **📊 Статус**,
**📷 Задняя / 🤳 Передняя** (активная камера отмечена ✅), **❓ Помощь**.

| Команда | Действие |
|---------|----------|
| `/start` | ▶️ Запустить камеру (Live): фото в чат каждые 5 сек + онлайн-поток в веб-интерфейсе |
| `/stop` | ⏹ Остановить камеру (Live); сервер и бот продолжают работать |
| `/photo` | 📸 Сделать один снимок и прислать в чат |
| `/back` | 📷 Переключить на заднюю камеру |
| `/front` | 🤳 Переключить на переднюю камеру |
| `/status` | 📊 Статус и панель с кнопками |
| `/menu` | 📋 Показать панель с кнопками |
| `/help` | ❓ Список команд |

Интервал Live-камеры: `LIVE_INTERVAL_MS` (мс, по умолчанию 2000), интервал сохранения/отправки
в Telegram: `LIVE_SAVE_INTERVAL_MS` (мс, по умолчанию 5000). Кнопка **🔴 Live** в веб-интерфейсе
управляет тем же серверным Live-режимом, поэтому состояние и выбранная камера синхронизированы с ботом.

---

## 🕵️ Обнаружение движения

Движение определяется сравнением размера нового JPEG с предыдущим снимком (упрощённая
эвристика без тяжёлых библиотек — бесплатна по ресурсам, но не идеальна: срабатывает при
заметном изменении кадра, например при появлении человека или смене освещения). Порог
настраивается в интерфейсе (1–60%, по умолчанию 20%) или через `/api/motion/threshold`
и сохраняется в `config.json`.

- Меньше порог — чувствительнее; больше — стабильнее.
- Это не детектор по пикселям: если нужна точная детекция, используйте внешнюю обработку.

---

## 🔋 Чтобы сервер не останавливался (Xiaomi/MIUI)

1. Настройки → Приложения → **Termux** → Батарея → **Без ограничений** (No restrictions).
2. То же для **Termux:API**.
3. Настройки → Приложения → Termux → Автозапуск → разрешить.
4. В Termux: `termux-wake-lock` (скрипт запуска делает это сам; отключить — `termux-wake-unlock`).
5. Экран: Wake Lock держит процесс, но не экран. Чтобы экран не гас, откройте
   `http://localhost:3000` в браузере и нажмите **🔆 Не гасить экран**
   (Screen Wake Lock API работает на `localhost`).
6. При выключении экрана камера тоже должна работать, но некоторые прошивки MIUI
   ограничивают камеру в фоне — проверьте на своём устройстве.
   **На Xiaomi/MIUI камера блокируется при выключенном экране или если Termux не открыт после
   перезагрузки (`Camera disabled by policy`).** Включите в «Для разработчиков» пункт
   **«Не выключать экран»** (телефон на зарядке) и после перезагрузки один раз откройте Termux.

---

## 🌐 API

| Метод | Endpoint | Описание |
|-------|----------|----------|
| GET | `/api/capture` | Сделать снимок (параметры: `camera=0`, `telegram=1`) |
| GET | `/api/photo` | Последнее фото (JPEG) |
| GET | `/api/photos` | Список фото (новые сначала) |
| GET | `/photos/<file>` | Конкретное фото |
| GET | `/api/status` | Статус: фото, камера, Live-режим, движение, Telegram, uptime |
| GET | `/api/cameras` | Список камер (id, facing, label) и выбранная |
| GET/POST | `/api/camera?value=1` | Выбрать камеру (`0` — задняя, `1` — передняя) |
| GET | `/api/stream` | MJPEG-поток Live (только когда Live включён) |
| GET/POST | `/api/live/start` | Запустить серверный Live (параметр `telegram=1` — слать фото в TG) |
| GET/POST | `/api/live/stop` | Остановить серверный Live |
| GET/POST | `/api/clear` | Удалить все фото и сбросить счётчики |
| GET | `/api/telegram/status` | Статус Telegram (без токена) |
| GET | `/api/telegram/config?token=X&chat=Y` или POST JSON | Настроить Telegram |
| GET | `/api/telegram/test` | Отправить тестовое сообщение |
| GET | `/api/motion/status` | Статус движения |
| GET | `/api/motion/threshold?value=20` | Порог движения (0–100) |
| GET | `/api/ip` | IP и адрес сервера в сети |
| POST | `/api/auth/password` | Сменить пароль веб-интерфейса (JSON: `current`, `next`) |

> Все маршруты (кроме `OPTIONS`) требуют HTTP Basic Auth: по умолчанию логин `admin`, пароль `admin` (смените после первого входа).

Пример:

```bash
curl -u admin:ПАРОЛЬ http://localhost:3000/api/capture
curl -u admin:ПАРОЛЬ "http://localhost:3000/api/capture?telegram=1"
curl -u admin:ПАРОЛЬ -o stream.mjpg http://localhost:3000/api/stream
```

---

## 📁 Файлы

| Файл | Назначение |
|------|-----------|
| `camera-server.js` | Сервер (Node.js, без зависимостей) |
| `index.html` | Веб-интерфейс |
| `app.js` | Логика интерфейса |
| `package.json` | Метаданные проекта (зависимостей нет) |
| `run-camera.sh` | Установка + запуск (основной скрипт) |
| `stop-server.sh` | Остановить сервер |
| `get-ip.sh` | Показать адрес сервера в Wi-Fi |
| `autostart.sh` | Автозапуск при открытии Termux |
| `boot-start-camera.sh` | Шаблон скрипта для Termux:Boot (автозапуск при включении телефона) |
| `keep-screen-on.sh` | Wake Lock вручную |
| `setup-server.sh` | Установка зависимостей и запуск |
| `start-server.sh` | Запуск сервера в текущем окне |
| `run.sh` | Псевдоним для `run-camera.sh` |
| `termux.apk`, `termux-api.apk` | Совместимая пара APK (GitHub debug) |
| `README.md` | Эта инструкция |
| `ФИНАЛЬНАЯ-ИНСТРУКЦИЯ.md` | Короткая инструкция по установке на телефон |
| `AGENTS.md` | Пошаговая инструкция для AI-агента (установка на другой телефон, проверка, безопасность) |

---

## 🛠️ Если что-то не работает

| Проблема | Решение |
|----------|---------|
| `Camera unavailable` / `termux-camera-photo не найден` | `pkg install -y termux-api` и установите приложение **Termux:API** (совместимое с Termux). |
| Камера не создала снимок | Выдайте Termux:API разрешение **Камера**; закройте другие приложения с камерой; проверьте `termux-camera-info`. |
| `Permission denied` при записи в `/sdcard` | Выполните `termux-setup-storage` и разрешите доступ. |
| `port 3000 already in use` | `bash ~/my-server/stop-server.sh` или убейте старый процесс. |
| Telegram `401 Unauthorized` | Неверный Bot Token — скопируйте заново от @BotFather. |
| Telegram `400 Bad Request: chat not found` | Неверный Chat ID или вы не написали боту `/start` первым. |
| Сервер не стартует | `tail -n 50 ~/my-server/server.log` — там причина. |
| Терминал закрывается при `autostart.sh` | Используйте версию из этой папки (без бесконечного цикла). |
| Ничего не открывается с другого устройства | Телефон и устройство в одной Wi-Fi сети; IP из `get-ip.sh`; проверьте, что сервер слушает `0.0.0.0:3000`. |

---

## 🔒 Безопасность

- У сервера **нет пароля** — он доступен любому в вашей локальной сети.
  Не пробрасывайте порт 3000 в интернет.
- Token бота хранится в `~/my-server/config.json` с правами `600` и не отдаётся через API.
- Не разворачивайте панель Telegram на чужих глазах и не публикуйте Token.

---

## Полезные команды Termux

| Команда | Описание |
|---------|----------|
| `pkg install <пакет>` | Установить пакет |
| `pkg update` | Обновить список пакетов |
| `termux-setup-storage` | Доступ к памяти телефона |
| `termux-wake-lock` / `termux-wake-unlock` | Включить/выключить Wake Lock |
| `termux-camera-info` | Список камер (id: 0 — основная, 1 — фронтальная и т.д.) |
