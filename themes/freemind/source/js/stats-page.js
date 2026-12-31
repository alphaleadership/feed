const SITE_CONFIG = JSON.parse(document.getElementById('site-config').textContent);
const SITE_URL = SITE_CONFIG.url;

  (function() {
    fetch(SITE_URL + '/data/breaches.json')
      .then(response => response.json())
      .then(data => {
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
        renderEvolutionChart(evoData);

        // --- 2. Pie Charts ---
        renderDonutChart("#severity-chart", Object.entries(severityStats), ["#f87171", "#f59e0b", "#3b82f6", "#06b6d4", "#8f7f63"]);
        renderDonutChart("#verification-chart", [["Vérifié", verifiedCount], ["Non vérifié", breaches.length - verifiedCount]], ["#4ade80", "#3d3120"]);

        // --- 3. Bar Charts ---
        renderBarChart("#dataclass-chart", Object.entries(dcStats).sort((a,b)=>b[1]-a[1]).slice(0, 15), "#f59e0b");
        renderBarChart("#year-count-chart", Object.entries(yearStats).sort((a,b)=>a[0]-b[0]), "#f59e0b");
        renderBarChart("#company-chart", Object.entries(companyStats).sort((a,b)=>b[1]-a[1]).slice(0, 10), "#fbbf24");

        // --- 4. IA Statistics ---
        const iaBreaches = breaches.filter(b => b.tags && Array.isArray(b.tags) && b.tags.includes('IA'));
        const iaCompromisedAccounts = iaBreaches.reduce((sum, b) => sum + (b.PwnCount || 0), 0);
        const iaPercentage = ((iaBreaches.length / breaches.length) * 100).toFixed(2);
        
        // Sort IA breaches by date (most recent first)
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
      });

    function renderKPIs(count, pwn, verified, sensitive) {
      const format = (n) => n >= 1000000000 ? (n/1000000000).toFixed(2) + ' Md' : n >= 1000000 ? (n/1000000).toFixed(1) + ' M' : n.toLocaleString();
      const container = document.getElementById('kpi-container');
      const kpis = [
        { label: "Total Fuites", value: count, icon: "fa-database", color: "#f59e0b" },
        { label: "Comptes Compromis", value: format(pwn), icon: "fa-users", color: "#f59e0b" },
        { label: "Fuites Vérifiées", value: ((verified/count)*100).toFixed(1) + "%", icon: "fa-check-circle", color: "#4ade80" },
        { label: "Données Sensibles", value: ((sensitive/count)*100).toFixed(1) + "%", icon: "fa-lock", color: "#f87171" }
      ];
      container.innerHTML = kpis.map(k => `
        <div class="col-md-3 col-sm-6 mb-3">
          <div class="tw-bg-slate-950 tw-border tw-border-slate-800 tw-rounded-xl tw-p-5 tw-text-center tw-h-full tw-shadow-lg tw-transition-all hover:tw-shadow-xl hover:tw-border-sky-500">
            <i class="fa ${k.icon} tw-mb-2" style="color: ${k.color}; font-size: 1.5rem;"></i>
            <h2 class="tw-text-2xl tw-font-bold tw-m-0" style="color: ${k.color}">${k.value}</h2>
            <div class="tw-text-slate-400 tw-text-xs tw-uppercase tw-mt-1.5 tw-font-medium">${k.label}</div>
          </div>
        </div>
      `).join('');
    }

    function renderIAStats(count, compromisedAccounts, percentage, recentBreaches) {
      const format = (n) => n >= 1000000000 ? (n/1000000000).toFixed(2) + ' Md' : n >= 1000000 ? (n/1000000).toFixed(1) + ' M' : n.toLocaleString();
      const container = document.getElementById('ia-stats-container');
      
      let html = `
        <div class="col-md-4 mb-3">
          <div class="tw-bg-slate-950 tw-border tw-border-violet-500/20 tw-p-4 tw-text-center tw-h-full tw-rounded-xl">
            <i class="fa fa-robot tw-mb-2 tw-text-violet-400" style="font-size: 1.5rem;"></i>
            <h3 class="tw-text-xl tw-font-bold tw-text-slate-200 tw-m-0">${count}</h3>
            <div class="tw-text-slate-400 tw-text-xs tw-uppercase tw-mt-1.5 tw-font-medium">Brèches IA détectées</div>
          </div>
        </div>
        <div class="col-md-4 mb-3">
          <div class="tw-bg-slate-950 tw-border tw-border-violet-500/20 tw-p-4 tw-text-center tw-h-full tw-rounded-xl">
            <i class="fa fa-percent tw-mb-2 tw-text-violet-400" style="font-size: 1.5rem;"></i>
            <h3 class="tw-text-xl tw-font-bold tw-text-slate-200 tw-m-0">${percentage}%</h3>
            <div class="tw-text-slate-400 tw-text-xs tw-uppercase tw-mt-1.5 tw-font-medium">Du total des fuites</div>
          </div>
        </div>
        <div class="col-md-4 mb-3">
          <div class="tw-bg-slate-950 tw-border tw-border-violet-500/20 tw-p-4 tw-text-center tw-h-full tw-rounded-xl">
            <i class="fa fa-users tw-mb-2 tw-text-violet-400" style="font-size: 1.5rem;"></i>
            <h3 class="tw-text-xl tw-font-bold tw-text-slate-200 tw-m-0">${format(compromisedAccounts)}</h3>
            <div class="tw-text-slate-400 tw-text-xs tw-uppercase tw-mt-1.5 tw-font-medium">Comptes compromis</div>
          </div>
        </div>
        <div class="col-12 mt-3">
          <div class="tw-bg-slate-950 tw-border tw-border-violet-500/20 tw-p-4 tw-rounded-xl">
            <h4 class="tw-text-base tw-font-semibold tw-text-slate-200 tw-mb-3"><i class="fa fa-clock-o tw-mr-2 tw-text-violet-400"></i>5 Brèches IA les plus récentes</h4>
            <div class="list-group list-group-flush">
      `;
      
      recentBreaches.forEach(breach => {
        const date = new Date(breach.BreachDate).toLocaleDateString('fr-FR');
        const pwn = breach.PwnCount ? breach.PwnCount.toLocaleString() : '0';
        const breachUrl = `${SITE_URL}/fuites?id=${breach.slug || breach.index}`;
        html += `
              <a href="${breachUrl}" style="text-decoration: none; color: inherit;">
                <div class="list-group-item bg-black border-matrix-bottom py-2" style="border-color: #3d3120 !important; cursor: pointer; transition: background-color 0.2s;">
                  <div class="d-flex justify-content-between align-items-start">
                    <div>
                      <h6 class="mb-1" style="color: #c4b5fd;"><i class="fa fa-robot me-1" style="color: #c4b5fd;"></i>${breach.Name || breach.Title}</h6>
                      <small class="text-muted">${date} • ${pwn} comptes</small>
                    </div>
                    <i class="fa fa-external-link" style="color: #c4b5fd; margin-left: 10px;"></i>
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
      
      let html = `
        <div class="col-md-6 mb-3">
          <div class="tw-bg-slate-950 tw-border tw-border-slate-800 tw-p-4 tw-text-center tw-h-full tw-rounded-xl">
            <i class="fa fa-ban tw-mb-2 tw-text-rose-400" style="font-size: 1.5rem;"></i>
            <h3 class="tw-text-xl tw-font-bold tw-text-slate-200 tw-m-0">${count}</h3>
            <div class="tw-text-slate-400 tw-text-xs tw-uppercase tw-mt-1.5 tw-font-medium">Sites fermés détectés</div>
          </div>
        </div>
        <div class="col-md-6 mb-3">
          <div class="tw-bg-slate-950 tw-border tw-border-slate-800 tw-p-4 tw-text-center tw-h-full tw-rounded-xl">
            <i class="fa fa-percent tw-mb-2 tw-text-rose-400" style="font-size: 1.5rem;"></i>
            <h3 class="tw-text-xl tw-font-bold tw-text-slate-200 tw-m-0">${percentage}%</h3>
            <div class="tw-text-slate-400 tw-text-xs tw-uppercase tw-mt-1.5 tw-font-medium">Du total des fuites</div>
          </div>
        </div>
      `;
      
      container.innerHTML = html;
    }


    const showTooltip = (event, content) => {
      const tooltip = d3.select("#stats-tooltip");
      tooltip.style("visibility", "visible").html(content);
      const tNode = tooltip.node();
      let tx = event.pageX + 10;
      let ty = event.pageY - tNode.offsetHeight - 10;
      if (tx + tNode.offsetWidth > window.innerWidth) tx = event.pageX - tNode.offsetWidth - 10;
      if (ty < 0) ty = event.pageY + 10;
      tooltip.style("top", ty + "px").style("left", tx + "px");
    };

    function renderEvolutionChart(data) {
      const container = d3.select("#evolution-chart");
      const margin = {top: 20, right: 30, bottom: 40, left: 60};
      const width = container.node().offsetWidth - margin.left - margin.right;
      const height = 300 - margin.top - margin.bottom;
      const svg = container.append("svg").attr("width", width + margin.left + margin.right).attr("height", height + margin.top + margin.bottom).append("g").attr("transform", `translate(${margin.left},${margin.top})`);
      const x = d3.scaleTime().domain(d3.extent(data, d => d.date)).range([0, width]);
      const y = d3.scaleLinear().domain([0, d3.max(data, d => d.value) * 1.1]).nice().range([height, 0]);
      svg.append("g").attr("transform", `translate(0,${height})`).call(d3.axisBottom(x)).attr("color", "#57452a");
      svg.append("g").call(d3.axisLeft(y)).attr("color", "#57452a");
      svg.append("path").datum(data).attr("fill", "none").attr("stroke", "#f59e0b").attr("stroke-width", 2).attr("d", d3.line().x(d => x(d.date)).y(d => y(d.value)).curve(d3.curveStepAfter));
      svg.append("rect").attr("width", width).attr("height", height).style("fill", "none").style("pointer-events", "all")
        .on("mouseover", () => d3.select("#stats-tooltip").style("visibility", "visible"))
        .on("mouseout", () => d3.select("#stats-tooltip").style("visibility", "hidden"))
        .on("mousemove", (event) => {
          const x0 = x.invert(d3.pointer(event)[0]);
          const i = d3.bisector(d => d.date).left(data, x0, 1);
          const d = data[i - 1];
          if (d) showTooltip(event, `Le ${d.date.toLocaleDateString('fr-FR')}<br/><strong>${d.value} fuites cumulées</strong>`);
        });
    }

    function renderDonutChart(selector, data, colors) {
      const width = 250, height = 250, margin = 20;
      const radius = Math.min(width, height) / 2 - margin;
      const svg = d3.select(selector).append("svg").attr("width", width).attr("height", height).append("g").attr("transform", `translate(${width/2},${height/2})`);
      const color = d3.scaleOrdinal().domain(data.map(d => d[0])).range(colors);
      const pie = d3.pie().value(d => d[1]).sort(null);
      const arc = d3.arc().innerRadius(radius * 0.6).outerRadius(radius);
      svg.selectAll('path').data(pie(data)).enter().append('path').attr('d', arc).attr('fill', d => color(d.data[0]))
        .attr("stroke", "#0f0d0a").style("stroke-width", "2px").style("opacity", 0.9)
        .on("mouseover", (event, d) => showTooltip(event, `<strong>${d.data[0]}</strong><br/>${d.data[1]} incidents (${((d.data[1]/d3.sum(data, x=>x[1]))*100).toFixed(1)}%)`))
        .on("mouseout", () => d3.select("#stats-tooltip").style("visibility", "hidden"));
    }

    function renderBarChart(selector, data, defaultColor) {
      const container = d3.select(selector);
      const margin = {top: 20, right: 20, bottom: 80, left: 50};
      const width = container.node().offsetWidth - margin.left - margin.right;
      const height = 300 - margin.top - margin.bottom;
      const svg = container.append("svg").attr("width", width + margin.left + margin.right).attr("height", height + margin.top + margin.bottom).append("g").attr("transform", `translate(${margin.left},${margin.top})`);
      const x = d3.scaleBand().domain(data.map(d => d[0])).range([0, width]).padding(0.2);
      const y = d3.scaleLinear().domain([0, d3.max(data, d => d[1])]).nice().range([height, 0]);
      svg.append("g").attr("transform", `translate(0,${height})`).call(d3.axisBottom(x)).attr("color", "#57452a").selectAll("text").attr("transform", "rotate(-45)").style("text-anchor", "end").style("font-size", "10px");
      svg.append("g").call(d3.axisLeft(y)).attr("color", "#57452a");
      svg.selectAll(".bar").data(data).enter().append("rect").attr("class", "bar").attr("x", d => x(d[0])).attr("y", d => y(d[1])).attr("width", x.bandwidth()).attr("height", d => height - y(d[1])).attr("fill", defaultColor)
        .on("mouseover", (event, d) => showTooltip(event, `<strong>${d[0]}</strong><br/>${d[1]} incidents`))
        .on("mouseout", () => d3.select("#stats-tooltip").style("visibility", "hidden"));
    }
  })();
