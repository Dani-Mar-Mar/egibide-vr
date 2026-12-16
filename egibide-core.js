/* === Cargador automático de la última versión (Valoraciones, Ranking y Multijugador) === */
(function () {
  'use strict';
  if (window.__egibideModulesBooted) return;
  window.__egibideModulesBooted = true;

  const coreSrc = (document.currentScript && document.currentScript.src) || '';
  const resolveLatestUrl = (file) => {
    const base = coreSrc ? coreSrc.replace(/egibide-core\.js(\?.*)?$/, file) : file;
    const sep = base.includes('?') ? '&' : '?';
    return `${base}${sep}t=${Date.now()}`;
  };

  function loadExtra(file, onLoad) {
    const s = document.createElement('script');
    s.src = resolveLatestUrl(file);
    if (onLoad) s.onload = onLoad;
    document.head.appendChild(s);
  }

  function loadMP() {
    if (!document.querySelector('a-scene')) return;
    if (window.EgibideMP) window.EgibideMP.init();
    else loadExtra('egibide-mp.js', () => window.EgibideMP && window.EgibideMP.init());
  }

  function bootExtras() {
    if (window.EgibideRun) {
      loadMP();
    } else {
      loadExtra('egibide-run.js', loadMP);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootExtras);
  } else {
    bootExtras();
  }
})();
