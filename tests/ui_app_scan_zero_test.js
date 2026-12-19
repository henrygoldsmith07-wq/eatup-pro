// A scan whose validated numeric fields are all zero (an empty folder) is a
// real result, not a missing one. The storage totals must render honest zeros
// instead of '--' placeholders, and the Category Distribution panel and the
// details hint must say why they are empty instead of rendering nothing or
// telling the person to select a tile that does not exist.
// Loads the real static/app.js in a VM with a stub DOM and stubbed fetch.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const sourcePath = process.env.EATUP_APP_SOURCE || path.join(__dirname, '..', 'static', 'app.js');
const source = fs.readFileSync(sourcePath, 'utf8');
const html = fs.readFileSync(path.join(__dirname, '..', 'app.html'), 'utf8');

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

function nonzeroPayload() {
    return {
        drive: 'D:/Projects',
        scan_id: 'scan-1',
        scan_date: '2026-12-18T20:00:00',
        total_used_gb: 197,
        total_space_gb: 256,
        utilization_percent: 76.95,
        categories: { Applications: 45, Temporary: 2, Other: 0.5 },
        files_scanned: 42,
        large_files_count: 1,
        large_files: [{ path: 'D:/Projects/big.iso', size_gb: 3.5, age_days: 4 }],
        duplicate_groups: 2,
        duplicate_gb: 4.8,
        temp_files_count: 3,
        temp_gb: 2.3,
        cleanable_gb: 12.1,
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
    return { sandbox, get, calls, appended };
}

(async () => {
    ok(html.includes('Cleanable estimate: <strong class="text-2xl">--</strong>'),
        'the cleanable renderer has a neutral HTML target');
    ok(!html.includes('12.4 GB'), 'the fabricated cleanable placeholder is absent');

    // A fully zeroed but valid scan completes the journey without an error.
    {
        const payload = zeroPayload();
        const { sandbox, get, appended } = run(payload);
        sandbox.openScanModal();
        get('scanTarget').value = 'D:/Empty';
        await sandbox.scanDrive();
        eq(appended.length, 0, 'zeroed scan does not show an error dialog');
        eq(get('scanTarget').value, 'D:/Empty', 'zeroed scan preserves the typed target');
    }

    // Zero totals render as honest zeros, not '--' placeholders. The old
    // falsy checks treated 0 as missing and showed '-- GB used'.
    {
        const payload = zeroPayload();
        const { sandbox, get } = run(payload);
        sandbox.openScanModal();
        get('scanTarget').value = 'D:/Empty';
        await sandbox.scanDrive();
        eq(get('totalUsed').textContent, '0.0 GB used',
            'zero total_used_gb renders as 0.0 GB used, not --');
        eq(get('query:#storageResults .glass-nav p.text-sm').textContent, 'of 0.0 GB total',
            'zero total_space_gb renders as of 0.0 GB total, not --');
        eq(get('query:#storageResults .bg-gradient-to-br p strong').textContent, '0 B',
            'zero cleanable_gb renders as 0 B in the restored target');
    }

    // Non-zero totals still render exactly as before.
    {
        const payload = nonzeroPayload();
        const { sandbox, get } = run(payload);
        sandbox.openScanModal();
        get('scanTarget').value = 'D:/Projects';
        await sandbox.scanDrive();
        eq(get('totalUsed').textContent, '197.0 GB used',
            'non-zero total_used_gb still renders formatted');
        eq(get('query:#storageResults .glass-nav p.text-sm').textContent, 'of 256.0 GB total',
            'non-zero total_space_gb still renders formatted');
        eq(get('query:#storageResults .bg-gradient-to-br p strong').textContent, '12.10 GB',
            'non-zero cleanable_gb renders in the restored target');
    }

    // An empty categories object leaves an explicit empty state in the
    // Category Distribution panel instead of a blank area that reads as
    // broken or still loading.
    {
        const payload = zeroPayload();
        const { sandbox, get } = run(payload);
        sandbox.openScanModal();
        get('scanTarget').value = 'D:/Empty';
        await sandbox.scanDrive();
        const bars = get('categoryBars');
        ok(bars.children.length > 0, 'zero-total category bars append an empty-state element');
        const emptyText = bars.children.map(c => c.textContent).join(' ');
        ok(emptyText.includes('No category data'),
            'empty state explains the scan found no category data');
    }

    // A categories object where every value is zero also gets the empty
    // state, because a 0% bar for every category carries no information.
    {
        const payload = zeroPayload();
        payload.categories = { Applications: 0, Documents: 0 };
        const { sandbox, get } = run(payload);
        sandbox.openScanModal();
        get('scanTarget').value = 'D:/Empty';
        await sandbox.scanDrive();
        const bars = get('categoryBars');
        ok(bars.children.length > 0, 'all-zero category values append an empty-state element');
        const emptyText = bars.children.map(c => c.textContent).join(' ');
        ok(emptyText.includes('No category data'),
            'all-zero values explain there is no category data');
    }

    // Non-zero categories still render their bars and do not show the
    // empty-state message.
    {
        const payload = nonzeroPayload();
        const { sandbox, get } = run(payload);
        sandbox.openScanModal();
        get('scanTarget').value = 'D:/Projects';
        await sandbox.scanDrive();
        const bars = get('categoryBars');
        ok(bars.children.length >= 3, 'non-zero categories render one bar per category');
        const allText = bars.children.map(c => c.textContent + c.innerHTML).join(' ');
        ok(!allText.includes('No category data'),
            'non-zero categories do not show the empty-state message');
    }

    // The details hint under the treemap names the real situation: when
    // there are no tiles it must not tell the person to select one.
    {
        const payload = zeroPayload();
        const { sandbox, get } = run(payload);
        sandbox.openScanModal();
        get('scanTarget').value = 'D:/Empty';
        await sandbox.scanDrive();
        const hint = get('categoryDetails').textContent;
        ok(hint.includes('No storage categories'),
            'empty scan hint says no categories were found');
        ok(!hint.includes('Select a category tile'),
            'empty scan hint does not tell the person to select a missing tile');
    }

    // A scan with categories keeps the original selection hint.
    {
        const payload = nonzeroPayload();
        const { sandbox, get } = run(payload);
        sandbox.openScanModal();
        get('scanTarget').value = 'D:/Projects';
        await sandbox.scanDrive();
        const hint = get('categoryDetails').textContent;
        ok(hint.includes('Select a category tile'),
            'non-empty scan keeps the tile selection hint');
    }

    // The drive heading still names the actual scan target for a zeroed scan.
    {
        const payload = zeroPayload();
        const { sandbox, get } = run(payload);
        sandbox.openScanModal();
        get('scanTarget').value = 'D:/Empty';
        await sandbox.scanDrive();
        eq(get('storageDriveHeading').textContent, 'Usage for D:/Empty',
            'zeroed scan heading names the actual target');
    }

    console.log(`OK - ${passed} checks passed`);
})().catch(err => {
    console.error(err.message);
    process.exit(1);
});
