// Helper: Sleep utility for async operations
        function sleep(ms) {
            return new Promise(resolve => setTimeout(resolve, ms));
        }
        
        // Shown under the storage map before any category control is activated, and again
        // whenever a new scan replaces the category controls. Keep in sync with the
        // static text of #categoryDetails in app.html.
        const CATEGORY_DETAILS_HINT = 'Select a category to see its storage details.';

        // The scan API serialises sizes and counts as JSON numbers. Validate
        // them at the response boundary, before formatSize/toFixed or cleanup
        // estimates can coerce a bad value into a misleading result.
        const SCAN_NUMERIC_FIELDS = {
            total_used_gb: 'total used space',
            total_space_gb: 'total disk space',
            utilization_percent: 'disk usage percentage',
            files_scanned: 'file count',
            large_files_count: 'large-file count',
            duplicate_groups: 'duplicate-group count',
            duplicate_gb: 'duplicate size',
            temp_files_count: 'temporary-file count',
            temp_gb: 'temporary-file size',
            cleanable_gb: 'cleanable space',
        };

        function invalidScanResponse(label) {
            const error = new Error(`The scan returned an invalid ${label}. Run the scan again.`);
            error.name = 'ScanResponseError';
            return error;
        }

        function validateScanResults(results) {
            if (!results || typeof results !== 'object' || Array.isArray(results)) {
                throw invalidScanResponse('response');
            }
            if (typeof results.drive !== 'string' || !results.drive.trim()) {
                throw invalidScanResponse('drive');
            }
            for (const [field, label] of Object.entries(SCAN_NUMERIC_FIELDS)) {
                const value = results[field];
                if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
                    throw invalidScanResponse(label);
                }
            }
            if (!results.categories || typeof results.categories !== 'object' || Array.isArray(results.categories)) {
                throw invalidScanResponse('category breakdown');
            }
            for (const value of Object.values(results.categories)) {
                if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
                    throw invalidScanResponse('category size');
                }
            }
            if (!Array.isArray(results.large_files)) {
                throw invalidScanResponse('large-file list');
            }
            for (const file of results.large_files) {
                if (!file || typeof file !== 'object' || Array.isArray(file) ||
                    typeof file.size_gb !== 'number' || !Number.isFinite(file.size_gb) || file.size_gb < 0 ||
                    typeof file.age_days !== 'number' || !Number.isFinite(file.age_days)) {
                    throw invalidScanResponse('large-file entry');
                }
            }
            return results;
        }

        function validateScanStartResponse(data) {
            if (!data || typeof data !== 'object' || Array.isArray(data) ||
                typeof data.scan_id !== 'string' || !data.scan_id.trim()) {
                throw invalidScanResponse('scan id');
            }
            return data;
        }

        function validateScanStatusResponse(data) {
            if (!data || typeof data !== 'object' || Array.isArray(data)) {
                throw invalidScanResponse('status response');
            }
            if (!['running', 'complete', 'cancelled', 'failed'].includes(data.status)) {
                throw invalidScanResponse('status');
            }
            if (data.files_scanned !== undefined &&
                (typeof data.files_scanned !== 'number' || !Number.isFinite(data.files_scanned) || data.files_scanned < 0)) {
                throw invalidScanResponse('file count');
            }
            if (data.phase !== undefined && data.phase !== null && typeof data.phase !== 'string') {
                throw invalidScanResponse('phase');
            }
            if (data.message !== undefined && typeof data.message !== 'string') {
                throw invalidScanResponse('message');
            }
            return data;
        }

        async function readScanResponseJson(response, label) {
            try {
                return await response.json();
            } catch {
                throw invalidScanResponse(label);
            }
        }

        // Display actual scan results from API
        async function displayScanResults(results, scanId) {
            // New results replace the candidate set, so an older dry-run reply
            // must not reopen a review after this render.
            invalidateCleanupPreview();
            lastScanResults = results;
            const map = document.getElementById('storageMap');
            const colors = ['ui-tint-1', 'ui-tint-2', 'ui-tint-3', 'ui-tint-4', 'ui-tint-5'];

            // A scan can target a drive or a folder. Replace the heading on
            // every result set so it never names an earlier scan target.
            const driveHeading = document.getElementById('storageDriveHeading');
            if (driveHeading) {
                const drive = typeof results.drive === 'string' && results.drive.trim()
                    ? results.drive.trim()
                    : 'the selected location';
                driveHeading.textContent = `Usage for ${drive}`;
            }
            
            // Update storage totals. Validation guarantees these are
            // non-negative finite numbers, so render them honestly even when
            // zero: a falsy check would show '--' for a legitimate empty scan.
            document.getElementById('totalUsed').textContent = `${results.total_used_gb.toFixed(1)} GB used`;
            const heroUsed = document.getElementById('heroUsed');
            if (heroUsed) heroUsed.textContent = results.total_used_gb.toFixed(1);
            const heroOf = document.getElementById('heroOf');
            if (heroOf) heroOf.textContent = `of ${results.total_space_gb.toFixed(1)} GB total`;
            const heroRing = document.getElementById('heroRing');
            if (heroRing) {
                const usedPct = results.total_space_gb > 0
                    ? Math.min(100, Math.max(0, (results.total_used_gb / results.total_space_gb) * 100))
                    : 0;
                heroRing.setAttribute('stroke-dashoffset', String(314.16 * (1 - usedPct / 100)));
            }
            const heroTarget = document.getElementById('heroTarget');
            if (heroTarget) {
                heroTarget.textContent = typeof results.drive === 'string' && results.drive.trim()
                    ? results.drive.trim()
                    : 'the selected location';
            }
            const ofTotal = document.querySelector('#storageResults .glass-nav p.text-sm');
            if (ofTotal) {
                ofTotal.textContent = `of ${results.total_space_gb.toFixed(1)} GB total`;
            }
            const freeUp = document.querySelector('#storageResults .bg-gradient-to-br p strong');
            if (freeUp) {
                freeUp.textContent = formatSize(results.cleanable_gb);
            }
            
            // Clear and rebuild storage map with real data
            map.innerHTML = '';

            // The new scan replaces every tile, so details shown for a
            // previous scan's tile must not linger under the new map.
            const detailsLine = document.getElementById('categoryDetails');
            const catKeys = results.categories ? Object.keys(results.categories) : [];
            if (detailsLine) {
                detailsLine.textContent = catKeys.length
                    ? CATEGORY_DETAILS_HINT
                    : 'No storage categories were found in this scan. The selected location may be empty.';
            }

            if (results.categories) {
                const catValues = Object.values(results.categories);
                
                const largest = Math.max(...catValues, 1);
                catKeys.forEach((cat, i) => {
                    const size = catValues[i] || 0;
                    // Scale spans to the grid so a large category cannot create
                    // implicit columns and break the fixed-height treemap.
                    const colSpan = Math.max(1, Math.min(8, Math.ceil(size / largest * 8)));
                    const rowSpan = Math.max(1, Math.min(4, Math.ceil(size / largest * 4)));
                    
                    const div = document.createElement('div');
                    div.className = `${colors[i % colors.length]} rounded-lg treemap-item relative group cursor-pointer hover:opacity-90 transition-opacity`;
                    div.style.gridColumn = `span ${colSpan}`;
                    div.style.gridRow = `span ${rowSpan}`;
                    div.title = `${cat}: ${formatSize(size)}`;
                    // Tiles are buttons, not just click targets: keyboard and
                    // screen-reader users must reach the same details.
                    div.tabIndex = 0;
                    div.setAttribute('role', 'button');
                    // Label from the actual API key, never from position: the
                    // backend category set can differ from any hardcoded list,
                    // and a positional label names a tile after the wrong
                    // category. title and setAttribute are never parsed as
                    // HTML, so the raw key is safe here; the innerHTML label
                    // below escapes it.
                    div.setAttribute('aria-label', `${cat}: ${formatSize(size)}. Show category details.`);
                    div.innerHTML = `
                        <div class="treemap-label absolute inset-0 flex items-center justify-center text-white font-bold text-sm opacity-0 group-hover:opacity-100 transition-opacity">
                            ${escapeHtml(cat)}
                        </div>
                        <div class="absolute bottom-2 left-2 right-2 text-xs opacity-90 truncate">
                            ${formatSize(size)}
                        </div>
                    `;

                    div.onclick = () => showCategoryDetails(cat, size);
                    div.addEventListener('keydown', event => {
                        if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            showCategoryDetails(cat, size);
                        }
                    });
                    map.appendChild(div);
                });
            }
            
            // Populate category bars with real data
            renderCategoryBars(results.categories);
            
            // Show results section
            document.getElementById('storageResults').classList.remove('hidden');
            showSection('storage');
            
            // Prepare cleanup categories based on results
            prepareCleanupCategories();
        }
        
        // Render category distribution bars
        function renderCategoryBars(categories) {
            const container = document.getElementById('categoryBars');
            container.innerHTML = '';
            
            const total = Object.values(categories).reduce((a, b) => a + b, 0);
            if (total === 0) {
                // An empty or zeroed scan is a real result, not a missing one.
                // Say so in plain words instead of leaving a blank panel that
                // reads as broken or still loading.
                const empty = document.createElement('p');
                empty.className = 'text-sm text-neutral-500';
                empty.textContent = 'No category data in this scan. The selected location may be empty.';
                container.appendChild(empty);
                return;
            }
            
            const catNames = ['Applications', 'Videos', 'Documents', 'Images', 'Music', 'Downloads', 'System', 'Other'];
            const colors = ['text-blue-500', 'text-green-500', 'text-purple-500', 'text-orange-500', 'text-red-500', 'text-teal-500', 'text-indigo-500', 'text-pink-500'];

            // Icons belong to category names, never to array positions. The
            // backend category set and order can differ from any hardcoded
            // list (the live backend also returns Temporary, which the old
            // positional list did not include, so Other wrapped around to
            // the Applications icon). Unknown names fall back to the box
            // used for Other, the catch-all meaning. Temporary shares the
            // wastebasket the cleanup screen already uses for its Temporary
            // Files row, so one concept keeps one symbol across screens.
            const categoryIcons = {
                'Applications': '💿',
                'Videos': '🎬',
                'Documents': '📄',
                'Images': '🖼️',
                'Music': '🎵',
                'Downloads': '📥',
                'System': '⚙️',
                'Temporary': '🗑️',
                'Other': '📦',
            };
            
            Object.entries(categories).forEach(([name, size], index) => {
                const percentage = ((size / total) * 100).toFixed(1);
                const icon = categoryIcons[name] || '📦';
                const colorClass = colors[index % colors.length];
                
                const barContainer = document.createElement('div');
                barContainer.className = 'category-row mb-6';
                barContainer.setAttribute('role', 'button');
                barContainer.tabIndex = 0;
                barContainer.setAttribute('aria-label', `Show ${name} details`);
                // Category names come from the scan API, so render them as
                // untrusted text, never as markup.
                barContainer.innerHTML = `
                    <div class="flex justify-between mb-2">
                        <div class="flex items-center gap-2">
                            <span class="text-lg">${icon}</span>
                            <span class="font-semibold text-neutral-700 dark:text-neutral-300">${escapeHtml(name)}</span>
                        </div>
                        <span class="text-sm text-neutral-500">${percentage}% (${formatSize(size)})</span>
                    </div>
                    <div class="w-full bg-neutral-200 dark:bg-neutral-700 rounded-full h-3 overflow-hidden">
                        <div class="bg-brand-500 h-full rounded-full progress-bar"></div>
                    </div>
                `;
                barContainer.querySelector('.progress-bar').style.width = `${percentage}%`;
                barContainer.addEventListener('click', () => showCategoryDetails(name, size));
                barContainer.addEventListener('keydown', event => {
                    if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        showCategoryDetails(name, size);
                    }
                });
                container.appendChild(barContainer);
            });
        }
        
        // Show category details in the live region under the storage map.
        // The old alert() blocked the page and moved focus outside the app;
        // an in-page status region is announced politely and keeps focus on
        // the tile the user activated. A storage category is not necessarily
        // a cleanup candidate, so keep this view informational and point to
        // the existing review flow instead of promising cleanup.
        function showCategoryDetails(category, size) {
            const details = document.getElementById('categoryDetails');
            if (!details) return;
            details.textContent = `${category} files: ${formatSize(size)}. ` +
                'Review files on the Cleanup screen before removing anything.';
        }
        
        // Prepare cleanup categories based on scan results
        function prepareCleanupCategories() {
            const cleanupSection = document.getElementById('cleanup-section');
            cleanupSection.classList.remove('hidden');

            // A new scan invalidates the previous selection and its estimate.
            // Clear the old presentation before rebuilding the category controls;
            // a deliberate new selection will render from the new scan results.
            deselectAll();
            document.getElementById('filesList').innerHTML = '';
            document.getElementById('totalSpace').textContent = formatSize(0);

            const results = lastScanResults || {};
            const gb = value => formatSize(value);
            const categories = [
                { id: 'temp', name: 'Temporary Files',
                  count: `${results.temp_files_count ?? 0} files`, size: gb(results.temp_gb) },
                { id: 'duplicates', name: 'Duplicate Files',
                  count: `${results.duplicate_groups ?? 0} groups`, size: gb(results.duplicate_gb) },
                { id: 'large', name: 'Large Files (>1GB)',
                  count: `${results.large_files_count ?? 0} files`, size: 'See results' },
                { id: 'downloads', name: 'Old Downloads', count: 'Not scanned', size: '-' },
                { id: 'cache', name: 'System Cache', count: 'Not scanned', size: '-' }
            ];

            renderCleanupCategoriesWithRealData(categories);
        }
        
        // Render cleanup categories with real data from API
        function renderCleanupCategoriesWithRealData(categories) {
            const container = document.getElementById('cleanupCategories');
            container.innerHTML = '';
            
            categories.forEach(cat => {
                const available = !String(cat.count).includes('Not scanned');
                const card = document.createElement('div');
                card.className = 'bg-white dark:bg-neutral-800 rounded-xl p-6 file-card border-2 border-transparent hover:border-brand-500';
                card.id = cat.id + '-card';
                // Counts and sizes embed values from the scan API response,
                // so render them as untrusted text, never as markup.
                card.innerHTML = `
                    <div class="flex items-start gap-4">
                        <input type="checkbox" aria-label="Select ${cat.name} for cleanup"
                               data-cleanup-checkbox
                               class="mt-1 w-5 h-5 rounded border-gray-300 text-brand-500 focus:ring-brand-500"
                               ${available ? '' : 'disabled'}>
                        <div class="flex-1">
                            <div class="flex items-center justify-between">
                                <div class="flex items-center gap-3">
                                    <h3 class="font-bold text-lg">${cat.name}</h3>
                                </div>
                                <span class="text-sm text-neutral-500">${escapeHtml(cat.count)} • ${escapeHtml(cat.size)}</span>
                            </div>
                        </div>
                    </div>
                `;
                if (available) card.addEventListener('click', event => {
                    if (event.target.tagName === 'INPUT') return;
                    toggleSelection(cat.id);
                });
                container.appendChild(card);
            });
        }

        // Theme Toggle
        function toggleTheme() {
            const html = document.documentElement;
            const isDark = html.classList.toggle('dark');
            localStorage.setItem('theme', isDark ? 'dark' : 'light');
            reflectThemeState();
        }

        // Keep every theme trigger honest about the action it performs, at
        // desktop and phone widths alike: the label names the theme a press
        // switches to, matching the icon swap on the desktop button.
        function reflectThemeState() {
            const isDark = document.documentElement.classList.contains('dark');
            const label = isDark ? 'Switch to light mode' : 'Switch to dark mode';
            const button = document.getElementById('themeToggle');
            if (button) button.setAttribute('aria-label', label);
            const menuButton = document.getElementById('themeMenuButton');
            if (menuButton) {
                menuButton.textContent = isDark ? 'Light mode' : 'Dark mode';
                menuButton.setAttribute('aria-label', label);
            }
        }

        // Mobile Menu
        // A modal menu must make the covered page inert for assistive
        // technology as well as pointer and keyboard users. The menu and
        // native dialogs live outside these three background regions.
        function setMobileMenuBackgroundInert(open) {
            [
                document.getElementById('skipToContent'),
                document.getElementById('primaryNavigation'),
                document.getElementById('main-content'),
            ].forEach(element => {
                if (!element) return;
                if (open) element.setAttribute('inert', '');
                else element.removeAttribute('inert');
            });
        }

        function toggleMobileMenu() {
            const menu = document.getElementById('mobileMenu');
            const button = document.getElementById('mobileMenuBtn');
            const open = menu.classList.toggle('hidden') === false;
            setMobileMenuBackgroundInert(open);
            if (button) {
                button.setAttribute('aria-expanded', String(open));
                button.setAttribute('aria-label', open ? 'Close navigation menu' : 'Open navigation menu');
            }
            // A visual overlay is not enough for keyboard and assistive-technology
            // users: opening moves focus into the named dialog, not a covered control.
            if (open) {
                const closeButton = document.getElementById('mobileMenuClose');
                if (closeButton) closeButton.focus();
                else menu.focus();
            }
        }

        // Every way of closing the phone menu that does not hand focus to a
        // dialog returns keyboard focus to the menu button, so focus never
        // drops to the page body when the focused menu entry turns hidden.
        function focusMenuButton() {
            const menuButton = document.getElementById('mobileMenuBtn');
            if (menuButton) menuButton.focus();
        }

        // Show Section
        function showSection(section) {
            document.querySelectorAll('main > section').forEach(s => s.classList.add('hidden'));
            if (section === 'storage') {
                document.getElementById('storage-section').classList.remove('hidden');
            } else if (section === 'cleanup') {
                document.getElementById('cleanup-section').classList.remove('hidden');
            }
        }

        // API Configuration. Sample data is only acceptable when the page is
        // opened directly from disk, and must be labelled as such.
        const API_BASE_URL = '/api/v1';
        const DEMO_MODE = location.protocol === 'file:';

        // When API_KEY is enabled the UI needs to send it. Keep the key in
        // session storage so it is never written to a file or shared elsewhere.
        const API_KEY_STORAGE_KEY = 'eatup_api_key';

        // The key is entered in an in-page native dialog. The old
        // window.prompt() blocked the page and gave keyboard and screen-reader
        // users no predictable control.
        let apiKeyReturnFocus = null;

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

        // Reflect the stored key on every trigger, so the state stays honest
        // at desktop and phone widths alike.
        function reflectApiKeyState() {
            const keySet = !!sessionStorage.getItem(API_KEY_STORAGE_KEY);
            const button = document.getElementById('apiKeyButton');
            if (button) button.title = keySet ? 'API key set' : 'Set API key';
            const menuButton = document.getElementById('apiKeyMenuButton');
            if (menuButton) {
                menuButton.textContent = keySet ? 'API key (set)' : 'API key';
                menuButton.setAttribute('aria-label', keySet ? 'API key set' : 'Set API key');
            }
        }

        // Blank clears the key, exactly like the old prompt did.
        function applyApiKey(rawValue) {
            if (rawValue.trim()) sessionStorage.setItem(API_KEY_STORAGE_KEY, rawValue.trim());
            else sessionStorage.removeItem(API_KEY_STORAGE_KEY);
            reflectApiKeyState();
        }

        function saveApiKey() {
            const input = document.getElementById('apiKeyInput');
            applyApiKey(input ? input.value : '');
            closeApiKeyDialog();
        }

        // Visibility-aware focus restoration shared by the dialog close
        // handlers. A control that is hidden now (display:none, or inside a
        // closed menu or section) cannot take focus, so each handler walks a
        // short chain of logical fallbacks and focuses the first visible one,
        // per the WAI-ARIA APG dialog pattern: focus never lands on a hidden
        // element at any viewport width.
        function isHiddenElement(el) {
            return typeof el.getClientRects === 'function' && el.getClientRects().length === 0;
        }

        function focusFirstVisible(candidates) {
            for (const el of candidates) {
                if (el && document.contains(el) && !isHiddenElement(el)) {
                    el.focus();
                    return true;
                }
            }
            return false;
        }

        // Shared by closeApiKeyDialog and the dialog's native close event
        // (Escape). Idempotent; focus returns to the trigger, or walks the
        // fallback chain when the trigger is no longer visible.
        function handleApiKeyClosed() {
            const target = apiKeyReturnFocus;
            apiKeyReturnFocus = null;
            if (!target || !document.contains(target)) return;
            if (!isHiddenElement(target)) {
                target.focus();
                return;
            }
            // The trigger is hidden now (the phone menu closes as the dialog
            // opens). Fall back to the menu button at phone width, then the
            // desktop nav key button, then the page heading.
            focusFirstVisible([
                document.getElementById('mobileMenuBtn'),
                document.getElementById('apiKeyButton'),
                document.getElementById('storageHeading'),
            ]);
        }

        function closeApiKeyDialog() {
            const dialog = document.getElementById('apiKeyDialog');
            if (dialog && dialog.open) dialog.close();
            handleApiKeyClosed();
        }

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
            window.addEventListener('load', () => {
                const button = document.getElementById('apiKeyButton');
                if (button) button.addEventListener('click', openApiKeyDialog);
                reflectApiKeyState();
            });
        })();

        let lastScanResults = null;
        let activeScanId = null;
        let scanStartPending = false;
        let scanResultsPending = false;
        let scanStopRequested = false;
        let scanReturnFocus = null;
        let scanModalMode = 'scan';
        let scanCloseGeneration = 0;

        // A delayed close belongs to the operation that scheduled it. Incrementing
        // the generation on every new open, start, or close makes an already-queued
        // callback harmless even when the browser cannot cancel that callback.
        function invalidateScanClose() {
            scanCloseGeneration += 1;
        }

        function scheduleScanClose(delay) {
            const generation = ++scanCloseGeneration;
            setTimeout(() => {
                if (generation === scanCloseGeneration) closeScanModal();
            }, delay);
        }

        // Stop replies share the dialog with newer scan operations. The close
        // generation changes on every new open/start/close and when a terminal
        // scan schedules its close, so it also identifies the owning operation.
        function isCurrentScanCancel(generation, scanId) {
            return generation === scanCloseGeneration &&
                activeScanId === scanId &&
                !scanResultsPending;
        }

        // Cleanup and scanning share a native dialog, but not a job or a set
        // of actions. Keep the drive value intact while hiding scan-only
        // controls, and give assistive technology the actual operation name.
        function setScanModalMode(mode) {
            scanModalMode = mode === 'cleanup' ? 'cleanup' : 'scan';
            const cleanup = scanModalMode === 'cleanup';
            const title = document.getElementById('scanTitle');
            if (title) title.textContent = cleanup ? 'Cleanup in progress' : 'Scan a drive';
            const label = document.getElementById('scanTargetLabel');
            const target = document.getElementById('scanTarget');
            const actions = document.getElementById('scanActions');
            [label, target, actions].forEach(element => {
                if (element) element.classList.toggle('hidden', cleanup);
            });
            const cancelButton = document.getElementById('cancelScanButton');
            const startButton = document.getElementById('startScanButton');
            if (cancelButton) {
                cancelButton.classList.add('hidden');
                cancelButton.disabled = cleanup;
            }
            if (startButton) {
                startButton.classList.toggle('hidden', cleanup);
                startButton.disabled = cleanup;
            }
            const bar = document.getElementById('scanProgress');
            if (bar) bar.setAttribute('aria-label', cleanup ? 'Cleanup progress' : 'Scan progress');
            const modal = document.getElementById('scanModal');
            if (modal) {
                if (cleanup) modal.setAttribute('aria-busy', 'true');
                else modal.removeAttribute('aria-busy');
            }
        }

        function openScanModal(drive, mode = 'scan') {
            // Opening the scan dialog is already a new user operation. Do not
            // let an older preview cover it before Start is pressed.
            if (mode !== 'cleanup') invalidateCleanupPreview();
            invalidateScanClose();
            setScanModalMode(mode);
            const modal = document.getElementById('scanModal');
            const target = document.getElementById('scanTarget');
            const statusText = document.getElementById('scanStatus');
            // Only overwrite the input when an explicit drive is passed.
            // Reopening the dialog must preserve whatever the user typed
            // earlier; default to 'C:' only when the field is empty.
            if (target) {
                if (drive !== undefined) {
                    target.value = drive;
                } else if (!target.value) {
                    target.value = 'C:';
                }
            }
            const bar = document.getElementById('scanProgress');
            bar.classList.remove('progress-indeterminate');
            bar.style.width = '0%';
            // A new operation must not inherit a previous operation's value.
            bar.removeAttribute('aria-valuenow');
            bar.removeAttribute('aria-valuetext');
            if (statusText) {
                statusText.textContent = scanModalMode === 'cleanup'
                    ? 'Preparing cleanup...'
                    : 'Enter a drive or folder, then scan.';
            }
            // Remember what opened the modal so focus can return there on
            // close. showModal() also makes the rest of the page inert,
            // which keeps Tab inside the dialog.
            if (!modal.open) {
                scanReturnFocus = document.activeElement || null;
                modal.showModal();
            }
            if (scanModalMode === 'cleanup') {
                // The drive input is hidden in this mode; focus the live
                // status instead of letting focus fall to the page body.
                if (statusText && typeof statusText.focus === 'function') statusText.focus();
            } else if (target) {
                target.focus();
            }
        }

        // Shared by closeScanModal and the dialog's native close event
        // (Escape). Idempotent, so running it twice is harmless.
        function handleScanClosed() {
            const modal = document.getElementById('scanModal');
            // A late close event must not reset or invalidate a newly opened dialog.
            if (modal && !modal.open) {
                invalidateScanClose();
                setScanModalMode('scan');
            }
            const target = scanReturnFocus;
            scanReturnFocus = null;
            if (!target || !document.contains(target)) return;
            if (!isHiddenElement(target)) {
                target.focus();
                return;
            }
            // A trigger that is hidden now (the mobile menu closes as the
            // modal opens) cannot take focus; fall back to the menu button
            // at phone width, then any visible Scan Drive button, then the
            // storage heading, so focus never lands on a hidden element.
            focusFirstVisible([
                document.getElementById('mobileMenuBtn'),
                ...document.querySelectorAll('[data-action="scanDrive"]'),
                document.getElementById('storageHeading'),
            ]);
        }

        function closeScanModal() {
            invalidateScanClose();
            const modal = document.getElementById('scanModal');
            if (modal.open) modal.close();
            handleScanClosed();
        }

        function setScanRunning(running) {
            const cancelButton = document.getElementById('cancelScanButton');
            const startButton = document.getElementById('startScanButton');
            const cleanup = scanModalMode === 'cleanup';
            if (cancelButton) cancelButton.classList.toggle('hidden', cleanup || !running);
            if (startButton) {
                startButton.classList.toggle('hidden', cleanup || running || scanResultsPending);
                startButton.disabled = cleanup || scanResultsPending;
            }
            const bar = document.getElementById('scanProgress');
            const modal = document.getElementById('scanModal');
            bar.classList.toggle('progress-indeterminate', running);
            if (running) {
                // An indeterminate bar has no numeric value. The live status
                // referenced by aria-describedby carries the actual phase.
                bar.removeAttribute('aria-valuenow');
                bar.removeAttribute('aria-valuetext');
                // Keep the whole scan journey busy, including results loading;
                // the existing close path clears this through setScanModalMode.
                if (modal && scanModalMode === 'scan') modal.setAttribute('aria-busy', 'true');
            } else {
                bar.removeAttribute('aria-valuetext');
            }
        }

        async function cancelScan() {
            const cancelButton = document.getElementById('cancelScanButton');
            const statusText = document.getElementById('scanStatus');
            // Complete status ends scanning, not the results request. Escape must
            // not turn that wait into a Stop request for an already complete scan.
            if (scanResultsPending) {
                statusText.textContent = 'Scan complete. Loading results...';
                if (statusText && typeof statusText.focus === 'function') statusText.focus();
                return;
            }
            // The API needs a scan id. If start is still pending, remember one
            // Stop request and send it as soon as the validated id arrives.
            if (scanStartPending && !activeScanId) {
                if (scanStopRequested) return;
                scanStopRequested = true;
                if (cancelButton) cancelButton.disabled = true;
                statusText.textContent = 'Stop will be sent when the scan starts. Waiting...';
                if (statusText && typeof statusText.focus === 'function') statusText.focus();
                return;
            }
            if (!activeScanId) return;
            const scanId = activeScanId;
            const generation = scanCloseGeneration;
            if (cancelButton) cancelButton.disabled = true;
            statusText.textContent = 'Stopping scan...';
            try {
                const response = await fetch(`${API_BASE_URL}/scan/cancel/${encodeURIComponent(scanId)}`, {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: '{}'
                });
                if (!isCurrentScanCancel(generation, scanId)) return;
                if (!response.ok) {
                    const detail = await response.json().catch(() => ({}));
                    if (!isCurrentScanCancel(generation, scanId)) return;
                    throw new Error(detail.error || `Stop failed (${response.status})`);
                }
                statusText.textContent = 'Stop requested. Finishing current file...';
            } catch (error) {
                // A failed request is not a cancelled scan. Leave the current
                // scan and its typed target alone, and make the visible Stop
                // control usable for a retry instead of stranding it disabled.
                // An older operation must not write status or open an error over
                // a newer scan while its response is settling.
                if (!isCurrentScanCancel(generation, scanId)) return;
                if (cancelButton) cancelButton.disabled = false;
                statusText.textContent = 'Stop request failed. Try again or wait for the scan to finish.';
            }
        }

        document.addEventListener('keydown', event => {
            const menu = document.getElementById('mobileMenu');
            const menuOpen = menu && !menu.classList.contains('hidden');
            if (event.key === 'Tab' && menuOpen) {
                // Keep both directions inside the visible modal menu. The
                // outside-focus cases also recover safely if focus was moved
                // programmatically while the overlay was open.
                const tabbable = [...menu.querySelectorAll(
                    'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'
                )].filter(el => !isHiddenElement(el));
                const first = tabbable[0];
                const last = tabbable[tabbable.length - 1];
                const active = document.activeElement;
                const outside = active === menu || !menu.contains(active);
                if (!first) {
                    event.preventDefault();
                    menu.focus();
                } else if (event.shiftKey && (active === first || outside)) {
                    event.preventDefault();
                    last.focus();
                } else if (!event.shiftKey && (active === last || outside)) {
                    event.preventDefault();
                    first.focus();
                }
                return;
            }
            if (event.key !== 'Escape') return;
            // The phone menu is not a native dialog, so give its own keyboard
            // path the same Escape behavior as the native dialogs. Limit this
            // to events from the menu or its toggle: Escape elsewhere must
            // keep the established dialog and page behavior untouched.
            const menuButton = document.getElementById('mobileMenuBtn');
            const target = event.target;
            const fromMenu = target && (
                target === menuButton ||
                (typeof target.closest === 'function' && target.closest('#mobileMenu, #mobileMenuBtn'))
            );
            if (menuOpen && fromMenu) {
                event.preventDefault();
                toggleMobileMenu();
                focusMenuButton();
                return;
            }
            // Native dialogs handle their own Escape through the cancel
            // event registered below; only the plain-div alert dialogs
            // need this global handler. Close them through the shared path
            // so focus returns to where the user was, not the page body.
            document.querySelectorAll('[role="alertdialog"]').forEach(closeApiErrorDialog);
        });

        function setProgress(value) {
            const bar = document.getElementById('scanProgress');
            bar.style.width = value;
            const numeric = parseInt(String(value), 10);
            if (Number.isFinite(numeric)) {
                bar.setAttribute('aria-valuenow', String(numeric));
                // A determinate value must not be hidden by stale value text.
                bar.removeAttribute('aria-valuetext');
            }
        }

        function formatSize(gb) {
            const bytes = (gb || 0) * 1024 ** 3;
            if (bytes === 0) return '0 B';
            if (bytes < 1024) return `${bytes.toFixed(0)} B`;
            if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(0)} KB`;
            if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
            return `${gb.toFixed(2)} GB`;
        }

        function fileCount(count) {
            return `${count} ${count === 1 ? 'file' : 'files'}`;
        }

        function escapeHtml(value) {
            return String(value).replace(/[&<>"']/g, ch => ({
                '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
            })[ch]);
        }
        
        // The in-page error dialog is the last non-native dialog. It claims
        // aria-modal, so it must behave like one per the WAI-ARIA APG
        // alertdialog pattern: it carries an accessible name, focus moves
        // inside, Tab stays inside, and closing returns focus to where the
        // user was. Previously it had no accessible name, Tab moved focus
        // behind it, and Dismiss or Escape removed it while focus was inside,
        // dropping focus on the page body; repeated errors also stacked
        // several dialogs on top of each other.
        let apiErrorReturnFocus = null;

        function apiUnavailable(message, kind = 'api', returnFocus = document.activeElement) {
            // One error dialog at a time: a new error replaces the old one
            // instead of stacking on top of it (a multi-category cleanup can
            // fail once per category within a single run).
            document.querySelectorAll('[role="alertdialog"]').forEach(closeApiErrorDialog);
            const scanResponseError = kind === 'scan-response';
            const cleanupResponseError = kind === 'cleanup-response';
            const cleanupRunResponseError = kind === 'cleanup-run-response';
            const cleanupRunError = kind === 'cleanup-run' || cleanupRunResponseError;
            const title = scanResponseError
                ? 'Scan results could not be read'
                : cleanupResponseError
                    ? 'Cleanup review could not be read'
                    : cleanupRunResponseError
                        ? 'Cleanup result could not be read'
                        : cleanupRunError ? 'Cleanup could not be completed' : 'Unable to reach the API';
            const help = scanResponseError
                ? 'Run the scan again. No files were changed.'
                : cleanupResponseError
                    ? 'Run a new scan and review again. No files were changed.'
                    : cleanupRunError
                        ? 'Check the Recycle Bin and run a new scan before trying again.'
                        : 'Run <code>python api_server.py</code> and reload this page. No files were changed.';
            const dialog = document.createElement('div');
            dialog.className = 'fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-6';
            dialog.setAttribute('role', 'alertdialog');
            dialog.setAttribute('aria-modal', 'true');
            dialog.setAttribute('aria-labelledby', 'apiErrorTitle');
            dialog.setAttribute('aria-describedby', 'apiErrorMessage');
            dialog.innerHTML = `
                <div class="bg-white dark:bg-neutral-800 rounded-2xl p-8 max-w-md w-full shadow-2xl">
                    <h3 id="apiErrorTitle" class="font-bold text-lg mb-2">${title}</h3>
                    <p id="apiErrorMessage" class="text-neutral-600 dark:text-neutral-400 mb-4">${escapeHtml(message)}</p>
                    <p class="text-sm text-neutral-500 mb-4">${help}</p>
                    <button type="button" data-action="dismissDialog" class="px-6 py-3 bg-brand-500 text-white rounded-lg font-semibold hover:bg-brand-600">Dismiss</button>
                </div>
            `;
            // Remember where focus was so closing can return it there. A
            // pending cleanup can supply its original trigger explicitly,
            // because disabling that trigger may already have moved focus.
            apiErrorReturnFocus = returnFocus || document.activeElement || null;
            document.body.appendChild(dialog);
            const dismissButton = dialog.querySelector('button');
            dismissButton.focus();
            // The dialog holds one focusable control; keep Tab and Shift+Tab
            // on it so keyboard focus cannot move behind the modal dialog.
            dialog.addEventListener('keydown', event => {
                if (event.key !== 'Tab') return;
                event.preventDefault();
                dismissButton.focus();
            });
        }

        // Shared by the Dismiss button, the global Escape handler and the
        // replace-old-dialog path. Idempotent. Focus returns to the control
        // that was focused when the error appeared, or walks a short chain of
        // visible logical controls when that control is the page body, gone
        // or hidden (a section switch or a dialog that closed in between),
        // so focus never drops to the page body.
        function closeApiErrorDialog(dialog) {
            if (!dialog || !document.contains(dialog)) return;
            dialog.remove();
            const target = apiErrorReturnFocus;
            apiErrorReturnFocus = null;
            if (target && target !== document.body && document.contains(target) && !isHiddenElement(target)) {
                target.focus();
                return;
            }
            focusFirstVisible([
                document.getElementById('reviewCleanupButton'),
                ...document.querySelectorAll('[data-action="scanDrive"]'),
                document.getElementById('mobileMenuBtn'),
                document.getElementById('storageHeading'),
                document.getElementById('cleanupHeading'),
                document.getElementById('resultsTitle'),
            ]);
        }

        function showDemoBanner() {
            if (document.getElementById('demoBanner')) return;
            const banner = document.createElement('div');
            banner.id = 'demoBanner';
            banner.className = 'bg-amber-100 text-amber-900 px-6 py-3 text-center font-semibold';
            banner.textContent = 'Sample data only — no disk was scanned and no files were changed.';
            document.querySelector('main').prepend(banner);
        }

        function showApiError(message, kind = 'api', returnFocus) {
            // Always in-page: the old demo-mode branch used alert(), which
            // blocks the page and strands keyboard focus outside the app.
            apiUnavailable(DEMO_MODE ? 'Demo mode: ' + message : message, kind, returnFocus);
        }

        async function scanDrive(drive) {
            const statusText = document.getElementById('scanStatus');
            if (scanStartPending || activeScanId || scanResultsPending) return;
            // Starting a scan invalidates any dry run built from the previous
            // candidate set, even if its network response arrives later.
            invalidateCleanupPreview();
            invalidateScanClose();
            const target = drive || (document.getElementById('scanTarget')?.value || 'C:');
            const cancelButton = document.getElementById('cancelScanButton');
            scanStartPending = true;
            scanStopRequested = false;
            // A previous cancelled scan may have disabled Stop. This new
            // operation gets a fresh control while its start request is pending.
            if (cancelButton) cancelButton.disabled = false;
            setScanRunning(true);
            statusText.textContent = `Starting scan of ${target}...`;
            // Start becomes hidden as the run begins. Keep keyboard focus on
            // the visible Stop control instead of dropping it to the page body.
            if (cancelButton && typeof cancelButton.focus === 'function') cancelButton.focus();

            try {
                const response = await fetch(`${API_BASE_URL}/scan/start`, {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({drive: target})
                });
                if (!response.ok) {
                    const detail = await response.json().catch(() => ({}));
                    throw new Error(detail.error || `Scan failed (${response.status})`);
                }
                const startData = validateScanStartResponse(
                    await readScanResponseJson(response, 'start JSON')
                );
                activeScanId = startData.scan_id.trim();
                scanStartPending = false;
                if (scanStopRequested) {
                    scanStopRequested = false;
                    await cancelScan();
                }

                // Poll until the server reports a terminal state, with the
                // established 600-poll (10-minute) bound. The bar is
                // indeterminate because the total file count is not known;
                // the text reports the server's real phase and file count.
                let attempts = 0;
                const maxAttempts = 600;
                for (;;) {
                    await sleep(1000);
                    attempts += 1;
                    const statusResponse = await fetch(`${API_BASE_URL}/scan/status/${encodeURIComponent(activeScanId)}`);
                    if (!statusResponse.ok) throw new Error(`Scan status failed (${statusResponse.status})`);
                    const statusData = validateScanStatusResponse(
                        await readScanResponseJson(statusResponse, 'status JSON')
                    );

                    if (statusData.status === 'cancelled') {
                        statusText.textContent = 'Scan cancelled. No files were changed.';
                        activeScanId = null;
                        scheduleScanClose(700);
                        return;
                    }
                    if (statusData.status === 'failed') {
                        throw new Error(statusData.message || 'The scan failed. Run the scan again.');
                    }
                    if (statusData.status === 'complete') {
                        scanResultsPending = true;
                        setScanRunning(false);
                        setProgress('100%');
                        statusText.textContent = 'Scan complete. Loading results...';
                        // Both action buttons are hidden during this wait. Keep
                        // keyboard focus on the visible live status instead.
                        if (statusText && typeof statusText.focus === 'function') statusText.focus();
                        const resultsResponse = await fetch(`${API_BASE_URL}/scan/results/${encodeURIComponent(activeScanId)}`);
                        if (!resultsResponse.ok) {
                            throw new Error('Scan finished but its results are no longer available. Run a new scan.');
                        }
                        const scanResults = await readScanResponseJson(resultsResponse, 'results JSON');
                        validateScanResults(scanResults);
                        await displayScanResults(scanResults, activeScanId);
                        activeScanId = null;
                        scanResultsPending = false;
                        scheduleScanClose(500);
                        return;
                    }
                    if (attempts >= maxAttempts) {
                        throw new Error('Scan timed out. Run the scan again.');
                    }
                    const phase = statusData.phase || statusData.message || 'scanning';
                    statusText.textContent = `${phase} — ${statusData.files_scanned || 0} files examined`;
                }
            } catch (error) {
                console.error('Scan error:', error);
                scanStartPending = false;
                scanStopRequested = false;
                activeScanId = null;
                closeScanModal();
                showApiError(
                    error.message || 'The scan could not be completed.',
                    error.name === 'ScanResponseError' ? 'scan-response' : 'api'
                );
                if (DEMO_MODE) showDemoBanner();
            } finally {
                scanResultsPending = false;
                setScanRunning(false);
            }
        }

        // Update Selection
        function updateSelection() {
            const selected = [...document.querySelectorAll('#cleanupCategories input:checked')];
            const preview = document.getElementById('cleanupPreview');
            if (selected.length) {
                preview.classList.remove('hidden');
                renderFilesList(selected);
            } else {
                preview.classList.add('hidden');
            }
        }

        // Toggle Selection
        function toggleSelection(id) {
            const checkbox = document.querySelector(`#${id}-card input`);
            if (checkbox && !checkbox.disabled) {
                checkbox.checked = !checkbox.checked;
                updateSelection();
            }
        }

        // Render Files List
        function renderFilesList(selected = []) {
            const list = document.getElementById('filesList');
            list.innerHTML = '';

            // Selected category ids, the same ids the cleanup request uses.
            const ids = selected.map(cb => (cb.closest('[id]')?.id || '').replace(/-card$/, ''));
            const large = (lastScanResults && lastScanResults.large_files) || [];

            const note = text => {
                const p = document.createElement('p');
                p.className = 'text-sm text-neutral-500';
                p.textContent = text;
                list.appendChild(p);
            };

            // List files only for categories actually selected: a file shown
            // in this panel must be one the user asked to clean, so the panel
            // never surprises anyone before deletion.
            if (ids.includes('large')) {
                if (!large.length) {
                    note('No large files were found in the last scan.');
                } else {
                    large.forEach(file => {
                        const item = document.createElement('div');
                        item.className = 'flex justify-between items-center gap-3 p-4 bg-neutral-50 dark:bg-neutral-900 rounded-lg';
                        // Paths come from the API, so treat them as untrusted text.
                        const path = escapeHtml(file.path);
                        const name = escapeHtml(String(file.path).split(/[\\/]/).pop());
                        item.innerHTML = `
                            <div class="min-w-0">
                                <p class="font-semibold truncate" title="${path}">${name}</p>
                                <p class="text-sm text-neutral-500 truncate">${path}</p>
                            </div>
                            <p class="font-bold text-brand-500 whitespace-nowrap">${(file.size_gb || 0).toFixed(2)} GB</p>
                        `;
                        list.appendChild(item);
                    });
                }
            }
            if (ids.includes('temp') || ids.includes('duplicates')) {
                note('Temporary and duplicate files are not itemised in the scan response. The review step lists every file before anything is removed.');
            }

            // The total is computed from the last scan, so the label calls it
            // an estimate; the review dialog recomputes the authoritative list.
            const cleanable = ids.reduce((sum, id) => {
                if (id === 'temp') return sum + (lastScanResults?.temp_gb || 0);
                if (id === 'duplicates') return sum + (lastScanResults?.duplicate_gb || 0);
                if (id === 'large') return sum + large.reduce((s, f) => s + (f.size_gb || 0), 0);
                return sum;
            }, 0);
            document.getElementById('totalSpace').textContent = formatSize(cleanable);
        }

        function invalidCleanupRunResponse(label) {
            const error = new Error(`The cleanup run returned an invalid ${label}.`);
            error.name = 'CleanupRunResponseError';
            return error;
        }

        function validateCleanupRunResponse(data, expectedType) {
            if (!data || typeof data !== 'object' || Array.isArray(data)) {
                throw invalidCleanupRunResponse('response');
            }
            // The browser asks for an actual run, never a dry-run preview.
            if (data.status !== 'success') {
                throw invalidCleanupRunResponse('status');
            }
            if (typeof data.cleanup_type !== 'string' || !data.cleanup_type ||
                (expectedType && data.cleanup_type !== expectedType)) {
                throw invalidCleanupRunResponse('cleanup category');
            }
            for (const [field, label] of Object.entries({
                space_freed_mb: 'space total in MB',
                space_freed_bytes: 'space total in bytes',
                files_deleted: 'file count',
            })) {
                const value = data[field];
                if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
                    throw invalidCleanupRunResponse(label);
                }
            }
            if (!Number.isInteger(data.files_deleted)) {
                throw invalidCleanupRunResponse('file count');
            }
            // The API derives MB directly from bytes. Allow only small
            // floating-point noise, never a contradictory displayed total.
            const expectedSpaceFreedMB = data.space_freed_bytes / (1024 ** 2);
            const spaceTolerance = expectedSpaceFreedMB === 0
                ? 0
                : Number.EPSILON * Math.max(1, Math.abs(expectedSpaceFreedMB)) * 2;
            if (Math.abs(data.space_freed_mb - expectedSpaceFreedMB) > spaceTolerance) {
                throw invalidCleanupRunResponse('space totals (MB and bytes disagree)');
            }
            if (!Array.isArray(data.intended_actions) ||
                data.intended_actions.some(path => typeof path !== 'string' || !path)) {
                throw invalidCleanupRunResponse('intended-action list');
            }
            // Each successful adapter action increments both values together.
            if (data.files_deleted !== data.intended_actions.length) {
                throw invalidCleanupRunResponse('file count (it differs from the itemised action list)');
            }
            // A positive byte total with zero moved files is contradictory,
            // even when MB and bytes agree with each other. Zero-byte files
            // remain valid because their moved-file count is nonzero.
            if (data.files_deleted === 0 && data.space_freed_bytes !== 0) {
                throw invalidCleanupRunResponse('space totals (no files were moved)');
            }
            if (!Array.isArray(data.skips) || data.skips.some(skip =>
                !skip || typeof skip !== 'object' || Array.isArray(skip) ||
                typeof skip.path !== 'string' || !skip.path || typeof skip.reason !== 'string')) {
                throw invalidCleanupRunResponse('skip list');
            }
            if (!Array.isArray(data.adapter_failures) || data.adapter_failures.some(failure =>
                !failure || typeof failure !== 'object' || Array.isArray(failure) ||
                typeof failure.path !== 'string' || !failure.path || typeof failure.error !== 'string')) {
                throw invalidCleanupRunResponse('adapter-failure list');
            }
            if (!Array.isArray(data.errors) || data.errors.some(error => typeof error !== 'string')) {
                throw invalidCleanupRunResponse('error list');
            }
            return data;
        }

        // Execute Cleanup via API
        async function performCleanup(cleanupType = 'smart', options = {}) {
            const modal = document.getElementById('scanModal');
            const progressBar = document.getElementById('scanProgress');
            const statusText = document.getElementById('scanStatus');
            const requestBody = {type: cleanupType};
            // Only files shown in the review dialog may be deleted. The server
            // rejects an unknown, stale or reused id without changing anything.
            if (options.previewId) requestBody.preview_id = options.previewId;

            openScanModal(undefined, 'cleanup');
            setProgress('5%');
            statusText.textContent = `Starting ${cleanupType} cleanup...`;

            try {
                const response = await fetch(`${API_BASE_URL}/cleanup/run`, {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify(requestBody)
                });
                
                if (!response.ok) {
                    const detail = await response.json().catch(() => ({}));
                    const message = detail && typeof detail.error === 'string' ? detail.error.trim() : '';
                    throw new Error(message || `Cleanup failed: ${response.statusText || response.status}`);
                }

                let data;
                try {
                    data = await response.json();
                } catch {
                    throw invalidCleanupRunResponse('JSON');
                }
                validateCleanupRunResponse(data, cleanupType);
                // Keep the validated receipt for the aggregate results screen
                // without changing this function's established numeric return.
                if (typeof options.onResult === 'function') options.onResult(data);
                
                // Update progress
                setProgress('40%');
                statusText.textContent = 'Processing files...';
                
                // Wait a moment then show results
                await sleep(1500);
                
                if (!options.deferDisplay) {
                    closeScanModal();
                    displayCleanupResults(data.space_freed_mb, cleanupType, [data]);
                }
                return data.space_freed_mb;

            } catch (error) {
                console.error('Cleanup error:', error);
                closeScanModal();
                const kind = error.name === 'CleanupRunResponseError' ? 'cleanup-run-response' : 'cleanup-run';
                showApiError(
                    error.message || 'Cleanup could not be completed. Check the Recycle Bin before trying again.',
                    kind
                );
                return null;
            }
        }
        
        // Keep the result icon, amount label and panel tone aligned with the
        // outcome words. The shape and text reinforce the color, so a zero or
        // partial result never relies on a green check alone.
        const RESULT_ICON_PATHS = {
            success: 'M5 13l4 4L19 7',
            warning: 'M12 9v4m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z',
            failure: 'M12 9v4m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z',
            neutral: 'M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z',
        };

        function setCleanupResultVisual(tone, label) {
            const section = document.getElementById('results-section');
            if (section) section.setAttribute('data-result-tone', tone);
            const iconPath = document.getElementById('resultsIconPath');
            if (iconPath) iconPath.setAttribute('d', RESULT_ICON_PATHS[tone] || RESULT_ICON_PATHS.neutral);
            const amountLabel = document.getElementById('resultsAmountLabel');
            if (amountLabel) amountLabel.textContent = label;
        }

        // Display cleanup results and the itemised receipt from validated runs.
        // The numeric MB argument and its existing two-argument callers remain
        // supported; the receipt is additive and uses only validated API data.
        function displayCleanupResults(spaceFreedMB, type, runs = []) {
            const spaceFreedGB = spaceFreedMB / 1024;
            const runList = (Array.isArray(runs) ? runs : [runs]).filter(Boolean);
            const details = {
                files_deleted: 0,
                intended_actions: [],
                skips: [],
                adapter_failures: [],
            };
            runList.forEach(run => {
                details.files_deleted += run.files_deleted;
                details.intended_actions.push(...run.intended_actions);
                details.skips.push(...run.skips);
                details.adapter_failures.push(...run.adapter_failures);
            });
            const movedCount = details.files_deleted;
            const skipCount = details.skips.length;
            const failureCount = details.adapter_failures.length;
            const hasExceptions = skipCount > 0 || failureCount > 0;

            document.querySelectorAll('main > section').forEach(s => s.classList.add('hidden'));
            document.getElementById('results-section').classList.remove('hidden');

            const amount = document.getElementById('freedAmount');
            const title = document.getElementById('resultsTitle');
            const intro = document.getElementById('resultsIntro');
            const message = document.getElementById('freedMessage');
            const panel = document.getElementById('cleanupResultDetails');

            // Render the receipt as text, never as HTML built from file paths.
            // Empty arrays still get an explicit zero state, and a later run
            // clears any receipt left by an earlier one.
            if (panel) {
                if (runList.length) panel.classList.remove('hidden');
                else panel.classList.add('hidden');
                const summary = document.getElementById('cleanupResultSummary');
                if (summary) {
                    if (!runList.length) summary.textContent = '';
                    else if (!movedCount && !skipCount && !failureCount) {
                        summary.textContent = 'No files were moved, skipped, or failed.';
                    } else {
                        summary.textContent = `${fileCount(movedCount)} moved to the Recycle Bin; ${skipCount} skipped; ${failureCount} could not be moved.`;
                    }
                }
                reviewSection('cleanupResultActions', 'Moved to Recycle Bin', details.intended_actions, path => path, 'h3');
                reviewSection('cleanupResultSkips', 'Skipped', details.skips,
                    skip => `${skip.path}: ${skip.reason}`, 'h3');
                reviewSection('cleanupResultFailures', 'Could not be moved', details.adapter_failures,
                    failure => `${failure.path}: ${failure.error}`, 'h3');
            }

            // A zero-byte file can be moved without freeing measurable space;
            // that is different from a run where no file was moved at all.
            if (spaceFreedGB <= 0 && movedCount > 0) {
                if (title) title.textContent = hasExceptions ? 'Cleanup finished with exceptions' : 'Cleanup finished';
                if (intro) intro.textContent = `${fileCount(movedCount)} moved, but no measurable space was freed.`;
                if (message) message.textContent = hasExceptions
                    ? 'Review the skipped files and failures below.'
                    : 'The moved files had no measurable size.';
                if (amount) amount.textContent = '0 GB';
            } else if (spaceFreedGB <= 0) {
                // A run that frees nothing (all files changed after the preview,
                // or every request failed) is not a success and must not read like one.
                if (title) title.textContent = 'Nothing was removed';
                if (intro) intro.textContent = hasExceptions
                    ? 'No files were reported as moved. Review the details below.'
                    : 'No files were changed.';
                if (message) message.textContent = hasExceptions
                    ? 'Check the Recycle Bin and review the details below before trying again.'
                    : 'The files may have changed since the preview. Run a new scan and review again.';
                if (amount) amount.textContent = '0 GB';
            } else if (failureCount > 0) {
                if (title) title.textContent = 'Cleanup finished with failures';
                if (intro) intro.textContent = `${fileCount(movedCount)} moved; ${failureCount} could not be moved.`;
                if (message) message.textContent = 'Check the Recycle Bin and review the failures below before trying again.';
                if (amount) amount.textContent = `${spaceFreedGB.toFixed(1)} GB`;
            } else if (skipCount > 0) {
                if (title) title.textContent = 'Cleanup finished with skips';
                if (intro) intro.textContent = `${fileCount(movedCount)} moved; ${skipCount} skipped.`;
                if (message) message.textContent = 'Review the skipped files below.';
                if (amount) amount.textContent = `${spaceFreedGB.toFixed(1)} GB`;
            } else {
                if (title) title.textContent = 'Cleanup complete';
                if (intro) intro.textContent = '';
                if (message) message.textContent = '';
                if (amount) amount.textContent = `${spaceFreedGB.toFixed(1)} GB`;
            }
            // Derive the visual state from the same outcome facts as the
            // wording above. Positive clean runs keep the original success
            // treatment; exceptions and zero totals get a distinct shape,
            // label and panel treatment instead of the static green check.
            const resultTone = spaceFreedGB <= 0
                ? (hasExceptions ? 'warning' : 'neutral')
                : failureCount > 0
                    ? 'failure'
                    : skipCount > 0
                        ? 'warning'
                        : 'success';
            const resultLabel = spaceFreedGB <= 0
                ? (movedCount > 0 ? 'No measurable space freed' : 'No space freed')
                : failureCount > 0
                    ? 'Space freed with failures'
                    : skipCount > 0
                        ? 'Space freed with skips'
                        : 'Space Freed';
            setCleanupResultVisual(resultTone, resultLabel);

            // Land focus on the outcome heading: the control that started the
            // run is hidden now, and keyboard users should not lose their place.
            if (title) title.focus();
        }

        let pendingCleanupTypes = [];
        let pendingPreviewIds = {};
        let reviewReturnFocus = null;
        let cleanupPreviewPending = false;
        let cleanupPreviewTriggerStates = [];
        let cleanupReviewButtonLabel = null;
        let cleanupPreviewGeneration = 0;

        // Prepare one review at a time. Disable every cleanup entry point and
        // selection control while the request is in flight, then restore their
        // prior states. The original trigger is captured separately because
        // disabling a focused button can move focus to the page body.
        function setCleanupPreviewPending(pending) {
            cleanupPreviewPending = pending;
            const reviewButton = document.getElementById('reviewCleanupButton');
            if (pending) {
                const triggers = [...document.querySelectorAll(
                    '[data-action="confirmCleanup"], [data-action="performCleanup"], ' +
                    '[data-action^="quick-"], [data-action="deselectAll"], input[data-cleanup-checkbox]'
                )];
                if (reviewButton && !triggers.includes(reviewButton)) triggers.push(reviewButton);
                cleanupPreviewTriggerStates = triggers.map(trigger => ({
                    trigger,
                    disabled: trigger.disabled,
                }));
                cleanupPreviewTriggerStates.forEach(({ trigger }) => {
                    trigger.disabled = true;
                    trigger.setAttribute('aria-busy', 'true');
                    trigger.setAttribute('data-cleanup-pending', 'true');
                });
                if (reviewButton) {
                    cleanupReviewButtonLabel = reviewButton.textContent;
                    reviewButton.textContent = 'Preparing review...';
                }
                return;
            }
            cleanupPreviewTriggerStates.forEach(({ trigger, disabled }) => {
                trigger.disabled = disabled;
                trigger.removeAttribute('aria-busy');
                trigger.removeAttribute('data-cleanup-pending');
            });
            cleanupPreviewTriggerStates = [];
            if (reviewButton && cleanupReviewButtonLabel !== null) {
                reviewButton.textContent = cleanupReviewButtonLabel;
                cleanupReviewButtonLabel = null;
            }
        }

        // A dry-run reply belongs to the operation that requested it. A new
        // scan invalidates older replies without touching files or typed input.
        // The invalidating path restores the old pending controls once; stale
        // finally blocks must not restore them again over a newer operation.
        function invalidateCleanupPreview() {
            cleanupPreviewGeneration += 1;
            if (cleanupPreviewPending) setCleanupPreviewPending(false);
            clearPendingCleanup();
        }

        function selectedCleanupTypes() {
            const selected = [...document.querySelectorAll('#cleanupCategories input:checked')]
                .map(cb => (cb.closest('[id]')?.id || '').replace('-card', ''))
                .filter(id => ['temp', 'duplicates', 'large'].includes(id));
            if (selected.includes('temp') && selected.includes('duplicates')) {
                return ['smart', ...selected.filter(id => id === 'large')];
            }
            return selected;
        }

        function reviewSection(containerId, heading, items, describe, headingTag = 'h4') {
            const container = document.getElementById(containerId);
            container.innerHTML = '';
            if (!items.length) return;
            const title = document.createElement(headingTag);
            title.className = 'font-semibold mb-2';
            title.textContent = heading;
            container.appendChild(title);
            items.forEach(item => {
                const line = document.createElement('p');
                line.className = 'text-sm text-neutral-600 dark:text-neutral-400';
                // API-derived paths and reasons can be long unbroken tokens
                // (deep folder names). Wrap anywhere so the review dialog never
                // scrolls sideways and every path stays readable before
                // confirmation, matching the #scanStatus rule in app.css.
                line.style.overflowWrap = 'anywhere';
                line.textContent = describe(item);
                container.appendChild(line);
            });
        }

        function invalidCleanupPreviewResponse(label) {
            const error = new Error(`The cleanup preview returned an invalid ${label}. No files were changed. Review again.`);
            error.name = 'CleanupResponseError';
            return error;
        }

        function validateCleanupPreviewResponse(data, expectedType) {
            if (!data || typeof data !== 'object' || Array.isArray(data)) {
                throw invalidCleanupPreviewResponse('response');
            }
            // A preview is only valid for the operation and category requested by the
            // browser. The API returns both fields; checking them here prevents a
            // mismatched response from being presented as the user's chosen review.
            if (data.status !== 'preview') {
                throw invalidCleanupPreviewResponse('status');
            }
            if (typeof data.cleanup_type !== 'string' || !data.cleanup_type ||
                (expectedType && data.cleanup_type !== expectedType)) {
                throw invalidCleanupPreviewResponse('cleanup category');
            }
            // The review token binds confirmation to the exact itemised paths.
            // Never open a review without it: omitting it on the run request
            // would fall back to the server's legacy, unbound cleanup path.
            if (typeof data.preview_id !== 'string' || !data.preview_id.trim()) {
                throw invalidCleanupPreviewResponse('review token');
            }
            for (const [field, label] of Object.entries({
                files_deleted: 'file count',
                space_freed_bytes: 'space total',
            })) {
                const value = data[field];
                if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
                    throw invalidCleanupPreviewResponse(label);
                }
            }
            if (!Number.isInteger(data.files_deleted)) {
                throw invalidCleanupPreviewResponse('file count');
            }
            if (!Array.isArray(data.intended_actions) ||
                data.intended_actions.some(path => typeof path !== 'string' || !path)) {
                throw invalidCleanupPreviewResponse('intended-action list');
            }
            // Dry runs append each planned path and increment the count together.
            if (data.files_deleted !== data.intended_actions.length) {
                throw invalidCleanupPreviewResponse('file count (it differs from the itemised action list)');
            }
            if (!Array.isArray(data.skips) || data.skips.some(skip =>
                !skip || typeof skip !== 'object' || Array.isArray(skip) ||
                typeof skip.path !== 'string' || !skip.path || typeof skip.reason !== 'string')) {
                throw invalidCleanupPreviewResponse('skip list');
            }
            if (!Array.isArray(data.adapter_failures) || data.adapter_failures.some(failure =>
                !failure || typeof failure !== 'object' || Array.isArray(failure) ||
                typeof failure.path !== 'string' || !failure.path || typeof failure.error !== 'string')) {
                throw invalidCleanupPreviewResponse('adapter-failure list');
            }
            return data;
        }

        async function requestCleanupPreview(types) {
            const preview = {
                files_deleted: 0,
                space_freed_bytes: 0,
                intended_actions: [],
                skips: [],
                adapter_failures: [],
                preview_ids: {}
            };
            for (const type of types) {
                const response = await fetch(`${API_BASE_URL}/cleanup/preview`, {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({type: type})
                });
                if (!response.ok) {
                    const detail = await response.json().catch(() => ({}));
                    throw new Error(detail.error || `Preview failed (${response.status}). No files were changed.`);
                }
                let data;
                try {
                    data = await response.json();
                } catch {
                    throw invalidCleanupPreviewResponse('JSON');
                }
                validateCleanupPreviewResponse(data, type);
                preview.preview_ids[type] = data.preview_id;
                preview.files_deleted += data.files_deleted;
                preview.space_freed_bytes += data.space_freed_bytes;
                preview.intended_actions.push(...data.intended_actions);
                preview.skips.push(...data.skips);
                preview.adapter_failures.push(...data.adapter_failures);
            }
            return preview;
        }

        function showCleanupReview(preview, types, returnFocus = document.activeElement) {
            pendingCleanupTypes = types;
            pendingPreviewIds = {...(preview.preview_ids || {})};
            const gigabytes = preview.space_freed_bytes / 1024 ** 3;
            const emptyReview = preview.files_deleted === 0 &&
                preview.intended_actions.length === 0 &&
                preview.skips.length === 0 &&
                preview.adapter_failures.length === 0;
            document.getElementById('reviewSummary').textContent = emptyReview
                ? 'This cleanup review found 0 files. Nothing will be moved. Run a new scan or choose another category.'
                : `${fileCount(preview.files_deleted)}, about ${formatSize(gigabytes)}, would be moved to the Recycle Bin. ` +
                  `${preview.skips.length} skipped, ${preview.adapter_failures.length} failed. ` +
                  'Only the files listed below are removed; anything added since this review is skipped.';
            reviewSection('reviewActions', 'Would remove', preview.intended_actions, path => path);
            reviewSection('reviewSkips', 'Skipped', preview.skips,
                skip => `${skip.path} — ${skip.reason}`);
            reviewSection('reviewFailures', 'Could not be moved', preview.adapter_failures,
                failure => `${failure.path} — ${failure.error}`);
            document.getElementById('confirmCleanupButton').disabled = preview.files_deleted === 0;
            // Remember what opened the review so focus can return there on close.
            reviewReturnFocus = returnFocus;
            document.getElementById('confirmDialog').showModal();
        }

        async function confirmCleanupFor(types) {
            if (cleanupPreviewPending) return;
            if (!types.length) {
                showApiError('Select at least one cleanup category first. No files were changed.');
                return;
            }
            const generation = ++cleanupPreviewGeneration;
            const returnFocus = document.activeElement;
            setCleanupPreviewPending(true);
            try {
                const preview = await requestCleanupPreview(types);
                if (generation !== cleanupPreviewGeneration) return;
                showCleanupReview(preview, types, returnFocus);
            } catch (error) {
                if (generation !== cleanupPreviewGeneration) return;
                showApiError(
                    error.message || 'The cleanup preview could not be built. No files were changed.',
                    error.name === 'CleanupResponseError' ? 'cleanup-response' : 'api',
                    returnFocus
                );
            } finally {
                if (generation === cleanupPreviewGeneration) setCleanupPreviewPending(false);
            }
        }

        // Quick Clean Functions: review first, like the category flow.
        async function quickClean(type) {
            if (!lastScanResults) {
                showSection('storage');
                showApiError('Run a scan first so cleanup knows what is safe to remove. No files were changed.');
                return;
            }
            showSection('cleanup');
            // The API calls the combined operation 'smart'; the quick action says 'all'.
            await confirmCleanupFor([type === 'all' ? 'smart' : type]);
        }

        // Cleanup operations
        async function confirmCleanup() {
            await confirmCleanupFor(selectedCleanupTypes());
        }

        function clearPendingCleanup() {
            pendingCleanupTypes = [];
            pendingPreviewIds = {};
        }

        // Shared by the Cancel button and the dialog's native close event
        // (Escape). Idempotent, so running it twice is harmless.
        function handleReviewClosed() {
            clearPendingCleanup();
            const target = reviewReturnFocus;
            reviewReturnFocus = null;
            if (!target || !document.contains(target)) return;
            // A trigger that is hidden now (a quick-action card after
            // showSection switched to the cleanup section) cannot take
            // focus; fall back to the cleanup section's own review button,
            // then its first enabled category checkbox, so focus lands on a
            // logical control per the APG dialog pattern.
            const isHidden = el => typeof el.getClientRects === 'function' && el.getClientRects().length === 0;
            if (!isHidden(target)) {
                target.focus();
                return;
            }
            const reviewButton = document.getElementById('reviewCleanupButton');
            if (reviewButton && !isHidden(reviewButton)) {
                reviewButton.focus();
                return;
            }
            const firstCheckbox = document.querySelector('#cleanupCategories input[type="checkbox"]:not(:disabled)');
            if (firstCheckbox && !isHidden(firstCheckbox)) {
                firstCheckbox.focus();
                return;
            }
            // Last resort: the cleanup section heading, so focus never stays
            // stranded on a hidden element.
            const heading = document.getElementById('cleanupHeading');
            if (heading && !isHidden(heading)) heading.focus();
        }

        function closeDialog() {
            document.getElementById('confirmDialog').close();
            handleReviewClosed();
        }

        async function executeCleanup() {
            const types = pendingCleanupTypes.slice();
            const previewIds = {...pendingPreviewIds};
            // Close without restoring focus: the scan modal takes focus next.
            reviewReturnFocus = null;
            clearPendingCleanup();
            document.getElementById('confirmDialog').close();
            if (!types.length) return;
            const completedRuns = [];
            let freed = 0;
            for (const type of types) {
                const typeFreed = await performCleanup(type, {
                    deferDisplay: true,
                    previewId: previewIds[type],
                    onResult: data => completedRuns.push(data)
                });
                // An unreadable or failed run must not be converted into a
                // zero and then hidden by an aggregate success screen.
                if (typeFreed === null) return;
                freed += typeFreed;
            }
            // Close without restoring focus: the results heading takes focus next.
            scanReturnFocus = null;
            closeScanModal();
            displayCleanupResults(freed, types.join('+'), completedRuns);
        }

        // Deselect All
        function deselectAll() {
            document.querySelectorAll('#cleanupCategories input[type="checkbox"]').forEach(cb => cb.checked = false);
            document.getElementById('cleanupPreview').classList.add('hidden');
        }

        // ---- Protected paths (exclusion list) ----
        let exclusionsListAvailable = false;
        let exclusionMutationPending = false;
        // Only the newest read or write may render or clean up shared pending
        // and focus state. A write invalidates older reads because its response
        // carries the authoritative protection list.
        let exclusionsOperationGeneration = 0;

        function renderExclusions(paths) {
            const list = document.getElementById('exclusionList');
            list.innerHTML = '';
            if (!paths.length) {
                const empty = document.createElement('li');
                empty.className = 'text-sm text-neutral-500';
                empty.textContent = 'No protected paths yet.';
                list.appendChild(empty);
                exclusionsListAvailable = true;
                return;
            }
            paths.forEach(path => {
                const item = document.createElement('li');
                item.className = 'flex items-center justify-between gap-3 p-3 rounded-lg bg-neutral-50 dark:bg-neutral-900';
                const label = document.createElement('span');
                label.className = 'text-sm truncate min-w-0';
                label.textContent = path; // untrusted path: text, never HTML
                label.title = path;
                const remove = document.createElement('button');
                remove.type = 'button';
                remove.className = 'px-3 py-1 rounded-lg border border-neutral-300 dark:border-neutral-600 text-sm font-semibold hover:bg-neutral-100 dark:hover:bg-neutral-700';
                remove.textContent = 'Unprotect';
                remove.setAttribute('aria-label', `Unprotect ${path}`);
                // dataset is a read-only DOMStringMap on real elements; assigning
                // it wholesale silently fails, leaving the button without its
                // data-action and dead on click. Set the keys individually.
                remove.dataset.action = 'removeExclusion';
                remove.dataset.path = path;
                item.appendChild(label);
                item.appendChild(remove);
                list.appendChild(item);
            });
            exclusionsListAvailable = true;
        }

        function renderExclusionsUnavailable() {
            const list = document.getElementById('exclusionList');
            list.innerHTML = '';
            const item = document.createElement('li');
            item.className = 'text-sm text-neutral-500';
            item.textContent = 'Protected paths are unavailable. No list was loaded.';
            list.appendChild(item);
        }

        async function loadExclusions() {
            const status = document.getElementById('exclusionStatus');
            const list = document.getElementById('exclusionList');
            const retryButton = document.getElementById('retryExclusionsButton');
            // A pending write returns the authoritative paths itself. Do not
            // start a competing read that could resolve after that write.
            if (exclusionMutationPending) return;
            const generation = ++exclusionsOperationGeneration;
            const retryHadFocus = retryButton && document.activeElement === retryButton;
            let loadSucceeded = false;
            // Move focus before hiding a focused Retry control so the pending
            // request never leaves keyboard focus on the body.
            if (retryHadFocus) {
                focusFirstVisible([
                    document.getElementById('exclusionPath'),
                    document.getElementById('cleanupHeading'),
                ]);
            }
            if (retryButton) {
                retryButton.classList.add('hidden');
                retryButton.disabled = true;
            }
            status.textContent = exclusionsListAvailable
                ? 'Refreshing protected paths...'
                : 'Loading protected paths...';
            list.setAttribute('aria-busy', 'true');
            if (!exclusionsListAvailable) {
                list.innerHTML = '<li class="skeleton skeleton-row" aria-hidden="true"></li>'.repeat(3);
            }
            try {
                const response = await fetch(`${API_BASE_URL}/exclusions`);
                if (generation !== exclusionsOperationGeneration) return;
                if (!response.ok) {
                    const detail = await response.json().catch(() => ({}));
                    throw new Error(detail.error || `Could not load protected paths (${response.status}).`);
                }
                let data;
                try {
                    data = await response.json();
                } catch {
                    throw new Error('The protected-path list returned unreadable data.');
                }
                if (generation !== exclusionsOperationGeneration) return;
                // An unreadable success must never become a false empty list:
                // this panel tells the user which paths cleanup will protect.
                if (!data || typeof data !== 'object' || Array.isArray(data) ||
                    !Array.isArray(data.paths) ||
                    data.paths.some(path => typeof path !== 'string' || !path.trim())) {
                    throw new Error('The protected-path list returned an invalid response.');
                }
                renderExclusions(data.paths);
                status.textContent = '';
                loadSucceeded = true;
            } catch (error) {
                if (generation !== exclusionsOperationGeneration) return;
                const detail = error.message || 'Could not load protected paths.';
                status.textContent = `${detail}${exclusionsListAvailable ? ' The list below may be out of date.' : ' No protected-path list is available.'} Use Retry to try again.`;
                if (!exclusionsListAvailable) renderExclusionsUnavailable();
                if (retryButton) {
                    retryButton.disabled = false;
                    retryButton.classList.remove('hidden');
                }
            } finally {
                if (generation === exclusionsOperationGeneration) {
                    list.setAttribute('aria-busy', 'false');
                    // Hiding a focused Retry control must not strand keyboard focus
                    // on the body. Failure returns to Retry; success moves to the
                    // next logical input while preserving anything typed there.
                    if (retryHadFocus) {
                        if (loadSucceeded) {
                            focusFirstVisible([
                                document.getElementById('exclusionPath'),
                                document.getElementById('cleanupHeading'),
                            ]);
                        } else if (retryButton && !retryButton.disabled) {
                            retryButton.focus();
                        }
                    }
                }
            }
        }

        function invalidExclusionMutationResponse(label) {
            const error = new Error(`The protected-path update returned an invalid ${label}. No change was confirmed.`);
            error.name = 'ExclusionMutationResponseError';
            return error;
        }

        function validateExclusionMutationResponse(data, action, path) {
            const expectedStatus = action === 'add' ? 'protected' : 'unprotected';
            if (!data || typeof data !== 'object' || Array.isArray(data) ||
                data.status !== expectedStatus ||
                typeof data.path !== 'string' || !data.path.trim() ||
                typeof path !== 'string' || data.path.trim() !== path.trim() ||
                !Array.isArray(data.paths) ||
                data.paths.some(entry => typeof entry !== 'string' || !entry.trim())) {
                throw invalidExclusionMutationResponse('response');
            }
            return data;
        }

        async function changeExclusion(action, path) {
            const status = document.getElementById('exclusionStatus');
            const form = document.getElementById('exclusionForm');
            const list = document.getElementById('exclusionList');
            const retryButton = document.getElementById('retryExclusionsButton');
            // A second activation must not race the first write or render an
            // older response over a newer safety list.
            if (exclusionMutationPending) return false;
            // The input stays editable during the request. Remember this
            // write's value so its success cannot erase a newer entry.
            const input = action === 'add' ? document.getElementById('exclusionPath') : null;
            const inputValueAtStart = input ? input.value : null;
            const generation = ++exclusionsOperationGeneration;
            const retryWasDisabled = retryButton ? retryButton.disabled : null;
            exclusionMutationPending = true;
            if (form && typeof form.setAttribute === 'function') {
                form.setAttribute('aria-busy', 'true');
            }
            if (list && typeof list.setAttribute === 'function') {
                list.setAttribute('aria-busy', 'true');
            }
            if (retryButton) retryButton.disabled = true;
            status.textContent = `${action === 'add' ? 'Protecting' : 'Unprotecting'} ${path}...`;
            try {
                const response = await fetch(`${API_BASE_URL}/exclusions/${action}`, {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({path: path})
                });
                if (generation !== exclusionsOperationGeneration) return false;
                let data;
                try {
                    data = await response.json();
                } catch {
                    if (generation !== exclusionsOperationGeneration) return false;
                    if (!response.ok) {
                        throw new Error(`Could not update protected paths (${response.status}).`);
                    }
                    throw invalidExclusionMutationResponse('JSON');
                }
                if (generation !== exclusionsOperationGeneration) return false;
                if (!response.ok) {
                    const detail = data && typeof data.error === 'string' ? data.error : '';
                    throw new Error(detail || `Could not update protected paths (${response.status}).`);
                }
                // Validate before touching the rendered list. In particular,
                // a missing paths array must never become a verified empty
                // safety list or clear the typed path as a success.
                validateExclusionMutationResponse(data, action, path);
                renderExclusions(data.paths);
                status.textContent = `${action === 'add' ? 'Protected' : 'Unprotected'} ${path}.`;
                if (action === 'add' && input && input.value === inputValueAtStart) {
                    input.value = '';
                }
                return true;
            } catch (error) {
                if (generation !== exclusionsOperationGeneration) return false;
                const detail = error && error.message ? error.message : 'Could not update protected paths.';
                const responseError = error && error.name === 'ExclusionMutationResponseError';
                // Keep established HTTP/network error text compatible. An
                // unreadable success additionally explains the uncertain list.
                status.textContent = `${detail}${responseError ? (exclusionsListAvailable ? ' The list below may be out of date.' : ' No protected-path list is available.') : ''}`;
                if (!exclusionsListAvailable) renderExclusionsUnavailable();
                return false;
            } finally {
                if (generation === exclusionsOperationGeneration) {
                    exclusionMutationPending = false;
                    if (form && typeof form.removeAttribute === 'function') {
                        form.removeAttribute('aria-busy');
                    }
                    if (list && typeof list.setAttribute === 'function') {
                        list.setAttribute('aria-busy', 'false');
                    }
                    if (retryButton && retryWasDisabled !== null) {
                        retryButton.disabled = retryWasDisabled;
                    }
                }
            }
        }

        async function addExclusion() {
            const input = document.getElementById('exclusionPath');
            const path = input ? input.value.trim() : '';
            if (!path) {
                document.getElementById('exclusionStatus').textContent = 'Enter a path to protect.';
                return;
            }
            await changeExclusion('add', path);
        }

        async function removeExclusion(target) {
            const path = target.dataset.path || '';
            const buttons = [...document.querySelectorAll('#exclusionList button[data-action="removeExclusion"]')];
            const index = buttons.indexOf(target);
            const hadFocus = document.activeElement === target;
            const changed = await changeExclusion('remove', path);
            if (!changed || !hadFocus) return;
            const remaining = [...document.querySelectorAll('#exclusionList button[data-action="removeExclusion"]')];
            const next = remaining[Math.min(Math.max(index, 0), remaining.length - 1)];
            // Keep keyboard users at the same list position, or at the input
            // when the final protected path has been removed.
            focusFirstVisible([
                next,
                document.getElementById('exclusionPath'),
                document.getElementById('cleanupHeading'),
            ]);
        }

        // First-run onboarding: ask what's wrong before scanning, show a payoff
        // preview, ask for the folder late, then one page per core value before
        // the dashboard. Skipping or closing marks it done so it never nags.
        const ONBOARDED_KEY = 'eatupOnboarded';
        const onbGoalCopy = {
            temp: { label: 'Temporary files', big: '--', note: 'shown after your first scan', copy: 'Every temporary file is listed in a review before anything moves to the Recycle Bin.' },
            duplicates: { label: 'Duplicate files', big: '--', note: 'shown after your first scan', copy: 'Review each duplicate group before removing a copy.' },
            large: { label: 'Large files', big: '1 GB+', note: 'files worth a second look', copy: 'Large files are listed with their size and folder before anything moves.' },
            all: { label: 'Smart cleanup', big: '--', note: 'shown after your first scan', copy: 'Review the whole cleanup list in one place before confirming.' },
        };
        const onbValues = [
            { title: 'Storage map', copy: 'Every folder on the drive, sized on one screen. Tap a block to see its category and size.' },
            { title: 'Duplicates and large files', copy: 'Same content under different names, and files over 1 GB, listed for review.' },
            { title: 'Recycle Bin first', copy: 'Every removal goes to the Recycle Bin. Protected paths are skipped in previews and cleanups.' },
        ];
        const ONB_STEPS = ['onbStepGoal', 'onbStepPayoff', 'onbStepWhere', 'onbStepAllSet', 'onbStepValue', 'onbStepFinish'];
        let onbState = { goal: 'all', step: 0, valueIndex: 0 };

        let onbPreviewGeneration = 0;

        async function loadOnbPreview(goal) {
            const generation = ++onbPreviewGeneration;
            try {
                const res = await fetch(`${API_BASE_URL}/scan/latest`);
                if (!res.ok) return;
                const data = await res.json();
                if (!data) return;
                // A newer request (goal change or a reopened dialog) wins; a late
                // response must not replace the payoff for the current goal.
                if (generation !== onbPreviewGeneration || goal !== onbState.goal) return;
                const big = document.getElementById('onbPayoffBig');
                const note = document.getElementById('onbPayoffNote');
                if (!big) return;
                if ((goal === 'temp' || goal === 'all') && typeof data.cleanable_gb === 'number' && data.cleanable_gb > 0) {
                    big.textContent = formatSize(data.cleanable_gb);
                    if (note) note.textContent = 'cleanable from the latest scan';
                } else if (goal === 'duplicates' && typeof data.duplicate_groups === 'number' && data.duplicate_groups > 0) {
                    big.textContent = data.duplicate_groups + ' groups';
                    if (note) note.textContent = 'same content, different names';
                }
            } catch (e) {}
        }

        function fillOnbPayoff(goal) {
            const copy = onbGoalCopy[goal] || onbGoalCopy.all;
            const label = document.getElementById('onbPayoffLabel');
            const big = document.getElementById('onbPayoffBig');
            const note = document.getElementById('onbPayoffNote');
            const text = document.getElementById('onbPayoffCopy');
            if (label) label.textContent = copy.label;
            if (big) big.textContent = copy.big;
            if (note) note.textContent = copy.note;
            if (text) text.textContent = copy.copy;
        }

        function renderOnbValue() {
            const value = onbValues[onbState.valueIndex] || onbValues[0];
            const title = document.getElementById('onbValueTitle');
            const copy = document.getElementById('onbValueCopy');
            const next = document.getElementById('onbValueNext');
            if (title) title.textContent = value.title;
            if (copy) copy.textContent = value.copy;
            if (next) next.textContent = 'Next';
        }

        function onbShow(step) {
            onbState.step = Math.max(0, Math.min(ONB_STEPS.length - 1, step));
            ONB_STEPS.forEach((id, i) => {
                const el = document.getElementById(id);
                if (el && el.classList) el.classList.toggle('hidden', i !== onbState.step);
            });
            const dots = document.querySelectorAll ? document.querySelectorAll('#onbDots .onb-dot') : [];
            if (dots && dots.length) {
                dots.forEach((dot, i) => dot.classList.toggle('active', i === Math.min(i, onbState.step)));
            }
        }

        function openOnboarding() {
            const dialog = document.getElementById('onboardingDialog');
            if (!dialog || typeof dialog.showModal !== 'function') return;
            onbState = { goal: 'all', step: 0, valueIndex: 0 };
            onbPreviewGeneration += 1;
            fillOnbPayoff('all');
            renderOnbValue();
            onbShow(0);
            if (!dialog.open) dialog.showModal();
            loadOnbPreview('all');
        }

        function closeOnboarding(markDone) {
            const dialog = document.getElementById('onboardingDialog');
            if (markDone) {
                try { localStorage.setItem(ONBOARDED_KEY, '1'); } catch (e) {}
            }
            if (dialog && dialog.open) dialog.close();
        }

        function onbChooseGoal(goal) {
            onbState.goal = onbGoalCopy[goal] ? goal : 'all';
            fillOnbPayoff(onbState.goal);
            onbShow(1);
            loadOnbPreview(onbState.goal);
        }

        function onbNext() {
            if (onbState.step === 4 && onbState.valueIndex < onbValues.length - 1) {
                onbState.valueIndex += 1;
                renderOnbValue();
                return;
            }
            onbShow(onbState.step + 1);
        }

        function onbBack() {
            onbShow(onbState.step - 1);
        }

        function onbStart() {
            const input = document.getElementById('onbTarget');
            const target = (input && input.value ? input.value : 'C:').trim() || 'C:';
            closeOnboarding(true);
            const scanInput = document.getElementById('scanTarget');
            if (scanInput) scanInput.value = target;
            openScanModal(target);
        }

        // Initialize
        window.addEventListener('load', () => {
            loadExclusions();
            const exclusionInput = document.getElementById('exclusionPath');
            if (exclusionInput) {
                exclusionInput.addEventListener('keydown', event => {
                    if (event.key === 'Enter') {
                        event.preventDefault();
                        addExclusion();
                    }
                });
            }
            if (!lastScanResults) {
                document.getElementById('cleanupCategories').innerHTML =
                    '<p class="text-sm text-neutral-500 rounded-xl border border-dashed border-neutral-300 dark:border-neutral-700 p-8 text-center">Run a scan from Storage Overview to review cleanup candidates.</p>';
            }
            const storedTheme = localStorage.getItem('theme');
            const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
            if (storedTheme === 'dark' || (!storedTheme && prefersDark)) {
                document.documentElement.classList.add('dark');
            }
            
            reflectThemeState();

            // Setup theme toggle
            const themeToggle = document.getElementById('themeToggle');
            if (themeToggle) {
                themeToggle.addEventListener('click', toggleTheme);
            }
            
            // Setup mobile menu button
            const mobileMenuBtn = document.getElementById('mobileMenuBtn');
            if (mobileMenuBtn) {
                mobileMenuBtn.addEventListener('click', toggleMobileMenu);
            }
            
            // Dynamic category cards are also keyboard and screen-reader accessible
            document.getElementById('cleanupPreview').setAttribute('aria-live', 'polite');

            // Show the first-run onboarding once per browser.
            try {
                if (!localStorage.getItem(ONBOARDED_KEY)) openOnboarding();
            } catch (e) {}
        });

        // Event delegation replaces inline onclick/onchange handlers so a strict
        // Content-Security-Policy can be used without unsafe-inline.
        const actionHandlers = {
            scanDrive: () => openScanModal(),
            startScan: () => scanDrive(),
            cancelScan: () => cancelScan(),
            'show-storage': () => showSection('storage'),
            'show-cleanup': () => showSection('cleanup'),
            'toggle-menu': () => { toggleMobileMenu(); focusMenuButton(); },
            'scan-menu': () => { openScanModal(); toggleMobileMenu(); },
            'storage-menu': () => { showSection('storage'); toggleMobileMenu(); focusMenuButton(); },
            'cleanup-menu': () => { showSection('cleanup'); toggleMobileMenu(); focusMenuButton(); },
            'api-key-menu': () => { openApiKeyDialog(); toggleMobileMenu(); },
            'theme-menu': () => { toggleTheme(); toggleMobileMenu(); focusMenuButton(); },
            'quick-temp': () => quickClean('temp'),
            'quick-duplicates': () => quickClean('duplicates'),
            'quick-large': () => quickClean('large'),
            'quick-all': () => quickClean('all'),
            performCleanup: () => confirmCleanupFor(['smart']),
            deselectAll: () => deselectAll(),
            confirmCleanup: () => confirmCleanup(),
            reload: () => location.reload(),
            closeDialog: () => closeDialog(),
            executeCleanup: () => executeCleanup(),
            addExclusion: () => addExclusion(),
            retryExclusions: () => loadExclusions(),
            removeExclusion: (element) => removeExclusion(element),
            dismissDialog: (element) => closeApiErrorDialog(element.closest('[role="alertdialog"]')),
            saveApiKey: () => saveApiKey(),
            closeApiKeyDialog: () => closeApiKeyDialog(),
            openOnboarding: () => openOnboarding(),
            'onb-skip': () => closeOnboarding(true),
            'onb-goal': (element) => onbChooseGoal(element && element.dataset ? element.dataset.goal : 'all'),
            'onb-next': () => onbNext(),
            'onb-back': () => onbBack(),
            'onb-start': () => onbStart(),
        };

        document.addEventListener('click', event => {
            const target = event.target.closest('[data-action]');
            if (!target) return;
            const handler = actionHandlers[target.dataset.action];
            if (handler) handler(target);
        });

        document.addEventListener('change', event => {
            if (event.target.matches('[data-cleanup-checkbox]')) updateSelection();
        });

        // Native dialog close (Escape key) bypasses closeDialog(): run the same
        // cleanup so no stale preview id survives and focus returns to the trigger.
        const confirmDialogEl = document.getElementById('confirmDialog');
        if (confirmDialogEl) {
            confirmDialogEl.addEventListener('close', handleReviewClosed);
        }

        // The scan modal is a native dialog too. Escape fires cancel, then
        // close: while a scan runs or is starting, queue or send Stop but keep
        // the modal open; while cleanup runs, keep its visible wait until a
        // result or error arrives; otherwise let it close and return focus.
        const scanModalEl = document.getElementById('scanModal');
        if (scanModalEl) {
            scanModalEl.addEventListener('cancel', event => {
                if (scanModalMode === 'cleanup') {
                    // Cleanup has no cancel endpoint. Do not let Escape hide
                    // work that is still running before its result is known.
                    event.preventDefault();
                    const statusText = document.getElementById('scanStatus');
                    if (statusText) {
                        statusText.textContent = 'Cleanup is still running. Wait for the result before closing this window.';
                        if (typeof statusText.focus === 'function') statusText.focus();
                    }
                    return;
                }
                if (activeScanId || scanStartPending) {
                    event.preventDefault();
                    cancelScan();
                }
            });
            scanModalEl.addEventListener('close', handleScanClosed);
        }

        // The API key dialog is a native dialog too: Escape fires close, which
        // returns focus to the key button. Enter in the input saves, matching
        // the old prompt() confirmation key.
        const apiKeyDialogEl = document.getElementById('apiKeyDialog');
        if (apiKeyDialogEl) {
            apiKeyDialogEl.addEventListener('close', handleApiKeyClosed);
        }
        const onbDialogEl = document.getElementById('onboardingDialog');
        if (onbDialogEl) {
            onbDialogEl.addEventListener('close', () => {
                try { localStorage.setItem(ONBOARDED_KEY, '1'); } catch (e) {}
            });
        }
        const apiKeyInputEl = document.getElementById('apiKeyInput');
        if (apiKeyInputEl) {
            apiKeyInputEl.addEventListener('keydown', event => {
                if (event.key === 'Enter') {
                    event.preventDefault();
                    saveApiKey();
                }
            });
        }
