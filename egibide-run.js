/**
 * egibide-run.js (v10)
 * - Bloqueo seguro de escena 3D, pointerLock, fullscreen y sesión WebXR al abrir modales (PC y gafas VR).
 * - Temporizador en modo aleatorio (visible en todas las salas y el Nexo).
 * - Sistema de puntos: +200 pts por sala superada, -50 pts por saltar sala con penalización.
 * - Botón "Saltar sala (-50 pts)" en HUD 2D y en pared 3D junto a "Reiniciar objetos".
 * - Filtro anti-insultos (castellano, euskera e inglés + variantes camufladas) en nombre y comentarios.
 * - Cuadrícula con iconos de las 13 familias profesionales de EGIBIDE.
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

  const SALAS_RESPALDO = [
    { path: 'electromecanica/Sala3.html', nombre: 'Electromecánica · Sala 3' },
    { path: 'electromecanica/Sala6.html', nombre: 'Electromecánica · Sala 6' }
  ];

  // 13 familias profesionales de EGIBIDE (Grado Medio y Grado Superior) con icono
  const FAMILIAS_EGIBIDE = [
    { value: '💼 Administración y Gestión', label: '💼 Administración y Gestión' },
    { value: '🛍️ Comercio y Marketing', label: '🛍️ Comercio y Marketing' },
    { value: '⚡ Electricidad y Electrónica', label: '⚡ Electricidad y Electrónica' },
    { value: '⚙️ Fabricación Mecánica', label: '⚙️ Fabricación Mecánica' },
    { value: '🍽️ Hostelería y Turismo', label: '🍽️ Hostelería y Turismo' },
    { value: '✂️ Imagen Personal', label: '✂️ Imagen Personal' },
    { value: '💻 Informática y Comunicaciones', label: '💻 Informática y Comunicaciones' },
    { value: '🔧 Instalación y Mantenimiento', label: '🔧 Instalación y Mantenimiento' },
    { value: '🧪 Química', label: '🧪 Química' },
    { value: '🩺 Sanidad', label: '🩺 Sanidad' },
    { value: '🌿 Seguridad y Medioambiente', label: '🌿 Seguridad y Medioambiente' },
    { value: '🤝 Serv. Socioculturales y Comunidad', label: '🤝 Servicios Socioculturales y a la Comunidad' },
    { value: '🚗 Transporte y Mant. de Vehículos', label: '🚗 Transporte y Mantenimiento de Vehículos' },
    { value: '🎓 Otro grupo / Visitante', label: '🎓 Otro grupo / Visitante' }
  ];

  const FAMILIA_LABEL_MAP = Object.fromEntries(FAMILIAS_EGIBIDE.map((f) => [f.value, f.label]));

  const DEFAULT_MINUTOS = 10;
  const NEXO_CAMARAS_TRANSICION = 1;
  const PUNTOS_COMPLETAR = 200;
  const PENALIZACION_SALTAR = 50;
  const STORAGE_KEY = 'egibide_random_run_v2';
  const FINISHED_KEY = 'egibide_finished_run_v1';

  const scriptSrc = (document.currentScript && document.currentScript.src) || '';
  const BASE_URL = scriptSrc
    ? scriptSrc.replace(/egibide-run\.js(\?.*)?$/, '')
    : new URL('./', location.href).href;

  let db = null;
  let timerInterval = null;
  let ratedThisPage = false;
  let timeUpShown = false;
  let modalOpen = false;
  let wasInVRBeforeModal = false;
  let victoryRegistered = false;
  let victoryAutoTimer = null;
  let pauseStartMs = 0;
  let pageLoadedAt = Date.now();
  let freeStartMs = Date.now();
  let wallButtonInjected = false;

  /* ---------- Escudo contra recaptura de Pointer Lock mientras hay un modal ---------- */
  if (!window.__egPointerLockGuarded && typeof Element !== 'undefined' && Element.prototype && Element.prototype.requestPointerLock) {
    window.__egPointerLockGuarded = true;
    const origRequestPointerLock = Element.prototype.requestPointerLock;
    Element.prototype.requestPointerLock = function () {
      if (window.__egModalOpen) {
        return Promise.resolve();
      }
      return origRequestPointerLock.apply(this, arguments);
    };
    document.addEventListener('pointerlockchange', () => {
      if (window.__egModalOpen && document.pointerLockElement && document.exitPointerLock) {
        try { document.exitPointerLock(); } catch (e) {}
      }
    });
  }

  /* ---------- Filtro anti-insultos (ES / EU / EN + camuflajes) ---------- */
  const INSULTOS_EXACTOS = [
    // Castellano
    'puta', 'puto', 'putas', 'putos', 'puton', 'putero', 'putera', 'putilla', 'putita',
    'zorra', 'zorras', 'zorron', 'guarra', 'guarro', 'guarras', 'guarros', 'perra', 'perras',
    'cabron', 'cabrona', 'cabrones', 'cabronazo', 'capullo', 'capulla', 'capullos',
    'gilipollas', 'gilipolla', 'subnormal', 'subnormales', 'retrasado', 'retrasada',
    'imbecil', 'imbeciles', 'idiota', 'idiotas', 'estupido', 'estupida', 'tonto', 'tonta',
    'tontos', 'tontas', 'tontolaba', 'tontopolla', 'mongolo', 'mongola', 'mongolico',
    'anormal', 'tarado', 'tarada', 'deficiente', 'inutil', 'pringado', 'pringada', 'pringao',
    'basura', 'escoria', 'asqueroso', 'asquerosa', 'malnacido', 'malnacida', 'bastardo',
    'bastarda', 'desgraciado', 'desgraciada', 'miserable', 'cerdo', 'cerda', 'marrano',
    'marrana', 'baboso', 'babosa', 'pervertido', 'pervertida', 'violador', 'violadora',
    'pedofilo', 'pederasta', 'nazi', 'nazis', 'hitler', 'fascista', 'terrorista', 'racista',
    'sudaca', 'panchito', 'negrata', 'maricon', 'maricona', 'maricones', 'marica', 'maricas',
    'bollera', 'bolleras', 'polla', 'pollas', 'poya', 'poyas', 'cipote', 'verga', 'vergas',
    'nabo', 'pene', 'penes', 'coño', 'coños', 'conyo', 'coñazo', 'chocho', 'chichi', 'vagina',
    'teta', 'tetas', 'culo', 'culos', 'ojete', 'ano', 'mierda', 'mierdas', 'caca',
    'joder', 'jodete', 'jodido', 'jodida', 'follar', 'follador', 'follarte', 'follando',
    'paja', 'pajas', 'pajero', 'pajera', 'semen', 'mamada', 'mamadas', 'mamar',
    'chupamela', 'chupapollas', 'comepollas', 'comemierda', 'lameculos', 'soplapollas',
    'carapolla', 'caraculo', 'pagafantas', 'hijoputa', 'hijaputa', 'hdp', 'hp', 'ptm', 'ctm',
    'hostia', 'ostia', 'cojones', 'cojon', 'huevos', 'carajo', 'chingar', 'chinga',
    'pendejo', 'pendeja', 'culero', 'culera', 'pinche', 'pelotudo', 'pelotuda', 'boludo',
    'boluda', 'forro', 'conchetumare', 'malparido', 'malparida', 'gonorrea', 'carechimba',
    'mamaguevo', 'pudrete', 'matate', 'muerete', 'prostituta', 'ramera', 'furcia', 'golfa',
    'payaso', 'payasa', 'bocachancla', 'porno', 'porn', 'xxx', 'hentai', 'milf',
    // Euskera
    'txoriburu', 'ergel', 'ergela', 'tentel', 'tentela', 'tontolapiko', 'kaiku', 'kaikua',
    'kirten', 'kirtena', 'kabroi', 'kabroia', 'putakume', 'putakumea', 'zakil', 'zakila',
    'alua', 'ipurdia', 'kaka', 'kakazaharra', 'txotxolo', 'txotxoloa', 'astakilo',
    'astakiloa', 'astaputz', 'astaputza', 'lelo', 'leloa', 'zoro', 'zoroa', 'babalore',
    'babalorea', 'marikoi', 'marikoia', 'urdanga', 'urdangak', 'pikutara', 'izorra',
    'izorratu', 'madarikatu', 'madarikatua', 'txoropito', 'txatxu', 'txatxua',
    // Inglés
    'fuck', 'fucker', 'fucking', 'fucked', 'motherfucker', 'shit', 'shitty', 'bullshit',
    'bitch', 'bitches', 'asshole', 'assholes', 'bastard', 'dick', 'dicks', 'dickhead',
    'cock', 'cocks', 'pussy', 'cunt', 'whore', 'slut', 'faggot', 'fag', 'nigger', 'nigga',
    'retard', 'retarded', 'dumbass', 'jackass', 'wanker', 'twat', 'prick', 'boobs', 'tits',
    'penis', 'stfu', 'wtf', 'kys'
  ];

  const RAICES_FUERTES = [
    'gilipoll', 'hijoput', 'hijodeput', 'hijaput', 'hijadeput', 'hijosdeput', 'subnormal',
    'imbecil', 'cabron', 'capullo', 'maricon', 'bollera', 'chupapoll', 'comepoll', 'soplapoll',
    'carapoll', 'tontopoll', 'comemierd', 'lamecul', 'caracul', 'mierda', 'joder', 'jodete',
    'follar', 'follador', 'follarte', 'cipote', 'cojones', 'coño', 'coñazo', 'chocho',
    'zorron', 'putero', 'putera', 'puton', 'putakume', 'pendej', 'pelotud', 'conchetumar',
    'malparid', 'mamaguev', 'txoriburu', 'tontolapiko', 'astakilo', 'astaputz', 'kakazaharr',
    'marikoi', 'motherfuck', 'fuck', 'asshole', 'bitch', 'nigger', 'faggot', 'bullshit',
    'violador', 'pedofil', 'pederast', 'hitler'
  ];

  const PATRONES_CENSURADOS = [
    /(^|[^a-zñ])p[*_@#x]t[ao]s?(?=$|[^a-zñ])/i,
    /(^|[^a-zñ])m[*_@#]erdas?(?=$|[^a-zñ])/i,
    /(^|[^a-zñ])f[*_@#]ck/i,
    /(^|[^a-zñ])c[*_@#]br[o0]n/i,
    /(^|[^a-zñ])g[*_@#]l[*_@#]p[o0]ll/i,
    /(^|[^a-zñ])h[*_@#]j[o0]p[*_@#]t/i,
    /(^|[^a-zñ])p[*_@#]ll[ao]s?(?=$|[^a-zñ])/i,
    /(^|[^a-zñ])c[*_@#][ñn][o0]s?(?=$|[^a-zñ])/i,
    /(^|[^a-zñ])z[*_@#]rr[ao]s?(?=$|[^a-zñ])/i
  ];

  const EXACT_SET = new Set(INSULTOS_EXACTOS);
  const EXACT_DEDUP_SET = new Set(
    INSULTOS_EXACTOS.filter((w) => !/(.)\1/.test(w))
  );

  function normalizeForProfanity(str) {
    return String(str || '')
      .toLowerCase()
      .replace(/ñ/g, '\u0001')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\u0001/g, 'ñ')
      .replace(/0/g, 'o')
      .replace(/[1!|]/g, 'i')
      .replace(/3/g, 'e')
      .replace(/[4@]/g, 'a')
      .replace(/[5$]/g, 's')
      .replace(/7/g, 't');
  }

  function tokenIsProfane(tok) {
    if (!tok) return false;
    if (EXACT_SET.has(tok)) return true;

    const vSingle = tok.replace(/([aeiou])\1+/g, '$1').replace(/([^aeiou])\1{2,}/g, '$1');
    const vDouble = tok.replace(/([aeiou])\1+/g, '$1').replace(/([^aeiou])\1{2,}/g, '$1$1');
    if (EXACT_SET.has(vSingle) || EXACT_SET.has(vDouble)) return true;

    const dedup = tok.replace(/(.)\1+/g, '$1');
    if (EXACT_DEDUP_SET.has(dedup)) return true;

    return false;
  }

  function contieneInsulto(texto) {
    const raw = String(texto || '').trim();
    if (!raw) return false;

    const rawLow = raw.toLowerCase();
    for (const rx of PATRONES_CENSURADOS) {
      if (rx.test(rawLow)) return true;
    }

    const norm = normalizeForProfanity(raw);
    const tokens = norm.split(/[^a-zñ]+/).filter(Boolean);
    for (const t of tokens) {
      if (tokenIsProfane(t)) return true;
    }

    const spacedRuns = norm.match(/(?:^|[^a-zñ])([a-zñ](?:[\s._*\-]+[a-zñ]){2,})(?=$|[^a-zñ])/g) || [];
    for (const run of spacedRuns) {
      const joined = run.replace(/[^a-zñ]/g, '');
      if (tokenIsProfane(joined)) return true;
    }

    const compact = norm.replace(/[^a-zñ]/g, '');
    const compactV1 = compact.replace(/([aeiou])\1+/g, '$1').replace(/([^aeiou])\1{2,}/g, '$1');
    const compactV2 = compact.replace(/([aeiou])\1+/g, '$1').replace(/([^aeiou])\1{2,}/g, '$1$1');
    for (const root of RAICES_FUERTES) {
      if (compact.includes(root) || compactV1.includes(root) || compactV2.includes(root)) {
        return true;
      }
    }

    return false;
  }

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

  /* ---------- Utilidades de rutas y estado ---------- */
  function getRelativePath() {
    let rel = location.href.split('?')[0].split('#')[0];
    if (rel.startsWith(BASE_URL)) rel = rel.slice(BASE_URL.length);
    else rel = location.pathname.replace(/^\/+/, '');
    return decodeURIComponent(rel);
  }

  function getRoomSlug() {
    return (getRelativePath().replace(/\.html$/i, '') || 'inicio').replace(/[.#$\[\]\/]/g, '_');
  }

  function formatPathAsName(path) {
    const parts = String(path || '').split('/');
    if (parts.length >= 2) {
      const carpeta = parts[0].charAt(0).toUpperCase() + parts[0].slice(1);
      const sala = parts[parts.length - 1].replace(/\.html$/i, '').replace(/[-_]+/g, ' ');
      return `${carpeta} · ${sala}`;
    }
    return String(path || 'Sala VR').replace(/\.html$/i, '');
  }

  function getRoomDisplayName() {
    const rel = getRelativePath();
    const run = loadRun();
    if (run && Array.isArray(run.queue)) {
      const found = run.queue.find((s) => s.path.toLowerCase() === rel.toLowerCase());
      if (found && found.nombre) return found.nombre;
    }
    const parts = rel.split('/');
    if (parts.length >= 2) return formatPathAsName(rel);
    return (document.title || rel || 'Sala VR').split('·')[0].trim();
  }

  function isSpecialPage() {
    const p = getRelativePath().toLowerCase();
    return p === '' || p === 'index.html' || p === 'nexo.html' || p === 'ranking.html' || p === 'jugar.html';
  }

  function computePoints(run) {
    const ok = (run && Array.isArray(run.completed)) ? run.completed.length : 0;
    const skips = (run && Array.isArray(run.skipped)) ? run.skipped.length : 0;
    return ok * PUNTOS_COMPLETAR - skips * PENALIZACION_SALTAR;
  }

  function loadRun() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY) || sessionStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return parsed;
      }

      if (!isSpecialPage() && localStorage.getItem('egibide_modo') === 'aleatorio') {
        const rawCola = JSON.parse(localStorage.getItem('egibide_cola') || '[]');
        if (Array.isArray(rawCola) && rawCola.length) {
          const queue = rawCola.map((item) =>
            typeof item === 'string' ? { path: item, nombre: formatPathAsName(item) } : item
          );
          const now = Date.now();
          const adopted = {
            active: true,
            startedAt: now,
            durationSec: DEFAULT_MINUTOS * 60,
            endAt: now + DEFAULT_MINUTOS * 60 * 1000,
            completed: [],
            skipped: [],
            queue,
            usarNexo: true,
            camarasNexo: NEXO_CAMARAS_TRANSICION
          };
          saveRun(adopted);
          return adopted;
        }
      }
      return null;
    } catch (e) {
      return null;
    }
  }

  function saveRun(run) {
    try {
      if (!run) {
        localStorage.removeItem(STORAGE_KEY);
        sessionStorage.removeItem(STORAGE_KEY);
        localStorage.removeItem('egibide_modo');
      } else {
        const str = JSON.stringify(run);
        localStorage.setItem(STORAGE_KEY, str);
        sessionStorage.setItem(STORAGE_KEY, str);
      }
    } catch (e) {}
  }

  function loadFinishedRun() {
    try {
      const data = JSON.parse(localStorage.getItem(FINISHED_KEY) || 'null');
      return data && data.run ? data : null;
    } catch (error) {
      console.warn('[EgibideRun] No se pudo recuperar el resultado:', error);
      return null;
    }
  }

  function saveFinishedRun(result) {
    try {
      if (result) localStorage.setItem(FINISHED_KEY, JSON.stringify(result));
      else localStorage.removeItem(FINISHED_KEY);
      return true;
    } catch (error) {
      console.warn('[EgibideRun] No se pudo conservar el resultado:', error);
      return false;
    }
  }

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  /* ---------- Liberación completa de ratón, teclado, pantalla completa y VR ---------- */
  function releaseControlsForUI() {
    window.__egModalOpen = true;
    if (document.body) document.body.classList.add('eg-modal-open');

    const scene = document.querySelector('a-scene');
    const xrSession = (scene && scene.renderer && scene.renderer.xr && typeof scene.renderer.xr.getSession === 'function')
      ? scene.renderer.xr.getSession()
      : null;

    wasInVRBeforeModal = Boolean((scene && scene.is && scene.is('vr-mode')) || xrSession);

    if (scene && scene.is && scene.is('vr-mode') && typeof scene.exitVR === 'function') {
      try {
        const p = scene.exitVR();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch (e) {}
    }
    if (xrSession && typeof xrSession.end === 'function') {
      try { xrSession.end().catch(() => {}); } catch (e) {}
    }

    const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
    if (fsEl) {
      try {
        const exitFs = document.exitFullscreen || document.webkitExitFullscreen;
        if (exitFs) {
          const p = exitFs.call(document);
          if (p && typeof p.catch === 'function') p.catch(() => {});
        }
      } catch (e) {}
    }

    const unlockPointer = () => {
      if (document.pointerLockElement && document.exitPointerLock) {
        try { document.exitPointerLock(); } catch (e) {}
      }
    };
    unlockPointer();
    setTimeout(unlockPointer, 60);
    setTimeout(unlockPointer, 200);

    if (scene) {
      scene.style.setProperty('pointer-events', 'none', 'important');
      if (scene.canvas) {
        scene.canvas.style.setProperty('pointer-events', 'none', 'important');
      }
    }
    document.querySelectorAll('[look-controls]').forEach((el) => {
      try { el.setAttribute('look-controls', 'enabled', false); } catch (e) {}
    });
    document.querySelectorAll('[wasd-controls]').forEach((el) => {
      try { el.setAttribute('wasd-controls', 'enabled', false); } catch (e) {}
    });
  }

  function restoreControlsAfterUI(opts) {
    window.__egModalOpen = false;
    if (document.body) document.body.classList.remove('eg-modal-open');

    const scene = document.querySelector('a-scene');
    if (scene) {
      scene.style.removeProperty('pointer-events');
      if (scene.canvas) {
        scene.canvas.style.removeProperty('pointer-events');
      }
    }
    document.querySelectorAll('[look-controls]').forEach((el) => {
      try { el.setAttribute('look-controls', 'enabled', true); } catch (e) {}
    });
    document.querySelectorAll('[wasd-controls]').forEach((el) => {
      try { el.setAttribute('wasd-controls', 'enabled', true); } catch (e) {}
    });

    if (opts && opts.reenterVR && wasInVRBeforeModal && scene && typeof scene.enterVR === 'function') {
      try {
        const p = scene.enterVR();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch (e) {}
    }
    wasInVRBeforeModal = false;
  }

  function escapeHtml(str) {
    const d = document.createElement('div');
    d.textContent = String(str || '');
    const amp = String.fromCharCode(38);
    return d.innerHTML
      .replace(/"/g, amp + 'quot;')
      .replace(/'/g, amp + '#39;');
  }

  function formatFamiliaDisplay(grupo) {
    const g = String(grupo || '').trim();
    return FAMILIA_LABEL_MAP[g] || g;
  }

  /* ---------- Anonimización RGPD: primera, central y última letra ---------- */
  function anonimizarPalabra(w) {
    if (/^\d+$/.test(w)) return w;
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

  /* ---------- Estilos HUD y Modales ---------- */
  function injectStyles() {
    if (document.getElementById('egibide-run-styles')) return;
    const style = document.createElement('style');
    style.id = 'egibide-run-styles';
    style.textContent = `
      body.eg-modal-open {
        cursor: auto !important;
        overflow: hidden !important;
      }
      body.eg-modal-open a-scene,
      body.eg-modal-open a-scene canvas,
      body.eg-modal-open .a-canvas,
      body.eg-modal-open .a-enter-vr,
      body.eg-modal-open #crosshair {
        pointer-events: none !important;
      }
      #eg-timer-hud {
        position: fixed; top: 12px; right: 12px; z-index: 2147483640;
        background: rgba(8, 15, 28, 0.92); color: #f8fafc;
        border: 1.5px solid #5af5c8; border-radius: 14px;
        padding: 9px 13px; font: 700 13px/1.35 system-ui, -apple-system, sans-serif;
        display: flex; flex-direction: column; align-items: flex-end; gap: 6px;
        box-shadow: 0 8px 24px rgba(0,0,0,0.5); backdrop-filter: blur(6px);
        pointer-events: auto !important;
      }
      #eg-timer-hud.urgent { border-color: #ef4444; color: #fecaca; animation: egPulse 1s infinite; }
      @keyframes egPulse { 50% { transform: scale(1.03); } }
      .eg-hud-row { display: flex; align-items: center; gap: 11px; white-space: nowrap; }
      .eg-hud-clock { font-size: 16px; font-weight: 900; color: #5af5c8; }
      #eg-timer-hud.urgent .eg-hud-clock { color: #f87171; }
      .eg-hud-pts { color: #facc15; font-weight: 800; }
      .eg-hud-action-btn {
        background: rgba(239, 68, 68, 0.22); color: #fecaca;
        border: 1px solid #ef4444; border-radius: 8px;
        padding: 5px 10px; font-size: 11.5px; font-weight: 800;
        cursor: pointer !important; pointer-events: auto !important;
      }
      .eg-hud-action-btn:hover { background: #ef4444; color: #fff; }
      .eg-hud-rate-btn {
        background: rgba(250, 204, 21, 0.2); color: #fef08a;
        border: 1px solid #facc15; border-radius: 8px;
        padding: 5px 10px; font-size: 11.5px; font-weight: 800;
        cursor: pointer !important; pointer-events: auto !important;
      }
      .eg-hud-rate-btn:hover { background: #facc15; color: #1e1b04; }

      .eg-modal-backdrop {
        position: fixed; inset: 0; z-index: 2147483647;
        background: rgba(5, 11, 22, 0.92); backdrop-filter: blur(6px);
        display: flex; align-items: center; justify-content: center;
        padding: 18px; font-family: system-ui, -apple-system, sans-serif; color: #f8fafc;
        pointer-events: auto !important;
        cursor: default !important;
        touch-action: auto !important;
      }
      .eg-modal-backdrop * {
        pointer-events: auto !important;
      }
      .eg-modal-backdrop button,
      .eg-modal-backdrop select {
        cursor: pointer !important;
      }
      .eg-modal-backdrop input {
        cursor: text !important;
      }
      .eg-modal-card {
        background: #0f1b2e; border: 2px solid #5af5c8; border-radius: 18px;
        padding: 24px 26px; width: 100%; max-width: 470px; max-height: 92vh;
        overflow-y: auto; text-align: center; box-shadow: 0 18px 46px rgba(0,0,0,0.68);
        position: relative; z-index: 2147483647;
      }
      .eg-modal-card h2 { margin: 0 0 6px; color: #5af5c8; font-size: 22px; }
      .eg-modal-card p { margin: 6px 0 14px; color: #cbd5e1; font-size: 14px; line-height: 1.45; }
      .eg-stars { display: flex; justify-content: center; gap: 8px; margin: 14px 0 10px; }
      .eg-star-btn {
        background: none; border: none; font-size: 40px; cursor: pointer !important;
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
      .eg-input.invalid { border-color: #ef4444 !important; background: #260d14; }
      .eg-error-msg {
        color: #fca5a5; font-size: 12px; font-weight: 700;
        margin: -2px 0 6px; min-height: 16px;
      }
      .eg-btn {
        padding: 11px 18px; border-radius: 10px; border: none;
        font-weight: 800; font-size: 14px; cursor: pointer !important; margin: 6px 4px 0;
      }
      .eg-btn-primary { background: #2ce8b5; color: #05261d; }
      .eg-btn-primary:disabled { opacity: 0.45; cursor: not-allowed !important; }
      .eg-btn-danger { background: #ef4444; color: #fff; }
      .eg-btn-secondary { background: #334155; color: #f1f5f9; }
      .eg-stat-grid {
        display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin: 14px 0;
      }
      .eg-stat-box {
        background: #091322; border: 1px solid #1e3a5f; border-radius: 12px; padding: 10px 6px;
      }
      .eg-stat-num { font-size: 22px; font-weight: 900; color: #facc15; }
      .eg-stat-lbl { font-size: 10.5px; color: #94a3b8; text-transform: uppercase; margin-top: 2px; }
      .eg-rank-list {
        text-align: left; margin-top: 14px; background: #091220;
        border: 1px solid #1e293b; border-radius: 12px; padding: 10px 12px;
        max-height: 210px; overflow-y: auto;
      }
      .eg-rank-row {
        display: flex; justify-content: space-between; align-items: center; gap: 8px;
        padding: 6px 4px; border-bottom: 1px solid rgba(255,255,255,0.07); font-size: 13px;
      }
      .eg-rank-row:last-child { border-bottom: none; }
      .eg-rank-row.me { background: rgba(90,245,200,0.14); border-radius: 6px; padding: 6px 8px; }
      .eg-badge-rooms { color: #facc15; font-weight: 800; white-space: nowrap; }
      .eg-family-label {
        font-size: 12px; font-weight: 700; color: #cbd5e1;
        text-align: left; margin: 10px 0 6px;
      }
      .eg-family-grid {
        display: grid; grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 7px; margin: 6px 0 12px;
      }
      @media (max-width: 440px) {
        .eg-family-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      }
      .eg-family-card {
        background: #091220; border: 1.5px solid #263852; border-radius: 11px;
        padding: 8px 6px; color: #e2e8f0; cursor: pointer !important;
        display: flex; flex-direction: column; align-items: center; justify-content: center;
        gap: 4px; text-align: center; transition: border-color 0.12s, background 0.12s, transform 0.1s;
        min-height: 62px;
      }
      .eg-family-card:hover {
        border-color: #5af5c8; background: #0d1a2e; transform: translateY(-1px);
      }
      .eg-family-card.selected {
        border-color: #2ce8b5; background: rgba(44, 232, 181, 0.16);
        box-shadow: 0 0 0 1px rgba(44, 232, 181, 0.35);
      }
      .eg-family-icon {
        font-size: 22px; line-height: 1.1;
      }
      .eg-family-name {
        font-size: 10.5px; font-weight: 700; line-height: 1.2; color: #f1f5f9;
        word-break: break-word;
      }
    `;
    document.head.appendChild(style);
  }

  function isolateOverlayEvents(el) {
    [
      'pointerdown', 'pointerup', 'mousedown', 'mouseup',
      'touchstart', 'touchend', 'click', 'wheel',
      'keydown', 'keyup', 'keypress'
    ].forEach((ev) => {
      el.addEventListener(ev, (e) => e.stopPropagation(), false);
    });
  }

  /* ---------- Navegación a través del Nexo ---------- */
  function getNextRoomFromQueue(run) {
    if (!run || !Array.isArray(run.queue)) return null;
    const doneSet = new Set([
      ...(run.completed || []).map((c) => c.path.toLowerCase()),
      ...(run.skipped || []).map((c) => c.path.toLowerCase())
    ]);
    return run.queue.find((item) => !doneSet.has(item.path.toLowerCase())) || null;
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
  function showRatingModal(options, onDone) {
    if (modalOpen) return;
    modalOpen = true;
    injectStyles();
    releaseControlsForUI();

    const wasSkipped = Boolean(options && options.skipped);
    const run = loadRun();
    if (run && run.active) pauseStartMs = Date.now();

    const roomName = getRoomDisplayName();
    const roomSlug = getRoomSlug();
    let selectedStars = 0;

    const titleHtml = wasSkipped
      ? `⏭️ Sala saltada (-${PENALIZACION_SALTAR} pts)`
      : `⭐ ¡Sala superada!${(run && run.active) ? ` (+${PUNTOS_COMPLETAR} pts)` : ''}`;
    const descHtml = wasSkipped
      ? `Has saltado <strong>${escapeHtml(roomName)}</strong>.<br>Valórala de 1 a 5 estrellas (y cuéntanos si algo falló) antes de pasar al Nexo.`
      : `¿Qué te ha parecido <strong>${escapeHtml(roomName)}</strong>?<br>Valórala de 1 a 5 estrellas antes de continuar.`;

    const backdrop = document.createElement('div');
    backdrop.id = 'eg-rating-backdrop';
    backdrop.className = 'eg-modal-backdrop';
    backdrop.innerHTML = `
      <div class="eg-modal-card">
        <h2>${titleHtml}</h2>
        <p>${descHtml}</p>
        <div class="eg-stars" id="eg-stars-box">
          ${[1, 2, 3, 4, 5].map((n) => `<button type="button" class="eg-star-btn" data-val="${n}" aria-label="${n} estrellas">★</button>`).join('')}
        </div>
        <div id="eg-star-text" style="font-size:13px;color:#facc15;min-height:20px;font-weight:700"></div>
        <input id="eg-comment" class="eg-input" type="text" maxlength="120"
          placeholder="${wasSkipped ? '¿Qué falló o por qué la saltaste? (opcional)' : 'Comentario breve opcional (qué te gustó o qué mejorarías)'}" />
        <div id="eg-comment-error" class="eg-error-msg"></div>
        <div>
          <button id="eg-send-rating" class="eg-btn eg-btn-primary" disabled>Enviar y continuar</button>
          <button id="eg-skip-rating" class="eg-btn eg-btn-secondary">Omitir</button>
        </div>
      </div>
    `;
    isolateOverlayEvents(backdrop);
    document.body.appendChild(backdrop);

    const labels = ['', '1 ★ · Muy mejorable / Con fallos', '2 ★ · Regular', '3 ★ · Bien', '4 ★ · Muy buena', '5 ★ · ¡Espectacular!'];
    const starBtns = backdrop.querySelectorAll('.eg-star-btn');
    const starText = backdrop.querySelector('#eg-star-text');
    const commentInput = backdrop.querySelector('#eg-comment');
    const commentErr = backdrop.querySelector('#eg-comment-error');
    const sendBtn = backdrop.querySelector('#eg-send-rating');

    function updateSendState() {
      const badComment = contieneInsulto(commentInput.value);
      commentInput.classList.toggle('invalid', badComment);
      commentErr.textContent = badComment ? '⚠️ Por favor, usa un lenguaje respetuoso en el comentario.' : '';
      sendBtn.disabled = !selectedStars || badComment;
    }

    function paintStars(n) {
      starBtns.forEach((b) => b.classList.toggle('active', Number(b.dataset.val) <= n));
      starText.textContent = labels[n] || '';
    }

    starBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedStars = Number(btn.dataset.val);
        paintStars(selectedStars);
        updateSendState();
      });
    });

    commentInput.addEventListener('input', updateSendState);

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
      restoreControlsAfterUI({ reenterVR: false });
      if (typeof onDone === 'function') onDone();
    }

    sendBtn.addEventListener('click', async () => {
      if (!selectedStars) return;
      const comment = (commentInput.value || '').trim().slice(0, 145);
      if (contieneInsulto(comment)) {
        updateSendState();
        commentInput.focus();
        return;
      }
      sendBtn.disabled = true;
      sendBtn.textContent = 'Guardando...';
      try {
        const database = await ensureDB();
        await database.ref(`valoraciones/${roomSlug}`).push({
          sala: roomName.slice(0, 78),
          ruta: getRelativePath().slice(0, 120),
          estrellas: selectedStars,
          comentario: comment,
          saltada: wasSkipped,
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

  /* ---------- Confirmación de Saltar Sala con Penalización ---------- */
  function askSkipWithPenalty() {
    if (modalOpen || isSpecialPage()) return;
    modalOpen = true;
    injectStyles();
    releaseControlsForUI();

    const run = loadRun();
    if (run && run.active) pauseStartMs = Date.now();

    const backdrop = document.createElement('div');
    backdrop.id = 'eg-skip-confirm';
    backdrop.className = 'eg-modal-backdrop';
    backdrop.innerHTML = `
      <div class="eg-modal-card" style="border-color:#ef4444">
        <h2 style="color:#fca5a5">⏭️ ¿Saltar esta sala?</h2>
        <p>${(run && run.active)
          ? `Si esta sala no funciona o prefieres pasar a la siguiente, se aplicará una <strong>penalización de -${PENALIZACION_SALTAR} puntos</strong> y cruzarás el Nexo hacia otra sala.`
          : 'Puedes valorar esta sala ahora y volver al menú o probar otra sala.'}</p>
        <div>
          <button id="eg-confirm-skip" class="eg-btn eg-btn-danger">Sí, saltar (-${PENALIZACION_SALTAR} pts)</button>
          <button id="eg-cancel-skip" class="eg-btn eg-btn-secondary">Seguir intentando</button>
        </div>
      </div>
    `;
    isolateOverlayEvents(backdrop);
    document.body.appendChild(backdrop);

    function closeConfirm(reenterVR) {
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
      restoreControlsAfterUI({ reenterVR });
    }

    backdrop.querySelector('#eg-cancel-skip').addEventListener('click', () => closeConfirm(true));
    backdrop.querySelector('#eg-confirm-skip').addEventListener('click', () => {
      closeConfirm(false);
      markCurrentRoomFinished({ skipped: true });
    });
  }

  /* ---------- 2. PANTALLA DE TIEMPO FINALIZADO + RANKING ---------- */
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

      const getPts = (it) => (typeof it.puntos === 'number' ? it.puntos : (it.salasSuperadas || 0) * 100 - (it.salasSaltadas || 0) * 50);
      items.sort((a, b) =>
        (getPts(b) - getPts(a)) ||
        ((b.salasSuperadas || 0) - (a.salasSuperadas || 0)) ||
        ((a.segundosUsados || 99999) - (b.segundosUsados || 99999))
      );

      if (!items.length) {
        container.innerHTML = '<div style="text-align:center;color:#94a3b8;padding:10px;">Sé el primero en aparecer en el ranking.</div>';
        return;
      }

      container.innerHTML = items.slice(0, 15).map((item, idx) => {
        const medal = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`;
        const grpLabel = item.grupo ? formatFamiliaDisplay(item.grupo) : '';
        const grp = grpLabel ? `<div style="color:#94a3b8;font-size:11px;margin-top:2px">${escapeHtml(grpLabel)}</div>` : '';
        const pts = getPts(item);
        return `
          <div class="eg-rank-row ${item.id === highlightId ? 'me' : ''}">
            <div><strong>${medal}</strong> ${escapeHtml(item.nombre || 'A*****')}${grp}</div>
            <span class="eg-badge-rooms">⭐ ${pts} pts · ${item.salasSuperadas || 0} salas</span>
          </div>
        `;
      }).join('');
    } catch (err) {
      container.innerHTML = '<div style="color:#fca5a5;padding:10px;">No se pudo cargar el ranking (revisa las reglas de Firebase).</div>';
    }
  }

  function activateTeacherControllers(statusEl, buttonEl) {
    const scene = document.querySelector('a-scene');
    if (!scene) {
      if (!loadFinishedRun()) {
        statusEl.textContent = 'No se ha podido recuperar el resultado. No salgas de esta página; guarda la puntuación primero.';
        return;
      }
      buttonEl.disabled = true;
      statusEl.textContent = 'Abriendo una pantalla compatible con VR. El resultado se conservará.';
      location.href = new URL('nexo.html', BASE_URL).href;
      return;
    }
    if (!scene.renderer || !scene.renderer.xr || typeof scene.enterVR !== 'function' || typeof THREE === 'undefined') {
      statusEl.textContent = 'La escena VR aún no está lista. Espera unos segundos y vuelve a intentarlo; si sigue igual, recarga la página.';
      return;
    }

    buttonEl.disabled = true;
    statusEl.textContent = 'Activando las gafas y los mandos...';
    let attempts = 0;
    let stopped = false;
    let enteredSession = null;
    let panel = null;
    let texture = null;
    let material = null;
    let geometry = null;
    let hidden = [];
    let blockedControllers = [];
    const blockRoomInteraction = (event) => event.stopImmediatePropagation();
    const blockedEvents = ['triggerdown', 'triggerup', 'gripdown', 'gripup', 'selectstart', 'selectend', 'squeezestart', 'squeezeend'];
    const blockedSessionEvents = ['selectstart', 'selectend', 'squeezestart', 'squeezeend'];

    function cleanUp() {
      if (stopped) return;
      stopped = true;
      hidden.forEach(({ object, visible }) => { object.visible = visible; });
      blockedControllers.forEach((controller) => {
        blockedEvents.forEach((name) => controller.removeEventListener(name, blockRoomInteraction, true));
      });
      if (enteredSession) {
        blockedSessionEvents.forEach((name) => enteredSession.removeEventListener(name, blockRoomInteraction, true));
      }
      if (panel && panel.parent) panel.parent.remove(panel);
      if (geometry) geometry.dispose();
      if (material) material.dispose();
      if (texture) texture.dispose();
      buttonEl.disabled = false;
    }

    function startMonitoring(session) {
      if (stopped || enteredSession) return;
      enteredSession = session;
      const camera = scene.camera;
      if (!camera || !scene.object3D) {
        cleanUp();
        statusEl.textContent = 'No se pudo preparar la pantalla VR. Vuelve a intentarlo.';
        return;
      }

      const canvas = document.createElement('canvas');
      canvas.width = 1024;
      canvas.height = 512;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#071421';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.strokeStyle = '#5af5c8';
      ctx.lineWidth = 12;
      ctx.strokeRect(10, 10, canvas.width - 20, canvas.height - 20);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#5af5c8';
      ctx.font = 'bold 70px sans-serif';
      ctx.fillText('TIEMPO FINALIZADO', 512, 170);
      ctx.fillStyle = '#ffffff';
      ctx.font = '42px sans-serif';
      ctx.fillText('Espera al docente para continuar', 512, 280);
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '30px sans-serif';
      ctx.fillText('Sin mandos: sal con X y mantén 3 dedos 5 segundos', 512, 360);
      texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      geometry = new THREE.PlaneGeometry(1.6, 0.8);
      material = new THREE.MeshBasicMaterial({ map: texture, depthTest: false, depthWrite: false });
      panel = new THREE.Mesh(geometry, material);
      panel.renderOrder = 10000;
      hidden = scene.object3D.children.map((object) => ({ object, visible: object.visible }));
      hidden.forEach(({ object }) => { object.visible = false; });
      scene.object3D.add(panel);
      blockedControllers = Array.from(scene.querySelectorAll('[hand-controls], [laser-controls], [tracked-controls]'));
      blockedControllers.forEach((controller) => {
        blockedEvents.forEach((name) => controller.addEventListener(name, blockRoomInteraction, true));
      });
      blockedSessionEvents.forEach((name) => session.addEventListener(name, blockRoomInteraction, true));

      const position = new THREE.Vector3();
      const direction = new THREE.Vector3();
      const orientation = new THREE.Quaternion();
      let heldSince = null;
      let neutralSeen = false;
      let controllersReady = null;
      session.addEventListener('end', () => {
        cleanUp();
        statusEl.textContent = 'Se desconectaron las gafas. Pulsa «Activar mandos» para intentarlo de nuevo.';
      }, { once: true });

      function frame(time) {
        if (stopped) return;
        camera.getWorldPosition(position);
        camera.getWorldQuaternion(orientation);
        direction.set(0, 0, -1.5).applyQuaternion(orientation);
        panel.position.copy(position).add(direction);
        panel.quaternion.copy(orientation);

        const hands = {};
        for (const source of session.inputSources) {
          if ((source.handedness === 'left' || source.handedness === 'right') && source.gamepad) {
            hands[source.handedness] = source.gamepad;
          }
        }
        const left = hands.left;
        const right = hands.right;
        const valid = [left, right].every((pad) => pad && pad.mapping === 'xr-standard' && pad.buttons.length >= 2);
        if (valid !== controllersReady) {
          controllersReady = valid;
          ctx.fillStyle = '#071421';
          ctx.fillRect(20, 395, 984, 85);
          ctx.fillStyle = valid ? '#5af5c8' : '#fca5a5';
          ctx.font = '28px sans-serif';
          ctx.fillText(valid ? 'Mandos conectados' : 'Sin mandos: X + 3 dedos durante 5 segundos', 512, 445);
          texture.needsUpdate = true;
        }
        const allPressed = valid && [left, right].every((pad) => pad.buttons[0].pressed && pad.buttons[1].pressed);
        const allReleased = valid && [left, right].every((pad) => !pad.buttons[0].pressed && !pad.buttons[1].pressed);
        if (!valid) neutralSeen = false;
        if (allReleased) neutralSeen = true;
        if (neutralSeen && allPressed) {
          if (heldSince === null) heldSince = time;
          if (time - heldSince >= 3000) {
            if (!saveFinishedRun(null)) {
              statusEl.textContent = 'No se pudo preparar la siguiente partida. Comprueba el almacenamiento del navegador.';
              heldSince = null;
              neutralSeen = false;
            } else {
              cleanUp();
              location.href = new URL('jugar.html', BASE_URL).href;
              return;
            }
          }
        } else {
          heldSince = null;
        }
        session.requestAnimationFrame(frame);
      }
      session.requestAnimationFrame(frame);
    }

    function waitForSession() {
      if (stopped) return;
      const session = scene.renderer.xr.getSession();
      if (session) {
        startMonitoring(session);
      } else if (++attempts < 50) {
        setTimeout(waitForSession, 100);
      } else {
        cleanUp();
        statusEl.textContent = 'No se inició VR. Comprueba las gafas y vuelve a intentarlo.';
      }
    }

    try {
      const request = scene.enterVR();
      if (request && typeof request.catch === 'function') {
        request.catch((error) => {
          console.warn('[EgibideRun] No se pudo activar VR:', error);
          cleanUp();
          statusEl.textContent = 'No se pudo activar VR. Comprueba las gafas y vuelve a intentarlo.';
        });
      }
      waitForSession();
    } catch (error) {
      console.warn('[EgibideRun] No se pudo activar VR:', error);
      cleanUp();
      statusEl.textContent = 'No se pudo activar VR. Comprueba las gafas y vuelve a intentarlo.';
    }
  }

  function enableTeacherTouchReset(statusEl, isSaving) {
    let timer = null;
    const activeTouchPointers = new Set();
    function start() {
      if (timer !== null) return;
      timer = setTimeout(() => {
        timer = null;
        if (isSaving()) {
          statusEl.textContent = 'Espera a que termine el guardado antes de cambiar de partida.';
          return;
        }
        if (!loadFinishedRun() || !saveFinishedRun(null)) {
          statusEl.textContent = 'No se pudo preparar la siguiente partida. Comprueba el almacenamiento del navegador.';
          return;
        }
        location.href = new URL('jugar.html', BASE_URL).href;
      }, 5000);
    }
    function cancel() {
      if (timer !== null) clearTimeout(timer);
      timer = null;
    }
    document.addEventListener('touchstart', (event) => {
      if (event.touches.length !== 3) {
        cancel();
        return;
      }
      start();
    }, { capture: true, passive: true });
    document.addEventListener('touchend', (event) => {
      if (event.touches.length < 3) cancel();
    }, true);
    document.addEventListener('touchcancel', cancel, true);
    document.addEventListener('pointerdown', (event) => {
      if (event.pointerType !== 'touch') return;
      activeTouchPointers.add(event.pointerId);
      if (activeTouchPointers.size === 3) start();
      else if (activeTouchPointers.size > 3) cancel();
    }, true);
    const releasePointer = (event) => {
      if (event.pointerType !== 'touch') return;
      activeTouchPointers.delete(event.pointerId);
      if (activeTouchPointers.size !== 3) cancel();
    };
    document.addEventListener('pointerup', releasePointer, true);
    document.addEventListener('pointercancel', releasePointer, true);
    window.addEventListener('blur', cancel);
    window.addEventListener('pagehide', cancel);
  }

  function showTimeUpModal(allCleared = false, previousResult = null) {
    if (timeUpShown) return;
    timeUpShown = true;
    modalOpen = true;
    injectStyles();
    releaseControlsForUI();

    if (timerInterval) clearInterval(timerInterval);

    const run = (previousResult && previousResult.run) || loadRun() || { completed: [], skipped: [], startedAt: Date.now(), durationSec: DEFAULT_MINUTOS * 60 };
    const finished = previousResult || { run, allCleared, rankSaved: false, finishedAt: Date.now() };
    const resultPersisted = saveFinishedRun(finished);
    const minutosPartida = Math.max(1, Math.round((run.durationSec || DEFAULT_MINUTOS * 60) / 60));
    const segundosUsados = Math.min(
      run.durationSec || DEFAULT_MINUTOS * 60,
      Math.max(1, Math.round(((finished.finishedAt || Date.now()) - (run.startedAt || Date.now())) / 1000))
    );
    const totalSalas = (run.completed || []).length;
    const totalSaltadas = (run.skipped || []).length;
    const puntosTotales = computePoints(run);
    const nombresSalas = (run.completed || []).map((c) => c.nombre);

    if (resultPersisted) saveRun(null);

    const familyGridHtml = FAMILIAS_EGIBIDE.map((f) => {
      const ico = Array.from(f.label.trim())[0] || '🎓';
      const shortName = f.label.replace(/^[^\p{L}\p{N}]+/u, '').trim();
      return `
        <button type="button" class="eg-family-card" data-value="${escapeHtml(f.value)}" title="${escapeHtml(f.label)}" aria-pressed="false">
          <span class="eg-family-icon">${escapeHtml(ico)}</span>
          <span class="eg-family-name">${escapeHtml(shortName)}</span>
        </button>
      `;
    }).join('');

    const backdrop = document.createElement('div');
    backdrop.id = 'eg-timeup-backdrop';
    backdrop.className = 'eg-modal-backdrop';
    backdrop.innerHTML = `
      <div class="eg-modal-card">
        <h2>${allCleared ? '🎉 ¡Circuito completado!' : '⏱️ ¡Tiempo finalizado!'}</h2>
        <p>${allCleared ? 'Has recorrido todas las salas disponibles.' : `Se agotaron los ${minutosPartida} minutos de la partida aleatoria. Guarda tu puntuación en el ranking.`}</p>

        <div class="eg-stat-grid">
          <div class="eg-stat-box">
            <div class="eg-stat-num">${puntosTotales}</div>
            <div class="eg-stat-lbl">Puntos</div>
          </div>
          <div class="eg-stat-box">
            <div class="eg-stat-num">${totalSalas}</div>
            <div class="eg-stat-lbl">Superadas</div>
          </div>
          <div class="eg-stat-box">
            <div class="eg-stat-num">${totalSaltadas}</div>
            <div class="eg-stat-lbl">Saltadas</div>
          </div>
        </div>

        <div id="eg-form-box">
          <input id="eg-player-name" class="eg-input" type="text" maxlength="32" placeholder="Escribe tu nombre o alias del equipo" />
          <div id="eg-name-error" class="eg-error-msg"></div>
          <div id="eg-privacy-preview" style="font-size:12px;color:#5af5c8;margin:-2px 0 6px;min-height:18px;">
            🔒 Por privacidad, solo se guardarán 3 letras por palabra (primera, central y última).
          </div>
          <div class="eg-family-label">🏫 Familia profesional (opcional — pulsa para elegir):</div>
          <div class="eg-family-grid" id="eg-family-grid">
            ${familyGridHtml}
          </div>
          <button id="eg-save-rank" class="eg-btn eg-btn-primary" style="width:100%;">🏆 Guardar en el Ranking</button>
        </div>

        <div class="eg-rank-list" id="eg-rank-list"></div>

        <div style="margin-top:14px;">
          <p>Para comenzar otra partida, avisa al docente.</p>
          <button id="eg-activate-controllers" class="eg-btn eg-btn-secondary">🥽 Activar mandos</button>
          <div id="eg-controller-status" class="eg-error-msg" role="status"></div>
        </div>
      </div>
    `;
    isolateOverlayEvents(backdrop);
    document.body.appendChild(backdrop);

    let selectedGroup = '';
    backdrop.querySelectorAll('.eg-family-card').forEach((card) => {
      card.addEventListener('click', () => {
        const already = card.classList.contains('selected');
        backdrop.querySelectorAll('.eg-family-card').forEach((c) => {
          c.classList.remove('selected');
          c.setAttribute('aria-pressed', 'false');
        });
        if (!already) {
          card.classList.add('selected');
          card.setAttribute('aria-pressed', 'true');
          selectedGroup = card.dataset.value || '';
        } else {
          selectedGroup = '';
        }
      });
    });

    const rankListEl = backdrop.querySelector('#eg-rank-list');
    renderRankingInto(rankListEl, null);

    const nameInput = backdrop.querySelector('#eg-player-name');
    const nameErr = backdrop.querySelector('#eg-name-error');
    const previewEl = backdrop.querySelector('#eg-privacy-preview');
    const saveBtn = backdrop.querySelector('#eg-save-rank');
    const controllerStatus = backdrop.querySelector('#eg-controller-status');
    const controllerBtn = backdrop.querySelector('#eg-activate-controllers');
    let savingRank = false;
    enableTeacherTouchReset(controllerStatus, () => savingRank);
    if (!resultPersisted) controllerStatus.textContent = 'No se ha podido guardar el estado del resultado en este navegador.';

    function showSavedResult() {
      backdrop.querySelector('#eg-form-box').innerHTML =
        `<div style="color:#5af5c8;font-weight:800;padding:8px;">✅ Puntuación guardada en el ranking (${puntosTotales} pts)</div>`;
    }
    if (finished.rankSaved) showSavedResult();

    setTimeout(() => {
      try { nameInput.focus(); } catch (e) {}
    }, 150);

    function validatePlayerName() {
      const val = (nameInput.value || '').trim();
      const bad = contieneInsulto(val);
      nameInput.classList.toggle('invalid', bad);
      if (bad) {
        nameErr.textContent = '⚠️ Nombre no permitido: no se admiten insultos ni palabras malsonantes.';
        previewEl.textContent = '';
        saveBtn.disabled = true;
        return false;
      }
      nameErr.textContent = '';
      saveBtn.disabled = false;
      const oculto = anonimizarNombre(val);
      previewEl.textContent = oculto
        ? `🔒 En el ranking aparecerás como: ${oculto}`
        : '🔒 Por privacidad, solo se guardarán 3 letras por palabra (primera, central y última).';
      return true;
    }

    nameInput.addEventListener('input', validatePlayerName);

    saveBtn.addEventListener('click', async () => {
      const nombreReal = (nameInput.value || '').trim();
      const grupo = selectedGroup.trim().slice(0, 38);
      if (!nombreReal) {
        nameErr.textContent = '⚠️ Escribe un nombre o alias antes de guardar.';
        nameInput.focus();
        return;
      }
      if (!validatePlayerName()) {
        nameInput.focus();
        return;
      }

      const nombreOculto = anonimizarNombre(nombreReal).slice(0, 38);
      saveBtn.disabled = true;
      saveBtn.textContent = 'Guardando...';
      controllerBtn.disabled = true;
      savingRank = true;

      let savedId = null;
      try {
        const database = await ensureDB();
        const ref = await database.ref('ranking').push({
          nombre: nombreOculto,
          grupo,
          puntos: puntosTotales,
          salasSuperadas: totalSalas,
          salasSaltadas: totalSaltadas,
          salas: nombresSalas,
          segundosUsados,
          completadoTodo: allCleared,
          fecha: Date.now()
        });
        savedId = ref.key;
        finished.rankSaved = true;
        if (!saveFinishedRun(finished)) {
          controllerStatus.textContent = 'Puntuación guardada, pero no se pudo conservar su estado en el navegador.';
        }
        showSavedResult();
      } catch (err) {
        saveBtn.disabled = false;
        saveBtn.textContent = 'Reintentar guardar';
        nameErr.textContent = '⚠️ Error al guardar en Firebase (revisa las reglas de Realtime Database).';
        console.warn('[EgibideRun] Error guardando ranking:', err);
      }
      savingRank = false;
      controllerBtn.disabled = false;
      renderRankingInto(rankListEl, savedId);
    });

    controllerBtn.addEventListener('click', () => activateTeacherControllers(controllerStatus, controllerBtn));
  }

  /* ---------- 3. CRONÓMETRO PERSISTENTE Y BOTÓN HUD ---------- */
  function startTimerHUD() {
    const run = loadRun();
    const isRoom = !isSpecialPage();
    if ((!run || !run.active) && !isRoom) return;

    injectStyles();
    let hud = document.getElementById('eg-timer-hud');
    if (!hud) {
      hud = document.createElement('div');
      hud.id = 'eg-timer-hud';
      isolateOverlayEvents(hud);
      document.body.appendChild(hud);
    }

    if (run && run.active) {
      hud.innerHTML = `
        <div class="eg-hud-row">
          <span class="eg-hud-clock" id="eg-hud-clock">⏱️ ${DEFAULT_MINUTOS}:00</span>
          <span class="eg-hud-pts" id="eg-hud-pts">⭐ 0 pts</span>
          <span id="eg-hud-rooms">🏆 0</span>
        </div>
        ${isRoom ? `<button type="button" id="eg-hud-skip" class="eg-hud-action-btn">⏭️ Saltar sala (-${PENALIZACION_SALTAR} pts)</button>` : ''}
      `;
      const skipBtn = hud.querySelector('#eg-hud-skip');
      if (skipBtn) skipBtn.addEventListener('click', askSkipWithPenalty);
    } else {
      hud.innerHTML = `
        <div class="eg-hud-row">
          <span class="eg-hud-clock" id="eg-hud-clock">⏱️ 0:00</span>
          <button type="button" id="eg-hud-rate" class="eg-hud-rate-btn">⭐ Valorar sala</button>
        </div>
      `;
      const rateBtn = hud.querySelector('#eg-hud-rate');
      if (rateBtn) rateBtn.addEventListener('click', () => markCurrentRoomFinished({ skipped: false }));
    }

    function updateClock() {
      if (modalOpen) return;
      const clockEl = document.getElementById('eg-hud-clock');
      if (!clockEl) return;

      const cur = loadRun();
      if (cur && cur.active) {
        const remSec = Math.max(0, Math.ceil((cur.endAt - Date.now()) / 1000));
        const m = Math.floor(remSec / 60);
        const s = String(remSec % 60).padStart(2, '0');
        clockEl.textContent = `⏱️ ${m}:${s}`;
        const ptsEl = document.getElementById('eg-hud-pts');
        const roomsEl = document.getElementById('eg-hud-rooms');
        if (ptsEl) ptsEl.textContent = `⭐ ${computePoints(cur)} pts`;
        if (roomsEl) roomsEl.textContent = `🏆 ${(cur.completed || []).length}`;
        hud.classList.toggle('urgent', remSec <= 60);

        if (remSec <= 0) {
          showTimeUpModal(false);
        }
      } else {
        const elapSec = Math.max(0, Math.floor((Date.now() - freeStartMs) / 1000));
        const m = Math.floor(elapSec / 60);
        const s = String(elapSec % 60).padStart(2, '0');
        clockEl.textContent = `⏱️ ${m}:${s}`;
      }
    }

    updateClock();
    if (timerInterval) clearInterval(timerInterval);
    timerInterval = setInterval(updateClock, 500);
  }

  /* ---------- 4. BOTÓN 3D EN LA PARED JUNTO A "REINICIAR OBJETOS" ---------- */
  function makeWallButtonTexture() {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 256;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#2a0b12';
    ctx.fillRect(0, 0, 512, 256);
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 14;
    ctx.strokeRect(10, 10, 492, 236);

    ctx.fillStyle = '#fecaca';
    ctx.font = '900 44px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('SALTAR SALA', 256, 95);

    ctx.fillStyle = '#facc15';
    ctx.font = '800 30px system-ui, sans-serif';
    ctx.fillText(`Penalización: -${PENALIZACION_SALTAR} pts`, 256, 168);

    const tex = new THREE.CanvasTexture(c);
    if ('SRGBColorSpace' in THREE) tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  function inject3DWallSkipButton() {
    if (wallButtonInjected || isSpecialPage()) return;
    const scene = document.querySelector('a-scene');
    if (!scene || !window.THREE) return;
    wallButtonInjected = true;

    const placeButton = () => {
      if (document.getElementById('eg-wall-skip-btn')) return;

      let anchorEl = null;
      const candidates = scene.querySelectorAll('a-entity, a-box, a-plane, a-text');
      for (const el of candidates) {
        const meta = [
          el.id || '',
          el.className || '',
          el.getAttribute('value') || '',
          typeof el.getAttribute('text') === 'string'
            ? el.getAttribute('text')
            : (el.getAttribute('text') && el.getAttribute('text').value) || ''
        ].join(' ').toLowerCase();
        if (meta.includes('reiniciar') || meta.includes('reset')) {
          anchorEl = el;
          break;
        }
      }

      const btn = document.createElement('a-box');
      btn.id = 'eg-wall-skip-btn';
      btn.setAttribute('class', 'clickable interactable collidable');
      btn.setAttribute('width', '1.1');
      btn.setAttribute('height', '0.56');
      btn.setAttribute('depth', '0.08');
      btn.setAttribute('color', '#ffffff');

      if (anchorEl && anchorEl.object3D) {
        anchorEl.object3D.updateMatrixWorld(true);
        const wp = new THREE.Vector3();
        const wq = new THREE.Quaternion();
        anchorEl.object3D.getWorldPosition(wp);
        anchorEl.object3D.getWorldQuaternion(wq);
        const rightOffset = new THREE.Vector3(1.25, 0, 0).applyQuaternion(wq);
        wp.add(rightOffset);
        btn.object3D.position.copy(wp);
        btn.object3D.quaternion.copy(wq);
      } else {
        const rig = document.getElementById('rig') || document.querySelector('[camera], a-camera');
        const rp = new THREE.Vector3(0, 0, 0);
        if (rig && rig.object3D) {
          rig.object3D.updateMatrixWorld(true);
          rig.object3D.getWorldPosition(rp);
        }
        btn.setAttribute('position', `${(rp.x - 1.9).toFixed(2)} 1.55 ${(rp.z - 1.6).toFixed(2)}`);
        btn.setAttribute('rotation', '0 38 0');
      }

      const applyTex = () => {
        const mesh = btn.getObject3D('mesh');
        if (!mesh) return;
        const tex = makeWallButtonTexture();
        const sideMat = new THREE.MeshBasicMaterial({ color: '#7f1d1d' });
        const faceMat = new THREE.MeshBasicMaterial({ map: tex });
        mesh.material = [sideMat, sideMat, sideMat, sideMat, faceMat, faceMat];
      };
      btn.addEventListener('object3dset', applyTex);

      let lastTap = 0;
      const onHit = (e) => {
        if (e && e.stopPropagation) e.stopPropagation();
        const now = Date.now();
        if (now - lastTap < 400) return;
        lastTap = now;
        askSkipWithPenalty();
      };
      btn.addEventListener('click', onHit);
      btn.addEventListener('mousedown', onHit);

      scene.appendChild(btn);
      setTimeout(applyTex, 150);
    };

    if (scene.hasLoaded) setTimeout(placeButton, 650);
    else scene.addEventListener('loaded', () => setTimeout(placeButton, 650), { once: true });
  }

  /* ---------- 5. REGISTRO DE SALA COMPLETADA / SALTADA ---------- */
  function markCurrentRoomFinished(opts, afterCallback) {
    if (victoryAutoTimer) {
      clearTimeout(victoryAutoTimer);
      victoryAutoTimer = null;
    }

    if (isSpecialPage()) {
      if (typeof afterCallback === 'function') afterCallback();
      return;
    }

    window.__egibideRoomFinished = true;
    if (window.EgibideMP && typeof window.EgibideMP.leaveRoom === 'function') {
      window.EgibideMP.leaveRoom();
    }

    const skipped = Boolean(opts && opts.skipped);
    const run = loadRun();
    if (run && run.active) {
      const rel = getRelativePath();
      run.completed = run.completed || [];
      run.skipped = run.skipped || [];
      const inCompleted = run.completed.some((c) => c.path.toLowerCase() === rel.toLowerCase());
      const inSkipped = run.skipped.some((c) => c.path.toLowerCase() === rel.toLowerCase());
      if (!inCompleted && !inSkipped) {
        const entry = { path: rel, nombre: getRoomDisplayName(), ts: Date.now() };
        if (skipped) run.skipped.push(entry);
        else run.completed.push(entry);
        saveRun(run);
      }
    }

    if (ratedThisPage) {
      if (run && run.active) goToNextStep(run);
      else if (typeof afterCallback === 'function') afterCallback();
      return;
    }

    ratedThisPage = true;
    showRatingModal({ skipped }, () => {
      const updatedRun = loadRun();
      if (updatedRun && updatedRun.active) {
        goToNextStep(updatedRun);
      } else if (typeof afterCallback === 'function') {
        afterCallback();
      }
    });
  }

  /* ---------- 6. DETECTOR UNIVERSAL DE PANTALLAS DE VICTORIA (2D Y 3D) ---------- */
  const WIN_REGEX =
    /sala\s+completada|men[uú]\s+completado|misi[oó]n\s+completada|escape\s+completado|has\s+escapado|prueba\s+superada|nivel\s+superado|reto\s+superado|m[oó]dulo\s+completado|taller\s+completado|¡?enhorabuena!?|¡?felicidades!?|¡?lo\s+conseguiste!?|¡?victoria!?|has\s+ganado/i;

  function hideRoomVictoryOverlay(el) {
    if (!el || el === document.body || el === document.documentElement) return;
    let target = el;
    let cur = el;
    while (cur && cur !== document.body) {
      const st = window.getComputedStyle(cur);
      const idCls = ((cur.id || '') + ' ' + (cur.className || '')).toLowerCase();
      if (st.position === 'fixed' || /modal|overlay|victoria|victory|win|complet|finish|end/i.test(idCls)) {
        target = cur;
        if (st.position === 'fixed') break;
      }
      cur = cur.parentElement;
    }
    target.style.setProperty('display', 'none', 'important');
    target.style.setProperty('pointer-events', 'none', 'important');
  }

  function findVictoryMatch() {
    const nodes = document.querySelectorAll('div, section, dialog, aside');
    for (const el of nodes) {
      if (!el.isConnected) continue;
      const idStr = String(el.id || '');
      const clsStr = typeof el.className === 'string' ? el.className : '';
      if (/^(eg-|egibide-)/i.test(idStr) || /\beg-/.test(clsStr)) continue;
      if (el.closest && (el.closest('#eg-timer-hud') || el.closest('.eg-modal-backdrop'))) continue;

      const st = window.getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) < 0.08) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < 110 || rect.height < 60) continue;

      const txt = (el.innerText || '').trim().toLowerCase();
      if (!txt || txt.length > 750) continue;

      const hasEndButtons =
        (txt.includes('volver al men') || txt.includes('continuar')) &&
        (txt.includes('siguiente') || txt.includes('salir'));

      if (hasEndButtons || WIN_REGEX.test(txt)) {
        return { overlayEl: el };
      }
    }

    const vrTexts = document.querySelectorAll('a-text, [text]');
    for (const el of vrTexts) {
      if (el.getAttribute('visible') === false || el.getAttribute('visible') === 'false') continue;
      if (el.object3D && !el.object3D.visible) continue;
      const raw = el.getAttribute('value') ||
        (typeof el.getAttribute('text') === 'string'
          ? el.getAttribute('text')
          : (el.getAttribute('text') && el.getAttribute('text').value)) || '';
      if (raw && WIN_REGEX.test(String(raw))) {
        return { overlayEl: null };
      }
    }

    return null;
  }

  function triggerVictoryWithWait(overlayEl, delayMs = 1800) {
    if (ratedThisPage || modalOpen || timeUpShown || victoryAutoTimer) return;
    victoryRegistered = true;

    if (overlayEl) {
      overlayEl.style.cursor = 'pointer';
      overlayEl.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        hideRoomVictoryOverlay(overlayEl);
        markCurrentRoomFinished({ skipped: false });
      }, { once: true, capture: true });
    }

    victoryAutoTimer = setTimeout(() => {
      victoryAutoTimer = null;
      if (overlayEl) hideRoomVictoryOverlay(overlayEl);
      markCurrentRoomFinished({ skipped: false });
    }, delayMs);
  }

  function scanForVictoryScreen() {
    if (ratedThisPage || modalOpen || timeUpShown || victoryAutoTimer || isSpecialPage()) return;
    if (Date.now() - pageLoadedAt < 1400) return;

    const match = findVictoryMatch();
    if (match) {
      triggerVictoryWithWait(match.overlayEl, 1800);
    }
  }

  function startVictoryWatchers() {
    if (isSpecialPage()) return;

    document.addEventListener('click', (e) => {
      if (modalOpen) return;
      const btn = e.target && e.target.closest ? e.target.closest('button, a, [role="button"]') : null;
      if (!btn || btn.closest('#eg-timer-hud') || btn.closest('.eg-modal-backdrop')) return;
      const label = (btn.innerText || btn.textContent || '').trim().toLowerCase();
      if (/siguiente(\s+sala|\s+nivel|\s+m[oó]dulo)?|volver\s+al\s+men|continuar\s+al\s+siguiente|salir\s+de\s+la\s+sala/i.test(label)) {
        const run = loadRun();
        if (run && run.active) {
          e.preventDefault();
          e.stopPropagation();
          hideRoomVictoryOverlay(btn);
          markCurrentRoomFinished({ skipped: false });
        }
      }
    }, true);

    const mo = new MutationObserver(() => scanForVictoryScreen());
    if (document.body) {
      mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class', 'hidden', 'visible'] });
    }
    setInterval(scanForVictoryScreen, 650);
  }

  /* ---------- Hook y polyfill seguro de window.EgibideVR ---------- */
  function hookEgibideVR() {
    window.EgibideVR = window.EgibideVR || {};
    if (window.EgibideVR.__egRunHooked) return;
    window.EgibideVR.__egRunHooked = true;

    const origWin = typeof window.EgibideVR.registrarVictoria === 'function'
      ? window.EgibideVR.registrarVictoria.bind(window.EgibideVR)
      : null;

    window.EgibideVR.registrarVictoria = function () {
      const res = origWin ? origWin.apply(this, arguments) : undefined;
      victoryRegistered = true;
      const match = findVictoryMatch();
      triggerVictoryWithWait(match ? match.overlayEl : null, 1500);
      return res;
    };

    const origNext = typeof window.EgibideVR.irSiguiente === 'function'
      ? window.EgibideVR.irSiguiente.bind(window.EgibideVR)
      : null;

    window.EgibideVR.irSiguiente = function () {
      const run = loadRun();
      if (run && run.active) {
        markCurrentRoomFinished({ skipped: false });
        return;
      }
      if (!ratedThisPage && !isSpecialPage()) {
        markCurrentRoomFinished({ skipped: false }, () => {
          if (origNext) origNext.apply(this, arguments);
          else location.href = new URL('index.html', BASE_URL).href;
        });
        return;
      }
      if (origNext) return origNext.apply(this, arguments);
      location.href = new URL('index.html', BASE_URL).href;
    };

    const origMenu = typeof window.EgibideVR.volverMenu === 'function'
      ? window.EgibideVR.volverMenu.bind(window.EgibideVR)
      : null;

    window.EgibideVR.volverMenu = function () {
      const run = loadRun();
      if (run && run.active && !isSpecialPage()) {
        if (victoryRegistered || victoryAutoTimer || findVictoryMatch()) {
          markCurrentRoomFinished({ skipped: false });
          return;
        }
      }
      if (origMenu) return origMenu.apply(this, arguments);
      location.href = new URL('index.html', BASE_URL).href;
    };
  }

  /* ---------- API Pública: window.EgibideRun ---------- */
  window.EgibideRun = {
    iniciarModoAleatorio(opciones = {}) {
      const finished = loadFinishedRun();
      if (finished) {
        showTimeUpModal(Boolean(finished.allCleared), finished);
        return;
      }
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
        skipped: [],
        queue: cola,
        usarNexo: opciones.usarNexo !== false,
        camarasNexo: opciones.camarasNexo || NEXO_CAMARAS_TRANSICION
      };
      saveRun(run);
      location.href = new URL(cola[0].path, BASE_URL).href;
    },

    completarSala() {
      markCurrentRoomFinished({ skipped: false });
    },

    saltarSalaConPenalizacion() {
      askSkipWithPenalty();
    },

    terminarAhora() {
      showTimeUpModal(false);
    },

    contieneInsulto
  };

  /* ---------- Auto-arranque ---------- */
  function boot() {
    pageLoadedAt = Date.now();
    freeStartMs = Date.now();
    hookEgibideVR();
    const finished = loadFinishedRun();
    if (finished) showTimeUpModal(Boolean(finished.allCleared), finished);
    else startTimerHUD();
    startVictoryWatchers();
    inject3DWallSkipButton();

    let tries = 0;
    const hookTimer = setInterval(() => {
      if (window.EgibideVR && !window.EgibideVR.__egRunHooked) hookEgibideVR();
      if (++tries > 15) clearInterval(hookTimer);
    }, 300);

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
