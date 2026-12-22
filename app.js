'use strict';

(function () {
    const els = {};
    let liveActive = false;
    let liveStreamShown = false;
    let liveUiTimer = null;
    let selectedCamera = '0';
    let capturing = false;
    let currentFeedFile = null;
    let tgTransientTimer = null;
    let wakeLock = null;
    let wakeWanted = false;
    let motionAlertTimer = null;

    function $(id) { return document.getElementById(id); }

    function cacheElements() {
        [
            'serverUrl', 'tgPanel', 'tgToggle', 'tgBadge', 'tgToken', 'tgChat', 'toggleTokenBtn', 'saveTgBtn', 'testTgBtn',
            'tgStatus', 'pwPanel', 'pwToggle', 'pwCurrent', 'pwNew', 'pwConfirm', 'savePwBtn', 'pwStatus',
            'motionAlert', 'captureBtn', 'tgBtn', 'liveBtn', 'refreshBtn', 'clearBtn',
            'status', 'placeholder', 'feed', 'count', 'motionCount', 'tgSent',
            'threshold', 'thresholdLabel', 'gallery', 'galleryCount', 'wakeBtn',
            'liveBadge', 'cameraButtons',
        ].forEach(function (id) { els[id] = $(id); });
    }

    async function api(url, options) {
        const res = await fetch(url, options);
        let data = null;
        try { data = await res.json(); } catch (_) { /* ignore */ }
        if (!data) throw new Error('Сервер вернул некорректный ответ');
        return data;
    }

    function setStatus(text) {
        els.status.textContent = text;
        els.status.title = text;
    }

    function showMotionAlert() {
        els.motionAlert.style.display = 'block';
        els.motionAlert.textContent = '🚨 ОБНАРУЖЕНО ДВИЖЕНИЕ!';
        if (motionAlertTimer) clearTimeout(motionAlertTimer);
        motionAlertTimer = setTimeout(function () {
            els.motionAlert.style.display = 'none';
        }, 5000);
    }

    function showFeed(filename) {
        currentFeedFile = filename;
        if (filename) {
            els.feed.src = '/photos/' + encodeURIComponent(filename) + '?t=' + Date.now();
        } else {
            els.feed.src = '/api/photo?t=' + Date.now();
        }
        els.feed.hidden = false;
        els.placeholder.style.display = 'none';
        updateGallerySelection();
    }

    function showPlaceholder() {
        currentFeedFile = null;
        els.feed.hidden = true;
        els.feed.removeAttribute('src');
        els.placeholder.style.display = 'flex';
        updateGallerySelection();
    }

    function showLiveFeed() {
        currentFeedFile = null;
        els.feed.src = '/api/stream?t=' + Date.now();
        els.feed.hidden = false;
        els.placeholder.style.display = 'none';
        updateGallerySelection();
    }

    function updateGallerySelection() {
        const imgs = els.gallery.querySelectorAll('img');
        imgs.forEach(function (img) {
            if (img.dataset.file === currentFeedFile) img.classList.add('selected');
            else img.classList.remove('selected');
        });
    }

    function renderGallery(files) {
        els.gallery.innerHTML = '';
        if (!files || !files.length) {
            const empty = document.createElement('div');
            empty.className = 'empty';
            empty.textContent = 'Пока пусто';
            els.gallery.appendChild(empty);
            els.galleryCount.textContent = '';
            return;
        }
        els.galleryCount.textContent = '· всего ' + files.length;
        const shown = files.slice(0, 12);
        shown.forEach(function (file) {
            const img = document.createElement('img');
            img.dataset.file = file;
            img.alt = 'Снимок';
            img.loading = 'lazy';
            img.src = '/photos/' + encodeURIComponent(file);
            img.addEventListener('click', function () {
                showFeed(file);
            });
            els.gallery.appendChild(img);
        });
        updateGallerySelection();
    }

    async function loadGallery() {
        try {
            const files = await api('/api/photos');
            renderGallery(Array.isArray(files) ? files : []);
        } catch (_) { /* ignore */ }
    }

    function updateTgBadge(enabled) {
        if (enabled) {
            els.tgBadge.textContent = 'подключён';
            els.tgBadge.className = 'badge on';
            if (!tgTransientTimer) els.tgStatus.textContent = '✅ Telegram настроен';
        } else {
            els.tgBadge.textContent = 'не настроен';
            els.tgBadge.className = 'badge off';
            if (!tgTransientTimer) els.tgStatus.textContent = 'Telegram не настроен';
        }
    }

    function setTgTransient(text, resetMs) {
        if (tgTransientTimer) clearTimeout(tgTransientTimer);
        els.tgStatus.textContent = text;
        tgTransientTimer = setTimeout(function () {
            tgTransientTimer = null;
            loadStatus();
        }, resetMs || 8000);
    }

    function setActiveCamera(id) {
        selectedCamera = String(id);
        if (!els.cameraButtons) return;
        const buttons = els.cameraButtons.querySelectorAll('.cam-btn');
        buttons.forEach(function (btn) {
            btn.classList.toggle('active', btn.dataset.camera === selectedCamera);
        });
    }

    async function selectCamera(id) {
        try {
            const d = await api('/api/camera?value=' + encodeURIComponent(id));
            if (!d.success) {
                setStatus('❌ ' + (d.error || 'Не удалось переключить камеру'));
                return;
            }
            setActiveCamera(d.cameraId);
            const label = d.camera && d.camera.label ? d.camera.label : d.cameraId;
            setStatus('📷 Камера: ' + label + (liveActive ? ' (Live переключится на следующем кадре)' : ''));
        } catch (err) {
            setStatus('❌ ' + (err && err.message ? err.message : 'Нет связи с сервером'));
        }
    }

    async function loadStatus() {
        try {
            const d = await api('/api/status');
            els.count.textContent = d.photoCount || 0;
            if (d.cameraId !== undefined) setActiveCamera(d.cameraId);
            if (d.motion) {
                els.motionCount.textContent = d.motion.count || 0;
                if (typeof d.motion.threshold === 'number' && document.activeElement !== els.threshold) {
                    els.threshold.value = d.motion.threshold;
                    els.thresholdLabel.textContent = d.motion.threshold;
                }
            }
            if (d.telegram) {
                els.tgSent.textContent = d.telegram.sentCount || 0;
                updateTgBadge(d.telegram.enabled);
            }
            if (typeof d.live === 'boolean') updateLiveUi(d.live);
            if (d.lastPhoto && !currentFeedFile && els.feed.hidden) {
                currentFeedFile = d.lastPhoto;
                els.feed.src = '/api/photo?t=' + Date.now();
                els.feed.hidden = false;
                els.placeholder.style.display = 'none';
                updateGallerySelection();
            } else if (!d.lastPhoto && !currentFeedFile) {
                showPlaceholder();
            }
        } catch (_) { /* сервер недоступен — не спамим */ }
    }

    async function loadServerUrl() {
        try {
            const d = await api('/api/ip');
            if (d && d.url) els.serverUrl.textContent = 'Адрес в сети: ' + d.url;
        } catch (_) { /* ignore */ }
    }

    async function doCapture(options) {
        if (capturing) return;
        capturing = true;
        els.captureBtn.disabled = true;
        els.tgBtn.disabled = true;
        const toTg = !!(options && options.telegram);
        setStatus(toTg ? '📤 Снимаю и отправляю в Telegram…' : '📸 Снимаю…');

        try {
            const d = await api('/api/capture' + (toTg ? '?telegram=1' : ''));
            if (!d.success) {
                setStatus('❌ ' + (d.error || 'Не удалось сделать снимок'));
                return;
            }
            if (!liveActive) showFeed(d.filename);
            let msg;
            if (d.motion) {
                showMotionAlert();
                msg = '🚨 Движение ' + (d.motionPercent || 0) + '%';
            } else {
                msg = '✅ Снимок сохранён';
            }
            if (toTg) {
                if (d.telegramSent) msg += ' · отправлено в Telegram';
                else msg += ' · Telegram: ' + (d.telegramError || 'не отправлено');
            } else if (d.motion && d.telegram) {
                msg += d.telegramSent ? ' · отправлено в Telegram' : ' · Telegram: ' + (d.telegramError || 'ошибка');
            }
            setStatus(msg);
            await loadGallery();
            await loadStatus();
        } catch (err) {
            setStatus('❌ ' + (err && err.message ? err.message : 'Нет связи с сервером'));
        } finally {
            capturing = false;
            els.captureBtn.disabled = false;
            els.tgBtn.disabled = false;
        }
    }

    function updateLiveUi(active) {
        liveActive = !!active;
        if (els.liveBadge) els.liveBadge.classList.toggle('on', liveActive);
        if (liveActive) {
            els.liveBtn.classList.add('active');
            els.liveBtn.innerHTML = '<span class="live-dot"></span>LIVE';
            if (!liveStreamShown) {
                liveStreamShown = true;
                showLiveFeed();
            }
            if (!liveUiTimer) liveUiTimer = setInterval(refreshLiveView, 3000);
        } else {
            els.liveBtn.classList.remove('active');
            els.liveBtn.textContent = '🔴 Live';
            if (liveUiTimer) {
                clearInterval(liveUiTimer);
                liveUiTimer = null;
            }
            if (liveStreamShown) {
                liveStreamShown = false;
                currentFeedFile = null;
                els.feed.hidden = true;
                els.feed.removeAttribute('src');
                els.placeholder.style.display = 'flex';
                updateGallerySelection();
            }
        }
    }

    async function refreshLiveView() {
        try {
            await loadGallery();
            const d = await api('/api/status');
            els.count.textContent = d.photoCount || 0;
            if (d.cameraId !== undefined) setActiveCamera(d.cameraId);
            if (d.motion) els.motionCount.textContent = d.motion.count || 0;
            if (d.telegram) els.tgSent.textContent = d.telegram.sentCount || 0;
            if (typeof d.live === 'boolean' && !d.live && liveActive) {
                updateLiveUi(false);
                await loadStatus();
            }
        } catch (_) { /* ignore */ }
    }

    async function toggleLive() {
        try {
            const action = liveActive ? '/api/live/stop' : '/api/live/start';
            const d = await api(action);
            if (!d.success) {
                setStatus('❌ ' + (d.error || 'Ошибка Live'));
                return;
            }
            updateLiveUi(!!d.live);
            if (d.live) {
                setStatus('🔴 Live включён: смотреть онлайн можно на этой странице (кадр ~' + Math.round((d.intervalMs || 2000) / 1000) + ' сек)');
                await loadGallery();
                await loadStatus();
            } else {
                setStatus('⏹ Live выключен');
                await loadStatus();
            }
        } catch (err) {
            setStatus('❌ ' + (err && err.message ? err.message : 'Нет связи с сервером'));
        }
    }

    function refreshFeed() {
        if (liveActive) {
            showLiveFeed();
            setStatus('🔄 Live-поток обновлён');
            return;
        }
        if (currentFeedFile) {
            els.feed.src = '/photos/' + encodeURIComponent(currentFeedFile) + '?t=' + Date.now();
        } else {
            els.feed.src = '/api/photo?t=' + Date.now();
        }
        setStatus('🔄 Обновлено');
        loadStatus();
    }

    async function clearPhotos() {
        if (!window.confirm('Удалить все снимки?')) return;
        try {
            const d = await api('/api/clear', { method: 'POST' });
            if (!d.success) {
                setStatus('❌ ' + (d.error || 'Ошибка очистки'));
                return;
            }
            if (liveActive) showLiveFeed();
            else showPlaceholder();
            renderGallery([]);
            els.count.textContent = '0';
            els.motionCount.textContent = '0';
            els.tgSent.textContent = '0';
            setStatus('🗑️ Все снимки удалены');
        } catch (err) {
            setStatus('❌ ' + (err && err.message ? err.message : 'Нет связи с сервером'));
        }
    }

    async function saveTg() {
        const token = els.tgToken.value.trim();
        const chat = els.tgChat.value.trim();
        if (!token && !chat) {
            setTgTransient('⚠️ Введите Token и Chat ID', 4000);
            return;
        }
        const payload = {};
        if (token) payload.token = token;
        if (chat) payload.chat = chat;
        try {
            const d = await api('/api/telegram/config', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });
            if (d.enabled) {
                els.tgToken.value = '';
                els.tgChat.value = '';
                updateTgBadge(true);
                setTgTransient('✅ Сохранено', 3000);
            } else {
                updateTgBadge(false);
                setTgTransient('⚠️ Нужны и Token, и Chat ID', 4000);
            }
        } catch (err) {
            setTgTransient('❌ ' + (err && err.message ? err.message : 'Нет связи с сервером'), 5000);
        }
    }

    async function testTg() {
        els.testTgBtn.disabled = true;
        setTgTransient('📨 Отправляю тест…', 15000);
        try {
            const d = await api('/api/telegram/test');
            if (d.success) {
                setTgTransient('✅ Тест отправлен в Telegram', 8000);
                setStatus('✅ Telegram работает');
            } else {
                setTgTransient('❌ ' + (d.error || 'Ошибка Telegram'), 10000);
                setStatus('❌ Telegram: ' + (d.error || 'ошибка'));
            }
        } catch (err) {
            setTgTransient('❌ ' + (err && err.message ? err.message : 'Нет связи с сервером'), 6000);
        } finally {
            els.testTgBtn.disabled = false;
        }
    }

    let thresholdTimer = null;
    function setPwStatus(text, isError) {
        els.pwStatus.textContent = text;
        els.pwStatus.className = 'hint' + (isError ? ' error' : ' ok');
    }

    async function changePassword() {
        const current = els.pwCurrent.value;
        const next = els.pwNew.value;
        const confirm = els.pwConfirm.value;
        if (!current || !next) {
            setPwStatus('⚠️ Заполните все поля', true);
            return;
        }
        if (next.length < 6) {
            setPwStatus('⚠️ Новый пароль должен быть не короче 6 символов', true);
            return;
        }
        if (next !== confirm) {
            setPwStatus('⚠️ Новый пароль и подтверждение не совпадают', true);
            return;
        }
        els.savePwBtn.disabled = true;
        setPwStatus('💾 Сохраняю новый пароль…', false);
        try {
            const d = await api('/api/auth/password', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ current: current, next: next }),
            });
            if (!d.success) {
                setPwStatus('❌ ' + (d.error || 'Не удалось сменить пароль'), true);
                return;
            }
            els.pwCurrent.value = '';
            els.pwNew.value = '';
            els.pwConfirm.value = '';
            setPwStatus('✅ Пароль изменён. Сейчас браузер попросит войти заново с новым паролем…', false);
            setTimeout(function () { window.location.reload(); }, 1800);
        } catch (err) {
            setPwStatus('❌ ' + (err && err.message ? err.message : 'Нет связи с сервером'), true);
        } finally {
            els.savePwBtn.disabled = false;
        }
    }

    function onThresholdInput() {
        els.thresholdLabel.textContent = els.threshold.value;
        if (thresholdTimer) clearTimeout(thresholdTimer);
        thresholdTimer = setTimeout(async function () {
            try {
                await api('/api/motion/threshold?value=' + encodeURIComponent(els.threshold.value));
            } catch (_) { /* ignore */ }
        }, 300);
    }

    function updateWakeBtn() {
        if (wakeLock) {
            els.wakeBtn.classList.add('active');
            els.wakeBtn.textContent = '🔆 Экран не гаснет (вкл)';
        } else {
            els.wakeBtn.classList.remove('active');
            els.wakeBtn.textContent = '🔆 Не гасить экран';
        }
    }

    async function requestWakeLock() {
        if (!('wakeLock' in navigator)) {
            setStatus('❌ Браузер не поддерживает Wake Lock (откройте http://localhost:3000)');
            return;
        }
        try {
            wakeLock = await navigator.wakeLock.request('screen');
            wakeWanted = true;
            updateWakeBtn();
            setStatus('🔆 Экран не будет гаснуть, пока открыта эта страница');
            wakeLock.addEventListener('release', function () {
                wakeLock = null;
                updateWakeBtn();
            });
        } catch (err) {
            wakeWanted = false;
            setStatus('❌ Wake Lock: ' + (err && err.message ? err.message : 'недоступно'));
        }
    }

    async function toggleWakeLock() {
        if (wakeLock) {
            wakeWanted = false;
            try { await wakeLock.release(); } catch (_) { /* ignore */ }
            wakeLock = null;
            updateWakeBtn();
            setStatus('🔆 Wake Lock выключен');
        } else {
            await requestWakeLock();
        }
    }

    document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'visible' && wakeWanted && !wakeLock) {
            requestWakeLock();
        }
    });

    function bindEvents() {
        els.tgToggle.addEventListener('click', function () {
            els.tgPanel.classList.toggle('open');
        });
        els.pwToggle.addEventListener('click', function () {
            els.pwPanel.classList.toggle('open');
        });
        els.savePwBtn.addEventListener('click', changePassword);
        els.pwConfirm.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') changePassword();
        });
        els.captureBtn.addEventListener('click', function () { doCapture(); });
        els.tgBtn.addEventListener('click', function () { doCapture({ telegram: true }); });
        els.liveBtn.addEventListener('click', toggleLive);
        els.refreshBtn.addEventListener('click', refreshFeed);
        els.clearBtn.addEventListener('click', clearPhotos);
        els.saveTgBtn.addEventListener('click', saveTg);
        els.testTgBtn.addEventListener('click', testTg);
        els.toggleTokenBtn.addEventListener('click', function () {
            const hidden = els.tgToken.type === 'password';
            els.tgToken.type = hidden ? 'text' : 'password';
            els.toggleTokenBtn.textContent = hidden ? '🙈' : '👁️';
            els.toggleTokenBtn.setAttribute('aria-label', hidden ? 'Скрыть токен' : 'Показать токен');
        });
        els.threshold.addEventListener('input', onThresholdInput);
        els.wakeBtn.addEventListener('click', toggleWakeLock);
        els.cameraButtons.addEventListener('click', function (e) {
            const btn = e.target && e.target.closest ? e.target.closest('.cam-btn') : null;
            if (btn && btn.dataset.camera !== undefined) selectCamera(btn.dataset.camera);
        });
        els.feed.addEventListener('error', function () {
            if (els.feed.hidden) return;
            if (liveActive) {
                loadStatus();
                return;
            }
            showPlaceholder();
        });
        els.tgToken.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') els.tgChat.focus();
        });
        els.tgChat.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') saveTg();
        });
    }

    function start() {
        cacheElements();
        bindEvents();
        loadServerUrl();
        loadGallery();
        loadStatus();
        setInterval(loadStatus, 10000);
        setInterval(function () {
            // Автообновление галереи, если ничего не происходит
            if (!capturing) loadGallery();
        }, 30000);
        setStatus('Готов');
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', start);
    } else {
        start();
    }
})();
