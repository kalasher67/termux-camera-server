# AGENTS.md — инструкция для AI-агента по установке проекта на другой телефон

Это пошаговое руководство для AI-агента (OpenCode, Claude Code, Codex и т.п.),
который устанавливает **Termux Camera + Telegram** на другой Android-телефон.
Проект не требует npm-зависимостей: только Termux, Termux:API, Node.js и сам Android-телефон.

> Замени в командах плейсхолдеры:
> `<PHONE_IP>` — IP телефона в Wi-Fi (узнать: `bash ~/my-server/get-ip.sh`),
> `<ADB_SERIAL>` — серийный номер устройства из `adb devices`,
> `<BOT_TOKEN>` и `<CHAT_ID>` — данные Telegram-бота.

---

## 1. Что должно быть в комплекте

- `camera-server.js` — HTTP-сервер и Telegram-бот (чистый Node.js, без зависимостей).
- `index.html`, `app.js` — веб-интерфейс.
- `run-camera.sh` — главный установщик/запускатель для Termux.
- `stop-server.sh`, `get-ip.sh`, `autostart.sh`, `keep-screen-on.sh` и др. — вспомогательные скрипты.
- `README.md`, `ФИНАЛЬНАЯ-ИНСТРУКЦИЯ.md` — документация для человека.
- `apk/termux.apk`, `apk/termux-api.apk`, `apk/termux-boot.apk` — совместимые APK (есть в `install-kit`; в GitHub-архиве их нет).
- `boot-start-camera.sh` — шаблон скрипта для Termux:Boot.
- `AGENTS.md` — этот файл.

Если папки `apk/` нет, попроси пользователя скачать **совместимую пару** Termux + Termux:API
из F-Droid / GitHub Releases (не из Google Play: Play-версия Termux несовместима с Termux:API).

---

## 2. Требования к телефону

- Android 7+ (проверено на Android 14 / Xiaomi MIUI).
- Wi-Fi и интернет на телефоне (для `pkg install` и Telegram).
- Разрешение установки APK из файлового менеджера/ADB.
- **Не** используй Termux из Google Play вместе с Termux:API с GitHub/F-Droid — разные подписи.
  Если Play-версия Termux установлена, её нужно удалить.
- На MIUI/Xiaomi установка через ADB может падать с `INSTALL_FAILED_USER_RESTRICTED`.
  В этом случае не пытайся обойти систему: попроси пользователя включить
  «Настройки → Дополнительные настройки → Для разработчиков → Установка через USB»
  (и «Отладка по USB (настройки безопасности)»), либо установить APK вручную из файлового менеджера.

---

## 3. Установка APK

### Вариант A: через ADB (если разрешено)

```bash
adb devices
adb -s <ADB_SERIAL> install -r apk/termux.apk
adb -s <ADB_SERIAL> install -r apk/termux-api.apk
```

### Вариант B: вручную

Скопируй `termux.apk` и `termux-api.apk` на телефон (например, в `/sdcard/Download/`)
и попроси пользователя установить сначала `termux.apk`, затем `termux-api.apk`.

Проверка:

```bash
adb -s <ADB_SERIAL> shell pm list packages | grep -i termux
```

Должны быть `package:com.termux` и `package:com.termux.api`.

---

## 4. Скопировать проект на телефон

Скопируй содержимое папки проекта в `/sdcard/termux-server/`:

```bash
adb -s <ADB_SERIAL> shell mkdir -p /sdcard/termux-server
adb -s <ADB_SERIAL> push camera-server.js /sdcard/termux-server/
adb -s <ADB_SERIAL> push index.html /sdcard/termux-server/
adb -s <ADB_SERIAL> push app.js /sdcard/termux-server/
adb -s <ADB_SERIAL> push package.json /sdcard/termux-server/
# и остальные файлы: *.sh, README.md, ФИНАЛЬНАЯ-ИНСТРУКЦИЯ.md, AGENTS.md
```

Скрипты должны иметь LF-переводы строк (в репозитории они уже LF).
Если `adb push` на `/sdcard` недоступен, скопируй папку вручную через USB/файловый менеджер.

---

## 5. Первый запуск Termux и разрешения

1. Запусти Termux (или попроси пользователя открыть приложение):

   ```bash
   adb -s <ADB_SERIAL> shell am start -n com.termux/.app.TermuxActivity
   ```

   При первом запуске Termux распаковывает bootstrap — подожди 5–10 секунд.

2. Проверь доступ к памяти. Если через ADB доступно:

   ```bash
   adb -s <ADB_SERIAL> shell appops set com.termux MANAGE_EXTERNAL_STORAGE allow
   ```

   Иначе пользователь выполняет в Termux:

   ```bash
   termux-setup-storage
   ```

3. Проверь, что `/sdcard/termux-server/run-camera.sh` читается из Termux.

APK в `install-kit` — debug-сборка Termux, поэтому обычно доступен `run-as com.termux`.
Если `run-as com.termux id` работает, можно запускать команды без ручного ввода в Termux.
Если `run-as` возвращает `package not debuggable` (например, Play-версия) — не пытайся
обходить; попроси пользователя открыть Termux и выполнить команды вручную.

Пример запуска скрипта из ADB через `run-as` (создай временный sh-файл и запусти его):

```bash
#!/data/data/com.termux/files/usr/bin/bash
export HOME=/data/data/com.termux/files/home
export PREFIX=/data/data/com.termux/files/usr
export PATH=$PREFIX/bin:$PATH
export LD_LIBRARY_PATH=$PREFIX/lib
export TMPDIR=$PREFIX/tmp
export LANG=en_US.UTF-8
cd "$HOME" || exit 1
bash /sdcard/termux-server/run-camera.sh
```

```bash
adb -s <ADB_SERIAL> push start-termux.sh /data/local/tmp/start-termux.sh
adb -s <ADB_SERIAL> shell "run-as com.termux sh /data/local/tmp/start-termux.sh"
```

---

## 6. Установка и запуск сервера

В Termux (вручную или через `run-as`, см. выше):

```bash
bash /sdcard/termux-server/run-camera.sh
```

Что делает `run-camera.sh`:
1. Проверяет и при необходимости ставит `nodejs-lts`, `termux-api`, `procps` через `pkg`.
2. Копирует файлы в `~/my-server` (`$HOME/my-server`).
3. Останавливает старый экземпляр сервера.
4. Включает `termux-wake-lock`.
5. Запускает `node camera-server.js` в фоне (`nohup`), пишет PID в `server.pid`, лог в `server.log`.
6. Печатает локальный и сетевой URL (через `get-ip.sh`).

Если нужно запустить в текущем окне (для отладки): `bash /sdcard/termux-server/run-camera.sh --fg`.
Остановить: `bash ~/my-server/stop-server.sh` или `run-camera.sh --stop`.

Проверь лог:

```bash
adb -s <ADB_SERIAL> shell "run-as com.termux tail -n 30 /data/data/com.termux/files/home/my-server/server.log"
```

Ожидаемые строки: `Telegram-бот слушает команды` (если настроен Telegram),
`Камеры: 0=Задняя, 1=Передняя` (наличие камер зависит от телефона).

---

## 7. Проверка работы

### 7.1 Веб-интерфейс и авторизация

По умолчанию при первой установке:

- логин: **`admin`**
- пароль: **`admin`**

Без авторизации все маршруты (кроме `OPTIONS`) возвращают `401 Unauthorized`.

С компьютера в той же Wi-Fi сети:

```bash
curl -u admin:admin http://<PHONE_IP>:3000/api/status
curl -u admin:admin -o /dev/null -w "%{http_code}\n" http://<PHONE_IP>:3000/
curl -o /dev/null -w "%{http_code}\n" http://<PHONE_IP>:3000/api/status   # должно быть 401
```

На телефоне: `http://localhost:3000` (логин/пароль запросит браузер).

### 7.2 Камера

Первый вызов камеры может показать системное окно разрешения для **Termux:API**.
На MIUI команда `pm grant` из shell обычно запрещена — попроси пользователя нажать
«Разрешить», либо выдай разрешение вручную:
Настройки → Приложения → Termux:API → Разрешения → Камера → Разрешить.

Также можно попробовать через ADB:

```bash
adb -s <ADB_SERIAL> shell appops set com.termux.api CAMERA allow
```

Проверка камер:

```bash
curl -u admin:admin http://<PHONE_IP>:3000/api/cameras
curl -u admin:admin "http://<PHONE_IP>:3000/api/capture?telegram=0"
```

Успешный ответ снимка содержит `"success":true` и имя файла.
`termux-camera-photo` принимает файл как позиционный аргумент: `termux-camera-photo -c <id> <file>`
(флаг `-o` не использовать — сервер уже делает правильно).

Переключение камеры (`0` — задняя, `1` — передняя на большинстве телефонов):

```bash
curl -u admin:admin "http://<PHONE_IP>:3000/api/camera?value=1"
```

### 7.3 Live онлайн (MJPEG)

```bash
curl -u admin:admin http://<PHONE_IP>:3000/api/live/start
curl -u admin:admin --max-time 6 -o /tmp/stream.bin http://<PHONE_IP>:3000/api/stream
curl -u admin:admin http://<PHONE_IP>:3000/api/live/stop
```

В браузере: открыть интерфейс → выбрать камеру → **🔴 Live**. Поток обновляется примерно
каждые 2 секунды (ограничение `termux-camera-photo`), в Telegram фото уходят каждые 5 секунд.
Не обещай пользователю 30 fps.

---

## 8. Настройка Telegram (по желанию)

1. Пользователь создаёт бота у **@BotFather** и присылает **Bot Token**.
2. **Chat ID** — числовой ID из **@userinfobot** (или через `getUpdates` до настройки токена).
3. Пользователь обязательно открывает своего бота в Telegram и нажимает **Start**.
4. Настроить через веб-интерфейс (панель **🤖 Telegram**) или API:

```bash
# JSON-файл с токеном и chat id (не выводи секреты в логи!)
cat > /tmp/tg.json <<'EOF'
{"token":"<BOT_TOKEN>","chat":"<CHAT_ID>"}
EOF
curl -u admin:admin -X POST -H "Content-Type: application/json" \
  --data-binary @/tmp/tg.json http://<PHONE_IP>:3000/api/telegram/config
curl -u admin:admin http://<PHONE_IP>:3000/api/telegram/test
```

Проверка: `{"success":true}` — тестовое сообщение пришло в чат.
Бот принимает команды только из чата, совпадающего с `chatId` в `config.json`.

Команды/кнопки бота: `/start` (Live), `/stop`, `/photo`, `/back`, `/front`, `/status`, `/menu`.
Live-режим из бота шлёт фото в чат каждые 5 секунд; веб-интерфейс показывает тот же Live-поток.

**Безопасность:** не публикуй `~/my-server/config.json` и не выводи `botToken`/`chatId`
в чат/лог. Файл хранится с правами `600`.

---

## 9. Сменить пароль веб-интерфейса

Сразу после первого входа попроси пользователя сменить `admin/admin`:
панель **🔐 Сменить пароль** в веб-интерфейсе (текущий пароль, новый минимум 6 символов).

Или через API (см. также `POST /api/auth/password` с JSON `{"current":"admin","next":"<NEW_PASS>"}`):

```bash
curl -u admin:admin -X POST -H "Content-Type: application/json" \
  -d '{"current":"admin","next":"<NEW_PASS>"}' \
  http://<PHONE_IP>:3000/api/auth/password
```

После смены пароля браузер попросит войти заново с новым паролем.

---

## 10. Чтобы сервер не останавливался (Xiaomi/MIUI и др.)

- Настройки → Приложения → **Termux** → Батарея → **Без ограничений**.
- То же для **Termux:API**.
- Разрешить **Автозапуск** для Termux.
- `termux-wake-lock` уже включается в `run-camera.sh`.
- Через ADB (если разрешено):

```bash
adb -s <ADB_SERIAL> shell cmd deviceidle whitelist +com.termux
adb -s <ADB_SERIAL> shell cmd deviceidle whitelist +com.termux.api
adb -s <ADB_SERIAL> shell appops set com.termux RUN_IN_BACKGROUND allow
adb -s <ADB_SERIAL> shell appops set com.termux.api RUN_IN_BACKGROUND allow
```

- Автозапуск сервера при открытии Termux (добавить в `~/.bashrc`):

```bash
echo 'bash ~/my-server/autostart.sh 2>/dev/null' >> ~/.bashrc
```

- Автозапуск при **включении телефона** — через addon **Termux:Boot**:
  1. Установить `apk/termux-boot.apk` (та же debug-подпись, что у Termux/Termux:API),
     один раз открыть приложение Termux:Boot (обязательно для boot-receiver).
  2. Скопировать готовый скрипт:
     ```bash
     mkdir -p ~/.termux/boot
     cp ~/my-server/boot-start-camera.sh ~/.termux/boot/start-camera.sh
     chmod 700 ~/.termux/boot/start-camera.sh
     ```
  3. Разрешить Termux:Boot автозапуск и работу в фоне. Через ADB:
     ```bash
     adb -s <ADB_SERIAL> shell cmd deviceidle whitelist +com.termux.boot
     adb -s <ADB_SERIAL> shell appops set com.termux.boot RUN_IN_BACKGROUND allow
     adb -s <ADB_SERIAL> shell appops set com.termux.boot RUN_ANY_IN_BACKGROUND allow
     adb -s <ADB_SERIAL> shell am start -n com.termux.boot/.BootActivity
     ```
  4. Перезагрузить телефон и проверить: через ~20 секунд после `sys.boot_completed=1`
     должен появиться один процесс `node camera-server.js`, а в `~/my-server/boot.log` —
     строка `Сервер запущен`.
  - На MIUI установка APK через ADB может быть заблокирована (`INSTALL_FAILED_USER_RESTRICTED`) —
    попроси пользователя установить `termux-boot.apk` вручную из файлового менеджера.
  - В `boot-start-camera.sh` `termux-wake-lock` вызывается до `sleep 20`, чтобы телефон не уснул.

- **Камера и MIUI:** Android/MIUI блокирует камеру, если экран выключен или Termux ни разу
  не открывался после перезагрузки (`Camera disabled by policy`). Поэтому:
  - в «Для разработчиков» включите **«Не выключать экран»** и держите телефон на зарядке;
  - после перезагрузки один раз откройте Termux (и не закрывайте его) — тогда камера, снимки,
    движение и Live работают в фоне.
- `termux-wake-lock` держит процесс, но не экран. Чтобы экран не гас — открыть интерфейс
  и нажать **🔆 Не гасить экран** (Screen Wake Lock, лучше на `http://localhost:3000`).

---

## 11. Частые проблемы

| Симптом | Решение |
|---|---|
| `INSTALL_FAILED_USER_RESTRICTED` при `adb install` | MIUI блокирует ADB-установку: включить «Установка через USB» / «Отладка по USB (настройки безопасности)» или установить APK вручную |
| `SecurityException: Injecting input events` | ADB не может нажимать за пользователя; попроси пользователя подтвердить разрешение/диалог вручную |
| `pm grant ... GRANT_RUNTIME_PERMISSIONS` | На MIUI shell не может выдавать runtime-разрешения; пользователь выдаёт «Камера» для Termux:API вручную |
| `termux-camera-photo: inaccessible or not found` | Не установлен пакет `termux-api` или приложение Termux:API; `pkg install -y termux-api` + установить APK |
| Камера не создаёт снимок | Проверить разрешение «Камера» у Termux:API; камера не занята другим приложением |
| `EADDRINUSE` / порт 3000 занят | `bash ~/my-server/stop-server.sh`, затем снова `run-camera.sh` |
| Telegram `Unauthorized` | Неверный/неполный Bot Token — скопировать заново из @BotFather |
| Telegram `chat not found` | Неверный Chat ID или пользователь не нажал Start у бота |
| `401 Unauthorized` в браузере/curl | Нужен Basic Auth: `admin` / пароль из `config.json` (по умолчанию `admin`) |
| Live не открывается | Сначала `POST/GET /api/live/start`, затем `/api/stream`; проверь `live:true` в `/api/status` |
| Телефон усыпляет сервер | Отключить оптимизацию батареи, разрешить автозапуск, проверить wake lock |

---

## 12. Публикация в GitHub — правила безопасности

- В репозиторий **не должны** попадать:
  - `config.json` (там `botToken`, `chatId`, `webPassword`),
  - `photos/`, `server.log`, `server.pid`,
  - APK-файлы (лучше прикреплять в GitHub Releases, а не коммитить).
- В проекте уже есть `.gitignore`, который исключает эти файлы.
- Публикуй исходники из папки проекта/архива `termux-camera-server-github.zip`,
  а **не** папку `~/my-server` с телефона.
- Не печатай токены и пароли в логах и итоговых сообщениях.

---

## 13. Чек-лист готовности

- [ ] `pm list packages` содержит `com.termux` и `com.termux.api`.
- [ ] Termux:API имеет разрешение «Камера».
- [ ] `bash /sdcard/termux-server/run-camera.sh` завершился строкой «Сервер запущен».
- [ ] `http://<PHONE_IP>:3000/` открывается с логином `admin` / `admin`.
- [ ] Без пароля `/api/status` возвращает `401`.
- [ ] `/api/camera?value=1` и `/api/capture` работают (снимок создаётся).
- [ ] `/api/live/start` + `/api/stream` отдают JPEG-кадры.
- [ ] (Опционально) Telegram: `/api/telegram/config` + `/api/telegram/test` → `success:true`.
- [ ] Пароль веб-интерфейса сменён пользователем.
- [ ] Настроены батарея/автозапуск MIUI и `~/.bashrc` (автозапуск при открытии Termux).
