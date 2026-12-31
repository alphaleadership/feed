document.addEventListener('DOMContentLoaded', () => {
  const listContainer = document.getElementById('actors-list');
  const searchInput = document.getElementById('actor-search');
  let actorsData = [];
  let actorsStatus = {};

  // Échappe le HTML injecté dans les Templates (titres/noms vemant des données)
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  // Charger les deux fichiers de données
  Promise.all([
    fetch('/data/breaches.json').then(r => r.json()),
    fetch('/data/threat_actors.json').then(r => r.json()).catch(() => ({ actors: [] }))
  ])
  .then(([breachesData, statusData]) => {
      const breaches = breachesData.breaches;
      const actorsMap = {};

      // Organiser les statuts par nom (minuscule)
      if (statusData && statusData.actors) {
        statusData.actors.forEach(a => {
          actorsStatus[a.name.toLowerCase()] = a;
        });
      }

      breaches.forEach(breach => {
        if (breach.Attribution && breach.Attribution !== 'null' && breach.Attribution !== 'Unknown') {
          const actor = breach.Attribution;
          const actorKey = actor.toLowerCase();
          if (!actorsMap[actorKey]) {
            actorsMap[actorKey] = {
              name: actor,
              breaches: [],
              status: actorsStatus[actorKey] ? actorsStatus[actorKey].status : null,
              note: actorsStatus[actorKey] ? actorsStatus[actorKey].note : null
            };
          }
          actorsMap[actorKey].breaches.push(breach);
        }
      });

      actorsData = Object.values(actorsMap).sort((a, b) => b.breaches.length - a.breaches.length);
      renderActors(actorsData);
    })
    .catch(error => {
      listContainer.innerHTML = `<div class="stat-card" style="border-color: var(--danger-border); color: var(--danger-text);">Erreur lors du chargement des données: ${esc(error.message)}</div>`;
    });

  searchInput.addEventListener('input', (e) => {
    const searchTerm = e.target.value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const filtered = actorsData.filter(actor =>
      actor.name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").includes(searchTerm) ||
      actor.breaches.some(b => (b.Title || b.Name).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").includes(searchTerm)) ||
      (actor.status && actor.status.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").includes(searchTerm))
    );
    renderActors(filtered);
  });

  function renderActors(actors) {
    if (actors.length === 0) {
      listContainer.innerHTML = '<div class="stats-loading"><p class="stats-subtitle">Aucun pirate trouvé.</p></div>';
      return;
    }

    function neutralize(text) {
      if (!text) return '';
      // Neutralize URLs (remove protocol, replace dots)
      let neutral = text.replace(/https?:\/\//gi, '');
      // Neutralize Email (replace @ and dots)
      neutral = neutral.replace(/@/g, ' [at] ').replace(/\./g, '[.]');
      return neutral;
    }

    let html = '';
    actors.forEach(actor => {
      const neutralizedName = esc(neutralize(actor.name));
      const jailed = actor.status === 'en taule';
      const statusBadge = jailed
        ? `<span class="stat-chip" style="background: var(--danger-bg); color: var(--danger-text); border: 1px solid var(--danger-border);"><i class="fa fa-gavel"></i> EN PRISON</span>`
        : '';

      const noteHtml = actor.note ? `<div class="data-row-label" style="font-style: italic; margin-bottom: 0.75em; background: var(--bg-main); padding: 0.5em; border-radius: 8px; border: 1px solid var(--border-color);">Note: ${esc(actor.note)}</div>` : '';

      html += `
        <div class="data-card" style="margin-bottom: 1.5em; ${jailed ? 'border-left: 4px solid var(--chart-critique);' : ''}">
          <div class="data-card-top">
            <h3 class="data-card-title" style="margin: 0;">
              <i class="fa fa-user-secret stats-icon-sky"></i> ${neutralizedName}
            </h3>
            ${statusBadge}
          </div>
          ${noteHtml}
          <div class="data-row-label" style="margin-bottom: 1em;"><i class="fa fa-tag" style="margin-right: 0.4em;"></i>${actor.breaches.length} fuite(s) revendiquée(s)</div>
          <div style="border-top: 1px solid var(--border-color); padding-top: 0.75em;">
            ${actor.breaches.sort((a, b) => new Date(b.BreachDate) - new Date(a.BreachDate)).map(breach => `
              <div class="data-row" style="margin-bottom: 0.25em;">
                <a href="/fuites?id=${encodeURIComponent(breach.slug || breach.index)}" class="data-list-link" style="flex: 1; min-width: 0;">
                  <span class="data-list-name">${esc(breach.Title || breach.Name)}</span>
                </a>
                <span class="data-list-pwn">${new Date(breach.BreachDate).toLocaleDateString('fr-FR', { year: 'numeric', month: 'long', day: 'numeric' })}</span>
              </div>
            `).join('')}
          </div>
        </div>
      `;
    });
    listContainer.innerHTML = html;
  }
});
