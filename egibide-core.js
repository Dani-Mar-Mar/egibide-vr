/**
 * egibide-run.js — Valoración de salas (1-5 ★), Modo Aleatorio con Nexo, Anonimización RGPD y Ranking
 * - Se carga automáticamente desde egibide-core.js (sin editar los HTML de las salas).
 * - Enmascara cada palabra dejando solo primera, central y última letra antes de guardar en Firebase.
 */
(function () {
  'use strict';

  const FIREBASE_CONFIG = {
    apiKey: 'AIzaSyDwleXaZ4CG35fQYvBhZD1T6Mtpun2ak7c',
    authDomain: 'escape-room-vr-34ee1.firebaseapp.com',
    databaseURL: 'https://escape-room-vr-34ee1-default-rtdb.europe-west1.firebasedatabase.app',
    projectId: 'escape-room-vr-34ee1',
    storageBucket: 'escape-room-vr-34ee1.firebasestorage.app',
    messagingSenderId: '520782590575',
    appId: '1:520782590575:web:e89a61991b78d88d95939a'
  };

  // Lista de respaldo por si se inicia sin pasar por jugar.html
  const SALAS_RESPALDO = [
    { path: 'electromecanica/Sala3.html', nombre: 'Electromecánica · Sala 3' },
    { path: 'electromecanica/Sala6.html', nombre: 'Electromecánica · Sala 6' }
  ];

  const DEFAULT_MINUTOS = 15;
  const NEXO_CAMARAS_TRANSICION = 2;
  const STORAGE_KEY = 'egibide_random_run_v1';

  const scriptSrc = (document.currentScript && document.currentScript.src) || '';
  const BASE_URL = scriptSrc
    ? scriptSrc.replace(/egibide-run\.js(\?.*)?$/, '')
    : new URL('./', location.href).href;

  let db = null;
  let timerInterval = null;
  let ratedThisPage = false;
  let timeUpShown = false;
  let modalOpen = false;
  let pauseStartMs = 0;

  /* ---------- Carga de SDKs y Autenticación Anónima ---------- */
  function loadScriptOnce(src) {
    return new Promise((resolve, reject) => {
      if (document.querySelector(`script[src="${src}"]`)) return resolve();
      const s = document.createElement('script');
      s.src = src;
      s.async = false;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error('Error cargando ' + src));
      document.head.appendChild(s);
    });
  }

  async function ensureDB() {
    if (db) return db;
    if (!window.firebase || typeof window.firebase.database !== 'function' || typeof window.firebase.auth !== 'function') {
      await loadScriptOnce('https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js');
      await loadScriptOnce('https://www.gstatic.com/firebasejs/10.14.1/firebase-auth-compat.js');
      await loadScriptOnce('https://www.gstatic.com/firebasejs/10.14.1/firebase-database-compat.js');
    }
    if (!firebase.apps.length) firebase.initializeApp(FIREBASE_CONFIG);

    if (!window.__egibideAuthPromise) {
      window.__egibideAuthPromise = new Promise((resolve, reject) => {
        const auth = firebase.auth();
        const unsub = auth.onAuthStateChanged((user) => {
          unsub();
          if (user) resolve(user);
          else {
            auth.signInAnonymously()
              .then((c) => resolve(c.user))
              .catch((e) => {
                window.__egibideAuthPromise = null;
                reject(e);
              });
          }
        }, (err) => {
          window.__egibideAuthPromise = null;
          reject(err);
        });
      });
    }
    await window.__egibideAuthPromise;

    db = firebase.database();
    return db;
  }

  /* ---------- Utilidades de rutas y sesión ---------- */
  function getRelativePath() {
    let rel = location.href.split('?')[0].split('#')[0];
    if (rel.startsWith(BASE_URL)) rel = rel.slice(BASE_URL.length);
    else rel = location.pathname.replace(/^\/+/, '');
    return decodeURIComponent(rel);
  }

  function getRoomSlug() {
    return (getRelativePath().replace(/\.html$/i, '') || 'inicio').replace(/[.#$\[\]\/]/g, '_');
  }

  function getRoomDisplayName() {
    const rel = getRelativePath();
    const run = loadRun();
    if (run && Array.isArray(run.queue)) {
      const found = run.queue.find((s) => s.path.toLowerCase() === rel.toLowerCase());
      if (found && found.nombre) return found.nombre;
    }
    const parts = rel.split('/');
    if (parts.length >= 2) {
      const carpeta = parts[0].charAt(0).toUpperCase() + parts[0].slice(1);
      const sala = parts[parts.length - 1].replace(/\.html$/i, '').replace(/[-_]+/g, ' ');
      return `${carpeta} · ${sala}`;
    }
    return (document.title || rel || 'Sala VR').split('·')[0].trim();
  }

  function isSpecialPage() {
    const p = getRelativePath().toLowerCase();
    return p === '' || p === 'index.html' || p === 'nexo.html' || p === 'ranking.html' || p === 'jugar.html';
  }

  function loadRun() {
    try {
      const raw = sessionStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function saveRun(run) {
    try {
      if (!run) sessionStorage.removeItem(STORAGE_KEY);
      else sessionStorage.setItem(STORAGE_KEY, JSON.stringify(run));
    } catch (e) {}
  }

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function exitVRIfNeeded() {
    const scene = document.querySelector('a-scene');
    if (scene && scene.is && scene.is('vr-mode') && typeof scene.exitVR === 'function') {
      try { scene.exitVR(); } catch (e) {}
    }
    if (document.pointerLockElement && document.exitPointerLock) {
      try { document.exitPointerLock(); } catch (e) {}
    }
  }

  function escapeHtml(str) {
    return String(str || '').replace(/[&<>"']/g, (m) => ({
      '&': '&', '<': '<', '>': '>', '"': '"', "'": '''
    }[m]));
  }

  /* ---------- Anonimización: primera, central y última letra de cada palabra ---------- */
  function anonimizarPalabra(w) {
    if (/^\d+$/.test(w)) return w; // Mantiene números (ej: "Equipo 4" -> "E**i*o 4")
    const chars = Array.from(w);
    const len = chars.length;
    if (len <= 2) return chars[0] + '*';
    if (len === 3) return chars[0] + '*' + chars[2];
    const mid = Math.floor(len / 2);
    return chars
      .map((ch, idx) => (idx === 0 || idx === mid || idx === len - 1 ? ch : '*'))
      .join('');
  }

  function anonimizarNombre(raw) {
    const palabras = String(raw || '').trim().split(/\s+/).filter(Boolean);
    if (!palabras.length) return '';
    return palabras.map(anonimizarPalabra).join(' ');
  }

  /* ---------- Estilos de HUD y ventanas modales ---------- */
  function injectStyles() {
    if (document.getElementById('egibide-run-styles')) return;
    const style = document.createElement('style');
    style.id = 'egibide-run-styles';
    style.textContent = `
      #eg-timer-hud {
        position: fixed; top: 12px; right: 12px; z-index: 9990;
        background: rgba(8, 15, 28, 0.9); color: #f8fafc;
        border: 1.5px solid #5af5c8; border-radius: 12px;
        padding: 8px 14px; font: 700 13px/1.3 system-ui, sans-serif;
        display: flex; align-items: center; gap: 12px;
        box-shadow: 0 6px 20px rgba(0,0,0,0.45); backdrop-filter: blur(5px);
      }
      #eg-timer-hud.urgent { border-color: #ef4444; color: #fecaca; animation: egPulse 1s infinite; }
      @keyframes egPulse { 50% { transform: scale(1.03); } }
      .eg-modal-backdrop {
        position: fixed; inset: 0; z-index: 10000;
        background: rgba(5, 11, 22, 0.9); backdrop-filter: blur(6px);
        display: flex; align-items: center; justify-content: center;
        padding: 18px; font-family: system-ui, -apple-system, sans-serif; color: #f8fafc;
      }
      .eg-modal-card {
        background: #0f1b2e; border: 2px solid #5af5c8; border-radius: 18px;
        padding: 24px 26px; width: 100%; max-width: 460px; max-height: 92vh;
        overflow-y: auto; text-align: center; box-shadow: 0 16px 40px rgba(0,0,0,0.6);
      }
      .eg-modal-card h2 { margin: 0 0 6px; color: #5af5c8; font-size: 22px; }
      .eg-modal-card p { margin: 6px 0 14px; color: #cbd5e1; font-size: 14px; line-height: 1.45; }
      .eg-stars { display: flex; justify-content: center; gap: 8px; margin: 14px 0 10px; }
      .eg-star-btn {
        background: none; border: none; font-size: 38px; cursor: pointer;
        color: #334155; transition: transform 0.12s, color 0.12s; padding: 2px;
      }
      .eg-star-btn.active { color: #facc15; text-shadow: 0 0 12px rgba(250,204,21,0.55); }
      .eg-star-btn:hover { transform: scale(1.18); }
      .eg-input {
        width: 100%; box-sizing: border-box; padding: 11px 13px; margin: 8px 0;
        border-radius: 10px; border: 1.5px solid #334155; background: #091220;
        color: #fff; font-size: 14px; outline: none;
      }
      .eg-input:focus { border-color: #5af5c8; }
      .eg-btn {
        padding: 11px 18px; border-radius: 10px; border: none;
        font-weight: 800; font-size: 14px; cursor: pointer; margin: 6px 4px 0;
      }
      .eg-btn-primary { background: #2ce8b5; color: #05261d; }
      .eg-btn-primary:disabled { opacity: 0.45; cursor: not-allowed; }
      .eg-btn-secondary { background: #334155; color: #f1f5f9; }
      .eg-stat-grid {
        display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin: 14px 0;
      }
      .eg-stat-box {
        background: #091322; border: 1px solid #1e3a5f; border-radius: 12px; padding: 10px;
      }
      .eg-stat-num { font-size: 26px; font-weight: 900; color: #facc15; }
      .eg-stat-lbl { font-size: 11px; color: #94a3b8; text-transform: uppercase; }
      .eg-rank-list {
        text-align: left; margin-top: 14px; background: #091220;
        border: 1px solid #1e293b; border-radius: 12px; padding: 10px 12px;
        max-height: 220px; overflow-y: auto;
      }
      .eg-rank-row {
        display: flex; justify-content: space-between; align-items: center;
        padding: 6px 4px; border-bottom: 1px solid rgba(255,255,255,0.07); font-size: 13px;
      }
      .eg-rank-row:last-child { border-bottom: none; }
      .eg-rank-row.me { background: rgba(90,245,200,0.14); border-radius: 6px; padding: 6px 8px; }
      .eg-badge-rooms { color: #facc15; font-weight: 800; }
    `;
    document.head.appendChild(style);
  }

  /* ---------- Navegación del Modo Aleatorio a través del Nexo ---------- */
  function getNextRoomFromQueue(run) {
    if (!run || !Array.isArray(run.queue)) return null;
    const completedSet = new Set((run.completed || []).map((c) => c.path.toLowerCase()));
    return run.queue.find((item) => !completedSet.has(item.path.toLowerCase())) || null;
  }

  function goToNextStep(run) {
    const next = getNextRoomFromQueue(run);
    if (!next) {
      showTimeUpModal(true);
      return;
    }
    const nextUrl = new URL(next.path, BASE_URL).href;
    if (run.usarNexo !== false) {
      const nexoUrl = new URL('nexo.html', BASE_URL);
      nexoUrl.searchParams.set('next', nextUrl);
      nexoUrl.searchParams.set('camaras', String(run.camarasNexo || NEXO_CAMARAS_TRANSICION));
      location.href = nexoUrl.href;
    } else {
      location.href = nextUrl;
    }
  }

  /* ---------- 1. CUESTIONARIO DE VALORACIÓN (1 A 5 ESTRELLAS) ---------- */
  function showRatingModal(onDone) {
    if (modalOpen) return;
    modalOpen = true;
    exitVRIfNeeded();
    injectStyles();

    const run = loadRun();
    if (run && run.active) pauseStartMs = Date.now();

    const roomName = getRoomDisplayName();
    const roomSlug = getRoomSlug();
    let selectedStars = 0;

    const backdrop = document.createElement('div');
    backdrop.className = 'eg-modal-backdrop';
    backdrop.innerHTML = `
      <div class="eg-modal-card">
        <h2>⭐ ¡Sala superada!</h2>
        <p>¿Qué te ha parecido <strong>${escapeHtml(roomName)}</strong>?<br>Valórala de 1 a 5 estrellas antes de continuar.</p>
        <div class="eg-stars" id="eg-stars-box">
          ${[1, 2, 3, 4, 5].map((n) => `<button type="button" class="eg-star-btn" data-val="${n}" aria-label="${n} estrellas">★</button>`).join('')}
        </div>
        <div id="eg-star-text" style="font-size:13px;color:#facc15;min-height:20px;font-weight:700"></div>
        <input id="eg-comment" class="eg-input" type="text" maxlength="120" placeholder="Comentario breve opcional (qué mejorarías o qué te gustó)" />
        <div>
          <button id="eg-send-rating" class="eg-btn eg-btn-primary" disabled>Enviar y continuar</button>
          <button id="eg-skip-rating" class="eg-btn eg-btn-secondary">Omitir</button>
        </div>
      </div>
    `;
    document.body.appendChild(backdrop);

    const labels = ['', '1 ★ · Muy mejorable', '2 ★ · Regular', '3 ★ · Bien', '4 ★ · Muy buena', '5 ★ · ¡Espectacular!'];
    const starBtns = backdrop.querySelectorAll('.eg-star-btn');
    const starText = backdrop.querySelector('#eg-star-text');
    const sendBtn = backdrop.querySelector('#eg-send-rating');

    function paintStars(n) {
      starBtns.forEach((b) => {
        b.classList.toggle('active', Number(b.dataset.val) <= n);
      });
      starText.textContent = labels[n] || '';
    }

    starBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedStars = Number(btn.dataset.val);
        paintStars(selectedStars);
        sendBtn.disabled = false;
      });
    });

    function closeAndContinue() {
      if (pauseStartMs > 0) {
        const cur = loadRun();
        if (cur && cur.active) {
          cur.endAt += (Date.now() - pauseStartMs);
          saveRun(cur);
        }
        pauseStartMs = 0;
      }
      backdrop.remove();
      modalOpen = false;
      if (typeof onDone === 'function') onDone();
    }

    sendBtn.addEventListener('click', async () => {
      if (!selectedStars) return;
      sendBtn.disabled = true;
      sendBtn.textContent = 'Guardando...';
      const comment = (backdrop.querySelector('#eg-comment').value || '').trim();
      try {
        const database = await ensureDB();
        await database.ref(`valoraciones/${roomSlug}`).push({
          sala: roomName,
          ruta: getRelativePath(),
          estrellas: selectedStars,
          comentario: comment,
          modo: (run && run.active) ? 'aleatorio' : 'libre',
          fecha: Date.now()
        });
      } catch (err) {
        console.warn('[EgibideRun] No se pudo guardar la valoración:', err);
      }
      closeAndContinue();
    });

    backdrop.querySelector('#eg-skip-rating').addEventListener('click', closeAndContinue);
  }

  /* ---------- 2. PANTALLA DE TIEMPO FINALIZADO + REGISTRO ANONIMIZADO ---------- */
  async function renderRankingInto(container, highlightId) {
    container.innerHTML = '<div style="text-align:center;color:#94a3b8;padding:12px;">Cargando ranking...</div>';
    try {
      const database = await ensureDB();
      const snap = await database.ref('ranking').once('value');
      const items = [];
      snap.forEach((ch) => {
        const v = ch.val();
        if (v) items.push({ id: ch.key, ...v });
      });

      items.sort((a, b) => {
        if ((b.salasSuperadas || 0) !== (a.salasSuperadas || 0)) {
          return (b.salasSuperadas || 0) - (a.salasSuperadas || 0);
        }
        return (a.segundosUsados || 99999) - (b.segundosUsados || 99999);
      });

      if (!items.length) {
        container.innerHTML = '<div style="text-align:center;color:#94a3b8;padding:10px;">Sé el primero en aparecer en el ranking.</div>';
        return;
      }

      container.innerHTML = items.slice(0, 15).map((item, idx) => {
        const medal = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`;
        const grp = item.grupo ? ` <span style="color:#94a3b8;font-size:11px">(${escapeHtml(item.grupo)})</span>` : '';
        const mins = Math.floor((item.segundosUsados || 0) / 60);
        const secs = String((item.segundosUsados || 0) % 60).padStart(2, '0');
        return `
          <div class="eg-rank-row ${item.id === highlightId ? 'me' : ''}">
            <span><strong>${medal}</strong> ${escapeHtml(item.nombre || 'A*****')}${grp}</span>
            <span class="eg-badge-rooms">🏆 ${item.salasSuperadas || 0} salas · ${mins}:${secs}</span>
          </div>
        `;
      }).join('');
    } catch (err) {
      container.innerHTML = '<div style="color:#fca5a5;padding:10px;">No se pudo cargar el ranking (revisa las reglas de Firebase).</div>';
    }
  }

  function showTimeUpModal(allCleared = false) {
    if (timeUpShown) return;
    timeUpShown = true;
    modalOpen = true;
    exitVRIfNeeded();
    injectStyles();

    if (timerInterval) clearInterval(timerInterval);

    const run = loadRun() || { completed: [], startedAt: Date.now(), durationSec: DEFAULT_MINUTOS * 60 };
    const segundosUsados = Math.min(
      run.durationSec || DEFAULT_MINUTOS * 60,
      Math.max(1, Math.round((Date.now() - (run.startedAt || Date.now())) / 1000))
    );
    const totalSalas = (run.completed || []).length;
    const nombresSalas = (run.completed || []).map((c) => c.nombre);

    run.active = false;
    saveRun(null);

    const backdrop = document.createElement('div');
    backdrop.className = 'eg-modal-backdrop';
    backdrop.innerHTML = `
      <div class="eg-modal-card">
        <h2>${allCleared ? '🎉 ¡Has completado todas las salas!' : '⏱️ ¡Tiempo finalizado!'}</h2>
        <p>${allCleared ? '¡Enhorabuena! Has superado el circuito completo.' : 'Se acabó el tiempo de la partida aleatoria. Guarda tu puntuación en el ranking.'}</p>

        <div class="eg-stat-grid">
          <div class="eg-stat-box">
            <div class="eg-stat-num">${totalSalas}</div>
            <div class="eg-stat-lbl">Salas superadas</div>
          </div>
          <div class="eg-stat-box">
            <div class="eg-stat-num">${Math.floor(segundosUsados / 60)}:${String(segundosUsados % 60).padStart(2, '0')}</div>
            <div class="eg-stat-lbl">Tiempo total</div>
          </div>
        </div>

        <div id="eg-form-box">
          <input id="eg-player-name" class="eg-input" type="text" maxlength="32" placeholder="Escribe tu nombre o alias del equipo" />
          <div id="eg-privacy-preview" style="font-size:12px;color:#5af5c8;margin:-2px 0 6px;min-height:18px;">
            🔒 Por privacidad, solo se guardarán 3 letras por palabra (primera, central y última).
          </div>
          <select id="eg-player-group" class="eg-input">
            <option value="">Selecciona tu ciclo / departamento (opcional)</option>
            <option value="Electromecánica">Electromecánica</option>
            <option value="Automoción">Automoción</option>
            <option value="Soldadura">Soldadura</option>
            <option value="Pintura">Pintura</option>
            <option value="Sostenibilidad">Sostenibilidad</option>
            <option value="Otro grupo">Otro grupo</option>
          </select>
          <button id="eg-save-rank" class="eg-btn eg-btn-primary" style="width:100%;">🏆 Guardar en el Ranking</button>
        </div>

        <div class="eg-rank-list" id="eg-rank-list"></div>

        <div style="margin-top:14px;">
          <button id="eg-play-again" class="eg-btn eg-btn-primary">🔀 Jugar otra vez</button>
          <button id="eg-go-menu" class="eg-btn eg-btn-secondary">🏠 Volver al menú</button>
        </div>
      </div>
    `;
    document.body.appendChild(backdrop);

    const rankListEl = backdrop.querySelector('#eg-rank-list');
    renderRankingInto(rankListEl, null);

    const nameInput = backdrop.querySelector('#eg-player-name');
    const previewEl = backdrop.querySelector('#eg-privacy-preview');
    nameInput.addEventListener('input', () => {
      const oculto = anonimizarNombre(nameInput.value);
      previewEl.textContent = oculto
        ? `🔒 En el ranking aparecerás como: ${oculto}`
        : '🔒 Por privacidad, solo se guardarán 3 letras por palabra (primera, central y última).';
    });

    const saveBtn = backdrop.querySelector('#eg-save-rank');
    saveBtn.addEventListener('click', async () => {
      const nombreReal = (nameInput.value || '').trim();
      const grupo = (backdrop.querySelector('#eg-player-group').value || '').trim();

      if (!nombreReal) {
        nameInput.focus();
        return;
      }

      const nombreOculto = anonimizarNombre(nombreReal);
      saveBtn.disabled = true;
      saveBtn.textContent = 'Guardando...';

      let savedId = null;
      try {
        const database = await ensureDB();
        const ref = await database.ref('ranking').push({
          nombre: nombreOculto,
          grupo,
          salasSuperadas: totalSalas,
          salas: nombresSalas,
          segundosUsados,
          completadoTodo: allCleared,
          fecha: Date.now()
        });
        savedId = ref.key;
        backdrop.querySelector('#eg-form-box').innerHTML =
          `<div style="color:#5af5c8;font-weight:800;padding:8px;">✅ Guardado en el ranking como <strong>${escapeHtml(nombreOculto)}</strong></div>`;
      } catch (err) {
        saveBtn.disabled = false;
        saveBtn.textContent = 'Reintentar guardar';
        console.warn('[EgibideRun] Error guardando ranking:', err);
      }
      renderRankingInto(rankListEl, savedId);
    });

    backdrop.querySelector('#eg-play-again').addEventListener('click', () => {
      location.href = new URL('jugar.html', BASE_URL).href;
    });
    backdrop.querySelector('#eg-go-menu').addEventListener('click', () => {
      location.href = new URL('index.html', BASE_URL).href;
    });
  }

  /* ---------- 3. CRONÓMETRO PERSISTENTE ENTRE SALAS ---------- */
  function startTimerHUD() {
    const run = loadRun();
    if (!run || !run.active) return;

    injectStyles();
    let hud = document.getElementById('eg-timer-hud');
    if (!hud) {
      hud = document.createElement('div');
      hud.id = 'eg-timer-hud';
      document.body.appendChild(hud);
    }

    function updateClock() {
      if (modalOpen) return;
      const cur = loadRun();
      if (!cur || !cur.active) return;
      const remSec = Math.max(0, Math.ceil((cur.endAt - Date.now()) / 1000));
      const m = Math.floor(remSec / 60);
      const s = String(remSec % 60).padStart(2, '0');
      hud.innerHTML = `<span>⏱️ ${m}:${s}</span><span>🏆 ${(cur.completed || []).length} salas</span>`;
      hud.classList.toggle('urgent', remSec <= 60);

      if (remSec <= 0) {
        showTimeUpModal(false);
      }
    }

    updateClock();
    if (timerInterval) clearInterval(timerInterval);
    timerInterval = setInterval(updateClock, 500);
  }

  /* ---------- 4. REGISTRO AUTOMÁTICO DE VICTORIA EN CUALQUIER SALA ---------- */
  function markCurrentRoomCompletedAndAskRating(afterCallback) {
    if (isSpecialPage()) {
      if (typeof afterCallback === 'function') afterCallback();
      return;
    }

    const run = loadRun();
    if (run && run.active) {
      const rel = getRelativePath();
      const already = (run.completed || []).some((c) => c.path.toLowerCase() === rel.toLowerCase());
      if (!already) {
        run.completed = run.completed || [];
        run.completed.push({ path: rel, nombre: getRoomDisplayName(), ts: Date.now() });
        saveRun(run);
      }
    }

    if (ratedThisPage) {
      if (run && run.active) goToNextStep(run);
      else if (typeof afterCallback === 'function') afterCallback();
      return;
    }

    ratedThisPage = true;
    showRatingModal(() => {
      const updatedRun = loadRun();
      if (updatedRun && updatedRun.active) {
        goToNextStep(updatedRun);
      } else if (typeof afterCallback === 'function') {
        afterCallback();
      }
    });
  }

  /* ---------- Interceptar EgibideVR.registrarVictoria e irSiguiente automáticamente ---------- */
  function hookEgibideVR() {
    if (!window.EgibideVR || window.EgibideVR.__egRunHooked) return;
    window.EgibideVR.__egRunHooked = true;

    if (typeof window.EgibideVR.registrarVictoria === 'function') {
      const origWin = window.EgibideVR.registrarVictoria.bind(window.EgibideVR);
      window.EgibideVR.registrarVictoria = function () {
        const res = origWin.apply(this, arguments);
        setTimeout(() => markCurrentRoomCompletedAndAskRating(), 900);
        return res;
      };
    }

    if (typeof window.EgibideVR.irSiguiente === 'function') {
      const origNext = window.EgibideVR.irSiguiente.bind(window.EgibideVR);
      window.EgibideVR.irSiguiente = function () {
        const run = loadRun();
        if (run && run.active) {
          markCurrentRoomCompletedAndAskRating();
          return;
        }
        if (!ratedThisPage && !isSpecialPage()) {
          markCurrentRoomCompletedAndAskRating(() => origNext.apply(this, arguments));
          return;
        }
        return origNext.apply(this, arguments);
      };
    }
  }

  /* ---------- API Pública: window.EgibideRun ---------- */
  window.EgibideRun = {
    iniciarModoAleatorio(opciones = {}) {
      const minutos = Number(opciones.minutos) || DEFAULT_MINUTOS;
      const lista = Array.isArray(opciones.salas) && opciones.salas.length ? opciones.salas : SALAS_RESPALDO;
      const cola = shuffle(lista);
      const now = Date.now();
      const run = {
        active: true,
        startedAt: now,
        durationSec: minutos * 60,
        endAt: now + minutos * 60 * 1000,
        completed: [],
        queue: cola,
        usarNexo: opciones.usarNexo !== false,
        camarasNexo: opciones.camarasNexo || NEXO_CAMARAS_TRANSICION
      };
      saveRun(run);
      location.href = new URL(cola[0].path, BASE_URL).href;
    },

    completarSala() {
      markCurrentRoomCompletedAndAskRating();
    },

    terminarAhora() {
      showTimeUpModal(false);
    }
  };

  /* ---------- Auto-arranque ---------- */
  function boot() {
    hookEgibideVR();
    startTimerHUD();

    const params = new URLSearchParams(location.search);
    if (params.get('modo') === 'aleatorio') {
      const mins = Number(params.get('minutos')) || DEFAULT_MINUTOS;
      window.EgibideRun.iniciarModoAleatorio({ minutos: mins });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
  window.addEventListener('load', hookEgibideVR);
})();
/* === Auto-carga de Multijugador + Valoraciones y Ranking === */
(function () {
  if (window.__egibideModulesBooted) return;
  window.__egibideModulesBooted = true;

  const coreSrc = document.currentScript && document.currentScript.src;
  const resolveUrl = (file) =>
    coreSrc ? coreSrc.replace(/egibide-core\.js(\?.*)?$/, file) : file;

  function loadExtra(file, onLoad) {
    const s = document.createElement('script');
    s.src = resolveUrl(file);
    if (onLoad) s.onload = onLoad;
    document.head.appendChild(s);
  }

  function bootExtras() {
    loadExtra('egibide-run.js?v=5');
    if (document.querySelector('a-scene')) {
      if (window.EgibideMP) window.EgibideMP.init();
      else loadExtra('egibide-mp.js?v=5', () => window.EgibideMP && window.EgibideMP.init());
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootExtras);
  } else {
    bootExtras();
  }
})();
