const SITE_CONFIG = JSON.parse(document.getElementById('site-config').textContent);
const SITE_URL = SITE_CONFIG.url;

		// Utilitaires de formatage
		const formatNumber = (n) => new Intl.NumberFormat('fr-FR').format(n);
		// Échappe le HTML injecté dans les templates (noms/titres vemant des données)
		const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
			{ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
		));
		const formatPwnCount = (count) => {
			if (count >= 1000000000) return (count / 1000000000).toFixed(2) + 'Md';
			if (count >= 1000000) return (count / 1000000).toFixed(1) + 'M';
			if (count >= 1000) return (count / 1000).toFixed(1) + 'K';
			return count.toString();
		};
		const pluralize = (count, singular, plural) => Math.abs(count) > 1 ? plural : singular;

		// Charger et analyser les données
		fetch(SITE_URL + '/data/breaches.json')
			.then(response => response.json())
			.then(data => {
				if (!data.breaches || !Array.isArray(data.breaches)) {
					console.error('Format de données invalide');
					return;
				}

				// Filtrer les fuites valides
				const breaches = data.breaches.filter(b => b && !b.IsRetired && b.Name);
				const now = new Date();
				const currentYear = now.getFullYear();
				const lastYear = currentYear - 1;

				// ============ STATISTIQUES GLOBALES ============
				let totalPwnCount = 0;
				let verifiedCount = 0;
				let sensitiveCount = 0;
				let currentYearCount = 0;
				let lastYearCount = 0;
				let currentYearPwnCount = 0;
				let lastYearPwnCount = 0;

				breaches.forEach(breach => {
					const pwnCount = Number(breach.PwnCount) || 0;
					totalPwnCount += pwnCount;
					if (breach.IsVerified) verifiedCount++;
					if (breach.IsSensitive) sensitiveCount++;

					const breachYear = new Date(breach.BreachDate).getFullYear();
					if (breachYear === currentYear) {
						currentYearCount++;
						currentYearPwnCount += pwnCount;
					}
					if (breachYear === lastYear) {
						lastYearCount++;
						lastYearPwnCount += pwnCount;
					}
				});

				// Afficher statistiques globales
				const globalStats = `
					<div class="col-md-6 col-lg-3 mb-3">
						<div class="stat-tile stat-amber">
							<div class="stat-lbl">Total fuites</div>
							<div class="stat-num">${formatNumber(breaches.length)}</div>
							<div class="stat-sub">répertoriées</div>
						</div>
					</div>
					<div class="col-md-6 col-lg-3 mb-3">
						<div class="stat-tile stat-orange">
							<div class="stat-lbl">Comptes compromis</div>
							<div class="stat-num">${formatPwnCount(totalPwnCount)}</div>
							<div class="stat-sub">au total</div>
						</div>
					</div>
					<div class="col-md-6 col-lg-3 mb-3">
						<div class="stat-tile stat-green">
							<div class="stat-lbl">Année ${currentYear}</div>
							<div class="stat-num">${formatNumber(currentYearCount)}</div>
							<div class="stat-sub">fuites en ${currentYear}</div>
						</div>
					</div>
					<div class="col-md-6 col-lg-3 mb-3">
						<div class="stat-tile stat-red">
							<div class="stat-lbl">Vérifiées</div>
							<div class="stat-num">${formatNumber(verifiedCount)}</div>
							<div class="stat-sub">(${(verifiedCount / breaches.length * 100).toFixed(1)}%)</div>
						</div>
					</div>
				`;
				document.getElementById('global-stats-container').innerHTML = globalStats;

				// ============ FUITES CRITIQUES ============
				const criticalBreaches = breaches
					.filter(breach => breach.IsCritical)
					.sort((a, b) => new Date(b.BreachDate) - new Date(a.BreachDate))
					.slice(0, 5);

				if (criticalBreaches.length > 0) {
					const criticalHtml = `
						<div class="row">
							${criticalBreaches.map((breach, idx) => {
								const date = new Date(breach.BreachDate);
								const formattedDate = date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
								const pwnDisplay = formatPwnCount(breach.PwnCount || 0);
								const dataClasses = breach.DataClasses || [];
								const dataClassesDisplay = dataClasses.length > 0 
									? dataClasses.slice(0, 3).join(', ') + (dataClasses.length > 3 ? '...' : '')
									: 'Données non spécifiées';

								return `
									<div class="col-md-6 col-lg-4 mb-3">
										<div class="stat-card stat-card-critical">
											<div class="d-flex justify-content-between align-items-start mb-2">
												<span class="stat-chip" style="background: var(--stat-red); color: #ffffff;">#${idx + 1}</span>
												<span class="stat-chip stat-card-muted" style="font-size: 0.7em;">
													<i class="fa fa-calendar me-1"></i>${formattedDate}
												</span>
											</div>
											<h5 class="stat-card-title" style="color: var(--stat-critical-text);">
												<i class="fa fa-exclamation-triangle me-2"></i>${esc(breach.Title || breach.Name)}
											</h5>
											<p class="stat-card-muted" style="font-size: 0.9rem;">
												<i class="fa fa-users me-2"></i><strong>${pwnDisplay}</strong> comptes compromis
											</p>
											<p class="stat-card-muted" style="font-size: 0.85rem;">
												<i class="fa fa-database me-2"></i>${esc(dataClassesDisplay)}
											</p>
											<a href="/fuites?id=${breach.slug || breach.index}" class="btn btn-sm btn-danger" style="display: block; text-align: center;">
												<i class="fa fa-eye me-1"></i>Détails
											</a>
										</div>
									</div>
								`;
							}).join('')}
						</div>
					`;
					document.getElementById('critical-breaches-container').innerHTML = criticalHtml;
				}

				// ============ TYPES DE DONNÉES ============
				const dataClassStats = {};
				breaches.forEach(breach => {
					if (breach.DataClasses && Array.isArray(breach.DataClasses)) {
						breach.DataClasses.forEach(dataClass => {
							if (!dataClassStats[dataClass]) {
								dataClassStats[dataClass] = { name: dataClass, count: 0, pwnCount: 0 };
							}
							dataClassStats[dataClass].count++;
							dataClassStats[dataClass].pwnCount += Number(breach.PwnCount) || 0;
						});
					}
				});

				const dataClassArray = Object.values(dataClassStats)
					.sort((a, b) => b.count - a.count)
					.slice(0, 12);

				const maxDataClassCount = dataClassArray[0]?.count || 1;
				const dataClassHtml = `
					<div class="row">
						${dataClassArray.map((item, idx) => {
							const percentage = (item.count / maxDataClassCount * 100);
							return `
								<div class="col-md-6 col-lg-4 mb-3">
									<div class="stat-card">
										<div class="mb-2">
											<span class="stat-card-title" style="color: var(--stat-name-green);">${idx + 1}. ${esc(item.name)}</span>
											<span class="stat-chip" style="float: right; background: var(--stat-track); color: var(--stat-name-green);">
												${item.count}
											</span>
										</div>
										<div class="stat-card-muted" style="margin-bottom: 8px;">
											${formatPwnCount(item.pwnCount)} comptes
										</div>
										<div class="stat-bar-track">
											<div class="stat-bar-fill stat-green" style="width: ${percentage}%;"></div>
										</div>
									</div>
								</div>
							`;
						}).join('')}
					</div>
				`;
				document.getElementById('dataclass-container').innerHTML = dataClassHtml;

				// ============ ENTREPRISES TOUCHÉES ============
				const companyStats = {};
				breaches.forEach(breach => {
					const company = breach.Name || 'Inconnu';
					if (!companyStats[company]) {
						companyStats[company] = { name: company, count: 1, pwnCount: Number(breach.PwnCount) || 0 };
					} else {
						companyStats[company].count++;
						companyStats[company].pwnCount += Number(breach.PwnCount) || 0;
					}
				});

				const companyArray = Object.values(companyStats)
					.sort((a, b) => b.pwnCount - a.pwnCount)
					.slice(0, 12);

				const maxCompanyPwnCount = companyArray[0]?.pwnCount || 1;
				const companyHtml = `
					<div class="row">
						${companyArray.map((company, idx) => {
							const medals = ['🥇', '🥈', '🥉'];
							const medal = idx < 3 ? medals[idx] : '';
							const percentage = (company.pwnCount / maxCompanyPwnCount * 100);
							return `
								<div class="col-md-6 col-lg-4 mb-3">
									<div class="stat-card" style="position: relative;">
										${medal ? '<div style="position: absolute; top: 10px; right: 10px; font-size: 1.5em;">' + medal + '</div>' : ''}
										<div class="stat-card-title" style="color: var(--stat-name-blue); padding-right: 30px;">
											${esc(company.name)}
										</div>
										<div class="stat-card-muted" style="font-size: 0.85em; margin-bottom: 6px;">
											<i class="fa fa-shield"></i> ${company.count} ${pluralize(company.count, 'fuite', 'fuites')}
										</div>
										<div class="stat-card-muted" style="font-size: 0.85em; margin-bottom: 10px;">
											<i class="fa fa-users"></i> ${formatPwnCount(company.pwnCount)}
										</div>
										<div class="stat-bar-track" style="height: 4px;">
											<div class="stat-bar-fill" style="width: ${percentage}%; background: var(--stat-name-blue);"></div>
										</div>
									</div>
								</div>
							`;
						}).join('')}
					</div>
				`;
				document.getElementById('company-container').innerHTML = companyHtml;

				// ============ ENTREPRISES PAR NOMBRE DE FUITES ============
				const companiesByCount = Object.values(companyStats)
					.sort((a, b) => b.count - a.count)
					.slice(0, 15);

				document.getElementById('breach-count').textContent = `${companiesByCount.length} entreprises répertoriées`;

				const categoryHtml = `
					<div class="row">
						${companiesByCount.map((company, idx) => `
							<div class="col-md-6 col-lg-4 mb-3">
								<div class="stat-card stat-card-violet">
									<div class="mb-2">
										<div class="stat-card-title" style="color: var(--stat-name-violet); margin-bottom: 4px;">
											${idx + 1}. ${esc(company.name)}
										</div>
										<span class="stat-chip" style="background: var(--stat-track); color: var(--stat-name-violet); font-size: 0.75em;">
											${company.count} fuites
										</span>
									</div>
									<div class="stat-card-muted" style="font-size: 0.85em;">
										${formatPwnCount(company.pwnCount)} comptes compromis
									</div>
								</div>
							</div>
						`).join('')}
					</div>
				`;
				document.getElementById('category-container').innerHTML = categoryHtml;

				console.log('✅ Toutes les statistiques générées avec succès');
			})
			.catch(error => {
				console.error('❌ Erreur lors du chargement des données:', error);
				document.getElementById('global-stats-container').innerHTML = `
					<div class="col-12">
						<div class="alert alert-danger">
							<i class="fa fa-exclamation-circle"></i> Erreur lors du chargement des statistiques. Veuillez rafraîchir la page.
						</div>
					</div>
				`;
			});
	