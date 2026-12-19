// Reproduction: a scan whose validated numeric fields are all zero (an empty
// folder) must render honest zeros, not '--' placeholders, and the Category
// Distribution panel must say why it is empty instead of rendering nothing.
// Run against the pre-fix source: EATUP_APP_SOURCE=scratch-round36/app-before.js node scratch-round36/repro-zero.js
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

function zeroPayload() {
    return {
        drive: 'D:/Empty',
        scan_id: 'scan-zero',
        scan_date: '2026-12-19T02:00:00',
        total_used_gb: 0,
        total_space_gb: 0,
        utilization_percent: 0,
        categories: {},
        files_scanned: 0,
        large_files_count: 0,
        large_files: [],
        duplicate_groups: 0,
        duplicate_gb: 0,
        temp_files_count: 0,
        temp_gb: 0,
        cleanable_gb: 0,
    };
}

function run(payload) {
    const nodes = new Map();
    const events = {};
    const appended = [];
    const calls = [];
    const get = id => {
        if (!nodes.has(id)) nodes.set(id, element(id));
        return nodes.get(id);
    };
    const response = body => ({ ok: true, status: 200, json: async () => body });
    const fetchStub = async (url, init) => {
        calls.push({ url, body: JSON.parse((init && init.body) || '{}') });
        if (url.includes('/scan/start')) return response({ scan_id: 'scan-zero' });
        if (url.includes('/scan/status/')) return response({ status: 'complete', phase: 'saving', files_scanned: 0 });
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
    return { sandbox, get, calls, appended };
}

(async () => {
    // A fully zeroed but valid scan (empty folder) completes the journey.
    const payload = zeroPayload();
    const { sandbox, get, appended } = run(payload);
    sandbox.openScanModal();
    get('scanTarget').value = 'D:/Empty';
    await sandbox.scanDrive();

    eq(appended.length, 0, 'zeroed scan does not show an error dialog');

    // BUG 1: totalUsed shows '-- GB used' instead of '0.0 GB used' because
    // the falsy check `results.total_used_gb ? ... : '--'` treats 0 as missing.
    const totalUsed = get('totalUsed').textContent;
    console.log(`  totalUsed textContent: ${JSON.stringify(totalUsed)}`);
    eq(totalUsed, '0.0 GB used', 'zero total_used_gb renders as 0.0 GB used, not --');

    // BUG 2: the 'of X GB total' line keeps its '--' placeholder because
    // `if (ofTotal && results.total_space_gb)` skips zero.
    const ofTotal = get('query:#storageResults .glass-nav p.text-sm').textContent;
    console.log(`  ofTotal textContent: ${JSON.stringify(ofTotal)}`);
    eq(ofTotal, 'of 0.0 GB total', 'zero total_space_gb renders as of 0.0 GB total, not --');

    // BUG 3: renderCategoryBars returns early on total===0, leaving the
    // Category Distribution panel completely empty with no explanation.
    const bars = get('categoryBars');
    console.log(`  categoryBars children: ${bars.children.length}, innerHTML: ${JSON.stringify(bars.innerHTML)}`);
    ok(bars.children.length > 0 || bars.innerHTML.length > 0,
        'zero-total category bars show an explicit empty-state message, not a blank panel');

    // The treemap should also not leave the hint telling the user to select
    // a tile when there are no tiles to select.
    const details = get('categoryDetails').textContent;
    console.log(`  categoryDetails: ${JSON.stringify(details)}`);

    console.log(`\nAll ${passed} reproduction checks passed (bug is FIXED).`);
})().catch(err => {
    console.error(`REPRODUCTION CONFIRMED BUG: ${err.message}`);
    process.exit(1);
});
