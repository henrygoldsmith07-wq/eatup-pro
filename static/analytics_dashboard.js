// API Configuration
        const API_BASE = '/api/v1';
        const API_KEY_STORAGE_KEY = 'eatup_api_key';

        let usageChart, pieChart;
        let hasScan = false;
        let lastChartData = null;

        function applyStoredTheme() {
            const stored = localStorage.getItem('theme');
            const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
            if (stored === 'dark' || (!stored && prefersDark)) {
                document.documentElement.classList.add('dark');
            }
        }

        function reflectThemeState() {
            const isDark = document.documentElement.classList.contains('dark');
            const label = isDark ? 'Switch to light mode' : 'Switch to dark mode';
            const button = document.getElementById('themeToggleAnalytics');
            if (button) {
                button.setAttribute('aria-label', label);
                button.title = label;
            }
        }

        function chartTheme() {
            if (typeof Chart === 'undefined') return;
            const dark = document.documentElement.classList.contains('dark');
            Chart.defaults.color = dark ? '#d1d5db' : '#374151';
            Chart.defaults.borderColor = dark ? '#4b5563' : '#e5e7eb';
        }

        applyStoredTheme();

        (function () {
            const nativeFetch = window.fetch.bind(window);
            window.fetch = function (input, init) {
                const url = typeof input === 'string' ? input : (input && input.url) || '';
                const key = sessionStorage.getItem(API_KEY_STORAGE_KEY);
                if (url.indexOf('/api/v1/') !== -1 && key) {
                    init = init || {};
                    const headers = new Headers(init.headers || {});
                    headers.set('X-API-Key', key);
                    init.headers = headers;
                }
                return nativeFetch(input, init);
            };
        })();

        let apiKeyReturnFocus = null;

        function reflectApiKeyState() {
            const keySet = !!sessionStorage.getItem(API_KEY_STORAGE_KEY);
            const button = document.getElementById('apiKeyButton');
            if (button) {
                const label = keySet ? 'API key set' : 'Set API key';
                button.title = label;
                button.setAttribute('aria-label', label);
            }
        }

        function openApiKeyDialog() {
            const dialog = document.getElementById('apiKeyDialog');
            const input = document.getElementById('apiKeyInput');
            if (!dialog || !input) return;
            input.value = sessionStorage.getItem(API_KEY_STORAGE_KEY) || '';
            if (!dialog.open) {
                apiKeyReturnFocus = document.activeElement || null;
                dialog.showModal();
            }
            input.focus();
            if (typeof input.select === 'function') input.select();
        }

        function closeApiKeyDialog() {
            const dialog = document.getElementById('apiKeyDialog');
            if (dialog && dialog.open) dialog.close();
        }

        function handleApiKeyClosed() {
            const target = apiKeyReturnFocus;
            apiKeyReturnFocus = null;
            if (target && document.contains(target)) target.focus();
        }

        function saveApiKey() {
            const input = document.getElementById('apiKeyInput');
            const value = input ? input.value.trim() : '';
            if (value) sessionStorage.setItem(API_KEY_STORAGE_KEY, value);
            else sessionStorage.removeItem(API_KEY_STORAGE_KEY);
            reflectApiKeyState();
            closeApiKeyDialog();
            fetchData();
        }

        function escapeHtml(value) {
            return String(value ?? '').replace(/[&<>"']/g, ch => ({
                '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
            })[ch]);
        }

        function fmtMb(mb) {
            const value = Number(mb) || 0;
            return value >= 1024 ? `${(value / 1024).toFixed(2)} GB` : `${value.toFixed(1)} MB`;
        }

        async function getJson(path, options) {
            const response = await fetch(`${API_BASE}${path}`, options);
            if (!response.ok) throw new Error(`${response.status} from ${path}`);
            return response.json();
        }

        async function fetchData() {
            const refresh = document.getElementById('refreshButton');
            const main = document.getElementById('analyticsMain');
            const failed = [];
            if (refresh) { refresh.disabled = true; refresh.setAttribute('aria-busy', 'true'); }
            if (main) main.setAttribute('aria-busy', 'true');

            // Each section stands alone: one failing endpoint must not blank
            // the whole dashboard.
            async function section(path, fallback) {
                try { return await getJson(path); }
                catch (error) { console.error(path, error); failed.push(path); return fallback; }
            }

            const [stats, appStats, trends, scans, history, prediction, latest] = await Promise.all([
                section('/usage/stats', {}),
                section('/analytics/statistics', {}),
                section('/analytics/trends?days=90', { data_points: 0 }),
                section('/analytics/scans?limit=30', { scans: [] }),
                section('/analytics/cleanup-history?limit=20', { cleanups: [] }),
                section('/ai/prediction', { available: false, message: 'Prediction data is unavailable.' }),
                section('/scan/latest', null)
            ]);

            document.getElementById('totalUsed').textContent = stats.used_gb != null
                ? `${Number(stats.used_gb).toFixed(1)} GB` : 'Not available';
            document.getElementById('spaceFreed').textContent = fmtMb(
                appStats.total_space_saved_last_30_days_mb || appStats.total_space_freed_mb || 0);
            document.getElementById('filesAnalyzed').textContent = latest
                ? (latest.files_scanned ?? 0).toLocaleString() : (appStats.total_scans || 0).toLocaleString();
            const growth = trends.data_points >= 2 ? trends.daily_growth_mb : null;
            document.getElementById('growthRate').textContent = growth == null
                ? 'Not enough data' : `${Number(growth).toFixed(1)} MB/day`;

            hasScan = Boolean(latest);
            lastChartData = { scans: scans.scans || [], latest };
            updateCharts(lastChartData.scans, latest);
            updateCleanupTable(history.cleanups || []);
            updatePrediction(prediction);
            updateRecommendations(latest, prediction, trends);

            const banner = document.getElementById('dataError');
            if (failed.length) {
                banner.textContent = `Some sections could not be loaded: ${failed.join(', ')}. Other data is up to date.`;
                banner.classList.remove('hidden');
            } else {
                banner.classList.add('hidden');
            }
            if (refresh) { refresh.disabled = false; refresh.removeAttribute('aria-busy'); }
            if (main) main.setAttribute('aria-busy', 'false');
        }

        function ensureCanvas(id) {
            const existing = document.getElementById(id);
            if (existing && existing.tagName === 'CANVAS') return existing;
            const canvas = document.createElement('canvas');
            canvas.id = id;
            if (existing) existing.parentNode.replaceChild(canvas, existing);
            return canvas;
        }

        function updateCharts(scans, latest) {
            const usageCanvas = ensureCanvas('usageTrendChart');
            const pieCanvas = ensureCanvas('categoryPieChart');

            if (usageChart) { usageChart.destroy(); usageChart = null; }
            if (pieChart) { pieChart.destroy(); pieChart = null; }

            if (typeof Chart === 'undefined') {
                emptyCanvasNote(usageCanvas, 'Charts could not load.');
                emptyCanvasNote(pieCanvas, 'Charts could not load.');
                return;
            }
            chartTheme();

            if (scans.length >= 2) {
                usageChart = new Chart(usageCanvas.getContext('2d'), {
                    type: 'line',
                    data: {
                        labels: scans.map(s => new Date(s.timestamp).toLocaleDateString()),
                        datasets: [{
                            label: 'Used space (GB)',
                            data: scans.map(s => Number(s.total_used_gb) || 0),
                            borderColor: '#3b82f6',
                            backgroundColor: 'rgba(59, 130, 246, 0.1)',
                            tension: 0.4
                        }]
                    },
                    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }
                });
            } else {
                emptyCanvasNote(usageCanvas, 'At least two scans are needed to draw a trend.');
            }

            const categories = latest && latest.categories
                ? Object.entries(latest.categories).filter(([, size]) => size > 0)
                : [];
            if (categories.length) {
                pieChart = new Chart(pieCanvas.getContext('2d'), {
                    type: 'doughnut',
                    data: {
                        labels: categories.map(([name]) => name),
                        datasets: [{
                            data: categories.map(([, size]) => Number(size) || 0),
                            backgroundColor: ['#3b82f6', '#10b981', '#8b5cf6', '#f59e0b', '#ef4444', '#6b7280', '#0ea5e9', '#ec4899']
                        }]
                    },
                    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } } }
                });
            } else {
                emptyCanvasNote(pieCanvas, 'Run a scan to see the category breakdown.');
            }
        }

        function emptyCanvasNote(canvas, message) {
            const note = document.createElement('p');
            note.className = 'chart-empty text-sm text-gray-500 dark:text-gray-400';
            note.textContent = message;
            note.id = canvas.id;
            canvas.parentNode.replaceChild(note, canvas);
            return note;
        }

        function updateCleanupTable(cleanups) {
            const tbody = document.getElementById('cleanupTableBody');
            if (!cleanups.length) {
                tbody.innerHTML = '<tr><td colspan="5" class="px-6 py-6 text-center text-sm text-gray-500">No cleanups recorded yet.</td></tr>';
                return;
            }
            tbody.innerHTML = cleanups.map(clean => `
                <tr class="hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors">
                    <td class="px-6 py-4 whitespace-nowrap text-sm text-gray-900 dark:text-white">${escapeHtml(new Date(clean.timestamp).toLocaleString())}</td>
                    <td class="px-6 py-4 whitespace-nowrap text-sm text-gray-900 dark:text-white">${escapeHtml(clean.type)}</td>
                    <td class="px-6 py-4 whitespace-nowrap text-sm text-gray-500 dark:text-gray-400">${escapeHtml(clean.files_deleted)}</td>
                    <td class="px-6 py-4 whitespace-nowrap text-sm font-medium text-green-700 dark:text-green-400">${escapeHtml(fmtMb(clean.space_freed_mb))}</td>
                    <td class="px-6 py-4 whitespace-nowrap">
                        ${clean.success
                            ? '<span class="text-sm text-gray-600 dark:text-gray-300">Completed</span>'
                            : '<span class="px-2 inline-flex text-xs leading-5 font-semibold rounded-full bg-red-100 text-red-800">Partial</span>'}
                    </td>
                </tr>
            `).join('');
        }

        function updatePrediction(prediction) {
            const card = document.getElementById('predictionCard');
            if (!prediction.available) {
                card.innerHTML = `<p class="text-sm text-gray-600 dark:text-gray-400 text-center">${escapeHtml(prediction.message || 'Not enough scan history to project growth.')}</p>`;
                return;
            }
            const date = prediction.predicted_full_date
                ? `Around ${escapeHtml(prediction.predicted_full_date)}`
                : `Growth ${Number(prediction.average_daily_growth_mb || 0).toFixed(1)} MB/day; no full-date estimate`;
            card.innerHTML = `
                <div class="text-center">
                    <p class="text-3xl font-bold text-gray-900 dark:text-white">${date}</p>
                    <p class="mt-2 text-sm text-gray-500 dark:text-gray-400">
                        Based on ${escapeHtml(prediction.data_points)} scans · ${escapeHtml(prediction.trend_direction)} trend
                    </p>
                </div>`;
        }

        function updateRecommendations(latest, prediction, trends) {
            const list = document.getElementById('recommendationsList');
            const items = [];
            if (latest && latest.cleanable_gb > 0) {
                items.push(`${fmtMb(latest.cleanable_gb * 1024)} is marked cleanable from the latest scan.`);
            }
            if (latest && latest.duplicate_groups > 0) {
                items.push(`${latest.duplicate_groups} duplicate groups found; review before removing.`);
            }
            if (prediction.available && prediction.trend_direction === 'increasing') {
                items.push(`Storage is growing at ${Number(prediction.average_daily_growth_mb).toFixed(1)} MB/day.`);
            }
            if (!items.length) {
                items.push(hasScan ? 'No cleanup suggestions from the latest scan.' : 'Run a scan to receive suggestions.');
            }
            list.innerHTML = items.map(text => `
                <li class="p-3 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors">
                    <p class="text-sm text-gray-900 dark:text-white">${escapeHtml(text)}</p>
                </li>
            `).join('');
        }

        function refreshData() { fetchData(); }

        window.addEventListener('load', () => {
            reflectThemeState();
            reflectApiKeyState();

            const themeButton = document.getElementById('themeToggleAnalytics');
            if (themeButton) {
                themeButton.addEventListener('click', () => {
                    const dark = document.documentElement.classList.toggle('dark');
                    localStorage.setItem('theme', dark ? 'dark' : 'light');
                    reflectThemeState();
                    if (lastChartData) updateCharts(lastChartData.scans, lastChartData.latest);
                });
            }

            const apiKeyButton = document.getElementById('apiKeyButton');
            if (apiKeyButton) apiKeyButton.addEventListener('click', openApiKeyDialog);
            const cancelButton = document.getElementById('apiKeyCancel');
            if (cancelButton) cancelButton.addEventListener('click', closeApiKeyDialog);
            const saveButton = document.getElementById('apiKeySave');
            if (saveButton) saveButton.addEventListener('click', saveApiKey);
            const dialog = document.getElementById('apiKeyDialog');
            if (dialog) dialog.addEventListener('close', handleApiKeyClosed);
            const input = document.getElementById('apiKeyInput');
            if (input) {
                input.addEventListener('keydown', event => {
                    if (event.key === 'Enter') {
                        event.preventDefault();
                        saveApiKey();
                    }
                });
            }
        });

        // Initialize
        fetchData();
        setInterval(fetchData, 60000);

        document.addEventListener('click', event => {
            const target = event.target.closest('[data-action="refreshData"]');
            if (target) refreshData();
        });
