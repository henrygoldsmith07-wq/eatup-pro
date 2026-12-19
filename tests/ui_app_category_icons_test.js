// Category bar icons must belong to the category NAME, never to the array
// position of the entry in the scan payload. The backend category set and
// order can differ from any hardcoded list (the live backend also returns
// Temporary, which the old positional icon list did not include), so a
// positional icon pairs the wrong symbol with the wrong name. Unknown names
// fall back to the box icon used for Other, the catch-all meaning.
// Loads the real static/app.js in a VM with a stub DOM and stubbed fetch.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const sourcePath = process.env.EATUP_APP_SOURCE || path.join(__dirname, '..', 'static', 'app.js');
const source = fs.readFileSync(sourcePath, 'utf8');

let passed = 0;
function ok(condition, message) { assert.ok(condition, message); passed++; }
function eq(actual, expected, message) { assert.strictEqual(actual, expected, message); passed++; }

function element(id) {
    const classes = new Set();
    let html = '';
    return {
        id,
        textContent: '',
        value: '',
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
        get innerHTML() { return html; },
        set innerHTML(value) { html = String(value); if (value === '') this.children = []; },
        classList: {
            add: name => classes.add(name),
            remove: name => classes.delete(name),
            contains: name => classes.has(name),
            toggle: (name, on) => { if (on === undefined) on = !classes.has(name); on ? classes.add(name) : classes.delete(name); },
        },
        appendChild(child) { this.children.push(child); },
        setAttribute(name, value) { this.attrs[name] = String(value); },
        removeAttribute(name) { delete this.attrs[name]; },
        addEventListener(type, fn) { this.listeners[type] = fn; },
        focus() { this.focused = true; },
        showModal() { this.open = true; },
        close() { this.open = false; },
        getClientRects() { return [1]; },
        querySelector() { return element('query'); },
    };
}

function payloadWith(categories) {
    return {
        drive: 'C:',
        scan_id: 'scan-icons',
        scan_date: '2026-12-19T02:00:00',
        total_used_gb: 197.5,
        total_space_gb: 476.9,
        utilization_percent: 41.4,
        categories,
        files_scanned: 42,
        large_files_count: 0,
        large_files: [],
        duplicate_groups: 0,
        duplicate_gb: 0,
        temp_files_count: 0,
        temp_gb: 0,
        cleanable_gb: 12.1,
    };
}

function run(payload) {
    const nodes = new Map();
    const events = {};
    const appended = [];
    const get = id => {
        if (!nodes.has(id)) nodes.set(id, element(id));
        return nodes.get(id);
    };
    const response = body => ({ ok: true, status: 200, json: async () => body });
    const fetchStub = async url => {
        if (url.includes('/scan/start')) return response({ scan_id: payload.scan_id });
        if (url.includes('/scan/status/')) return response({ status: 'complete', phase: 'saving', files_scanned: payload.files_scanned });
        if (url.includes('/scan/results/')) return response(payload);
        throw new Error('Unexpected fetch: ' + url);
    };
    const store = new Map();
    const sandbox = {
        console,
        location: { protocol: 'http:' },
        sessionStorage: {
            getItem: key => (store.has(key) ? store.get(key) : null),
            setItem: (key, value) => store.set(key, String(value)),
            removeItem: key => store.delete(key),
        },
        localStorage: { getItem: () => null, setItem() {} },
        Headers: class { constructor() {} set() {} },
        setTimeout: fn => { fn(); return 0; },
        alert() { throw new Error('alert() must not be called'); },
    };
    sandbox.window = { fetch: fetchStub, addEventListener() {} };
    sandbox.fetch = (...args) => sandbox.window.fetch(...args);
    sandbox.document = {
        addEventListener(type, fn) { events[type] = fn; },
        getElementById: get,
        querySelector: selector => get('query:' + selector),
        querySelectorAll: selector => selector === '[role="alertdialog"]' ? appended : [],
        createElement: tag => element(tag),
        body: { appendChild(el) { appended.push(el); } },
        documentElement: { classList: { add() {}, remove() {}, contains() { return false; } } },
        activeElement: null,
        contains: () => true,
    };
    vm.createContext(sandbox);
    vm.runInContext(source, sandbox, { filename: sourcePath });
    return { sandbox, get, appended };
}

// Extract the (icon, name) pair rendered in one category bar. The icon span
// immediately precedes the name span in the bar template.
const PAIR_RE = /<span class="text-lg">([\s\S]+?)<\/span>\s*<span class="font-semibold[^"]*">([\s\S]+?)<\/span>/;
function barPairs(get) {
    return get('categoryBars').children.map(child => {
        const match = child.innerHTML.match(PAIR_RE);
        ok(match, 'each category bar renders an icon span followed by a name span');
        return { icon: match[1], name: match[2] };
    });
}

async function scanWith(categories) {
    const payload = payloadWith(categories);
    const { sandbox, get, appended } = run(payload);
    sandbox.openScanModal();
    get('scanTarget').value = 'C:';
    await sandbox.scanDrive();
    eq(appended.length, 0, 'scan with categories completes without an error dialog');
    return get;
}

// The icon each category name must always pair with, wherever the entry
// appears in the payload. Temporary shares the wastebasket the cleanup
// screen already uses for Temporary Files; unknown names fall back to the
// Other box.
const EXPECTED = {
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

(async () => {
    // The full live-backend category set, in the backend's own order
    // (cleaner.py CATEGORIES). The old positional list had only 8 icons, so
    // Temporary inherited the Other box and Other wrapped around to the
    // Applications disc.
    {
        const get = await scanWith({
            'Applications': 45, 'Videos': 30, 'Documents': 20, 'Images': 15,
            'Music': 10, 'Downloads': 8, 'System': 6, 'Temporary': 2, 'Other': 0.5,
        });
        const pairs = barPairs(get);
        eq(pairs.length, 9, 'all nine backend categories render a bar');
        for (const { icon, name } of pairs) {
            eq(icon, EXPECTED[name], `${name} pairs with its own icon, not a positional one`);
        }
    }

    // A reordered subset: position in the payload must not change the icon.
    {
        const get = await scanWith({ 'Music': 5, 'Videos': 10, 'Applications': 1 });
        const pairs = barPairs(get);
        eq(pairs.length, 3, 'subset renders one bar per category');
        eq(pairs[0].name, 'Music', 'first bar is Music');
        eq(pairs[0].icon, '🎵', 'Music keeps the note icon at position 0');
        eq(pairs[1].name, 'Videos', 'second bar is Videos');
        eq(pairs[1].icon, '🎬', 'Videos keeps the clapper icon at position 1');
        eq(pairs[2].name, 'Applications', 'third bar is Applications');
        eq(pairs[2].icon, '💿', 'Applications keeps the disc icon at position 2');
    }

    // An unknown category name falls back to the Other box instead of
    // inheriting whatever icon happens to sit at its array position.
    {
        const get = await scanWith({ 'Games': 3, 'Other': 1 });
        const pairs = barPairs(get);
        eq(pairs.length, 2, 'unknown plus known category both render');
        eq(pairs[0].name, 'Games', 'unknown category name is rendered as text');
        eq(pairs[0].icon, '📦', 'unknown category falls back to the Other box');
        eq(pairs[1].icon, '📦', 'Other keeps the box icon beside the fallback');
    }

    console.log(`PASS: ${path.basename(__filename)} (${passed} checks)`);
})().catch(error => {
    console.error(`FAIL: ${path.basename(__filename)}: ${error.message}`);
    process.exit(1);
});
