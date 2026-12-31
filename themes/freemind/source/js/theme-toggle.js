/* Bascule de theme clair/sombre.
   Charge de facon SYNCHRONE dans <head> (script externe : conforme a la CSP
   stricte, pas d'inline). Applique data-theme sur <html> avant le premier
   rendu pour eviter tout flash de theme. */
(function () {
  'use strict';
  var STORAGE_KEY = 'veille-theme';

  function getStored() {
    try { return window.localStorage.getItem(STORAGE_KEY); } catch (e) { return null; }
  }

  function apply(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    var btn = document.getElementById('theme-toggle');
    if (btn) {
      var label = theme === 'light' ? 'Passer au thème sombre' : 'Passer au thème clair';
      btn.textContent = theme === 'light' ? '☀️' : '🌙';
      btn.setAttribute('title', label);
      btn.setAttribute('aria-label', label);
    }
  }

  var stored = getStored();
  apply(stored === 'light' ? 'light' : 'dark');

  window.toggleTheme = function () {
    var next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
    try { window.localStorage.setItem(STORAGE_KEY, next); } catch (e) { /* mode prive */ }
    apply(next);
    // Permet aux graphiques D3 (js/stats-page.js) de se re-colorer :
    // ils lisent leurs couleurs via des variables CSS au moment du rendu.
    window.dispatchEvent(new CustomEvent('veille:theme', { detail: { theme: next } }));
  };

  // Delegation sur document : fonctionne meme si le bouton arrive apres ce script
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (t && t.closest && t.closest('#theme-toggle')) {
      e.preventDefault();
      window.toggleTheme();
    }
  });

  // Le bouton est dans le <body> (parse apres ce script) : maj de l'icone au DOM ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      apply(document.documentElement.getAttribute('data-theme') || 'dark');
    });
  } else {
    apply(document.documentElement.getAttribute('data-theme') || 'dark');
  }
})();
