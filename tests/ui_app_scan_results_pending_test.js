// Regression for the interval between complete scan status and results rendering.
// Loads the real static/app.js with controlled DOM, fetch, and timers.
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
            toggle: (name, on) => {
                if (on === undefined) on = !classes.has(name);
                on ? classes.add(name) : classes.delete(name);
                return on;
            },
        },
        appendChild(child) { this.children.push(child); },
        setAttribute(name, value) { this.attrs[name] = String(value); },
        removeAttribute(name) { delete this.attrs[name]; },
        addEventListener(type, fn) { this.listeners[type] = fn; },
        focus() { this.focused = true; },
        showModal() { this.open = true; },
        close() { this.open = false; },
        getClientRects() { return [1]; },
        contains(child) { return this.children.includes(child); },
        querySelector(selector) {
            if (this.id === 'scanModal' && selector === '[role="alertdialog"]') return null;
            return element(`${this.id}:query:${selector}`);
        },
        remove() {},
    };
}

function response(body, ok = true, status = 200) {
    return { ok, status, statusText: ok ? 'OK' : 'Failure', json: async () => body };
}

function emptyResults(drive) {
    return {
        drive,
        scan_id: 'scan-1',
        scan_date: '2026-12-19T18:00:00',
        total_used_gb: 0,
        total_space_gb: 1,
        utilization_percent: 0,
        files_scanned: 0,
        categories: {},
        large_files_count: 0,
        large_files: [],
        duplicate_groups: 0,
        duplicate_gb: 0,
        temp_files_count: 0,
        temp_gb: 0,
        cleanable_gb: 0,
    };
}

function run(resultsResponder) {
    const nodes = new Map();
    const events = {};
    const appended = [];
    const calls = [];
    const timers = new Map();
    let nextTimer = 1;
    let startCalls = 0;
    let releaseResults;
    let markResultsStarted;
    const resultsStarted = new Promise(resolve => { markResultsStarted = resolve; });
    const get = id => {
        if (!nodes.has(id)) nodes.set(id, element(id));
        return nodes.get(id);
    };
    const fetchStub = async (url, init) => {
        calls.push({ url, body: JSON.parse((init && init.body) || '{}') });
        if (url.includes('/scan/start')) {
            startCalls += 1;
            return response({ scan_id: 'scan-1' });
        }
        if (url.includes('/scan/status/scan-1')) {
            return response({ status: 'complete', phase: 'saving', files_scanned: 0 });
        }
        if (url.includes('/scan/results/scan-1')) {
            markResultsStarted();
            return new Promise(resolve => {
                releaseResults = () => resolve(resultsResponder());
            });
        }
        if (url.includes('/scan/cancel/scan-1')) {
            return response({ error: 'Scan is already complete' }, false, 409);
        }
        throw new Error('Unexpected fetch: ' + url);
    };
    const store = new Map();
    const sandbox = {
        console: { error() {} },
        location: { protocol: 'http:' },
        sessionStorage: {
            getItem: key => (store.has(key) ? store.get(key) : null),
            setItem: (key, value) => store.set(key, String(value)),
            removeItem: key => store.delete(key),
        },
        localStorage: { getItem: () => null, setItem() {} },
        Headers: class { constructor() {} set() {} },
        setTimeout: (fn, delay) => {
            const id = nextTimer++;
            if (delay === 1000) fn();
            else timers.set(id, { fn, delay });
            return id;
        },
        clearTimeout: id => timers.delete(id),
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
    return {
        sandbox, get, calls, appended, timers, resultsStarted,
        startCalls: () => startCalls,
        releaseResults: () => releaseResults(),
        pendingFlag: () => vm.runInContext('typeof scanResultsPending === "undefined" ? null : scanResultsPending', sandbox),
        fireAllTimers() {
            for (const [id, timer] of [...timers.entries()]) {
                timers.delete(id);
                timer.fn();
            }
        },
    };
}

function begin(context, target) {
    const trigger = element('scanTrigger');
    context.sandbox.document.activeElement = trigger;
    context.sandbox.openScanModal();
    context.get('scanTarget').value = target;
    const scanning = context.sandbox.scanDrive();
    return { trigger, scanning };
}

const count = (calls, part) => calls.filter(call => call.url.includes(part)).length;

(async () => {
    // Complete status is not the end of the operation while results are unread.
    {
        const context = run(() => response(emptyResults('D:/empty')));
        const { trigger, scanning } = begin(context, 'D:/empty');
        await context.resultsStarted;
        eq(context.get('scanStatus').textContent, 'Scan complete. Loading results...', 'the real loading status remains visible');
        eq(context.get('startScanButton').classList.contains('hidden'), true, 'Start is hidden while results are pending');
        eq(context.get('startScanButton').disabled, true, 'Start is disabled while results are pending');
        eq(context.pendingFlag(), true, 'the results-pending state is explicit');
        eq(context.get('cancelScanButton').classList.contains('hidden'), true, 'Stop stays hidden after complete status');
        eq(context.get('scanStatus').focused, true, 'focus moves to the visible loading status');
        eq(context.get('scanModal').attrs['aria-busy'], 'true', 'the dialog remains busy through results loading');
        eq(context.get('scanTarget').value, 'D:/empty', 'the typed target is preserved while waiting');

        const duplicate = context.sandbox.scanDrive();
        await duplicate;
        eq(context.startCalls(), 1, 'another start cannot create a competing request');

        let prevented = false;
        context.get('scanModal').listeners.cancel({ preventDefault: () => { prevented = true; } });
        eq(prevented, true, 'Escape keeps the results-loading dialog open');
        eq(count(context.calls, '/scan/cancel/'), 0, 'Escape sends no Stop for an already complete scan');
        eq(context.get('scanStatus').textContent, 'Scan complete. Loading results...', 'Escape does not replace the loading explanation');
        eq(context.get('scanStatus').focused, true, 'Escape leaves focus on the loading status');
        eq(context.appended.length, 0, 'the pending wait invents no error dialog');

        context.releaseResults();
        await scanning;
        eq(context.pendingFlag(), false, 'valid results clear the pending state');
        eq(context.get('storageDriveHeading').textContent, 'Usage for D:/empty', 'valid results render the actual target');
        eq(context.get('storageMap').children.length, 0, 'valid empty results render no invented tiles');
        ok(context.get('categoryDetails').textContent.includes('No storage categories were found'), 'valid empty results keep their explicit empty explanation');
        eq(context.get('scanTarget').value, 'D:/empty', 'success preserves the typed target');
        eq(context.get('startScanButton').classList.contains('hidden'), false, 'Start returns for the existing delayed-close interval');
        eq(context.get('startScanButton').disabled, false, 'Start is usable again after results render');
        eq(context.get('scanModal').open, true, 'the existing delayed close remains pending');
        eq(context.appended.length, 0, 'valid empty results show no error');
        eq(count(context.calls, '/scan/cancel/'), 0, 'the successful journey never sends Stop');
        ok(!context.calls.some(call => call.url.includes('/cleanup/')), 'the scan journey never starts cleanup');

        context.fireAllTimers();
        eq(context.get('scanModal').open, false, 'the existing delayed close still closes the dialog');
        eq(trigger.focused, true, 'the normal close still returns focus to its trigger');
    }

    // A results failure must not leave the new state stuck after recovery.
    {
        const context = run(() => response({ error: 'Results unavailable' }, false, 500));
        const { scanning } = begin(context, 'D:/error');
        await context.resultsStarted;
        eq(context.pendingFlag(), true, 'the error journey also has an explicit pending state');
        context.releaseResults();
        await scanning;
        eq(context.pendingFlag(), false, 'a results error clears the pending state');
        eq(context.get('scanModal').open, false, 'a results error keeps the established close path');
        eq(context.get('scanTarget').value, 'D:/error', 'a results error preserves the typed target');
        eq(context.appended.length, 1, 'a results error shows one readable error dialog');
        ok(context.appended[0].innerHTML.includes('results are no longer available'), 'the results error explanation is preserved');
        eq(context.get('scanModal').attrs['aria-busy'], undefined, 'closing after an error clears the busy state');
        eq(count(context.calls, '/scan/cancel/'), 0, 'a results error does not invent a Stop request');
        ok(!context.calls.some(call => call.url.includes('/cleanup/')), 'a results error never starts cleanup');
    }

    console.log(`app.js scan results pending: ${passed} checks passed`);
})().catch(error => {
    console.error(error);
    process.exit(1);
});
