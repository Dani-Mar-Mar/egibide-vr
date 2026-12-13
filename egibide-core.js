window.EgibideVR = (function () {
  const MENU_URL = 'https://dani-mar-mar.github.io/egibide-vr/';
  const RUTAS_KEY = 'egibide_vr_rutas_v1';
  const COMPLETADAS_KEY = 'egibide_vr_completadas_v1';

  function normalizar(texto) {
    return (texto || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  }

  function obtenerRutaActual() {
    const path = decodeURIComponent(window.location.pathname);
    const match = path.match(/\/egibide-vr\/(.+)$/i);
    if (match) return match[1];
    // Alternativa si el alumno lo prueba en local desde su PC
    const partes = path.split('/').filter(Boolean);
    return partes.slice(-2).join('/');
  }

  function obtenerRutas() {
    try { return JSON.parse(localStorage.getItem(RUTAS_KEY) || '{}'); }
    catch { return {}; }
  }

  function obtenerCompletadas() {
    try { return JSON.parse(localStorage.getItem(COMPLETADAS_KEY) || '[]'); }
    catch { return []; }
  }

  function codificarRuta(path) {
    return path.split('/').map(encodeURIComponent).join('/');
  }

  function obtenerInfoSiguiente() {
    const actual = obtenerRutaActual();
    const actualLower = actual.toLowerCase();
    const rutas = obtenerRutas();
    const carpeta = normalizar(actual.split('/')[0]);
    const lista = rutas[carpeta] || rutas.otros || [];
    const idx = lista.findIndex(item => item.path.toLowerCase() === actualLower);

    if (idx !== -1 && idx + 1 < lista.length) {
      const sig = lista[idx + 1];
      return {
        haySiguiente: true,
        etiqueta: sig.etiqueta,
        url: MENU_URL + codificarRuta(sig.path)
      };
    }

    return {
      haySiguiente: false,
      etiqueta: 'Volver al menú',
      url: MENU_URL
    };
  }

  function registrarVictoria() {
    const actual = obtenerRutaActual();
    const completadas = obtenerCompletadas();
    if (actual && !completadas.some(c => c.toLowerCase() === actual.toLowerCase())) {
      completadas.push(actual);
      localStorage.setItem(COMPLETADAS_KEY, JSON.stringify(completadas));
    }
    return obtenerInfoSiguiente();
  }

  function irSiguiente() {
    window.location.href = obtenerInfoSiguiente().url;
  }

  function volverMenu() {
    window.location.href = MENU_URL;
  }

  return {
    obtenerInfoSiguiente,
    registrarVictoria,
    irSiguiente,
    volverMenu
  };
})();
/* === Auto-carga de Multijugador Drop-In en todas las salas === */
(function () {
  if (window.__egibideMpBooted) return;
  window.__egibideMpBooted = true;

  const coreSrc = document.currentScript && document.currentScript.src;
  const mpUrl = coreSrc
    ? coreSrc.replace(/egibide-core\.js(\?.*)?$/, 'egibide-mp.js?v=3')
    : 'egibide-mp.js?v=3';

  function bootMP() {
    if (!document.querySelector('a-scene')) return;
    if (window.EgibideMP) {
      window.EgibideMP.init();
      return;
    }
    const s = document.createElement('script');
    s.src = mpUrl;
    s.onload = () => {
      if (window.EgibideMP) window.EgibideMP.init();
    };
    document.head.appendChild(s);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootMP);
  } else {
    bootMP();
  }
})();
