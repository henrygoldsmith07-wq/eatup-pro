// A successful new scan must not leave the previous scan's selected files and
// estimate visible beside freshly rebuilt, unchecked cleanup categories.
// Loads the real app.js in a VM with a minimal DOM and no network requests.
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
            toggle: (name, force) => {
                if (force === undefined) force = !classes.has(name);
                force ? classes.add(name) : classes.delete(name);
            },
        },
        appendChild(child) { this.children.push(child); },
        setAttribute(name, value) { this.attrs[name] = String(value); },
        removeAttribute(name) { delete this.attrs[name]; },
        addEventListener(type, handler) { this.listeners[type] = handler; },
        focus() { this.focused = true; },
        showModal() { this.open = true; },
        close() { this.open = false; },
        getClientRects() { return [1]; },
        querySelector() { return element(`${this.id}:query`); },
    };
}

function payload(drive, filePath, size) {
    return {
        drive,
        scan_id: drive === 'D:/First' ? 'scan-1' : 'scan-2',
        total_used_gb: 20,
        total_space_gb: 100,
        utilization_percent: 20,
        categories: { Documents: 20 },
        files_scanned: 4,
        large_files_count: 1,
        large_files: [{ path: filePath, size_gb: size, age_days: 2 }],
        duplicate_groups: 0,
        duplicate_gb: 0,
        temp_files_count: 0,
        temp_gb: 0,
        cleanable_gb: size,
    };
}

function run() {
    const nodes = new Map();
    const calls = [];
    const get = id => {
        if (!nodes.has(id)) nodes.set(id, element(id));
        return nodes.get(id);
    };
    const fetchStub = async (url, init) => {
        calls.push({ url, init });
        throw new Error('displayScanResults must not make a network request');
    };
    const sandbox = {
        console,
        location: { protocol: 'http:' },
        sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        localStorage: { getItem: () => null, setItem() {} },
        Headers: class { constructor() {} set() {} },
        setTimeout: fn => { fn(); return 0; },
        alert() { throw new Error('alert() must not be called'); },
    };
    sandbox.window = { fetch: fetchStub, addEventListener() {} };
    sandbox.fetch = (...args) => sandbox.window.fetch(...args);
    sandbox.document = {
        addEventListener() {},
        getElementById: get,
        querySelector: selector => get(`query:${selector}`),
        querySelectorAll: () => [],
        createElement: tag => element(tag),
        body: { appendChild() {} },
        documentElement: { classList: { add() {}, remove() {}, contains() { return false; } } },
        activeElement: null,
        contains: () => true,
    };
    vm.createContext(sandbox);
    vm.runInContext(source, sandbox, { filename: sourcePath });
    return { sandbox, get, calls };
}

(async () => {
    const { sandbox, get, calls } = run();
    await sandbox.displayScanResults(payload('D:/First', 'D:/First/old.iso', 3.5), 'scan-1');

    // Select the old scan's large-file category through the real preview
    // renderer, then type values that a new scan must not erase.
    const oldCheckbox = { closest: () => ({ id: 'large-card' }) };
    sandbox.document.querySelectorAll = selector =>
        selector === '#cleanupCategories input:checked' ? [oldCheckbox] : [];
    sandbox.updateSelection();
    eq(get('cleanupPreview').classList.contains('hidden'), false, 'fixture starts with a visible old preview');
    eq(get('filesList').children.length, 1, 'fixture starts with the old file row');
    eq(get('totalSpace').textContent, '3.50 GB', 'fixture starts with the old estimate');
    get('scanTarget').value = 'D:/Typed target';
    get('exclusionPath').value = 'D:/Typed protection';

    await sandbox.displayScanResults(payload('D:/Second', 'D:/Second/new.iso', 1.25), 'scan-2');

    eq(get('storageDriveHeading').textContent, 'Usage for D:/Second', 'the new scan renders its own target');
    eq(get('cleanupCategories').children.length, 5, 'the new scan rebuilds every cleanup category');
    eq(get('cleanupPreview').classList.contains('hidden'), true, 'the old preview is hidden after new results');
    eq(get('filesList').children.length, 0, 'the old file rows are cleared after new results');
    eq(get('totalSpace').textContent, '0 B', 'the old estimate is reset to a neutral zero');
    eq(get('scanTarget').value, 'D:/Typed target', 'the new scan preserves the typed drive target');
    eq(get('exclusionPath').value, 'D:/Typed protection', 'the new scan preserves protected-path input');
    eq(calls.length, 0, 'rendering a new result makes no cleanup or other network request');

    // The empty reset must not prevent a deliberate new selection from
    // rendering the new scan's own file and estimate.
    const newCheckbox = { closest: () => ({ id: 'large-card' }) };
    sandbox.document.querySelectorAll = selector =>
        selector === '#cleanupCategories input:checked' ? [newCheckbox] : [];
    sandbox.updateSelection();
    eq(get('cleanupPreview').classList.contains('hidden'), false, 'a deliberate new selection reopens the preview');
    eq(get('filesList').children.length, 1, 'the new selection renders one new file row');
    ok(get('filesList').children[0].innerHTML.includes('D:/Second/new.iso'), 'the new row names the new scan file');
    eq(get('totalSpace').textContent, '1.25 GB', 'the new selection computes the new estimate');

    console.log(`app.js new-scan preview reset: ${passed} checks passed`);
})().catch(error => {
    console.error(error);
    process.exit(1);
});
