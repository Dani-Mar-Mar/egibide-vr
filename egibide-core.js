/* ==========================================================================
 * egibide-core.js
 * Núcleo base del Escape Room VR de Egibide:
 *  - Define la API base window.EgibideVR (registrarVictoria, irSiguiente…)
 *  - Auto-carga egibide-run.js y egibide-mp.js evitando duplicados y caché
 * ========================================================================== */
(function () {
  'use strict';

  if (window.__egibideCoreBooted) return;
  window.__egibideCoreBooted = true;

  const MODULES_VERSION = '6';

  // Capturar la URL base de egibide-core.js en tiempo de ejecución síncrona
  const coreScript = document.currentScript;
  const coreSrc = (coreScript && coreScript.src) || '';
  const BASE_URL = coreSrc
    ? coreSrc.replace(/egibide-core\.js(\?.*)?$/i, '')
    : 'https://dani-mar-mar.github.io/egibide-vr/';

  function resolveUrl(file) {
    try {
      return new URL(file, BASE_URL).href;
    } catch (e) {
      return file;
    }
  }

  function getCurrentRoomPath() {
    try {
      const basePath = new URL(BASE_URL, location.href).pathname;
      let p = location.pathname;
      if (p.startsWith(basePath)) p = p.slice(basePath.length);
      return p.replace(/^\/+/, '');
    } catch (e) {
      return location.pathname.replace(/^\/+/, '');
    }
  }

  /* ---------- API Base: window.EgibideVR ---------- */
  const existingVR = window.EgibideVR || {};
  let victoryRegistered = false;

  const api = {
    version: '2.0',
    baseUrl: BASE_URL,

    obtenerSalaActual() {
      return getCurrentRoomPath();
    },

    registrarVictoria(detalles) {
      if (victoryRegistered) return false;
      victoryRegistered = true;

      const sala = getCurrentRoomPath();
      try {
        const key = 'egibide_salas_completadas';
        const prev = JSON.parse(localStorage.getItem(key) || '[]');
        const lista = Array.isArray(prev) ? prev : [];
        if (sala && !lista.includes(sala)) {
          lista.push(sala);
          localStorage.setItem(key, JSON.stringify(lista));
        }
      } catch (e) {}

      try {
        window.dispatchEvent(new CustomEvent('egibide:victoria', {
          detail: Object.assign({ sala, fecha: Date.now() }, detalles || {})
        }));
      } catch (e) {}

      return true;
    },

    irSiguiente(urlAlternativa) {
      // Si egibide-run.js está activo, su hook intercepta esta llamada.
      // Respaldo para colas locales o navegación directa:
      try {
        const cola = JSON.parse(localStorage.getItem('egibide_cola') || '[]');
        const idx = Number(localStorage.getItem('egibide_indice') || '0');
        if (Array.isArray(cola) && idx + 1 < cola.length) {
          localStorage.setItem('egibide_indice', String(idx + 1));
          location.href = resolveUrl(cola[idx + 1]);
          return;
        }
      } catch (e) {}

      location.href = urlAlternativa ? resolveUrl(urlAlternativa) : resolveUrl('index.html');
    },

    volverAlMenu() {
      location.href = resolveUrl('index.html');
    }
  };

  window.EgibideVR = Object.assign(api, existingVR);

  /* ---------- Auto-carga de módulos (egibide-run.js + egibide-mp.js) ---------- */
  function scriptAlreadyPresent(nameFragment) {
    return Array.from(document.scripts).some((s) => s.src && s.src.includes(nameFragment));
  }

  function loadExtra(file, onLoad) {
    const s = document.createElement('script');
    s.src = resolveUrl(file);
    s.async = false;
    if (onLoad) s.onload = onLoad;
    s.onerror = () => console.warn('[EgibideCore] No se pudo cargar:', s.src);
    document.head.appendChild(s);
  }

  function bootExtras() {
    if (!window.EgibideRun && !scriptAlreadyPresent('egibide-run.js')) {
      loadExtra(`egibide-run.js?v=${MODULES_VERSION}`);
    }

    if (document.querySelector('a-scene')) {
      if (window.EgibideMP && typeof window.EgibideMP.init === 'function') {
        window.EgibideMP.init();
      } else if (!scriptAlreadyPresent('egibide-mp.js')) {
        loadExtra(`egibide-mp.js?v=${MODULES_VERSION}`, () => {
          if (window.EgibideMP && typeof window.EgibideMP.init === 'function') {
            window.EgibideMP.init();
          }
        });
      }
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootExtras);
  } else {
    bootExtras();
  }
})();
