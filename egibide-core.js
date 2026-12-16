/* === Cargador limpio de Egibide VR (Valoraciones, Ranking y Multijugador) === */
(function () {
  'use strict';
  if (window.__egibideModulesBooted) return;
  window.__egibideModulesBooted = true;

  const coreSrc = (document.currentScript && document.currentScript.src) || '';
  const resolveUrl = (file) =>
    coreSrc ? coreSrc.replace(/egibide-core\.js(\?.*)?$/, file) : file;

  function loadExtra(file, onLoad) {
    const s = document.createElement('script');
    s.src = resolveUrl(file);
    if (onLoad) s.onload = onLoad;
    document.head.appendChild(s);
  }

  function loadMP() {
    if (!document.querySelector('a-scene')) return;
    if (window.EgibideMP) window.EgibideMP.init();
    else loadExtra('egibide-mp.js?v=5', () => window.EgibideMP && window.EgibideMP.init());
  }

  function bootExtras() {
    if (window.EgibideRun) {
      loadMP();
    } else {
      loadExtra('egibide-run.js?v=10', loadMP);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootExtras);
  } else {
    bootExtras();
  }
})();
