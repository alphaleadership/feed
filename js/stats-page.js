const SITE_CONFIG = JSON.parse(document.getElementById('site-config').textContent);
const SITE_URL = SITE_CONFIG.url;

(function() {
  'use strict';

  // Lit une variable CSS du theme courant (:root ou html[data-theme="light"]).
  // Les graphique D3 sont ainsi re-colores a chaque changement de theme.
  function cssVar(name, fallback) {
    var v = getComputedStyle(document.documentElement).getPropertyValue(name);
    return (v && v.trim()) || fallback;
  }

  // Échappe le HTML injecté dans les templates/infobulles (valeurs vemant des données)
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  var lastData = null;
  var lastMilestones = [];

  // Charge les données de fuites ET les jalons historiques de l'IA en parallèle
  Promise.all([
    fetch(SITE_URL + '/data/breaches.json').then(r => r.json()),
    fetch(SITE_URL + '/data/ai-milestones.json').then(r => r.json()).catch(() => ({ milestones: [] }))
  ])
    .then(([data, milestonesData]) => {
      lastData = data;
      lastMilestones = (milestonesData && milestonesData.milestones) || [];
      renderAll(data);
    })
    .catch(error => {
      console.error('Erreur lors du chargement des donnees:', error);
      var kpi = document.getElementById('kpi-container');
      if (kpi) kpi.innerHTML = '<div class="col-md-12"><div class="alert alert-danger">Erreur lors du chargement des statistiques. Veuillez rafraîchir la page.</div></div>';
    });

  // Au basculement clair/sombre (event emis par js/theme-toggle.js) :
  // on vide les conteneurs D3 et on re-render avec les nouvelles couleurs.
  window.addEventListener('veille:theme', function () {
    if (!lastData) return;
    ['evolution-chart', 'severity-chart', 'verification-chart',
     'dataclass-chart', 'year-count-chart', 'company-chart'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.innerHTML = '';
    });
    renderAll(lastData);
  });

  function renderAll(data) {
    const breaches = data.breaches.filter(b => !b.IsRetired);

    // --- 0. Calcul des KPI ---
    let totalPwn = 0;
    let verifiedCount = 0;
    let sensitiveCount = 0;
    const severityStats = {};
    const yearStats = {};
    const dcStats = {};
    const companyStats = {};

    breaches.forEach(b => {
      totalPwn += (b.PwnCount || 0);
      if (b.IsVerified) verifiedCount++;
      if (b.IsSensitive) sensitiveCount++;

      const sev = b.SeverityLevel || "NON DÉFINI";
      severityStats[sev] = (severityStats[sev] || 0) + 1;

      const year = new Date(b.BreachDate).getFullYear();
      yearStats[year] = (yearStats[year] || 0) + 1;

      if (b.DataClasses) {
        b.DataClasses.forEach(dc => { dcStats[dc] = (dcStats[dc] || 0) + 1; });
      }

      let name = b.Domain || b.Title || b.Name;
      if (name) {
        if (name.toLowerCase().includes('france travail') || name.toLowerCase().includes('pole emploi')) name = 'France Travail';
        companyStats[name] = (companyStats[name] || 0) + 1;
      }
    });

    renderKPIs(breaches.length, totalPwn, verifiedCount, sensitiveCount);

    // --- 1. Évolution Cumulative ---
    const filteredForEvolution = breaches
      .filter(b => b.Name && !b.Name.toLowerCase().includes('cve-'))
      .sort((a, b) => new Date(a.BreachDate) - new Date(b.BreachDate));
    const evoData = [];
    let cum = 0;
    filteredForEvolution.forEach(b => { cum++; evoData.push({ date: new Date(b.BreachDate), value: cum }); });
    renderEvolutionChart(evoData, lastMilestones);

    // --- 2. Donuts (couleurs par nom de sévérité, plus positionnelles) ---
    const SEV_COLOR_VAR = {
      'CRITIQUE': '--chart-critique',
      'ÉLEVÉ': '--chart-eleve',
      'MODÉRÉ': '--chart-modere',
      'FAIBLE': '--chart-faible',
      'NON DÉFINI': '--chart-nondef'
    };
    const sevData = [];
    Object.keys(SEV_COLOR_VAR).forEach(s => {
      if (severityStats[s]) sevData.push([s, severityStats[s], cssVar(SEV_COLOR_VAR[s], '#8f7f63')]);
    });
    Object.keys(severityStats).forEach(s => {
      if (!SEV_COLOR_VAR[s]) sevData.push([s, severityStats[s], cssVar('--chart-autre', '#06b6d4')]);
    });
    renderDonutChart('#severity-chart', sevData);
    renderDonutChart('#verification-chart', [
      ['Vérifié', verifiedCount, cssVar('--chart-verified', '#4ade80')],
      ['Non vérifié', breaches.length - verifiedCount, cssVar('--chart-unverified', '#3d3120')]
    ]);

    // --- 3. Bar Charts ---
    renderBarChart('#dataclass-chart', Object.entries(dcStats).sort((a, b) => b[1] - a[1]).slice(0, 15), cssVar('--chart-bar', '#f59e0b'));
    renderBarChart('#year-count-chart', Object.entries(yearStats).sort((a, b) => a[0] - b[0]), cssVar('--chart-bar', '#f59e0b'));
    renderBarChart('#company-chart', Object.entries(companyStats).sort((a, b) => b[1] - a[1]).slice(0, 10), cssVar('--chart-bar-alt', '#fbbf24'));

    // --- 4. IA Statistics ---
    const iaBreaches = breaches.filter(b => b.tags && Array.isArray(b.tags) && b.tags.includes('IA'));
    const iaCompromisedAccounts = iaBreaches.reduce((sum, b) => sum + (b.PwnCount || 0), 0);
    const iaPercentage = ((iaBreaches.length / breaches.length) * 100).toFixed(2);

    const recentIABreaches = iaBreaches
      .sort((a, b) => new Date(b.BreachDate) - new Date(a.BreachDate))
      .slice(0, 5);

    renderIAStats(iaBreaches.length, iaCompromisedAccounts, iaPercentage, recentIABreaches);

    // --- 5. Closed Sites Statistics ---
    const closedSitesKeywords = ['site fermé', 'n\'existe plus', 'n existe plus', 'disparu', 'arrêté', 'cessation', 'fermeture', 'site closed', 'no longer exists', 'defunct', 'discontinued', 'ceased', 'shutdown', 'shut down'];
    const closedBreaches = breaches.filter(b => {
      const isSiteBlocked = b.isBlocked;
      const descriptionHasKeyword = b.Description && closedSitesKeywords.some(kw => b.Description.toLowerCase().includes(kw));
      const contentHasKeyword = b.content && closedSitesKeywords.some(kw => b.content.toLowerCase().includes(kw));
      return isSiteBlocked || descriptionHasKeyword || contentHasKeyword;
    });
    const closedPercentage = ((closedBreaches.length / breaches.length) * 100).toFixed(2);

    renderClosedSitesStats(closedBreaches.length, closedPercentage);
  }

  function renderKPIs(count, pwn, verified, sensitive) {
    const format = (n) => n >= 1000000000 ? (n / 1000000000).toFixed(2) + ' Md' : n >= 1000000 ? (n / 1000000).toFixed(1) + ' M' : n.toLocaleString();
    const container = document.getElementById('kpi-container');
    // Classes .stat-tile/*.stat-* partagees avec la page d'accueil (style.css)
    const kpis = [
      { label: 'Total Fuites', value: count, icon: 'fa-database', tile: 'stat-amber' },
      { label: 'Comptes Compromis', value: format(pwn), icon: 'fa-users', tile: 'stat-amber' },
      { label: 'Fuites Vérifiées', value: ((verified / count) * 100).toFixed(1) + '%', icon: 'fa-check-circle', tile: 'stat-green' },
      { label: 'Données Sensibles', value: ((sensitive / count) * 100).toFixed(1) + '%', icon: 'fa-lock', tile: 'stat-red' }
    ];
    container.innerHTML = kpis.map(k => `
      <div class="col-md-3 col-sm-6" style="margin-bottom: 1em;">
        <div class="stat-tile ${k.tile}" style="text-align: center;">
          <i class="fa ${k.icon}" style="color: var(--tile-color); font-size: 1.5rem;"></i>
          <div class="stat-num">${k.value}</div>
          <div class="stat-lbl" style="margin-bottom: 0;">${k.label}</div>
        </div>
      </div>
    `).join('');
  }

  function renderIAStats(count, compromisedAccounts, percentage, recentBreaches) {
    const format = (n) => n >= 1000000000 ? (n / 1000000000).toFixed(2) + ' Md' : n >= 1000000 ? (n / 1000000).toFixed(1) + ' M' : n.toLocaleString();
    const container = document.getElementById('ia-stats-container');
    const cardStyle = 'text-align: center; border-color: var(--chart-violet-border);';
    const numStyle = 'color: var(--chart-violet); font-size: 1.6em; font-weight: bold;';
    const lblStyle = 'font-size: 0.75em; text-transform: uppercase; letter-spacing: 0.05em;';

    let html = `
      <div class="col-md-4" style="margin-bottom: 1em;">
        <div class="stat-card" style="${cardStyle}">
          <i class="fa fa-robot stats-icon-violet" style="font-size: 1.5rem;"></i>
          <div style="${numStyle}">${count}</div>
          <div class="stat-card-muted" style="${lblStyle}">Brèches IA détectées</div>
        </div>
      </div>
      <div class="col-md-4" style="margin-bottom: 1em;">
        <div class="stat-card" style="${cardStyle}">
          <i class="fa fa-percent stats-icon-violet" style="font-size: 1.5rem;"></i>
          <div style="${numStyle}">${percentage}%</div>
          <div class="stat-card-muted" style="${lblStyle}">Du total des fuites</div>
        </div>
      </div>
      <div class="col-md-4" style="margin-bottom: 1em;">
        <div class="stat-card" style="${cardStyle}">
          <i class="fa fa-users stats-icon-violet" style="font-size: 1.5rem;"></i>
          <div style="${numStyle}">${format(compromisedAccounts)}</div>
          <div class="stat-card-muted" style="${lblStyle}">Comptes compromis</div>
        </div>
      </div>
      <div class="col-md-12">
        <div class="stat-card" style="border-color: var(--chart-violet-border);">
          <h4 class="stat-card-title" style="color: var(--text-primary);"><i class="fa fa-clock-o stats-icon-violet"></i>5 Brèches IA les plus récentes</h4>
          <div class="list-group list-group-flush">
    `;

    recentBreaches.forEach(breach => {
      const date = new Date(breach.BreachDate).toLocaleDateString('fr-FR');
      const pwn = breach.PwnCount ? breach.PwnCount.toLocaleString() : '0';
      const breachUrl = `${SITE_URL}/fuites?id=${breach.slug || breach.index}`;
      html += `
            <a href="${breachUrl}" style="text-decoration: none; color: inherit;">
              <div class="list-group-item" style="background: transparent; border-color: var(--border-color); color: var(--text-body); cursor: pointer;">
                <div class="d-flex justify-content-between align-items-start">
                  <div>
                    <h6 class="mb-1" style="color: var(--chart-violet);"><i class="fa fa-robot"></i>${esc(breach.Name || breach.Title)}</h6>
                    <small class="text-muted">${date} • ${pwn} comptes</small>
                  </div>
                  <i class="fa fa-external-link stats-icon-violet" style="margin-left: 10px;"></i>
                </div>
              </div>
            </a>
      `;
    });

    html += `
          </div>
        </div>
      </div>
    `;

    container.innerHTML = html;
  }

  function renderClosedSitesStats(count, percentage) {
    const container = document.getElementById('closed-sites-stats-container');
    const cardStyle = 'text-align: center; border-color: var(--chart-rose-border);';
    const numStyle = 'color: var(--chart-rose); font-size: 1.6em; font-weight: bold;';
    const lblStyle = 'font-size: 0.75em; text-transform: uppercase; letter-spacing: 0.05em;';

    let html = `
      <div class="col-md-6" style="margin-bottom: 1em;">
        <div class="stat-card" style="${cardStyle}">
          <i class="fa fa-ban stats-icon-rose" style="font-size: 1.5rem;"></i>
          <div style="${numStyle}">${count}</div>
          <div class="stat-card-muted" style="${lblStyle}">Sites fermés détectés</div>
        </div>
      </div>
      <div class="col-md-6" style="margin-bottom: 1em;">
        <div class="stat-card" style="${cardStyle}">
          <i class="fa fa-percent stats-icon-rose" style="font-size: 1.5rem;"></i>
          <div style="${numStyle}">${percentage}%</div>
          <div class="stat-card-muted" style="${lblStyle}">Du total des fuites</div>
        </div>
      </div>
    `;

    container.innerHTML = html;
  }

  const showTooltip = (event, content) => {
    const tooltip = d3.select('#stats-tooltip');
    tooltip.style('visibility', 'visible').html(content);
    const tNode = tooltip.node();
    let tx = event.pageX + 10;
    let ty = event.pageY - tNode.offsetHeight - 10;
    if (tx + tNode.offsetWidth > window.innerWidth) tx = event.pageX - tNode.offsetWidth - 10;
    if (ty < 0) ty = event.pageY + 10;
    tooltip.style('top', ty + 'px').style('left', tx + 'px');
  };

  function renderEvolutionChart(data, milestones) {
    const container = d3.select('#evolution-chart');
    const margin = { top: 20, right: 30, bottom: 40, left: 60 };
    const width = (container.node().offsetWidth || 800) - margin.left - margin.right;
    const height = 300 - margin.top - margin.bottom;
    const axisColor = cssVar('--chart-axis', '#57452a');
    const svg = container.append('svg').attr('width', width + margin.left + margin.right).attr('height', height + margin.top + margin.bottom).append('g').attr('transform', `translate(${margin.left},${margin.top})`);
    const x = d3.scaleTime().domain(d3.extent(data, d => d.date)).range([0, width]);
    const y = d3.scaleLinear().domain([0, d3.max(data, d => d.value) * 1.1]).nice().range([height, 0]);
    svg.append('g').attr('transform', `translate(0,${height})`).call(d3.axisBottom(x)).attr('color', axisColor);
    svg.append('g').call(d3.axisLeft(y)).attr('color', axisColor);
    svg.append('path').datum(data).attr('fill', 'none').attr('stroke', cssVar('--chart-line', '#f59e0b')).attr('stroke-width', 2).attr('d', d3.line().x(d => x(d.date)).y(d => y(d.value)).curve(d3.curveStepAfter));

    // --- Jalons historiques de l'IA : lignes verticales + labels ---
    const msColor = cssVar('--chart-violet', '#8b5cf6');
    const ms = (milestones || [])
      .map(m => ({ date: new Date(m.date), label: m.label, detail: m.detail || '' }))
      .filter(m => !isNaN(m.date) && m.date >= x.domain()[0] && m.date <= x.domain()[1]);
    const msGroup = svg.append('g').attr('class', 'ai-milestones');
    ms.forEach((m, i) => {
      const mx = x(m.date);
      const g = msGroup.append('g').attr('class', 'ai-milestone');
      g.append('line')
        .attr('x1', mx).attr('x2', mx).attr('y1', 0).attr('y2', height)
        .attr('stroke', msColor).attr('stroke-width', 1.5)
        .attr('stroke-dasharray', '4,3').style('opacity', 0.7);
      // Label vertical si peu de jalons, horizontal décalé sinon
      const label = g.append('text')
        .attr('x', mx + 3).attr('y', 12 + (i % 3) * 13)
        .attr('fill', msColor).style('font-size', '10px').style('font-weight', '600')
        .text(m.label);
      g.style('cursor', 'help')
        .on('mouseover', (event) => showTooltip(event, `<strong>🤖 ${esc(m.label)}</strong><br/>${m.date.toLocaleDateString('fr-FR')}<br/><em>${esc(m.detail)}</em>`))
        .on('mouseout', () => d3.select('#stats-tooltip').style('visibility', 'hidden'));
    });

    svg.append('rect').attr('width', width).attr('height', height).style('fill', 'none').style('pointer-events', 'all')
      .on('mouseover', () => d3.select('#stats-tooltip').style('visibility', 'visible'))
      .on('mouseout', () => d3.select('#stats-tooltip').style('visibility', 'hidden'))
      .on('mousemove', (event) => {
        const x0 = x.invert(d3.pointer(event)[0]);
        const i = d3.bisector(d => d.date).left(data, x0, 1);
        const d = data[i - 1];
        if (d) showTooltip(event, `Le ${d.date.toLocaleDateString('fr-FR')}<br/><strong>${d.value} fuites cumulées</strong>`);
      });
  }

  // data : tableau de [label, valeur, couleur] — la couleur est resolue
  // par l'appelant via cssVar() pour suivre le theme courant.
  function renderDonutChart(selector, data) {
    const width = 250, height = 250, margin = 20;
    const radius = Math.min(width, height) / 2 - margin;
    const svg = d3.select(selector).append('svg').attr('width', width).attr('height', height).append('g').attr('transform', `translate(${width / 2},${height / 2})`);
    const pie = d3.pie().value(d => d[1]).sort(null);
    const arc = d3.arc().innerRadius(radius * 0.6).outerRadius(radius);
    svg.selectAll('path').data(pie(data)).enter().append('path').attr('d', arc).attr('fill', d => d.data[2])
      .attr('stroke', cssVar('--chart-slice-stroke', '#0f0d0a')).style('stroke-width', '2px').style('opacity', 0.9)
      .on('mouseover', (event, d) => showTooltip(event, `<strong>${esc(d.data[0])}</strong><br/>${d.data[1]} incidents (${((d.data[1] / d3.sum(data, x => x[1])) * 100).toFixed(1)}%)`))
      .on('mouseout', () => d3.select('#stats-tooltip').style('visibility', 'hidden'));
  }

  function renderBarChart(selector, data, defaultColor) {
    const container = d3.select(selector);
    const margin = { top: 20, right: 20, bottom: 80, left: 50 };
    const width = (container.node().offsetWidth || 500) - margin.left - margin.right;
    const height = 300 - margin.top - margin.bottom;
    const axisColor = cssVar('--chart-axis', '#57452a');
    const svg = container.append('svg').attr('width', width + margin.left + margin.right).attr('height', height + margin.top + margin.bottom).append('g').attr('transform', `translate(${margin.left},${margin.top})`);
    const x = d3.scaleBand().domain(data.map(d => d[0])).range([0, width]).padding(0.2);
    const y = d3.scaleLinear().domain([0, d3.max(data, d => d[1])]).nice().range([height, 0]);
    svg.append('g').attr('transform', `translate(0,${height})`).call(d3.axisBottom(x)).attr('color', axisColor).selectAll('text').attr('transform', 'rotate(-45)').style('text-anchor', 'end').style('font-size', '10px');
    svg.append('g').call(d3.axisLeft(y)).attr('color', axisColor);
    svg.selectAll('.bar').data(data).enter().append('rect').attr('class', 'bar').attr('x', d => x(d[0])).attr('y', d => y(d[1])).attr('width', x.bandwidth()).attr('height', d => height - y(d[1])).attr('fill', defaultColor)
      .on('mouseover', (event, d) => showTooltip(event, `<strong>${esc(d[0])}</strong><br/>${d[1]} incidents`))
      .on('mouseout', () => d3.select('#stats-tooltip').style('visibility', 'hidden'));
  }
})();
