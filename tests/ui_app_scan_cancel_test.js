// Focused regression for a failed Stop scan request. The first request fails,
// the visible control must become usable again, and a retry must succeed without
// changing the typed target or starting a cleanup. Loads the real static/app.js.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const sourcePath = process.env.EATUP_APP_SOURCE || path.join(__dirname, '..', 'static', 'app.js');
const source = fs.readFileSync(sourcePath, 'utf8');
let passed = 0;
function eq(actual, expected, message) { assert.strictEqual(actual, expected, message); passed++; }
function ok(condition, message) { assert.ok(condition, message); passed++; }

function element(id) {
    const classes = new Set();
    let html = '';
    return {
        id,
        textContent: '',
        value: '',
        title: '',
        open: false,
        focused: false,
        disabled: false,
        style: {},
        children: [],
        attrs: {},
        listeners: {},
        classes,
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

function run() {
    const nodes = new Map();
    const events = {};
    const calls = [];
    const appended = [];
    let cancelCalls = 0;
    const get = id => {
        if (!nodes.has(id)) nodes.set(id, element(id));
        return nodes.get(id);
    };
    const fetchStub = async (url, init) => {
        calls.push({ url, init });
        if (url.includes('/scan/cancel/')) {
            cancelCalls += 1;
            if (cancelCalls === 1) {
                return { ok: false, status: 503, json: async () => ({ error: 'Stop temporarily unavailable' }) };
            }
            return { ok: true, status: 200, json: async () => ({ status: 'cancelling', scan_id: 'scan-1' }) };
        }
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
        querySelectorAll: () => [],
        createElement: tag => element(tag),
        body: { appendChild(el) { appended.push(el); } },
        documentElement: { classList: { add() {}, remove() {}, contains() { return false; } } },
        activeElement: null,
        contains: () => true,
    };
    vm.createContext(sandbox);
    vm.runInContext(source, sandbox, { filename: sourcePath });
    return { sandbox, get, calls, appended, cancelCalls: () => cancelCalls };
}

(async () => {
    const { sandbox, get, calls, appended, cancelCalls } = run();
    sandbox.openScanModal();
    get('scanTarget').value = 'D:/Projects';
    // Put the real module in its running state without doing a disk scan.
    vm.runInContext('activeScanId = "scan-1"', sandbox);
    sandbox.setScanRunning(true);
    get('cancelScanButton').focus();

    await sandbox.cancelScan();
    eq(cancelCalls(), 1, 'the first stop request is made');
    eq(get('cancelScanButton').disabled, false, 'a failed stop re-enables the visible Stop button');
    eq(get('scanStatus').textContent, 'Stop request failed. Try again or wait for the scan to finish.', 'the failed stop has an honest retry state');
    eq(get('scanTarget').value, 'D:/Projects', 'the failed stop preserves the typed target');
    eq(get('scanModal').open, true, 'the scan dialog stays open with the retry status');
    eq(get('scanModal').children.filter(child => child.attrs.role === 'alertdialog').length, 0, 'the failed stop does not nest a dialog inside the scan dialog');
    eq(appended.length, 0, 'the failed stop uses the inline status instead of a second modal layer');
    ok(!calls.some(call => call.url.includes('/cleanup/')), 'a failed stop never starts cleanup');

    await sandbox.cancelScan();
    eq(cancelCalls(), 2, 'the user can retry the stop request');
    eq(get('scanStatus').textContent, 'Stop requested. Finishing current file...', 'a successful retry restores the stopping state');
    eq(get('cancelScanButton').disabled, true, 'a successful retry prevents duplicate stop requests');
    eq(get('scanTarget').value, 'D:/Projects', 'the successful retry still preserves the typed target');
    eq(get('scanModal').children.filter(child => child.attrs.role === 'alertdialog').length, 0, 'a successful retry adds no dialog layer');

    console.log(`app.js scan cancellation recovery: ${passed} checks passed`);
})().catch(error => {
    console.error(error);
    process.exit(1);
});
