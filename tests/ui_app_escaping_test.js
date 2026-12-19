// UI-level check that scan-API-derived strings are rendered as text, never
// as markup. Category names reach the distribution bars' innerHTML and the
// count/size lines reach the cleanup cards' innerHTML, so both must be
// escaped; legitimate names and counts must render unchanged, and an empty
// or zeroed scan must not crash the render. Tile title/aria-label are set
// via property/setAttribute, which a browser never parses as HTML, so only
// innerHTML sinks are asserted here.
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

function collectHTML(el, out = []) {
    if (typeof el.innerHTML === 'string' && el.innerHTML) out.push(el.innerHTML);
    for (const child of el.children || []) collectHTML(child, out);
    return out;
}

(async () => {
    // --- Hostile scan payloads are escaped at every innerHTML sink ---
    {
        const { sandbox, get } = run();
        const namePayload = '<img src=x onerror=alert(1)>';
        const scriptPayload = 'Videos"><script>alert(2)</script>';
        const countPayload = '"><img src=x onerror=alert(3)>';
        await sandbox.displayScanResults({
            total_used_gb: 197, total_space_gb: 256, cleanable_gb: 12.1,
            categories: { Applications: 45, [namePayload]: 24, [scriptPayload]: 18 },
            temp_files_count: countPayload,
            temp_gb: 2.3,
            duplicate_groups: 89,
            duplicate_gb: 4.8,
            large_files_count: 23,
            large_files: [],
        }, 'scan-1');

        const barsHTML = collectHTML(get('categoryBars')).join('\n');
        ok(!barsHTML.includes(namePayload), 'bar labels never contain the raw name payload');
        ok(!barsHTML.includes('<script>alert(2)</script>'), 'bar labels never contain a raw script payload');
        ok(barsHTML.includes('&lt;img src=x onerror=alert(1)&gt;'), 'bar labels show the escaped name as text');
        ok(barsHTML.includes('&lt;script&gt;alert(2)&lt;/script&gt;'), 'script payload is escaped in bar labels');
        ok(barsHTML.includes('>Applications<'), 'legitimate category names still render unchanged');

        const cardsHTML = collectHTML(get('cleanupCategories')).join('\n');
        ok(!cardsHTML.includes(countPayload), 'cleanup cards never contain the raw count payload');
        ok(!cardsHTML.includes('<img src=x onerror=alert(3)>'), 'no raw img payload in cleanup cards');
        ok(cardsHTML.includes('&quot;&gt;&lt;img src=x onerror=alert(3)&gt;'), 'count payload is escaped in cleanup cards');
        ok(cardsHTML.includes('89 groups'), 'legitimate counts still render unchanged');
        ok(cardsHTML.includes('Not scanned'), 'unscanned categories still render unchanged');

        // No rendered element anywhere carries a raw payload in its HTML.
        const sweep = [
            ...collectHTML(get('storageMap')),
            ...collectHTML(get('categoryBars')),
            ...collectHTML(get('cleanupCategories')),
        ].join('\n');
        ok(!sweep.includes('<img'), 'no raw img payload anywhere in rendered HTML');
        ok(!sweep.includes('<script'), 'no raw script payload anywhere in rendered HTML');

        eq(get('storageMap').children.length, 3, 'one treemap tile per category still renders');
    }

    // --- Empty and zeroed scans render an honest empty state, not harmful markup ---
    {
        const { sandbox, get } = run();
        await sandbox.displayScanResults({
            total_used_gb: 0, total_space_gb: 256, cleanable_gb: 0,
            categories: {},
            temp_files_count: 0, temp_gb: 0,
            duplicate_groups: 0, duplicate_gb: 0,
            large_files_count: 0, large_files: [],
        }, 'scan-2');
        // Empty categories render one plain-text empty-state paragraph, not
        // zero children (a blank panel reads as broken) and not bars.
        eq(get('categoryBars').children.length, 1, 'empty categories render one empty-state message');
        const emptyHTML = collectHTML(get('categoryBars')).join('\n');
        ok(!emptyHTML.includes('<img'), 'empty state contains no raw img payload');
        ok(!emptyHTML.includes('<script'), 'empty state contains no raw script payload');
        eq(get('storageMap').children.length, 0, 'empty categories render no tiles');
        eq(get('cleanupCategories').children.length, 5, 'cleanup cards still render with zero counts');

        await sandbox.displayScanResults({
            total_used_gb: 0, total_space_gb: 256, cleanable_gb: 0,
            categories: { Applications: 0 },
            temp_files_count: 0, temp_gb: 0,
            duplicate_groups: 0, duplicate_gb: 0,
            large_files_count: 0, large_files: [],
        }, 'scan-3');
        eq(get('categoryBars').children.length, 1, 'all-zero categories render one empty-state message and do not crash');
    }

    console.log(`app.js escaping: ${passed} checks passed`);
})().catch(error => {
    console.error(error);
    process.exit(1);
});
