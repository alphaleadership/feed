
  function renderTags(tags) {
    if (!tags || !Array.isArray(tags) || tags.length === 0) return '';
    const emojiMap = {
      'ia': '🤖',
      'santé': '🏥',
      'gouvernement': '🏛️',
      'éducation': '🎓',
      'finance': '💼',
      'télécom': '📞'
    };
    return tags.map(tag => {
      const emoji = emojiMap[tag.toLowerCase()] || '🏷️';
      return `<span class="tag-badge tag-${tag.toLowerCase()}">${emoji} ${tag}</span>`;
    }).join(' ');
  }

  function confirmShowLink(event, index) {
    event.preventDefault();
    const userConfirmed = confirm("Ce lien mène vers un contenu NSFW. Êtes-vous sûr de vouloir l'afficher ?");
    if (userConfirmed) {
      const link = document.querySelector(`a[data-nsfw-id="` + index + `"]`);
      if (link) link.classList.remove('hidden');
      event.target.style.display = 'none';
      if(event.target.parentElement.querySelector('p')) {
          event.target.parentElement.querySelector('p').style.display = 'none';
      }
    }
  }

  function confirmShowExternalLink(event) {
    event.preventDefault();
    const userConfirmed = confirm("Ce lien mène vers un contenu NSFW. Êtes-vous sûr de vouloir l'ouvrir ?");
    if (userConfirmed) {
      const link = event.target.nextElementSibling;
      if (link) link.classList.remove('hidden');
      event.target.style.display = 'none';
    }
  }

  // Copie dans le presse-papiers avec repli pour les vieux navigateurs
  function fallbackCopy(text, done) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); done(); } catch (e) { /* copie impossible */ }
    document.body.removeChild(ta);
  }

  // Délégation d'événements (évite les handlers inline, requis par la CSP stricte)
  document.addEventListener('click', (event) => {
    const copyBtn = event.target.closest('[data-copy-link]');
    if (copyBtn) {
      const url = copyBtn.getAttribute('data-copy-link');
      const feedback = () => {
        const original = copyBtn.textContent;
        copyBtn.textContent = 'Lien copié !';
        setTimeout(() => { copyBtn.textContent = original; }, 2000);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(feedback).catch(() => fallbackCopy(url, feedback));
      } else {
        fallbackCopy(url, feedback);
      }
      return;
    }
    const btn = event.target.closest('.show-nsfw-link');
    if (!btn) return;
    if (btn.dataset.nsfwIndex !== undefined) {
      confirmShowLink(event, btn.dataset.nsfwIndex);
    } else if (btn.hasAttribute('data-show-external')) {
      confirmShowExternalLink(event);
    }
  });

  document.addEventListener('DOMContentLoaded', () => {
    const container = document.getElementById('fuites-container');
    const params = new URLSearchParams(window.location.search);
    const breachId = params.get('id');
    // Identifiant stable pour les URL : le slug (ne change pas aux réindexations).
    // Repli sur l'index numérique pour les fiches sans slug.
    const idOf = (b) => String(b.slug || b.index);
    // Échappe le HTML injecté dans les templates (titres, noms, sources...
    // viennent des données). La Description reste volontairement brute
    // (elle peut contenir du HTML intentionnel des imports) — voir renderDetails.
    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));

    container.addEventListener('change', (e) => {
      const t = e.target;
      if (!t || !t.id) return;
      if (t.id === 'fuites-sort') {
        currentSort = t.value;
        currentList = sortBreaches(allBreaches, currentSort);
        renderGrid();
      } else if (t.id === 'fuites-filter-severity') {
        filterSeverity = t.value; renderGrid();
      } else if (t.id === 'fuites-filter-year') {
        filterYear = t.value; renderGrid();
      } else if (t.id === 'fuites-filter-source') {
        filterSource = t.value; renderGrid();
      }
    });
    container.addEventListener('input', (e) => {
      if (e.target && e.target.id === 'fuites-search') {
        filterQuery = e.target.value;
        renderGrid(); // seul le grid est re-rendu : le champ garde le focus
      }
    });

    const dataUrl = '/data/breaches.json';

    fetch(dataUrl)
      .then(response => {
        if (!response.ok) {
          throw new Error('Network response was not ok ' + response.statusText);
        }
        return response.json();
      })
      .then(data => {
        // Filtrage
        const filtered = data.breaches.filter(item => {
          if (!item || item.IsRetired) return false;
          const name = (item.Name || item.Title || item.slug || '').toLowerCase();
          return !name.includes('cve');
        });

        // Pas de dédoublonnage côté navigateur : il est fait côté serveur
        // (tools/dedup-breaches.js, règles nom+date + décisions manuelles).
        // Un dedup par titre seul ici masquerait des incidents DISTINCTS partageant
        // un meme nom (ex. La Poste Mobile 2022 vs 2026, confirmes distincts ;
        // Canada Goose 2025 vs 2026). Bug passe : une regex defaillante y masquait
        // 1138 fiches a tort, dont Ville de Paris 2026-12-30 (slug introuvable).
        const breaches = filtered;
        window.__fuitesDupCount = 0;

        allBreaches = breaches;
        const sorted = sortBreaches(allBreaches, currentSort);

        if (breachId !== null) {
          // Recherche par slug d'abord (URL stables), puis par index numérique
          // (anciens liens partagés, les index changent à chaque réindexation).
          let currentIndex = sorted.findIndex(b => String(b.slug || '') === breachId);
          let viaNumeric = false;
          if (currentIndex === -1 && /^\d+$/.test(breachId)) {
            currentIndex = sorted.findIndex(b => String(b.index) === breachId);
            viaNumeric = currentIndex !== -1;
          }
          if (currentIndex !== -1) {
            // Canonicalisation : un ancien lien numerique qui resout est reecrit
            // vers le slug stable (replaceState, sans rechargement) pour que les
            // prochains partages utilisent l'URL permanente.
            if (viaNumeric && sorted[currentIndex].slug) {
              try {
                const url = new URL(window.location.href);
                url.searchParams.set('id', sorted[currentIndex].slug);
                window.history.replaceState(null, '', url.pathname + url.search);
              } catch (e) { /* canonicalisation best-effort */ }
            }
            renderDetails(sorted, currentIndex);
          } else {
            renderNotFound(breachId);
          }
        } else {
          renderList(sorted);
        }
      })
      .catch(error => {
        container.innerHTML = `<div class="breach-details">
          <div class="nsfw-warning">
            <h2>Erreur</h2>
            <p>Impossible de charger le fichier de données des fuites. Veuillez vérifier que le fichier <code>source/_data/breaches.json</code> existe et est accessible.</p>
            <p>Détail de l'erreur: ${error}</p>
          </div>
        </div>`;
      });

    const SEVERITY_ORDER = { 'CRITIQUE': 4, 'ÉLEVÉ': 3, 'MODÉRÉ': 2, 'FAIBLE': 1 };
    // Classes CSS de sévérité SANS accents (le CSS les déclare sans accents :
    // severity-critique/eleve/modere/faible, sev-critique/...). Partagée entre
    // les cartes de liste et la page détail.
    const SEV_CLASS = { 'CRITIQUE': 'critique', 'ÉLEVÉ': 'eleve', 'MODÉRÉ': 'modere', 'FAIBLE': 'faible' };
    const sevClassOf = (b) => SEV_CLASS[(b && b.SeverityLevel) || ''] || '';
    let allBreaches = [];
    let currentSort = 'date-desc';
    let currentList = [];
    let filterQuery = '';
    let filterSeverity = '';
    let filterYear = '';
    let filterSource = '';
    // Prefill de la recherche depuis l'URL (?q=..., utilise par la page 404)
    filterQuery = params.get('q') || '';

    const nameOf = (x) => (x.Name || x.Title || x.slug || '').toLowerCase();
    const byDateDesc = (a, b) => new Date(b.BreachDate || 0) - new Date(a.BreachDate || 0) || nameOf(a).localeCompare(nameOf(b), 'fr');

    function sortBreaches(list, mode) {
      const arr = list.slice();
      switch (mode) {
        case 'date-asc': arr.sort((a, b) => -byDateDesc(a, b)); break;
        case 'name-asc': arr.sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'fr')); break;
        case 'pwn-desc': arr.sort((a, b) => (b.PwnCount || 0) - (a.PwnCount || 0) || byDateDesc(a, b)); break;
        case 'severity-desc': arr.sort((a, b) => (SEVERITY_ORDER[b.SeverityLevel] || 0) - (SEVERITY_ORDER[a.SeverityLevel] || 0) || byDateDesc(a, b)); break;
        default: arr.sort(byDateDesc); // date-desc
      }
      return arr;
    }

    // Affiche un message clair quand l'identifiant ne resout aucune fiche
    // (au lieu de replier silencieusement sur la liste, ce qui rendait les
    // liens casses invisibles). L'id vient de l'URL : echappement HTML obligatoire.
    function renderNotFound(breachId) {
      const safeId = String(breachId).replace(/[&<>"']/g, (c) => (
        { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
      ));
      container.innerHTML = `
        <div class="breach-details">
          <div class="nsfw-warning">
            <h2>⚠️ Fiche introuvable</h2>
            <p>Aucune fuite ne correspond à l'identifiant « ${safeId} ».</p>
            <p>Elle a peut-être été supprimée, fusionnée avec une autre fiche, ou son identifiant a changé.
            Les anciens liens numériques (<code>?id=123</code>) ne sont plus stables : privilégiez les liens avec slug.</p>
            <p><a href="/fuites/" class="nav-btn primary">Retour à la liste des fuites</a></p>
          </div>
        </div>
      `;
      if (window.VeilleAnim) window.VeilleAnim.scan(container);
    }

    const selectStyle = 'margin-left: 6px; background: var(--bg-secondary, #1a1611); color: inherit; border: 1px solid #57452a; border-radius: 6px; padding: 4px 8px;';

    function applyFilters(list) {
      const q = filterQuery.trim().toLowerCase();
      return list.filter((b) => {
        if (filterSeverity && (b.SeverityLevel || '') !== filterSeverity) return false;
        if (filterYear && !String(b.BreachDate || '').startsWith(filterYear)) return false;
        if (filterSource && (b.source || 'inconnue') !== filterSource) return false;
        if (q) {
          const hay = (String(b.Name || '') + ' ' + String(b.Title || '') + ' ' + String(b.Domain || '') + ' ' + String(b.slug || '')).toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
    }

    function renderList(breaches) {
      currentList = breaches;
      const years = [...new Set(breaches.map((b) => String(b.BreachDate || '').slice(0, 4)).filter(Boolean))].sort().reverse();
      const sources = [...new Set(breaches.map((b) => b.source || 'inconnue'))].sort((a, b) => a.localeCompare(b, 'fr'));
      const severities = Object.keys(SEVERITY_ORDER);
      const escAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
      container.innerHTML = `
        <div class="fuites-header">
          <h1>Liste des Fuites de Données</h1>
          <p style="color: var(--text-secondary)"><span id="fuites-count"></span></p>
          <div style="display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 10px 0;">
            <input id="fuites-search" type="search" placeholder="Rechercher (nom, domaine, slug…)" value="${escAttr(filterQuery)}"
              style="background: var(--bg-secondary, #1a1611); color: inherit; border: 1px solid #57452a; border-radius: 6px; padding: 6px 10px; min-width: 220px; flex: 1;" />
            <label style="color: var(--text-secondary); font-size: 0.9em;">Sévérité :
              <select id="fuites-filter-severity" style="${selectStyle}">
                <option value="">Toutes</option>
                ${severities.map((s) => `<option value="${s}"${filterSeverity === s ? ' selected' : ''}>${s}</option>`).join('')}
              </select>
            </label>
            <label style="color: var(--text-secondary); font-size: 0.9em;">Année :
              <select id="fuites-filter-year" style="${selectStyle}">
                <option value="">Toutes</option>
                ${years.map((y) => `<option value="${y}"${filterYear === y ? ' selected' : ''}>${y}</option>`).join('')}
              </select>
            </label>
            <label style="color: var(--text-secondary); font-size: 0.9em;">Source :
              <select id="fuites-filter-source" style="${selectStyle}">
                <option value="">Toutes</option>
                ${sources.map((s) => `<option value="${escAttr(s)}"${filterSource === s ? ' selected' : ''}>${escAttr(s)}</option>`).join('')}
              </select>
            </label>
            <label style="color: var(--text-secondary); font-size: 0.9em;">Trier par :
              <select id="fuites-sort" style="${selectStyle}">
                <option value="date-desc">Date (récent → ancien)</option>
                <option value="date-asc">Date (ancien → récent)</option>
                <option value="name-asc">Nom (A → Z)</option>
                <option value="pwn-desc">Victimes (décroissant)</option>
                <option value="severity-desc">Sévérité (critique d'abord)</option>
              </select>
            </label>
          </div>
        </div>
        <div class="fuite-grid" id="fuites-grid"></div>
      `;
      const sel = document.getElementById('fuites-sort');
      if (sel) sel.value = currentSort;
      renderGrid();
    }

    function renderGrid() {
      const grid = document.getElementById('fuites-grid');
      if (!grid) return;
      const count = document.getElementById('fuites-count');
      if (currentList.length === 0) {
        if (count) count.textContent = 'Aucune fuite trouvée.';
        grid.innerHTML = '';
        return;
      }
      const shown = applyFilters(currentList);
      if (count) {
        count.textContent = shown.length === currentList.length
          ? `Total : ${currentList.length} incidents recensés`
          : `${shown.length} fiche${shown.length > 1 ? 's' : ''} affichée${shown.length > 1 ? 's' : ''} sur ${currentList.length}`;
      }
      if (shown.length === 0) {
        grid.innerHTML = '<p style="color: var(--text-secondary); padding: 1em;">Aucune fuite ne correspond aux filtres.</p>';
        return;
      }
      grid.innerHTML = shown.map(cardHtml).join('');
      if (window.VeilleAnim) window.VeilleAnim.scan(grid);
    }

    function cardHtml(breach) {
        const NEW_PERIOD_DAYS = 7;
        const now = new Date();
        const addedDate = new Date(breach.AddedDate || breach.BreachDate);
        const msLeft = (addedDate.getTime() + (NEW_PERIOD_DAYS * 24 * 60 * 60 * 1000)) - now.getTime();
        const isRecentlyAdded = msLeft > 0;
        
        let newBadgeHtml = '';
        if (isRecentlyAdded) {
          const dLeft = Math.floor(msLeft / (1000 * 60 * 60 * 24));
          const hLeft = Math.floor((msLeft % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
          const mLeft = Math.floor((msLeft % (1000 * 60 * 60)) / (1000 * 60));
          newBadgeHtml = `<span class="severity-badge" style="background-color: rgba(40, 167, 69, 0.2); color: #75b798; border: 1px solid rgba(40, 167, 69, 0.4);" title="Encore ${dLeft}j ${hLeft}h ${mLeft}m">NOUVEAU (${dLeft}j ${hLeft}h ${mLeft}m)</span>`;
        }

        let contentHtml = '';
        if (breach.isNSFW) {
          contentHtml = `
            <div class="nsfw-warning">
              <h3>⚠️ Contenu NSFW</h3>
              <p>Ce lien peut contenir du contenu sensible.</p>
              <button data-nsfw-index="${idOf(breach)}" class="show-nsfw-link">Révéler la fuite</button>
              <a href="/fuites?id=${encodeURIComponent(idOf(breach))}" data-nsfw-id="${idOf(breach)}" class="title-link hidden">${esc(breach.Title || breach.Name)}</a>
            </div>
          `;
        } else {
          contentHtml = `<a href="/fuites?id=${encodeURIComponent(idOf(breach))}" class="title-link">${esc(breach.Title || breach.Name)}</a>`;
        }

        let classesHtml = '';
        if (breach.DataClasses && breach.DataClasses.length > 0) {
          const displayClasses = breach.DataClasses.slice(0, 5);
          const extra = breach.DataClasses.length > 5 ? `<span class="data-class">+${breach.DataClasses.length - 5}</span>` : '';
          classesHtml = `
            <div class="data-classes">
              ${displayClasses.map(item => `<span class="data-class">${esc(item)}</span>`).join('')}
              ${extra}
            </div>
          `;
        }

        const sevClass = sevClassOf(breach);
        const source = breach.source || 'inconnue';
        const pwnChip = breach.PwnCount > 0
          ? `<span class="chip chip-pwn"><i class="fa fa-users"></i> ${breach.PwnCount.toLocaleString('fr-FR')} comptes</span>`
          : '';
        return `
          <div class="fuite-card sev-${sevClass} ${breach.isBlocked ? 'blocked-card' : ''}">
            <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 0.5em;">
              ${breach.isBlocked ? `<span class="severity-badge" style="background-color: #450a0a; color: #fecaca; border: 1px solid #991b1b; margin-bottom: 0;">DOMAINE BLOQUÉ</span>` : '<span></span>'}
              ${newBadgeHtml}
            </div>
            ${contentHtml}
            <div class="fuite-card-meta">
              <span class="date"><i class="fa fa-calendar-o"></i> ${new Date(breach.BreachDate).toLocaleDateString('fr-FR', { year: 'numeric', month: 'long', day: 'numeric' })}</span>
              <span class="chip chip-source" title="Source de la fiche"><i class="fa fa-database"></i> ${esc(source)}</span>
              ${pwnChip}
            </div>
            ${breach.SeverityLevel ? `<span class="severity-badge severity-${sevClass}">${breach.SeverityLevel}</span>` : ''}
            ${renderTags(breach.tags)}
            ${classesHtml}
          </div>
        `;
    }

    function renderDetails(breaches, currentIndex) {
      const breach = breaches[currentIndex];
      const prevBreach = breaches[currentIndex - 1];
      const nextBreach = breaches[currentIndex + 1];
      const sevClass = sevClassOf(breach);
      const shareUrl = location.origin + '/fuites/?id=' + encodeURIComponent(idOf(breach));
      const shareText = encodeURIComponent((breach.Title || breach.Name) + (breach.resume ? ' — ' + breach.resume : ''));

      let html = `
        <div class="breach-details${sevClass ? ' sev-' + sevClass : ''}">
          <div class="breach-header">
            <h1>${esc(breach.Title || breach.Name)}</h1>
            ${renderTags(breach.tags)}
            ${breach.isBlocked ? `
              <div class="nsfw-warning" style="margin-top: 15px; background-color: #450a0a; border-color: #991b1b;">
                <h2 style="color: #fecaca;">⚠️ Attention : Domaine bloqué ou indésirable</h2>
                <p style="color: #fecaca;">Ce domaine (<strong>${esc(breach.Domain)}</strong>) est répertorié comme potentiellement malveillant ou indésirable.</p>
                ${breach.blockedNote ? `<p style="color: #fecaca;"><strong>Notes :</strong> ${esc(breach.blockedNote)}</p>` : ''}
              </div>
            ` : ''}
            ${breach.isNSFW ? `
              <div class="nsfw-warning" style="margin-top: 15px;">
                <h2>⚠️ Attention : Contenu potentiellement inadapté (NSFW)</h2>
              </div>
            ` : ''}
          </div>

          <div class="breach-layout">
          <div class="breach-content">
            <h2>Description</h2>
            <div class="description">${breach.Description ? breach.Description.replace(/\\n/g, "<br/>") : 'Aucune description disponible.'}</div>

            ${breach.resume ? `
            <h2>Mini résumé (pour X / Twitter)</h2>
            <div style="background: var(--bg-card); border: 1px solid var(--border-color); border-radius: 8px; padding: 1em; margin-bottom: 1em;">
              <p style="margin: 0 0 0.8em 0; color: var(--text-secondary); line-height: 1.6;">${esc(breach.resume)}</p>
              <a href="https://twitter.com/intent/tweet?text=${encodeURIComponent((breach.Title || breach.Name) + ' — ' + breach.resume)}&url=${encodeURIComponent(location.origin + '/fuites/?id=' + idOf(breach))}" target="_blank" rel="noopener noreferrer" class="nav-btn primary" style="display: inline-block;">𝕏 Poster sur Twitter</a>
            </div>` : ''}

            ${breach.DataClasses && breach.DataClasses.length > 0 ? `
              <h2>Données compromises</h2>
              <div class="data-classes">
                ${breach.DataClasses.map(item => `<span class="data-class">${esc(item)}</span>`).join('')}
              </div>
            ` : ''}
            
            ${breach.lien || breach.path ? `
              <h2>Plus d'informations</h2>
              <p>
                ${breach.isNSFW ? `
                  <button data-show-external class="show-nsfw-link">Afficher le lien externe</button>
                  <a href="${breach.lien || breach.path}" target="_blank" rel="noopener noreferrer" class="hidden">Annonce officielle de la fuite</a>
                ` : `
                  <a href="${breach.lien || breach.path}" target="_blank" rel="noopener noreferrer">Annonce officielle de la fuite</a>
                `}
              </p>
            ` : ''}
            <div class="share-row">
              <span class="share-label">Partager :</span>
              <a class="share-btn" href="https://twitter.com/intent/tweet?text=${shareText}&url=${encodeURIComponent(shareUrl)}" target="_blank" rel="noopener noreferrer">𝕏 Twitter</a>
              <a class="share-btn" href="https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}" target="_blank" rel="noopener noreferrer">Facebook</a>
              <a class="share-btn" href="https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(shareUrl)}" target="_blank" rel="noopener noreferrer">LinkedIn</a>
              <button type="button" class="share-btn" data-copy-link="${shareUrl}">Copier le lien</button>
            </div>
          </div>

          <aside class="breach-sidebar">
            <div class="meta-item">
              <span class="meta-label">Date de la fuite</span>
              <span class="meta-value">${new Date(breach.BreachDate).toLocaleDateString('fr-FR', { year: 'numeric', month: 'long', day: 'numeric' })}</span>
            </div>
            ${breach.PwnCount > 0 ? `
            <div class="meta-item">
              <span class="meta-label">Comptes affectés</span>
              <span class="meta-value">${breach.PwnCount.toLocaleString('fr-FR')}</span>
            </div>` : ''}
            <div class="meta-item">
              <span class="meta-label">Domaine</span>
              <span class="meta-value">${breach.Domain ? `<a href="http://${esc(breach.Domain)}" target="_blank" rel="noopener noreferrer">${esc(breach.Domain)}</a>` : 'Non spécifié'}</span>
            </div>
            <div class="meta-item">
              <span class="meta-label">Source</span>
              <span class="meta-value">${esc(breach.source || 'inconnue')}</span>
            </div>
            ${breach.SeverityLevel ? `
            <div class="meta-item">
              <span class="meta-label">Sévérité</span>
              <span class="meta-value"><span class="severity-badge severity-${sevClass}">${breach.SeverityLevel}</span></span>
            </div>` : ''}
          </aside>
          </div>

          <div class="nav-buttons">
            ${prevBreach ? `<a href="/fuites?id=${encodeURIComponent(idOf(prevBreach))}" class="nav-btn">&larr; Précédent</a>` : '<span></span>'}
            <a href="/fuites/" class="nav-btn primary">Retour à la liste</a>
            ${nextBreach ? `<a href="/fuites?id=${encodeURIComponent(idOf(nextBreach))}" class="nav-btn">Suivant &rarr;</a>` : '<span></span>'}
          </div>
        </div>
      `;
      container.innerHTML = html;
      if (window.VeilleAnim) window.VeilleAnim.scan(container);
    }
  });
