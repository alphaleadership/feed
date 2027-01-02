/* ==========================================================================
   animations.js — animations du site (veal au scroll, count-up des KPI)
   Fichier externe same-origin : compatible avec la CSP stricte
   (script-src 'self', pas de script inline).
   - Révélation progressive des cartes/sections au scroll (IntersectionObserver)
   - Compteur animé pour les KPI marqués [data-countup][data-value]
   - Dégradation propre : sans JS le contenu reste visible ; si l'utilisateur
     préfère réduire les animations (prefers-reduced-motion), tout est désactivé.
   - Expose window.VeilleAnim.scan(root) pour les contenus injectés
     dynamiquement (ex. les cartes de /fuites/ rendues après un fetch).
   ========================================================================== */
(function () {
  'use strict';

  var SELECTORS = '.fuite-card, .recap-kpi, .recap-card, .recap-table tbody tr, [data-reveal], [data-countup]';
  var reducedQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

  function prefersReduced() {
    return !!(reducedQuery && reducedQuery.matches);
  }

  var observer = null;
  if ('IntersectionObserver' in window && !prefersReduced()) {
    observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('veal-in');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.08, rootMargin: '0px 0px -30px 0px' });
  }

  /* Compteur animé : 0 -> data-value en ~900 ms, format fr-FR */
  function countUp(el) {
    var target = parseInt(el.getAttribute('data-value'), 10);
    if (isNaN(target)) return;
    if (prefersReduced()) {
      el.textContent = target.toLocaleString('fr-FR');
      return;
    }
    var start = null;
    var DURATION = 900;
    function step(ts) {
      if (start === null) start = ts;
      var p = Math.min((ts - start) / DURATION, 1);
      var eased = 1 - Math.pow(1 - p, 3); // easeOutCubic
      el.textContent = Math.round(target * eased).toLocaleString('fr-FR');
      if (p < 1) requestAnimationFrame(step);
      else el.textContent = target.toLocaleString('fr-FR');
    }
    requestAnimationFrame(step);
  }

  function scan(root) {
    var scope = root || document;
    var els = scope.querySelectorAll(SELECTORS);
    var batch = 0;
    Array.prototype.forEach.call(els, function (el) {
      if (el.dataset.vealDone) return;
      el.dataset.vealDone = '1';

      // Count-up des KPI quand ils deviennent visibles
      if (el.hasAttribute('data-countup')) {
        if (observer) {
          var countObserver = new IntersectionObserver(function (entries) {
            entries.forEach(function (entry) {
              if (entry.isIntersecting) {
                countUp(el);
                countObserver.unobserve(el);
              }
            });
          }, { threshold: 0.4 });
          countObserver.observe(el);
        } else {
          countUp(el);
        }
      }

      // Révélation au scroll avec léger décalage en cascade
      if (observer && !el.classList.contains('veal')) {
        el.classList.add('veal');
        el.style.transitionDelay = Math.min(batch % 10, 10) * 55 + 'ms';
        batch++;
        observer.observe(el);
      }
    });
  }

  window.VeilleAnim = { scan: scan };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { scan(document); });
  } else {
    scan(document);
  }
  // Filet de sécurité : re-scan au chargement complet (contenus injectés tôt)
  window.addEventListener('load', function () { scan(document); });
})();
