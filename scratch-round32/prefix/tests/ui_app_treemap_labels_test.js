// UI-level check that every storage treemap tile is labeled by the actual
// scan-API category key, never by its position in a hardcoded list. The
// backend sends 9 categories (cleaner.py CATEGORIES includes 'Temporary'
// at index 7), so a positional 8-name list misnamed the 'Temporary' tile
// as 'Other' in its hover label and aria-label while the tooltip and the
// activation details named 'Temporary'. Screen-reader users heard a
// different category than the one they activated. Labels must follow the
// key in any order or subset, the accessible name must match what
// activation reveals, and a hostile key must stay inert text in innerHTML.
// Loads the real static/app.js in a VM with a stub DOM.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const source = fs.readFileSync(path.join(__dirname, '..', 'static', 'app.js'), 'utf8');

let passed = 0;
function ok(cond, msg) { assert.ok(cond, msg); passed++; }
function eq(actual, expected, msg) { assert.strictEqual(actual, expected, msg); passed++; }

function element(id) {
    const classes = new Set();
    let html = '';
    return {
        id,
        textContent: '',
        value: '',
        // Real browsers remove all children when innerHTML is cleared; the
        // treemap rebuild relies on that between scans.
        get innerHTML() { return html; },
        set innerHTML(v) { html = String(v); if (v === '') this.children = []; },
        title: '',
        tabIndex: -1,
        open: false,
        focused: false,
        disabled: false,
        style: {},
        children: [],
        attrs: {},
        classes,
        listeners: {},
        classList: {
            add: name => classes.add(name),
            remove: name => classes.delete(name),
            contains: name => classes.has(name),
            toggle: (name, on) => { if (on === undefined) on = !classes.has(name); on ? classes.add(name) : classes.delete(name); },
        },
        appendChild(child) { this.children.push(child); },
        setAttribute(name, value) { this.attrs[name] = value; },
        removeAttribute() {},
        addEventListener(type, fn) { this.listeners[type] = fn; },
        focus() { this.focused = true; },
        showModal() { this.open = true; },
        close() { this.open = false; },
        getClientRects() { return [1]; },
        querySelector() { return element('query'); },
    };
}

function run() {
    const nodes = new Map();
    const events = {};
    const get = id => {
        if (!nodes.has(id)) nodes.set(id, element(id));
        return nodes.get(id);
    };
    const store = new Map();
    const sandbox = {
        console,
        location: { protocol: 'http:' },
        sessionStorage: {
            getItem: k => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: k => store.delete(k),
        },
        localStorage: { getItem: () => null, setItem() {} },
        Headers: class { set() {} },
        setTimeout: fn => { fn(); return 0; },
        alert() { throw new Error('alert() must not be called'); },
        prompt() { throw new Error('prompt() must not be called'); },
    };
    sandbox.window = {
        fetch: async () => { throw new Error('no fetch expected'); },
        addEventListener() {},
        alert: sandbox.alert,
        prompt: sandbox.prompt,
    };
    sandbox.fetch = (...args) => sandbox.window.fetch(...args);
    sandbox.document = {
        addEventListener(type, fn) { events[type] = fn; },
        getElementById: get,
        querySelector: () => element('query'),
        querySelectorAll: () => [],
        createElement: tag => element(tag),
        body: { appendChild() {} },
        documentElement: { classList: { add() {}, remove() {} } },
        activeElement: null,
        contains: () => true,
    };
    vm.createContext(sandbox);
    vm.runInContext(source, sandbox, { filename: 'app.js' });
    return { sandbox, get };
}

const BACKEND_CATEGORIES = {
    Applications: 45, Videos: 24, Documents: 18, Images: 8, Music: 3,
    Downloads: 1, System: 1, Temporary: 2, Other: 0.5,
};

function scanPayload(categories) {
    return {
        total_used_gb: 197, total_space_gb: 256, cleanable_gb: 12.1,
        categories,
        temp_files_count: 1247, temp_gb: 2.3,
        duplicate_groups: 89, duplicate_gb: 4.8,
        large_files_count: 23, large_files: [],
    };
}

(async () => {
    // --- Realistic 9-category backend response: every tile named by its key ---
    {
        const { sandbox, get } = run();
        await sandbox.displayScanResults(scanPayload(BACKEND_CATEGORIES), 'scan-1');
        const tiles = get('storageMap').children;
        const keys = Object.keys(BACKEND_CATEGORIES);
        eq(tiles.length, 9, 'one tile per backend category renders');
        keys.forEach((key, i) => {
            const size = BACKEND_CATEGORIES[key];
            const sizeText = sandbox.formatSize(size);
            eq(tiles[i].attrs['aria-label'], `${key}: ${sizeText}. Show category details.`,
                `tile ${i} aria-label names the actual key ${key}`);
            eq(tiles[i].title, `${key}: ${sizeText}`,
                `tile ${i} tooltip names the actual key ${key}`);
            ok(tiles[i].innerHTML.includes(`>${key}<`) || tiles[i].innerHTML.includes(key),
                `tile ${i} hover label shows the actual key ${key}`);
        });
        // The round-13 bug, pinned exactly: index 7 is 'Temporary', not 'Other'.
        ok(tiles[7].attrs['aria-label'].startsWith('Temporary:'), 'index-7 tile is labeled Temporary, not Other');
        ok(!tiles[7].attrs['aria-label'].startsWith('Other:'), 'index-7 tile is not mislabeled Other');
        ok(tiles[8].attrs['aria-label'].startsWith('Other:'), 'index-8 tile is labeled Other');
    }

    // --- The accessible name matches what activation reveals ---
    {
        const { sandbox, get } = run();
        await sandbox.displayScanResults(scanPayload(BACKEND_CATEGORIES), 'scan-2');
        const tiles = get('storageMap').children;
        const keys = Object.keys(BACKEND_CATEGORIES);
        keys.forEach((key, i) => {
            tiles[i].onclick();
            const details = get('categoryDetails').textContent;
            ok(details.startsWith(`${key} files:`), `clicking tile ${i} shows details for ${key}, matching its aria-label`);
            eq(details, `${key} files: ${sandbox.formatSize(BACKEND_CATEGORIES[key])}. This details view only shows storage information. Use the Cleanup screen to review files before anything moves to the Recycle Bin.`,
                `tile ${i} click details text is exact`);
        });
        // Keyboard activation reveals the same category the aria-label names.
        const tempTile = tiles[7];
        tempTile.listeners.keydown({ key: 'Enter', preventDefault() {} });
        ok(get('categoryDetails').textContent.startsWith('Temporary files:'),
            'Enter on the index-7 tile shows Temporary details, matching its aria-label');
        tempTile.listeners.keydown({ key: ' ', preventDefault() {} });
        ok(get('categoryDetails').textContent.startsWith('Temporary files:'),
            'Space on the index-7 tile shows Temporary details, matching its aria-label');
    }

    // --- Labels follow the key in any order or subset, not the position ---
    {
        const { sandbox, get } = run();
        await sandbox.displayScanResults(scanPayload({ Temporary: 2, Other: 1 }), 'scan-3');
        const tiles = get('storageMap').children;
        eq(tiles.length, 2, 'subset response renders two tiles');
        ok(tiles[0].attrs['aria-label'].startsWith('Temporary:'), 'Temporary at index 0 is labeled Temporary');
        ok(tiles[1].attrs['aria-label'].startsWith('Other:'), 'Other at index 1 is labeled Other');

        await sandbox.displayScanResults(scanPayload({ Other: 1, Temporary: 2 }), 'scan-4');
        const reversed = get('storageMap').children;
        ok(reversed[0].attrs['aria-label'].startsWith('Other:'), 'reordered: Other at index 0 is labeled Other');
        ok(reversed[1].attrs['aria-label'].startsWith('Temporary:'), 'reordered: Temporary at index 1 is labeled Temporary');
    }

    // --- A hostile key stays inert text in innerHTML; name channels agree ---
    {
        const { sandbox, get } = run();
        const payload = '<img src=x onerror=alert(1)>';
        await sandbox.displayScanResults(scanPayload({ [payload]: 5 }), 'scan-5');
        const tile = get('storageMap').children[0];
        ok(!tile.innerHTML.includes('<img'), 'hostile key never reaches tile innerHTML raw');
        ok(tile.innerHTML.includes('&lt;img src=x onerror=alert(1)&gt;'), 'hostile key is escaped in the hover label');
        eq(tile.attrs['aria-label'], `${payload}: ${sandbox.formatSize(5)}. Show category details.`,
            'aria-label carries the raw key via setAttribute, which is never parsed as HTML');
        eq(tile.title, `${payload}: ${sandbox.formatSize(5)}`, 'tooltip carries the raw key via property assignment');
        tile.onclick();
        eq(get('categoryDetails').textContent, `${payload} files: ${sandbox.formatSize(5)}. This details view only shows storage information. Use the Cleanup screen to review files before anything moves to the Recycle Bin.`,
            'activation details carry the raw key via textContent, which is never parsed as HTML');
    }

    console.log(`app.js treemap labels: ${passed} checks passed`);
})().catch(error => {
    console.error(error);
    process.exit(1);
});
