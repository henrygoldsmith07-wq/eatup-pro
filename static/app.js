// Helper: Sleep utility for async operations
        function sleep(ms) {
            return new Promise(resolve => setTimeout(resolve, ms));
        }
        
        // Shown under the storage map before any category control is activated, and again
        // whenever a new scan replaces the category controls. Keep in sync with the
        // static text of #categoryDetails in app.html.
        const CATEGORY_DETAILS_HINT = 'Select a category tile or a Details button in Category Distribution for storage information. Keyboard users can Tab to a control and press Enter or Space.';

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
            lastScanResults = results;
            const map = document.getElementById('storageMap');
            const colors = ['bg-blue-500', 'bg-green-500', 'bg-purple-500', 'bg-orange-500', 'bg-red-500', 'bg-teal-500', 'bg-indigo-500', 'bg-pink-500'];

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
                barContainer.className = 'mb-6';
                // Category names come from the scan API, so render them as
                // untrusted text, never as markup.
                barContainer.innerHTML = `
                    <div class="flex justify-between mb-2">
                        <div class="flex items-center gap-2">
                            <span class="text-lg">${icon}</span>
                            <span class="font-semibold text-neutral-700 dark:text-neutral-300">${escapeHtml(name)}</span>
                        </div>
                        <span class="text-sm text-neutral-500"><span>${percentage}% (${formatSize(size)})</span> <button type="button" class="category-details-button" aria-label="Show ${escapeHtml(name)} details" title="Show category details">Details</button></span>
                    </div>
                    <div class="w-full bg-neutral-200 dark:bg-neutral-700 rounded-full h-3 overflow-hidden">
                        <div class="bg-brand-500 h-full rounded-full progress-bar"></div>
                    </div>
                `;
                barContainer.querySelector('.progress-bar').style.width = `${percentage}%`;
                const detailsButton = barContainer.querySelector('.category-details-button');
                if (detailsButton) {
                    detailsButton.addEventListener('click', () => showCategoryDetails(name, size));
                }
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
                'This details view only shows storage information. Use the Cleanup screen to review files before anything moves to the Recycle Bin.';
        }
        
        // Prepare cleanup categories based on scan results
        function prepareCleanupCategories() {
            const cleanupSection = document.getElementById('cleanup-section');
            cleanupSection.classList.remove('hidden');

            const results = lastScanResults || {};
            const gb = value => formatSize(value);
            const categories = [
                { id: 'temp', name: 'Temporary Files', icon: '🗑️',
                  count: `${results.temp_files_count ?? 0} files`, size: gb(results.temp_gb) },
                { id: 'duplicates', name: 'Duplicate Files', icon: '🔄',
                  count: `${results.duplicate_groups ?? 0} groups`, size: gb(results.duplicate_gb) },
                { id: 'large', name: 'Large Files (>1GB)', icon: '💾',
                  count: `${results.large_files_count ?? 0} files`, size: 'See results' },
                { id: 'downloads', name: 'Old Downloads', icon: '📥', count: 'Not scanned', size: '-' },
                { id: 'cache', name: 'System Cache', icon: '💰', count: 'Not scanned', size: '-' }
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
                                    <span class="text-2xl" aria-hidden="true">${cat.icon}</span>
                                    <h3 class="font-bold text-lg">${cat.name}</h3>
                                </div>
                                <span class="text-sm text-neutral-500">${escapeHtml(cat.count)} • ${escapeHtml(cat.size)}</span>
                            </div>
                            <p class="text-sm text-neutral-600 dark:text-neutral-400 mt-1">${available ? 'Moved to Recycle Bin after confirmation' : 'Not included in the current scan'}</p>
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
        function toggleMobileMenu() {
            const menu = document.getElementById('mobileMenu');
            const button = document.getElementById('mobileMenuBtn');
            const open = menu.classList.toggle('hidden') === false;
            if (button) {
                button.setAttribute('aria-expanded', String(open));
                button.setAttribute('aria-label', open ? 'Close navigation menu' : 'Open navigation menu');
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
        let scanStopRequested = false;
        let scanReturnFocus = null;
        let scanModalMode = 'scan';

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
            bar.setAttribute('aria-valuetext', '');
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
            // A late close event must not reset a newly opened dialog.
            if (modal && !modal.open) setScanModalMode('scan');
            // If the scan ended while its stop error was open, do not leave
            // that error hidden inside the closed native dialog. Hand it back
            // to the page and keep focus on Dismiss; the queued second close
            // event then has no scan return target that could steal focus.
            const containedError = modal && !modal.open &&
                typeof modal.contains === 'function' && typeof modal.querySelector === 'function'
                ? modal.querySelector('[role="alertdialog"]')
                : null;
            if (containedError && modal.contains(containedError)) {
                document.body.appendChild(containedError);
                containedError.classList.remove('absolute');
                containedError.classList.add('fixed');
                const message = containedError.querySelector('#apiErrorMessage');
                const help = message && message.nextElementSibling;
                if (help) help.textContent = 'The scan dialog closed. Dismiss this message to continue. No files were changed.';
                scanReturnFocus = null;
                const dismissButton = containedError.querySelector('button');
                if (dismissButton) dismissButton.focus();
                return;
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
            const modal = document.getElementById('scanModal');
            if (modal.open) modal.close();
            handleScanClosed();
        }

        function setScanRunning(running) {
            const cancelButton = document.getElementById('cancelScanButton');
            const startButton = document.getElementById('startScanButton');
            const cleanup = scanModalMode === 'cleanup';
            if (cancelButton) cancelButton.classList.toggle('hidden', cleanup || !running);
            if (startButton) startButton.classList.toggle('hidden', cleanup || running);
            const bar = document.getElementById('scanProgress');
            bar.classList.toggle('progress-indeterminate', running);
            if (!running) bar.removeAttribute('aria-valuetext');
        }

        async function cancelScan() {
            const cancelButton = document.getElementById('cancelScanButton');
            const statusText = document.getElementById('scanStatus');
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
            if (cancelButton) cancelButton.disabled = true;
            statusText.textContent = 'Stopping scan...';
            try {
                const response = await fetch(`${API_BASE_URL}/scan/cancel/${encodeURIComponent(scanId)}`, {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: '{}'
                });
                if (!response.ok) {
                    const detail = await response.json().catch(() => ({}));
                    throw new Error(detail.error || `Stop failed (${response.status})`);
                }
                statusText.textContent = 'Stop requested. Finishing current file...';
            } catch (error) {
                // A failed request is not a cancelled scan. Leave the current
                // scan and its typed target alone, and make the visible Stop
                // control usable for a retry instead of stranding it disabled.
                if (activeScanId === scanId) {
                    if (cancelButton) cancelButton.disabled = false;
                    statusText.textContent = 'Stop request failed. Try again or wait for the scan to finish.';
                }
                showApiError(error.message || 'The scan could not be stopped.', 'scan-cancel');
            }
        }

        document.addEventListener('keydown', event => {
            if (event.key !== 'Escape') return;
            // The phone menu is a plain div, so give its own keyboard path
            // the same Escape behavior as the native dialogs. Limit this to
            // events from the menu or its toggle: Escape elsewhere must keep
            // the established dialog and page behavior untouched.
            const menu = document.getElementById('mobileMenu');
            const menuButton = document.getElementById('mobileMenuBtn');
            const target = event.target;
            const fromMenu = target && (
                target === menuButton ||
                (typeof target.closest === 'function' && target.closest('#mobileMenu, #mobileMenuBtn'))
            );
            if (menu && !menu.classList.contains('hidden') && fromMenu) {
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
            if (Number.isFinite(numeric)) bar.setAttribute('aria-valuenow', String(numeric));
        }

        function formatSize(gb) {
            const bytes = (gb || 0) * 1024 ** 3;
            if (bytes === 0) return '0 B';
            if (bytes < 1024) return `${bytes.toFixed(0)} B`;
            if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(0)} KB`;
            if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
            return `${gb.toFixed(2)} GB`;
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
            const scanCancelError = kind === 'scan-cancel';
            const cleanupResponseError = kind === 'cleanup-response';
            const cleanupRunResponseError = kind === 'cleanup-run-response';
            const cleanupRunError = kind === 'cleanup-run' || cleanupRunResponseError;
            const title = scanResponseError
                ? 'Scan results could not be read'
                : scanCancelError
                    ? 'Scan could not be stopped'
                    : cleanupResponseError
                        ? 'Cleanup review could not be read'
                        : cleanupRunResponseError
                            ? 'Cleanup result could not be read'
                            : cleanupRunError ? 'Cleanup could not be completed' : 'Unable to reach the API';
            const help = scanResponseError
                ? 'Run the scan again. No files were changed.'
                : scanCancelError
                    ? 'Try Stop scan again or wait for the current scan to finish. No files were changed.'
                    : cleanupResponseError
                        ? 'Run a new scan and review again. No files were changed.'
                        : cleanupRunError
                            ? 'Check the Recycle Bin and run a new scan before trying again.'
                            : 'Run <code>python api_server.py</code> and reload this page. No files were changed.';
            const dialog = document.createElement('div');
            const scanModal = document.getElementById('scanModal');
            // A native modal makes everything outside it inert and covers it
            // with the top layer. Keep a stop error inside that active dialog
            // so its Dismiss control is visible and keyboard-operable.
            const insideScanModal = !!(scanCancelError && scanModal && scanModal.open);
            dialog.className = `${insideScanModal ? 'absolute' : 'fixed'} inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-6`;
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
            if (insideScanModal) scanModal.appendChild(dialog);
            else document.body.appendChild(dialog);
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
            if (scanStartPending || activeScanId) return;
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
                        setTimeout(closeScanModal, 700);
                        return;
                    }
                    if (statusData.status === 'failed') {
                        throw new Error(statusData.message || 'The scan failed. Run the scan again.');
                    }
                    if (statusData.status === 'complete') {
                        setScanRunning(false);
                        setProgress('100%');
                        statusText.textContent = 'Scan complete. Loading results...';
                        const resultsResponse = await fetch(`${API_BASE_URL}/scan/results/${encodeURIComponent(activeScanId)}`);
                        if (!resultsResponse.ok) {
                            throw new Error('Scan finished but its results are no longer available. Run a new scan.');
                        }
                        const scanResults = await readScanResponseJson(resultsResponse, 'results JSON');
                        validateScanResults(scanResults);
                        await displayScanResults(scanResults, activeScanId);
                        activeScanId = null;
                        setTimeout(closeScanModal, 500);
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
                setScanRunning(false);
            }
        }

        // Populate Storage Data
        function populateStorageData() {
            const map = document.getElementById('storageMap');
            const categories = ['Applications', 'Videos', 'Documents', 'Images', 'Music', 'Downloads', 'System', 'Other'];
            const colors = ['bg-blue-500', 'bg-green-500', 'bg-purple-500', 'bg-orange-500', 'bg-red-500', 'bg-teal-500', 'bg-indigo-500', 'bg-pink-500'];
            const sizes = [45, 24, 18, 8, 3, 1, 1, 0];
            
            map.innerHTML = '';
            const totalSize = sizes.reduce((a, b) => a + b, 0);
            
            categories.forEach((cat, i) => {
                const size = sizes[i];
                const colSpan = Math.max(1, Math.floor(size / 5));
                const rowSpan = Math.max(1, Math.floor(size / 10));
                
                const div = document.createElement('div');
                div.className = `${colors[i]} rounded-lg treemap-item relative`;
                div.style.gridColumn = `span ${colSpan}`;
                div.style.gridRow = `span ${rowSpan}`;
                div.innerHTML = `<div class="absolute inset-0 flex items-center justify-center text-white font-bold text-sm opacity-0 group-hover:opacity-100 transition-opacity">${cat}</div>`;
                map.appendChild(div);
            });
            
            document.getElementById('totalUsed').textContent = '197 GB used';
        }

        // Render Cleanup Categories
        function renderCleanupCategories() {
            const categories = [
                { id: 'temp', name: 'Temporary Files', icon: '🗑️', count: 1247, size: '2.3 GB', selected: true },
                { id: 'duplicates', name: 'Duplicate Files', icon: '🔄', count: 89, size: '4.8 GB', selected: true },
                { id: 'large', name: 'Large Files (>1GB)', icon: '💾', count: 23, size: '12.1 GB', selected: false },
                { id: 'downloads', name: 'Old Downloads', icon: '📥', count: 156, size: '1.2 GB', selected: false },
                { id: 'cache', name: 'System Cache', icon: '💰', count: 2341, size: '890 MB', selected: false }
            ];
            
            const container = document.getElementById('cleanupCategories');
            container.innerHTML = '';
            
            categories.forEach(cat => {
                const card = document.createElement('div');
                card.className = 'bg-white dark:bg-neutral-800 rounded-xl p-6 file-card cursor-pointer border-2 border-transparent hover:border-brand-500';
                card.onclick = () => toggleSelection(cat.id);
                card.id = cat.id + '-card';
                
                const isChecked = cat.selected ? 'checked' : '';
                
                card.innerHTML = `
                    <div class="flex items-start gap-4">
                        <input type="checkbox" data-cleanup-checkbox class="mt-1 w-5 h-5 rounded border-gray-300 text-brand-500 focus:ring-brand-500" ${isChecked}>
                        <div class="flex-1">
                            <div class="flex items-center justify-between">
                                <div class="flex items-center gap-3">
                                    <span class="text-2xl">${cat.icon}</span>
                                    <h3 class="font-bold text-lg">${cat.name}</h3>
                                </div>
                                <span class="text-sm text-neutral-500">${cat.count} files • ${cat.size}</span>
                            </div>
                            <p class="text-sm text-neutral-600 dark:text-neutral-400 mt-1">Safe to remove • Goes to Recycle Bin</p>
                        </div>
                    </div>
                `;
                container.appendChild(card);
            });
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
                    throw new Error(`Cleanup failed: ${response.statusText}`);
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
                        summary.textContent = `${movedCount} file(s) moved to the Recycle Bin; ${skipCount} skipped; ${failureCount} could not be moved.`;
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
                if (intro) intro.textContent = `${movedCount} file(s) moved, but no measurable space was freed.`;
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
                if (intro) intro.textContent = `${movedCount} file(s) moved; ${failureCount} could not be moved.`;
                if (message) message.textContent = 'Check the Recycle Bin and review the failures below before trying again.';
                if (amount) amount.textContent = `${spaceFreedGB.toFixed(1)} GB`;
            } else if (skipCount > 0) {
                if (title) title.textContent = 'Cleanup finished with skips';
                if (intro) intro.textContent = `${movedCount} file(s) moved; ${skipCount} skipped.`;
                if (message) message.textContent = 'Review the skipped files below. Your disk has more breathing room now.';
                if (amount) amount.textContent = `${spaceFreedGB.toFixed(1)} GB`;
            } else {
                if (title) title.textContent = 'Cleanup Complete!';
                if (intro) intro.textContent = 'Successfully freed up space on your drive';
                if (message) message.textContent = 'Your disk has more breathing room now!';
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

        function validateCleanupPreviewResponse(data) {
            if (!data || typeof data !== 'object' || Array.isArray(data)) {
                throw invalidCleanupPreviewResponse('response');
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
                const data = await response.json();
                validateCleanupPreviewResponse(data);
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
            document.getElementById('reviewSummary').textContent =
                `${preview.files_deleted} file(s), about ${formatSize(gigabytes)}, would be moved to the Recycle Bin. ` +
                `${preview.skips.length} skipped, ${preview.adapter_failures.length} adapter failure(s). ` +
                'Only the files listed below are removed; anything added since this review is skipped.';
            reviewSection('reviewActions', 'Would remove', preview.intended_actions, path => path);
            reviewSection('reviewSkips', 'Skipped: changed since scan or ambiguous', preview.skips,
                skip => `${skip.path} — ${skip.reason}`);
            reviewSection('reviewFailures', 'Adapter failures', preview.adapter_failures,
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
            const returnFocus = document.activeElement;
            setCleanupPreviewPending(true);
            try {
                showCleanupReview(await requestCleanupPreview(types), types, returnFocus);
            } catch (error) {
                showApiError(
                    error.message || 'The cleanup preview could not be built. No files were changed.',
                    error.name === 'CleanupResponseError' ? 'cleanup-response' : 'api',
                    returnFocus
                );
            } finally {
                setCleanupPreviewPending(false);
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
        function renderExclusions(paths) {
            const list = document.getElementById('exclusionList');
            list.innerHTML = '';
            if (!paths.length) {
                const empty = document.createElement('li');
                empty.className = 'text-sm text-neutral-500';
                empty.textContent = 'No protected paths yet.';
                list.appendChild(empty);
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
        }

        async function loadExclusions() {
            const status = document.getElementById('exclusionStatus');
            try {
                const response = await fetch(`${API_BASE_URL}/exclusions`);
                if (!response.ok) {
                    const detail = await response.json().catch(() => ({}));
                    throw new Error(detail.error || `Could not load protected paths (${response.status}).`);
                }
                const data = await response.json();
                renderExclusions(data.paths || []);
                status.textContent = '';
            } catch (error) {
                status.textContent = error.message || 'Could not load protected paths.';
            }
        }

        async function changeExclusion(action, path) {
            const status = document.getElementById('exclusionStatus');
            try {
                const response = await fetch(`${API_BASE_URL}/exclusions/${action}`, {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({path: path})
                });
                const data = await response.json().catch(() => ({}));
                if (!response.ok) {
                    throw new Error(data.error || `Could not update protected paths (${response.status}).`);
                }
                renderExclusions(data.paths || []);
                status.textContent = `${action === 'add' ? 'Protected' : 'Unprotected'} ${data.path || path}.`;
                if (action === 'add') {
                    const input = document.getElementById('exclusionPath');
                    if (input) input.value = '';
                }
                return true;
            } catch (error) {
                status.textContent = error.message || 'Could not update protected paths.';
                return false;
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
            removeExclusion: (element) => removeExclusion(element),
            dismissDialog: (element) => closeApiErrorDialog(element.closest('[role="alertdialog"]')),
            saveApiKey: () => saveApiKey(),
            closeApiKeyDialog: () => closeApiKeyDialog(),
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
        const apiKeyInputEl = document.getElementById('apiKeyInput');
        if (apiKeyInputEl) {
            apiKeyInputEl.addEventListener('keydown', event => {
                if (event.key === 'Enter') {
                    event.preventDefault();
                    saveApiKey();
                }
            });
        }
