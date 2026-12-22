#!/usr/bin/env node
'use strict';

/**
 * Termux Camera + Telegram server
 * Zero dependencies — works with plain Node.js (>= 16) on Termux.
 *
 * Запуск: node camera-server.js
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const https = require('https');
const crypto = require('crypto');
const { execFile } = require('child_process');

const PORT = parseInt(process.env.PORT || '3000', 10);
const HOST = process.env.HOST || '0.0.0.0';
const BASE_DIR = __dirname;
const PHOTO_DIR = path.join(BASE_DIR, 'photos');
const CONFIG_FILE = path.join(BASE_DIR, 'config.json');
const MAX_PHOTOS = Math.max(10, parseInt(process.env.MAX_PHOTOS || '200', 10) || 200);
const MOTION_THRESHOLD_DEFAULT = 20;
// Частота кадров Live-потока (реальное время, ограничено скоростью termux-camera-photo ~2 сек)
const LIVE_INTERVAL_MS = clampInt(parseInt(process.env.LIVE_INTERVAL_MS || '2000', 10) || 2000, 1000, 60000);
// Как часто Live-режим сохраняет снимок в галерею и отправляет его в Telegram
const LIVE_SAVE_INTERVAL_MS = clampInt(parseInt(process.env.LIVE_SAVE_INTERVAL_MS || '5000', 10) || 5000, 1000, 600000);

const DEFAULT_CAMERAS = [
    { id: '0', facing: 'back', label: 'Задняя' },
    { id: '1', facing: 'front', label: 'Передняя' },
];

fs.mkdirSync(PHOTO_DIR, { recursive: true });

// ---------------------------------------------------------------------------
// Состояние
// ---------------------------------------------------------------------------

const state = {
    lastPhoto: null,
    prevPhoto: null,
    photoNumber: 0,
    captureSeq: 0,
    motionDetected: false,
    motionPercent: 0,
    motionCount: 0,
    telegramSentCount: 0,
    motionThreshold: clampInt(parseInt(process.env.MOTION_THRESHOLD || MOTION_THRESHOLD_DEFAULT, 10), 0, 100),
    cameraId: '0',
    cameras: DEFAULT_CAMERAS.slice(),
    live: false,
    liveSendToTg: false,
    liveStartedBy: null,
    liveIntervalMs: LIVE_INTERVAL_MS,
    liveSaveIntervalMs: LIVE_SAVE_INTERVAL_MS,
};

const telegram = {
    botToken: process.env.TG_BOT_TOKEN || '',
    chatId: process.env.TG_CHAT_ID || '',
};

const webAuth = {
    user: process.env.WEB_USER || 'admin',
    password: process.env.WEB_PASSWORD || 'admin',
};

function ensureWebPassword() {
    if (!webAuth.password) {
        webAuth.password = 'admin';
        saveConfig();
        console.log('🔐 Пароль веб-интерфейса по умолчанию: admin (логин: ' + webAuth.user + ')');
    }
}

function safeEqual(a, b) {
    const ha = crypto.createHash('sha256').update(String(a)).digest();
    const hb = crypto.createHash('sha256').update(String(b)).digest();
    return crypto.timingSafeEqual(ha, hb);
}

function checkWebAuth(req) {
    if (!webAuth.password) return true;
    const header = req.headers && req.headers.authorization;
    if (!header || !/^Basic\s+/i.test(header)) return false;
    let decoded;
    try {
        decoded = Buffer.from(header.replace(/^Basic\s+/i, '').trim(), 'base64').toString('utf8');
    } catch (_) {
        return false;
    }
    const idx = decoded.indexOf(':');
    if (idx < 0) return false;
    const user = decoded.slice(0, idx);
    const pass = decoded.slice(idx + 1);
    return safeEqual(user, webAuth.user) && safeEqual(pass, webAuth.password);
}

function sendUnauthorized(res, pathname) {
    res.setHeader('WWW-Authenticate', 'Basic realm="Termux Camera", charset="UTF-8"');
    if (String(pathname || '').startsWith('/api/')) {
        sendJson(res, 401, { success: false, error: 'Требуется авторизация' });
    } else {
        sendText(res, 401, 'Требуется авторизация');
    }
}

function clampInt(value, min, max) {
    if (!Number.isFinite(value)) return min;
    return Math.max(min, Math.min(max, Math.round(value)));
}

function telegramEnabled() {
    return !!(telegram.botToken && telegram.chatId);
}

function friendlyTelegramError(err) {
    const s = String(err || 'Ошибка Telegram');
    if (/unauthorized/i.test(s)) {
        return 'Неверный Bot Token (Telegram ответил Unauthorized). Скопируйте токен заново из @BotFather.';
    }
    if (/chat not found/i.test(s)) {
        return 'Chat ID не найден. Откройте своего бота в Telegram и нажмите Start, затем проверьте Chat ID.';
    }
    if (/bot was blocked/i.test(s)) {
        return 'Бот заблокирован. Разблокируйте его в Telegram.';
    }
    if (/timeout|таймаут/i.test(s)) {
        return 'Telegram не отвечает (таймаут). Проверьте интернет на телефоне.';
    }
    return s;
}

// ---------------------------------------------------------------------------
// Telegram Bot: приём команд (/start, /stop, /photo, /status, /help)
// ---------------------------------------------------------------------------

const BOT_HELP_TEXT =
    'Управление камерой:\n' +
    '/start — ▶️ запустить камеру (Live, фото в чат каждые ' + formatInterval(LIVE_SAVE_INTERVAL_MS) + ')\n' +
    '/stop — ⏹ остановить камеру (Live)\n' +
    '/photo — 📸 сделать один снимок и прислать сюда\n' +
    '/back — 📷 переключить на заднюю камеру\n' +
    '/front — 🤳 переключить на переднюю камеру\n' +
    '/status — 📊 статус камеры\n' +
    '/menu — 📋 показать кнопки управления\n' +
    '/help — ❓ эта справка\n\n' +
    'Также можно нажимать кнопки под сообщением с панелью управления.';

function botKeyboard() {
    const cams = Array.isArray(state.cameras) && state.cameras.length ? state.cameras : DEFAULT_CAMERAS;
    const camButtons = cams.map((cam) => {
        const id = String(cam.id);
        const active = id === String(state.cameraId);
        const icon = /front/i.test(String(cam.facing || '')) ? '🤳' : '📷';
        return {
            text: (active ? '✅ ' : '') + icon + ' ' + (cam.label || ('Камера ' + id)),
            callback_data: 'cam_' + id,
        };
    });
    const rows = [
        [
            { text: '▶️ Старт', callback_data: 'live_start' },
            { text: '⏹ Стоп', callback_data: 'live_stop' },
        ],
        [
            { text: '📸 Снимок', callback_data: 'photo' },
            { text: '📊 Статус', callback_data: 'status' },
        ],
    ];
    for (let i = 0; i < camButtons.length; i += 2) {
        rows.push(camButtons.slice(i, i + 2));
    }
    rows.push([{ text: '❓ Помощь', callback_data: 'help' }]);
    return { inline_keyboard: rows };
}

let tgPollGen = 0;
let tgPollToken = '';

function formatInterval(ms) {
    return Math.max(1, Math.round(ms / 1000)) + ' сек';
}

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Универсальный вызов Telegram Bot API для конкретного токена.
 * Возвращает распарсенный JSON или { ok: false, error }.
 */
function telegramApiForToken(token, method, params, timeoutMs) {
    return new Promise((resolve) => {
        let finished = false;
        const finish = (result) => {
            if (finished) return;
            finished = true;
            resolve(result);
        };

        const body = JSON.stringify(params || {});
        let req;
        try {
            req = https.request('https://api.telegram.org/bot' + token + '/' + method, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Content-Length': Buffer.byteLength(body),
                },
            }, (res) => {
                let data = '';
                res.setEncoding('utf8');
                res.on('data', (chunk) => { data += chunk; });
                res.on('end', () => {
                    let parsed = null;
                    try { parsed = JSON.parse(data); } catch (_) { /* ignore */ }
                    if (parsed && typeof parsed === 'object') finish(parsed);
                    else finish({ ok: false, status: res.statusCode, description: 'HTTP ' + res.statusCode, error: 'Некорректный ответ Telegram' });
                });
                res.on('error', (err) => finish({ ok: false, error: err.message }));
            });
        } catch (err) {
            finish({ ok: false, error: err.message });
            return;
        }

        req.setTimeout(timeoutMs || 30000, () => {
            req.destroy(new Error('Таймаут Telegram'));
        });
        req.on('error', (err) => finish({ ok: false, error: err.message }));
        req.end(body);
    });
}

function ensureTelegramPolling() {
    const token = telegram.botToken;
    if (!token) return;
    if (tgPollToken === token && tgPollGen > 0) return;

    tgPollToken = token;
    const gen = ++tgPollGen;
    runTelegramPolling(gen, token);
}

async function runTelegramPolling(gen, token) {
    const active = () => gen === tgPollGen && token === telegram.botToken && !!telegram.botToken;

    try {
        const me = await telegramApiForToken(token, 'getMe', {}, 15000);
        if (me && me.ok && me.result && active()) {
            console.log('🤖 Telegram-бот слушает команды: @' + me.result.username);
        }
    } catch (_) { /* ignore */ }

    // Меню команд в Telegram (не критично, если не удалось).
    telegramApiForToken(token, 'setMyCommands', {
        commands: [
            { command: 'start', description: '▶️ Запустить камеру (Live)' },
            { command: 'stop', description: '⏹ Остановить камеру' },
            { command: 'photo', description: '📸 Снимок в Telegram' },
            { command: 'back', description: '📷 Задняя камера' },
            { command: 'front', description: '🤳 Передняя камера' },
            { command: 'status', description: '📊 Статус' },
            { command: 'menu', description: '📋 Кнопки управления' },
            { command: 'help', description: '❓ Справка' },
        ],
    }, 15000).catch(() => {});

    let offset = 0;

    // Пропускаем старые команды, накопившиеся до запуска сервера,
    // чтобы старые /start не включали камеру неожиданно.
    try {
        const initial = await telegramApiForToken(token, 'getUpdates', { timeout: 0 }, 15000);
        if (initial && initial.ok && Array.isArray(initial.result) && initial.result.length) {
            offset = Math.max.apply(null, initial.result.map((u) => (u && u.update_id) || 0)) + 1;
        }
    } catch (_) { /* ignore */ }

    while (active()) {
        let res = null;
        try {
            const params = { timeout: 25, allowed_updates: ['message', 'callback_query'] };
            if (offset > 0) params.offset = offset;
            res = await telegramApiForToken(token, 'getUpdates', params, 35000);
        } catch (_) { /* ignore */ }

        if (!active()) break;

        if (!res || !res.ok) {
            // Неверный токен, сеть или 409 — ждём и пробуем снова, без спама в лог.
            await sleep(5000);
            continue;
        }

        const updates = Array.isArray(res.result) ? res.result : [];
        for (const upd of updates) {
            if (!active()) break;
            if (upd && typeof upd.update_id === 'number' && upd.update_id >= offset) {
                offset = upd.update_id + 1;
            }
            if (upd && upd.message) {
                try {
                    await handleBotMessage(upd.message, token);
                } catch (err) {
                    console.error('Ошибка обработки команды Telegram: ' + err.message);
                }
            } else if (upd && upd.callback_query) {
                try {
                    await handleBotCallback(upd.callback_query, token);
                } catch (err) {
                    console.error('Ошибка обработки кнопки Telegram: ' + err.message);
                }
            }
        }
    }
}

function parseBotCommand(text) {
    if (!text || text.charAt(0) !== '/') return null;
    const first = text.trim().split(/\s+/)[0];
    if (!first) return null;
    const name = first.slice(1).split('@')[0].toLowerCase();
    return /^[a-z0-9_]+$/.test(name) ? name : null;
}

function botReply(token, chatId, text, replyMarkup) {
    const params = {
        chat_id: chatId,
        text: text,
        disable_web_page_preview: true,
    };
    if (replyMarkup) params.reply_markup = replyMarkup;
    return telegramApiForToken(token, 'sendMessage', params, 20000);
}

function botEditMessage(token, chatId, messageId, text, replyMarkup) {
    const params = {
        chat_id: chatId,
        message_id: messageId,
        text: text,
        disable_web_page_preview: true,
    };
    if (replyMarkup) params.reply_markup = replyMarkup;
    return telegramApiForToken(token, 'editMessageText', params, 20000);
}

function answerCallback(token, callbackQueryId, text) {
    return telegramApiForToken(token, 'answerCallbackQuery', {
        callback_query_id: callbackQueryId,
        text: text || '',
    }, 15000);
}

function botPanelText() {
    const st = buildStatus();
    const cam = getCameraInfo(state.cameraId);
    const camLabel = cam ? cam.label : ('Камера ' + state.cameraId);
    const liveStr = state.live
        ? '▶️ включён (фото в TG каждые ' + formatInterval(state.liveSaveIntervalMs) + ')'
        : '⏹ выключен';
    return '📹 Управление камерой\n' +
        '📷 Камера: ' + camLabel + '\n' +
        '🎥 Live: ' + liveStr + '\n' +
        '📸 Снимков: ' + st.photoCount + '\n' +
        '🚨 Движение: ' + st.motion.count + ' (порог ' + st.motion.threshold + '%)\n' +
        '📤 Отправлено в Telegram: ' + st.telegram.sentCount + '\n' +
        '⏱ Сервер работает: ' + formatUptime(st.uptime) + '\n\n' +
        'Нажми кнопку ниже или отправь команду.';
}

function formatUptime(sec) {
    const s = Math.max(0, Math.floor(sec));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const rest = s % 60;
    if (h > 0) return h + ' ч ' + m + ' мин';
    if (m > 0) return m + ' мин ' + rest + ' сек';
    return rest + ' сек';
}

async function handleBotMessage(message, token) {
    if (!message || !message.chat) return;
    if (message.from && message.from.is_bot) return;

    const chatId = String(message.chat.id);
    const allowedChat = String(telegram.chatId || '').trim();
    const command = parseBotCommand(String(message.text || '').trim());

    if (!allowedChat || chatId !== allowedChat) {
        if (command) {
            await botReply(token, chatId, '⛔ Доступ запрещён: этот чат не привязан к камере.');
        }
        return;
    }

    if (!command) return;

    console.log('🤖 Команда из Telegram: /' + command);

    switch (command) {
        case 'start':
        case 'live': {
            const already = state.live;
            if (already) {
                startLive(true, 'telegram');
                await botReply(token, chatId, '🎥 Live уже запущен.\n\n' + botPanelText(), botKeyboard());
            } else {
                startLive(true, 'telegram');
                await botReply(token, chatId, '▶️ Камера запущена (Live).\nСнимки будут приходить каждые ' + formatInterval(state.liveSaveIntervalMs) + '.\n\n' + botPanelText(), botKeyboard());
            }
            break;
        }
        case 'stop': {
            const wasLive = stopLive();
            const prefix = wasLive
                ? '⏹ Камера остановлена (Live выключен).\nСервер и бот продолжают работать.\n\n'
                : 'ℹ️ Live уже был выключен.\n\n';
            await botReply(token, chatId, prefix + botPanelText(), botKeyboard());
            break;
        }
        case 'photo':
        case 'snap':
        case 'capture': {
            await botReply(token, chatId, '📸 Делаю снимок…');
            try {
                const result = await capture(state.cameraId, true);
                if (!result.telegramSent) {
                    await botReply(token, chatId, '⚠️ Снимок сохранён, но не отправлен: ' + (result.telegramError || 'неизвестная ошибка'), botKeyboard());
                }
            } catch (err) {
                await botReply(token, chatId, '❌ Не удалось сделать снимок: ' + err.message, botKeyboard());
            }
            break;
        }
        case 'back':
        case 'rear': {
            const cam = state.cameras.find((c) => String(c.facing || '').toLowerCase().includes('back'));
            if (cam && setCamera(cam.id)) {
                await botReply(token, chatId, '📷 Камера: ' + cam.label + '.\n\n' + botPanelText(), botKeyboard());
            } else {
                await botReply(token, chatId, '⚠️ Задняя камера не найдена.', botKeyboard());
            }
            break;
        }
        case 'front': {
            const cam = state.cameras.find((c) => String(c.facing || '').toLowerCase().includes('front'));
            if (cam && setCamera(cam.id)) {
                await botReply(token, chatId, '🤳 Камера: ' + cam.label + '.\n\n' + botPanelText(), botKeyboard());
            } else {
                await botReply(token, chatId, '⚠️ Передняя камера не найдена.', botKeyboard());
            }
            break;
        }
        case 'status':
        case 'menu': {
            await botReply(token, chatId, botPanelText(), botKeyboard());
            break;
        }
        case 'help':
        default: {
            await botReply(token, chatId, BOT_HELP_TEXT, botKeyboard());
            break;
        }
    }
}

async function handleBotCallback(cb, token) {
    if (!cb || !cb.id) return;
    const msg = cb.message || {};
    const chatId = msg.chat ? String(msg.chat.id) : '';
    const allowedChat = String(telegram.chatId || '').trim();
    const data = String(cb.data || '');

    if (!allowedChat || !chatId || chatId !== allowedChat || (cb.from && cb.from.is_bot)) {
        await answerCallback(token, cb.id, '⛔ Нет доступа');
        return;
    }

    console.log('🤖 Кнопка Telegram: ' + data);

    if (data === 'photo') {
        await answerCallback(token, cb.id, '📸 Делаю снимок…');
        try {
            const result = await capture(state.cameraId, true);
            if (!result.telegramSent) {
                await botReply(token, chatId, '⚠️ Снимок сохранён, но не отправлен: ' + (result.telegramError || 'неизвестная ошибка'), botKeyboard());
            }
        } catch (err) {
            await botReply(token, chatId, '❌ Не удалось сделать снимок: ' + err.message, botKeyboard());
        }
        if (msg.message_id) {
            await botEditMessage(token, chatId, msg.message_id, botPanelText(), botKeyboard());
        }
        return;
    }

    if (data === 'help') {
        await answerCallback(token, cb.id, '❓ Помощь');
        await botReply(token, chatId, BOT_HELP_TEXT, botKeyboard());
        return;
    }

    let toast;
    switch (data) {
        case 'live_start': {
            if (state.live) {
                startLive(true, 'telegram');
                toast = '🎥 Live уже запущен';
            } else {
                startLive(true, 'telegram');
                toast = '▶️ Камера запущена';
            }
            break;
        }
        case 'live_stop': {
            if (stopLive()) toast = '⏹ Камера остановлена';
            else toast = 'ℹ️ Live уже выключен';
            break;
        }
        case 'status': {
            toast = '📊 Статус обновлён';
            break;
        }
        default: {
            if (data.indexOf('cam_') === 0) {
                const camId = data.slice(4);
                const cam = getCameraInfo(camId);
                if (setCamera(camId)) {
                    toast = '📷 Камера: ' + (cam ? cam.label : camId);
                } else {
                    toast = '⚠️ Камера не найдена';
                }
            } else {
                toast = 'Готово';
            }
            break;
        }
    }

    await answerCallback(token, cb.id, toast);
    if (msg.message_id) {
        await botEditMessage(token, chatId, msg.message_id, botPanelText(), botKeyboard());
    }
}

// ---------------------------------------------------------------------------
// Конфигурация Telegram (сохраняется в config.json)
// ---------------------------------------------------------------------------

function loadConfig() {
    try {
        if (!fs.existsSync(CONFIG_FILE)) return;
        const raw = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
        if (typeof raw.botToken === 'string' && raw.botToken.trim()) telegram.botToken = raw.botToken.trim();
        if (typeof raw.chatId === 'string' && raw.chatId.trim()) telegram.chatId = raw.chatId.trim();
        if (Number.isFinite(raw.motionThreshold)) {
            state.motionThreshold = clampInt(raw.motionThreshold, 0, 100);
        }
        if (raw.cameraId !== undefined && /^\d+$/.test(String(raw.cameraId))) {
            state.cameraId = String(raw.cameraId);
        }
        if (typeof raw.webUser === 'string' && raw.webUser.trim()) webAuth.user = raw.webUser.trim();
        if (typeof raw.webPassword === 'string' && raw.webPassword) webAuth.password = raw.webPassword;
        if (process.env.WEB_USER) webAuth.user = process.env.WEB_USER;
        if (process.env.WEB_PASSWORD) webAuth.password = process.env.WEB_PASSWORD;
        console.log('⚙️  Загружена конфигурация из config.json');
    } catch (err) {
        console.warn('⚠️  Не удалось прочитать config.json: ' + err.message);
    }
}

function saveConfig() {
    try {
        const tmp = CONFIG_FILE + '.tmp';
        const data = JSON.stringify({
            botToken: telegram.botToken,
            chatId: telegram.chatId,
            motionThreshold: state.motionThreshold,
            cameraId: state.cameraId,
            webUser: webAuth.user,
            webPassword: webAuth.password,
        }, null, 2);
        fs.writeFileSync(tmp, data, { mode: 0o600 });
        fs.renameSync(tmp, CONFIG_FILE);
        try { fs.chmodSync(CONFIG_FILE, 0o600); } catch (_) { /* ignore */ }
    } catch (err) {
        console.warn('⚠️  Не удалось сохранить config.json: ' + err.message);
    }
}

// ---------------------------------------------------------------------------
// Камеры (задняя/передняя)
// ---------------------------------------------------------------------------

function cameraLabel(facing, id) {
    const f = String(facing || '').toLowerCase();
    if (f === 'back' || f === 'rear') return 'Задняя';
    if (f === 'front') return 'Передняя';
    if (f === 'external') return 'Внешняя';
    return 'Камера ' + id;
}

function detectCameras() {
    execFile('termux-camera-info', { timeout: 8000 }, (err, stdout) => {
        if (err) return;
        try {
            const arr = JSON.parse(String(stdout || ''));
            if (!Array.isArray(arr) || !arr.length) return;
            const list = arr.map((c, idx) => {
                const id = String(c.id !== undefined ? c.id : idx);
                const facing = String(c.facing || '').toLowerCase();
                return { id: id, facing: facing, label: cameraLabel(facing, id) };
            });
            state.cameras = list;
            if (!list.some((c) => String(c.id) === String(state.cameraId))) {
                state.cameraId = list[0].id;
            }
            console.log('📷 Камеры: ' + list.map((c) => c.id + '=' + c.label).join(', '));
        } catch (_) { /* ignore */ }
    });
}

function getCameraInfo(id) {
    const cameraId = String(id);
    return state.cameras.find((c) => String(c.id) === cameraId) || null;
}

function setCamera(id) {
    const cameraId = String(id);
    if (!/^\d+$/.test(cameraId)) return false;
    if (state.cameras.length && !getCameraInfo(cameraId)) return false;
    state.cameraId = cameraId;
    saveConfig();
    return true;
}

// ---------------------------------------------------------------------------
// Telegram API
// ---------------------------------------------------------------------------

function httpsRequest(url, options, body) {
    return new Promise((resolve) => {
        let finished = false;
        const finish = (result) => {
            if (finished) return;
            finished = true;
            resolve(result);
        };

        let req;
        try {
            req = https.request(url, options, (res) => {
                let data = '';
                res.setEncoding('utf8');
                res.on('data', (chunk) => { data += chunk; });
                res.on('end', () => {
                    let parsed = null;
                    try { parsed = JSON.parse(data); } catch (_) { /* ignore */ }
                    const ok = !!(parsed && parsed.ok);
                    const description = parsed && parsed.description ? String(parsed.description) : null;
                    finish({
                        ok,
                        status: res.statusCode,
                        description,
                        error: ok ? null : (description || ('HTTP ' + res.statusCode)),
                    });
                });
            });
        } catch (err) {
            finish({ ok: false, error: err.message });
            return;
        }

        req.setTimeout(30000, () => {
            req.destroy(new Error('Таймаут соединения с Telegram'));
        });
        req.on('error', (err) => finish({ ok: false, error: err.message }));

        if (body) req.write(body);
        req.end();
    });
}

async function sendTelegramMessage(text) {
    if (!telegramEnabled()) return { ok: false, error: 'Telegram не настроен' };
    const url = 'https://api.telegram.org/bot' + telegram.botToken + '/sendMessage';
    const body = JSON.stringify({ chat_id: telegram.chatId, text: text });
    return httpsRequest(url, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(body),
        },
    }, body);
}

function sendTelegramPhoto(photoPath, caption) {
    return new Promise((resolve) => {
        if (!telegramEnabled()) {
            resolve({ ok: false, error: 'Telegram не настроен' });
            return;
        }
        if (!fs.existsSync(photoPath)) {
            resolve({ ok: false, error: 'Файл фото не найден' });
            return;
        }

        let stat;
        try { stat = fs.statSync(photoPath); } catch (err) {
            resolve({ ok: false, error: err.message });
            return;
        }

        const url = 'https://api.telegram.org/bot' + telegram.botToken + '/sendPhoto';
        const boundary = '----TermuxCam' + crypto.randomBytes(12).toString('hex');

        let head = '';
        head += '--' + boundary + '\r\n';
        head += 'Content-Disposition: form-data; name="chat_id"\r\n\r\n';
        head += telegram.chatId + '\r\n';
        if (caption) {
            head += '--' + boundary + '\r\n';
            head += 'Content-Disposition: form-data; name="caption"\r\n\r\n';
            head += caption + '\r\n';
        }
        head += '--' + boundary + '\r\n';
        head += 'Content-Disposition: form-data; name="photo"; filename="photo.jpg"\r\n';
        head += 'Content-Type: image/jpeg\r\n\r\n';

        const headBuf = Buffer.from(head, 'utf8');
        const tailBuf = Buffer.from('\r\n--' + boundary + '--\r\n', 'utf8');
        const totalLength = headBuf.length + stat.size + tailBuf.length;

        let finished = false;
        const finish = (result) => {
            if (finished) return;
            finished = true;
            resolve(result);
        };

        let req;
        try {
            req = https.request(url, {
                method: 'POST',
                headers: {
                    'Content-Type': 'multipart/form-data; boundary=' + boundary,
                    'Content-Length': totalLength,
                },
            }, (res) => {
                let data = '';
                res.setEncoding('utf8');
                res.on('data', (chunk) => { data += chunk; });
                res.on('end', () => {
                    let parsed = null;
                    try { parsed = JSON.parse(data); } catch (_) { /* ignore */ }
                    const ok = !!(parsed && parsed.ok);
                    const description = parsed && parsed.description ? String(parsed.description) : null;
                    finish({
                        ok,
                        status: res.statusCode,
                        description,
                        error: ok ? null : (description || ('HTTP ' + res.statusCode)),
                    });
                });
            });
        } catch (err) {
            finish({ ok: false, error: err.message });
            return;
        }

        req.setTimeout(45000, () => {
            req.destroy(new Error('Таймаут отправки фото в Telegram'));
        });
        req.on('error', (err) => finish({ ok: false, error: err.message }));

        req.write(headBuf);
        const stream = fs.createReadStream(photoPath);
        stream.on('error', (err) => {
            req.destroy(err);
            finish({ ok: false, error: err.message });
        });
        stream.on('end', () => {
            try { req.end(tailBuf); } catch (_) { /* ignore */ }
        });
        stream.pipe(req, { end: false });
    });
}

// ---------------------------------------------------------------------------
// Захват камеры (Termux:API) и определение движения
// ---------------------------------------------------------------------------

function runCamera(cameraId, filePath) {
    return new Promise((resolve, reject) => {
        // ВАЖНО: termux-camera-photo принимает выходной файл как позиционный аргумент:
        //   termux-camera-photo [-c camera-id] output-file
        const args = [];
        if (cameraId !== null && cameraId !== undefined) args.push('-c', String(cameraId));
        args.push(filePath);

        const cameraCmd = process.env.CAMERA_CMD || 'termux-camera-photo';
        execFile(cameraCmd, args, { timeout: 15000 }, (err, stdout, stderr) => {
            if (!err) { resolve(); return; }
            const msg = (stderr || '').trim() || (stdout || '').trim() || err.message;
            const e = new Error(msg);
            e.code = err.code;
            e.killed = err.killed;
            e.signal = err.signal;
            e.stderr = (stderr || '').trim();
            reject(e);
        });
    });
}

function cameraErrorMessage(err) {
    if (err && err.code === 'ENOENT') {
        return 'termux-camera-photo не найден. Установите termux-api: pkg install -y termux-api (и приложение Termux:API)';
    }
    if (err && err.killed) {
        return 'Камера не ответила за 15 секунд (занята другим приложением?)';
    }
    const detail = (err && (err.stderr || err.message)) || 'неизвестная ошибка';
    if (/disabled by policy|CAMERA_DISABLED/i.test(detail)) {
        return 'Камера заблокирована системой (экран выключен/заблокирован или Termux не открыт после перезагрузки). Включите «Не выключать экран» и откройте Termux.';
    }
    return 'Камера недоступна: ' + detail;
}

/**
 * Упрощённая эвристика движения без тяжёлых зависимостей:
 * оценивает изменение размера JPEG относительно предыдущего снимка.
 * Значение 0-100 — «процент изменения» для порога.
 * (Побайтовое сравнение сжатого JPEG бесполезно: энтропийные данные меняются всегда.)
 */
function detectMotion(cur, prev) {
    try {
        const cs = fs.statSync(cur).size;
        const ps = fs.statSync(prev).size;
        const maxSize = Math.max(cs, ps, 1);
        const score = Math.round(Math.min(100, (Math.abs(cs - ps) / maxSize) * 100));
        return { detected: score > state.motionThreshold, percent: score };
    } catch (_) {
        return { detected: false, percent: 0 };
    }
}

function listPhotoFiles() {
    try {
        return fs.readdirSync(PHOTO_DIR)
            .filter((f) => /^photo_.*\.jpg$/i.test(f))
            .sort()
            .reverse();
    } catch (_) {
        return [];
    }
}

function cleanupOldPhotos() {
    try {
        const files = listPhotoFiles();
        if (files.length <= MAX_PHOTOS) return;
        files.slice(MAX_PHOTOS).forEach((f) => {
            if (state.lastPhoto && path.basename(state.lastPhoto) === f) return;
            if (state.prevPhoto && path.basename(state.prevPhoto) === f) return;
            try { fs.unlinkSync(path.join(PHOTO_DIR, f)); } catch (_) { /* ignore */ }
        });
    } catch (_) { /* ignore */ }
}

async function handlePhoto(filePath, filename, sendToTg) {
    let motion = { detected: false, percent: 0 };
    if (state.prevPhoto && state.prevPhoto !== filePath && fs.existsSync(state.prevPhoto)) {
        motion = detectMotion(filePath, state.prevPhoto);
        state.motionDetected = motion.detected;
        if (motion.detected) state.motionCount++;
    } else {
        state.motionDetected = false;
        motion = { detected: false, percent: 0 };
    }
    state.motionPercent = motion.percent;

    state.prevPhoto = filePath;
    state.lastPhoto = filePath;
    state.photoNumber++;

    const tgOn = telegramEnabled();
    let telegramSent = false;
    let telegramError = null;

    if (sendToTg && !tgOn) {
        telegramError = 'Telegram не настроен';
    } else if (tgOn && (sendToTg || motion.detected)) {
        const timeStr = new Date().toLocaleString('ru-RU');
        const caption = motion.detected
            ? '🚨 Движение! ' + timeStr + ' #' + state.motionCount
            : '📸 Снимок ' + timeStr;
        const result = await sendTelegramPhoto(filePath, caption);
        if (result.ok) {
            telegramSent = true;
            state.telegramSentCount++;
        } else {
            telegramError = friendlyTelegramError(result.error || 'не удалось отправить фото');
            if (motion.detected) {
                await sendTelegramMessage('🚨 Движение! ' + timeStr + ' #' + state.motionCount);
            }
        }
    }

    cleanupOldPhotos();

    return {
        success: true,
        filename: filename,
        photoNumber: state.photoNumber,
        motion: motion.detected,
        motionPercent: motion.percent,
        telegram: tgOn,
        telegramSent: telegramSent,
        telegramError: telegramError || undefined,
        photoCount: listPhotoFiles().length,
    };
}

// Очередь захватов: камера не любит параллельные запросы.
let captureQueue = Promise.resolve();
function enqueue(task) {
    const run = captureQueue.then(task, task);
    captureQueue = run.catch(() => {});
    return run;
}

async function capture(cameraId, sendToTg) {
    return enqueue(async () => {
        const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
        const seq = String(++state.captureSeq).padStart(4, '0');
        const filename = 'photo_' + timestamp + '_' + seq + '.jpg';
        const filePath = path.join(PHOTO_DIR, filename);

        let firstError = null;
        try {
            await runCamera(cameraId, filePath);
        } catch (err) {
            firstError = err;
            if (err.code === 'ENOENT') throw new Error(cameraErrorMessage(err));

            // Fallback: без -c (камера по умолчанию).
            try {
                await runCamera(null, filePath);
                firstError = null;
            } catch (err2) {
                try { if (fs.existsSync(filePath)) fs.unlinkSync(filePath); } catch (_) { /* ignore */ }
                throw new Error(cameraErrorMessage(err2));
            }
        }

        if (!fs.existsSync(filePath) || fs.statSync(filePath).size === 0) {
            try { if (fs.existsSync(filePath)) fs.unlinkSync(filePath); } catch (_) { /* ignore */ }
            const suffix = firstError ? ' (' + cameraErrorMessage(firstError) + ')' : '';
            throw new Error('Камера не создала снимок (0 байт). Проверьте разрешение камеры у Termux:API, что экран включён/разблокирован и Termux открыт после перезагрузки (Android блокирует камеру в фоне)' + suffix);
        }

        return handlePhoto(filePath, filename, sendToTg);
    });
}

// ---------------------------------------------------------------------------
// Live-режим (серверный): запуск/остановка из веб-интерфейса и Telegram-бота
// ---------------------------------------------------------------------------

let liveTimer = null;
const liveClients = new Set();
let liveFrameSeq = 0;
let lastLiveFrame = null;
let lastLiveSavedAt = 0;

function startLive(sendToTg, source) {
    const already = state.live;
    if (!already) {
        state.live = true;
        state.liveSendToTg = !!sendToTg;
        state.liveStartedBy = source || 'web';
        lastLiveSavedAt = 0;
        lastLiveFrame = null;
        liveTimer = setTimeout(runLiveTick, 80);
    } else if (sendToTg && !state.liveSendToTg) {
        state.liveSendToTg = true;
        state.liveStartedBy = source || state.liveStartedBy;
        lastLiveSavedAt = 0;
    }
    return !already;
}

function stopLive() {
    const was = state.live;
    state.live = false;
    state.liveSendToTg = false;
    state.liveStartedBy = null;
    lastLiveFrame = null;
    lastLiveSavedAt = 0;
    if (liveTimer) {
        clearTimeout(liveTimer);
        liveTimer = null;
    }
    liveClients.forEach((client) => {
        try { client.end(); } catch (_) { /* ignore */ }
    });
    liveClients.clear();
    return was;
}

function captureLiveFrame(cameraId) {
    return enqueue(async () => {
        const tmp = path.join(PHOTO_DIR, '.live_' + process.pid + '_' + (++liveFrameSeq) + '.jpg');
        try {
            try {
                await runCamera(cameraId, tmp);
            } catch (err) {
                if (err.code === 'ENOENT') throw new Error(cameraErrorMessage(err));
                try {
                    await runCamera(null, tmp);
                } catch (err2) {
                    throw new Error(cameraErrorMessage(err2));
                }
            }
            if (!fs.existsSync(tmp) || fs.statSync(tmp).size === 0) {
                throw new Error('Камера не создала кадр для Live (экран выключен или Termux не открыт после перезагрузки)');
            }
            return fs.readFileSync(tmp);
        } finally {
            try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch (_) { /* ignore */ }
        }
    });
}

function writeLiveFrame(res, buf) {
    try {
        res.write('--frame\r\nContent-Type: image/jpeg\r\nContent-Length: ' + buf.length + '\r\n\r\n');
        res.write(buf);
        res.write('\r\n');
        return true;
    } catch (_) {
        return false;
    }
}

function broadcastLiveFrame(buf) {
    liveClients.forEach((client) => {
        if (!writeLiveFrame(client, buf)) liveClients.delete(client);
    });
}

function saveLiveFrame(buf, sendToTg) {
    try {
        const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
        const seq = String(++state.captureSeq).padStart(4, '0');
        const filename = 'photo_' + timestamp + '_' + seq + '.jpg';
        const filePath = path.join(PHOTO_DIR, filename);
        fs.writeFileSync(filePath, buf);
        handlePhoto(filePath, filename, sendToTg).catch((err) => {
            console.error('Ошибка обработки Live-кадра: ' + err.message);
        });
    } catch (err) {
        console.error('Ошибка сохранения Live-кадра: ' + err.message);
    }
}

async function runLiveTick() {
    liveTimer = null;
    if (!state.live) return;
    const startedAt = Date.now();
    try {
        const frame = await captureLiveFrame(state.cameraId);
        if (state.live) {
            lastLiveFrame = frame;
            broadcastLiveFrame(frame);

            const now = Date.now();
            if (lastLiveSavedAt === 0 || now - lastLiveSavedAt >= state.liveSaveIntervalMs) {
                lastLiveSavedAt = now;
                saveLiveFrame(frame, state.liveSendToTg);
            }
        }
    } catch (err) {
        console.error('Ошибка Live-кадра: ' + err.message);
    }
    if (state.live) {
        const elapsed = Date.now() - startedAt;
        const delay = Math.max(50, state.liveIntervalMs - elapsed);
        liveTimer = setTimeout(runLiveTick, delay);
    }
}

// ---------------------------------------------------------------------------
// HTTP-утилиты
// ---------------------------------------------------------------------------

function setCommonHeaders(res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Cache-Control', 'no-store');
}

function sendJson(res, status, obj) {
    const body = JSON.stringify(obj);
    res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': Buffer.byteLength(body),
    });
    res.end(body);
}

function sendText(res, status, text) {
    res.writeHead(status, {
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Length': Buffer.byteLength(text),
    });
    res.end(text);
}

function sendFile(res, filePath, contentType) {
    let stat;
    try { stat = fs.statSync(filePath); } catch (_) {
        sendText(res, 404, 'Not found');
        return;
    }
    res.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': stat.size,
        'Cache-Control': 'no-store',
    });
    const stream = fs.createReadStream(filePath);
    stream.on('error', () => { try { res.destroy(); } catch (_) { /* ignore */ } });
    stream.pipe(res);
}

function readBody(req, limit) {
    const max = limit || 10000;
    return new Promise((resolve, reject) => {
        let data = '';
        req.setEncoding('utf8');
        req.on('data', (chunk) => {
            data += chunk;
            if (data.length > max) {
                reject(new Error('Слишком большой запрос'));
                req.destroy();
            }
        });
        req.on('end', () => resolve(data));
        req.on('error', reject);
    });
}

const CONTENT_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.ico': 'image/x-icon',
};

function getLocalAddresses() {
    const result = [];
    const ifaces = os.networkInterfaces();
    Object.keys(ifaces).forEach((name) => {
        (ifaces[name] || []).forEach((info) => {
            if (info && info.family === 'IPv4' && !info.internal) {
                result.push({ name: name, address: info.address });
            }
        });
    });
    // Wi-Fi интерфейс первым
    result.sort((a, b) => {
        const aw = /^wlan/i.test(a.name) ? 0 : 1;
        const bw = /^wlan/i.test(b.name) ? 0 : 1;
        return aw - bw;
    });
    return result;
}

function buildStatus() {
    return {
        photoCount: listPhotoFiles().length,
        lastPhoto: state.lastPhoto ? path.basename(state.lastPhoto) : null,
        uptime: Math.round(process.uptime()),
        photoNumber: state.photoNumber,
        cameraId: state.cameraId,
        cameras: state.cameras,
        live: state.live,
        liveSendToTg: state.liveSendToTg,
        liveStartedBy: state.liveStartedBy,
        liveIntervalMs: state.liveIntervalMs,
        liveSaveIntervalMs: state.liveSaveIntervalMs,
        motion: {
            detected: state.motionDetected,
            count: state.motionCount,
            threshold: state.motionThreshold,
            percent: state.motionPercent,
        },
        telegram: {
            enabled: telegramEnabled(),
            tokenSet: !!telegram.botToken,
            chatSet: !!telegram.chatId,
            sentCount: state.telegramSentCount,
        },
    };
}

// ---------------------------------------------------------------------------
// HTTP-сервер и маршруты
// ---------------------------------------------------------------------------

const server = http.createServer(async (req, res) => {
    setCommonHeaders(res);
    if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
    }

    let url;
    let pathname;
    try {
        url = new URL(req.url, 'http://localhost');
        pathname = decodeURIComponent(url.pathname);
    } catch (_) {
        sendJson(res, 400, { success: false, error: 'Некорректный URL' });
        return;
    }
    const method = req.method || 'GET';

    if (!checkWebAuth(req)) {
        sendUnauthorized(res, pathname);
        return;
    }

    try {
        // --- Статика ---
        if (method === 'GET' || method === 'HEAD') {
            if (pathname === '/' || pathname === '/index.html') {
                sendFile(res, path.join(BASE_DIR, 'index.html'), CONTENT_TYPES['.html']);
                return;
            }
            if (pathname === '/app.js') {
                sendFile(res, path.join(BASE_DIR, 'app.js'), CONTENT_TYPES['.js']);
                return;
            }
            if (pathname.startsWith('/photos/')) {
                const name = path.basename(pathname);
                if (!/\.(jpe?g|png)$/i.test(name)) {
                    sendJson(res, 404, { success: false, error: 'Файл не найден' });
                    return;
                }
                const filePath = path.join(PHOTO_DIR, name);
                if (!filePath.startsWith(PHOTO_DIR + path.sep) || !fs.existsSync(filePath)) {
                    sendJson(res, 404, { success: false, error: 'Файл не найден' });
                    return;
                }
                const ext = path.extname(name).toLowerCase();
                sendFile(res, filePath, CONTENT_TYPES[ext] || 'application/octet-stream');
                return;
            }
        }

        // --- API ---
        if (pathname === '/api/capture') {
            const cameraRaw = url.searchParams.get('camera');
            const cameraId = cameraRaw !== null && /^\d+$/.test(cameraRaw) ? cameraRaw : state.cameraId;
            const sendToTg = url.searchParams.get('telegram') === '1' || url.searchParams.get('telegram') === 'true';
            try {
                const result = await capture(cameraId, sendToTg);
                sendJson(res, 200, result);
            } catch (err) {
                sendJson(res, 503, { success: false, error: err.message });
            }
            return;
        }

        if (pathname === '/api/camera' && (method === 'GET' || method === 'POST')) {
            let raw = url.searchParams.get('value');
            if (raw === null) raw = url.searchParams.get('camera');
            if (method === 'POST' && raw === null) {
                try {
                    const body = await readBody(req);
                    const parsed = body ? JSON.parse(body) : {};
                    if (parsed.value !== undefined) raw = String(parsed.value);
                    else if (parsed.camera !== undefined) raw = String(parsed.camera);
                } catch (_) {
                    sendJson(res, 400, { success: false, error: 'Некорректный JSON' });
                    return;
                }
            }
            if (raw !== null && !setCamera(raw)) {
                sendJson(res, 400, { success: false, error: 'Неизвестная камера' });
                return;
            }
            sendJson(res, 200, {
                success: true,
                cameraId: state.cameraId,
                camera: getCameraInfo(state.cameraId),
                cameras: state.cameras,
            });
            return;
        }

        if (pathname === '/api/cameras') {
            sendJson(res, 200, { current: state.cameraId, cameras: state.cameras });
            return;
        }

        if (pathname === '/api/stream' && method === 'GET') {
            if (!state.live) {
                sendJson(res, 409, { success: false, error: 'Live-режим не запущен' });
                return;
            }
            res.writeHead(200, {
                'Content-Type': 'multipart/x-mixed-replace; boundary=frame',
                'Cache-Control': 'no-store, no-cache, must-revalidate',
                'Pragma': 'no-cache',
                'Connection': 'close',
            });
            liveClients.add(res);
            const cleanup = () => { liveClients.delete(res); };
            req.on('close', cleanup);
            res.on('close', cleanup);
            res.on('error', cleanup);
            req.on('error', cleanup);
            if (lastLiveFrame && !writeLiveFrame(res, lastLiveFrame)) cleanup();
            return;
        }

        if (pathname === '/api/photo') {
            if (state.lastPhoto && fs.existsSync(state.lastPhoto)) {
                sendFile(res, state.lastPhoto, 'image/jpeg');
                return;
            }
            const files = listPhotoFiles();
            if (files.length > 0) {
                state.lastPhoto = path.join(PHOTO_DIR, files[0]);
                sendFile(res, state.lastPhoto, 'image/jpeg');
                return;
            }
            sendJson(res, 404, { success: false, error: 'Снимков пока нет' });
            return;
        }

        if (pathname === '/api/photos') {
            // Новые сначала
            sendJson(res, 200, listPhotoFiles());
            return;
        }

        if (pathname === '/api/live/start' && (method === 'GET' || method === 'POST')) {
            const sendToTg = url.searchParams.get('telegram') === '1' || url.searchParams.get('telegram') === 'true';
            startLive(sendToTg, 'web');
            sendJson(res, 200, {
                success: true,
                live: true,
                sendToTg: state.liveSendToTg,
                intervalMs: state.liveIntervalMs,
                saveIntervalMs: state.liveSaveIntervalMs,
            });
            return;
        }

        if (pathname === '/api/live/stop' && (method === 'GET' || method === 'POST')) {
            stopLive();
            sendJson(res, 200, { success: true, live: false });
            return;
        }

        if (pathname === '/api/auth/password' && method === 'POST') {
            let body = {};
            try {
                const raw = await readBody(req);
                body = raw ? JSON.parse(raw) : {};
            } catch (_) {
                sendJson(res, 400, { success: false, error: 'Некорректный JSON' });
                return;
            }
            const current = typeof body.current === 'string' ? body.current : '';
            const next = typeof body.next === 'string' ? body.next : '';
            if (!current || !safeEqual(current, webAuth.password)) {
                sendJson(res, 403, { success: false, error: 'Неверный текущий пароль' });
                return;
            }
            if (next.length < 6) {
                sendJson(res, 400, { success: false, error: 'Новый пароль должен быть не короче 6 символов' });
                return;
            }
            if (next.length > 128) {
                sendJson(res, 400, { success: false, error: 'Слишком длинный пароль' });
                return;
            }
            webAuth.password = next;
            saveConfig();
            console.log('🔐 Пароль веб-интерфейса изменён');
            sendJson(res, 200, { success: true, message: 'Пароль изменён. Войдите заново с новым паролем.' });
            return;
        }

        if (pathname === '/api/status') {
            sendJson(res, 200, buildStatus());
            return;
        }

        if (pathname === '/api/clear' && (method === 'GET' || method === 'POST')) {
            try {
                fs.readdirSync(PHOTO_DIR).forEach((f) => {
                    try { fs.unlinkSync(path.join(PHOTO_DIR, f)); } catch (_) { /* ignore */ }
                });
                state.lastPhoto = null;
                state.prevPhoto = null;
                state.photoNumber = 0;
                state.captureSeq = 0;
                state.motionDetected = false;
                state.motionPercent = 0;
                state.motionCount = 0;
                state.telegramSentCount = 0;
                sendJson(res, 200, { success: true, message: 'Все снимки удалены' });
            } catch (err) {
                sendJson(res, 500, { success: false, error: err.message });
            }
            return;
        }

        if (pathname === '/api/telegram/status') {
            sendJson(res, 200, {
                enabled: telegramEnabled(),
                sentCount: state.telegramSentCount,
                motionCount: state.motionCount,
            });
            return;
        }

        if (pathname === '/api/telegram/config') {
            let token = url.searchParams.get('token');
            let chat = url.searchParams.get('chat');
            if (method === 'POST') {
                const raw = await readBody(req);
                let body = {};
                try {
                    body = raw ? JSON.parse(raw) : {};
                } catch (_) {
                    sendJson(res, 400, { success: false, error: 'Некорректный JSON' });
                    return;
                }
                if (body.token !== undefined) token = String(body.token);
                if (body.chat !== undefined) chat = String(body.chat);
            }
            if (typeof token === 'string' && token.trim()) telegram.botToken = token.trim();
            if (typeof chat === 'string' && chat.trim()) telegram.chatId = chat.trim();
            saveConfig();
            ensureTelegramPolling();
            sendJson(res, 200, {
                success: true,
                enabled: telegramEnabled(),
                tokenSet: !!telegram.botToken,
                chatSet: !!telegram.chatId,
            });
            return;
        }

        if (pathname === '/api/telegram/test') {
            if (!telegramEnabled()) {
                sendJson(res, 200, { success: false, error: 'Telegram не настроен' });
                return;
            }
            const result = await sendTelegramMessage('✅ Тест из Termux Camera! ' + new Date().toLocaleString('ru-RU'));
            sendJson(res, 200, {
                success: result.ok,
                error: result.ok ? undefined : friendlyTelegramError(result.error || 'Ошибка Telegram'),
            });
            return;
        }

        if (pathname === '/api/motion/status') {
            sendJson(res, 200, {
                detected: state.motionDetected,
                percent: state.motionPercent,
                count: state.motionCount,
                threshold: state.motionThreshold,
                telegramSent: state.telegramSentCount,
            });
            return;
        }

        if (pathname === '/api/motion/threshold') {
            const raw = url.searchParams.get('value');
            if (raw !== null) {
                const t = parseInt(raw, 10);
                if (Number.isFinite(t) && t >= 0 && t <= 100) {
                    state.motionThreshold = t;
                    saveConfig();
                }
            }
            sendJson(res, 200, { threshold: state.motionThreshold });
            return;
        }

        if (pathname === '/api/ip') {
            const interfaces = getLocalAddresses();
            const wifi = interfaces.find((i) => /^wlan/i.test(i.name));
            const ip = wifi ? wifi.address : (interfaces[0] ? interfaces[0].address : null);
            sendJson(res, 200, {
                ip: ip || 'не определён',
                url: ip ? 'http://' + ip + ':' + PORT : 'http://localhost:' + PORT,
                allInterfaces: interfaces,
            });
            return;
        }

        if (pathname.startsWith('/api/')) {
            sendJson(res, 404, { success: false, error: 'Неизвестный запрос' });
            return;
        }

        if (pathname === '/favicon.ico') {
            res.writeHead(204);
            res.end();
            return;
        }

        sendText(res, 404, 'Not found');
    } catch (err) {
        console.error('Ошибка запроса ' + method + ' ' + pathname + ': ' + err.message);
        if (!res.headersSent) {
            sendJson(res, 500, { success: false, error: err.message || 'Внутренняя ошибка сервера' });
        } else {
            try { res.end(); } catch (_) { /* ignore */ }
        }
    }
});

server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
        console.error('❌ Порт ' + PORT + ' уже занят. Возможно, сервер уже запущен.');
    } else {
        console.error('❌ Ошибка сервера: ' + err.message);
    }
    process.exit(1);
});

loadConfig();
ensureWebPassword();
const existingPhotos = listPhotoFiles();
if (existingPhotos.length) {
    state.lastPhoto = path.join(PHOTO_DIR, existingPhotos[0]);
    state.prevPhoto = state.lastPhoto;
}
detectCameras();
ensureTelegramPolling();

server.listen(PORT, HOST, () => {
    console.log('========================================');
    console.log('   📹 Termux Camera + Telegram');
    console.log('========================================');
    console.log('   Локально:  http://localhost:' + PORT);
    const addrs = getLocalAddresses();
    if (addrs.length) {
        addrs.forEach((a) => {
            console.log('   Сеть (' + a.name + '): http://' + a.address + ':' + PORT);
        });
    } else {
        console.log('   Сеть: http://<IP-телефона>:' + PORT + ' (нет Wi-Fi?)');
    }
    console.log('   Telegram:  ' + (telegramEnabled() ? 'настроен' : 'не настроен'));
    console.log('   Порог движения: ' + state.motionThreshold + '%');
    console.log('   Папка фото: ' + PHOTO_DIR);
    console.log('========================================');
    console.log('   Остановить: Ctrl+C');
});
