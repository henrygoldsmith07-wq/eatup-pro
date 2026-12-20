// Regression for delayed scan-dialog closes belonging to an older operation.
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
    };
}

function response(body, ok = true, status = 200) {
    return { ok, status, json: async () => body };
}

function validResults(drive) {
    return {
        drive,
        scan_id: 'scan-old',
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

function run(firstStatus) {
    const nodes = new Map();
    const events = {};
    const appended = [];
    const calls = [];
    const timers = new Map();
    let nextTimer = 1;
    let startCalls = 0;
    let releaseSecondStart;
    const get = id => {
        if (!nodes.has(id)) nodes.set(id, element(id));
        return nodes.get(id);
    };
    const fetchStub = async (url, init) => {
        calls.push({ url, body: JSON.parse((init && init.body) || '{}') });
        if (url.includes('/scan/start')) {
            startCalls += 1;
            if (startCalls === 1) return response({ scan_id: 'scan-old' });
            return new Promise(resolve => {
                releaseSecondStart = () => resolve(response({ scan_id: 'scan-new' }));
            });
        }
        if (url.includes('/scan/status/scan-old')) {
            return response(firstStatus === 'complete'
                ? { status: 'complete', phase: 'saving', files_scanned: 0 }
                : firstStatus === 'failed'
                    ? { status: 'failed', message: 'Controlled scan failure' }
                    : { status: 'cancelled', message: 'Scan cancelled. No files were changed.' });
        }
        if (url.includes('/scan/status/scan-new')) {
            return response({ status: 'cancelled', message: 'Scan cancelled. No files were changed.' });
        }
        if (url.includes('/scan/results/scan-old')) return response(validResults('D:/old'));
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
            // Poll sleeps run immediately; only real close delays stay queued.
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
        sandbox, get, calls, appended, timers,
        startCalls: () => startCalls,
        releaseSecondStart: () => releaseSecondStart(),
        fireTimer(id) {
            const timer = timers.get(id);
            if (!timer) return false;
            timers.delete(id);
            timer.fn();
            return true;
        },
        fireAllTimers() { for (const id of [...timers.keys()]) this.fireTimer(id); },
        pending: () => vm.runInContext('scanStartPending', sandbox),
        generation: () => vm.runInContext('scanCloseGeneration', sandbox),
    };
}

async function finishFirstScan(context, target) {
    const trigger = element('scanTrigger');
    context.sandbox.document.activeElement = trigger;
    context.sandbox.openScanModal();
    context.get('scanTarget').value = target;
    await context.sandbox.scanDrive();
    eq(context.get('scanModal').open, true, 'the first scan waits for its delayed close');
    eq(context.timers.size, 1, 'the first scan queues one close callback');
    return { trigger, oldTimer: [...context.timers.keys()][0] };
}

function startSecondScan(context, target) {
    context.get('scanTarget').value = target;
    const secondScan = context.sandbox.scanDrive();
    eq(context.startCalls(), 2, 'the second scan reaches the start endpoint');
    eq(context.pending(), true, 'the second start is pending when the old timer fires');
    return secondScan;
}

(async () => {
    // Cancelled scan: an old 700 ms callback cannot close a newer start.
    {
        const context = run('cancelled');
        const { trigger, oldTimer } = await finishFirstScan(context, 'D:/old');
        const secondScan = startSecondScan(context, 'D:/new');
        context.fireTimer(oldTimer);
        eq(context.get('scanModal').open, true, 'cancelled scan: stale close cannot dismiss the newer scan');
        eq(context.pending(), true, 'cancelled scan: the newer start remains pending');
        eq(context.get('scanTarget').value, 'D:/new', 'cancelled scan: the newer typed target is preserved');
        eq(trigger.focused, false, 'cancelled scan: the stale close does not steal focus back');
        context.releaseSecondStart();
        await secondScan;
        context.fireAllTimers();
        eq(context.get('scanModal').open, false, 'cancelled scan: the newer scan closes through its own callback');
        eq(trigger.focused, true, 'cancelled scan: the normal close still returns focus');
        eq(context.appended.length, 0, 'cancelled scan: no error dialog is invented');
        ok(!context.calls.some(call => call.url.includes('/cleanup/')), 'cancelled scan: no cleanup request is made');
    }

    // Successful scan: the 500 ms results-close callback has the same ownership.
    {
        const context = run('complete');
        const { oldTimer } = await finishFirstScan(context, 'D:/old');
        eq(context.get('storageDriveHeading').textContent, 'Usage for D:/old', 'successful scan: real results render before the delayed close');
        const secondScan = startSecondScan(context, 'D:/new');
        context.fireTimer(oldTimer);
        eq(context.get('scanModal').open, true, 'successful scan: stale close cannot dismiss the newer scan');
        eq(context.pending(), true, 'successful scan: the newer start remains pending');
        eq(context.get('scanTarget').value, 'D:/new', 'successful scan: the newer typed target is preserved');
        context.releaseSecondStart();
        await secondScan;
        context.fireAllTimers();
        eq(context.get('scanModal').open, false, 'successful scan: the newer scan still closes normally');
        eq(context.appended.length, 0, 'successful scan: no error dialog is invented');
    }

    // Native Escape closes through the close event, not closeScanModal(). The
    // old callback is invalidated, and a late event cannot invalidate a reopen.
    {
        const context = run('cancelled');
        const { oldTimer } = await finishFirstScan(context, 'D:/old');
        const beforeEscape = context.generation();
        let prevented = false;
        context.get('scanModal').listeners.cancel({ preventDefault: () => { prevented = true; } });
        eq(prevented, false, 'idle native Escape remains allowed');
        context.get('scanModal').open = false;
        context.get('scanModal').listeners.close();
        ok(context.generation() > beforeEscape, 'native close invalidates the pending delayed close');
        context.sandbox.openScanModal();
        context.get('scanTarget').value = 'D:/after-escape';
        const reopenedGeneration = context.generation();
        context.fireTimer(oldTimer);
        eq(context.get('scanModal').open, true, 'native Escape: the old callback cannot close the reopened dialog');
        eq(context.get('scanTarget').value, 'D:/after-escape', 'native Escape: reopening preserves the typed target');
        context.sandbox.handleScanClosed();
        eq(context.generation(), reopenedGeneration, 'a late close event does not invalidate an open newer dialog');
        context.sandbox.closeScanModal();
    }

    // Error behavior remains the established close-then-readable-error path,
    // with the typed target retained for correction.
    {
        const context = run('failed');
        context.sandbox.openScanModal();
        context.get('scanTarget').value = 'D:/error';
        await context.sandbox.scanDrive();
        eq(context.get('scanModal').open, false, 'failed scan still closes its dialog');
        eq(context.appended.length, 1, 'failed scan still shows one readable error');
        ok(context.appended[0].innerHTML.includes('Controlled scan failure'), 'failed scan preserves the server explanation');
        eq(context.get('scanTarget').value, 'D:/error', 'failed scan preserves the typed target');
    }

    console.log(`app.js scan close generation: ${passed} checks passed`);
})().catch(error => {
    console.error(error);
    process.exit(1);
});
