// A Stop response must belong to the scan that requested it. Loads the real
// static/app.js with controlled fetch responses and timers. EATUP_APP_SOURCE
// supports an A/B check against the saved round-start source.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const sourcePath = process.env.EATUP_APP_SOURCE || path.join(__dirname, '..', 'static', 'app.js');
const source = fs.readFileSync(sourcePath, 'utf8');
let passed = 0;
function ok(condition, message) { assert.ok(condition, message); passed++; }
function eq(actual, expected, message) { assert.strictEqual(actual, expected, message); passed++; }

function element(id, tagName, documentRef) {
    const classes = new Set();
    let html = '';
    const el = {
        id,
        tagName: tagName || 'div',
        textContent: '',
        value: '',
        title: '',
        open: false,
        focused: false,
        disabled: false,
        removed: false,
        style: {},
        children: [],
        attrs: {},
        dataset: {},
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
        appendChild(child) {
            this.children.push(child);
            child.parentNode = this;
            if (child.attrs && child.attrs.role === 'alertdialog' && documentRef) {
                documentRef.errors.push(child);
            }
            return child;
        },
        setAttribute(name, value) { this.attrs[name] = String(value); },
        removeAttribute(name) { delete this.attrs[name]; },
        addEventListener(type, fn) { this.listeners[type] = fn; },
        focus() { this.focused = true; if (documentRef) documentRef.activeElement = this; },
        showModal() { this.open = true; },
        close() { this.open = false; },
        getClientRects() { return this.removed ? [] : [1]; },
        contains(child) { return this.children.includes(child); },
        querySelector(selector) {
            if (selector === '[role="alertdialog"]') {
                return this.children.find(child => child.attrs.role === 'alertdialog') || null;
            }
            if (selector === 'button') {
                if (!this.dismissButton) this.dismissButton = element('dismiss', 'button', documentRef);
                return this.dismissButton;
            }
            if (selector === '#apiErrorMessage') {
                if (!this.message) this.message = element('message', 'p', documentRef);
                return this.message;
            }
            return null;
        },
        remove() {
            this.removed = true;
            if (this.parentNode) {
                this.parentNode.children = this.parentNode.children.filter(child => child !== this);
            }
        },
    };
    return el;
}

function response(body, ok = true, status = 200) {
    return { ok, status, statusText: ok ? 'OK' : 'Failure', json: async () => body };
}

function deferred() {
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
}

function run(cancelResponse) {
    const nodes = new Map();
    const events = {};
    const calls = [];
    const timers = new Map();
    const documentRef = {
        errors: [],
        activeElement: null,
        addEventListener(type, fn) { events[type] = fn; },
        getElementById: id => get(id),
        querySelector: selector => get('query:' + selector),
        querySelectorAll: selector => selector === '[role="alertdialog"]'
            ? documentRef.errors.filter(el => !el.removed)
            : [],
        createElement: tag => element(tag, tag, documentRef),
        body: null,
        documentElement: { classList: { add() {}, remove() {}, contains() { return false; } } },
        contains: el => !!el && !el.removed,
    };
    documentRef.body = element('body', 'body', documentRef);
    const get = id => {
        if (!nodes.has(id)) nodes.set(id, element(id, 'div', documentRef));
        return nodes.get(id);
    };
    let nextTimer = 1;
    let startCalls = 0;
    let oldStatusStarted = deferred();
    let newStartStarted = deferred();
    const oldStatusGate = deferred();
    const newStartGate = deferred();
    const oldCancelGate = deferred();
    const fetchStub = async (url, init) => {
        calls.push({ url, body: JSON.parse((init && init.body) || '{}') });
        if (url.includes('/scan/start')) {
            startCalls += 1;
            if (startCalls === 1) return response({ scan_id: 'scan-old' });
            newStartStarted.resolve();
            return newStartGate.promise;
        }
        if (url.includes('/scan/status/scan-old')) {
            oldStatusStarted.resolve();
            return oldStatusGate.promise;
        }
        if (url.includes('/scan/status/scan-new')) {
            return response({ status: 'cancelled', message: 'Scan cancelled. No files were changed.' });
        }
        if (url.includes('/scan/cancel/scan-old')) {
            return oldCancelGate.promise;
        }
        if (url.includes('/scan/cancel/')) {
            return cancelResponse();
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
    sandbox.document = documentRef;
    vm.createContext(sandbox);
    vm.runInContext(source, sandbox, { filename: sourcePath });
    return {
        sandbox, get, calls, document: documentRef, timers,
        oldStatusStarted: oldStatusStarted.promise,
        newStartStarted: newStartStarted.promise,
        releaseOldStatus: () => oldStatusGate.resolve(response({ status: 'cancelled', message: 'Scan cancelled. No files were changed.' })),
        releaseNewStart: () => newStartGate.resolve(response({ scan_id: 'scan-new' })),
        resolveOldCancel: value => oldCancelGate.resolve(value),
        fireAllTimers() {
            for (const [id, timer] of [...timers.entries()]) {
                timers.delete(id);
                timer.fn();
            }
        },
        read: expression => vm.runInContext(expression, sandbox),
    };
}

async function oldScanWithPendingStop(context, target) {
    const { sandbox, get } = context;
    sandbox.openScanModal();
    get('scanTarget').value = target;
    const scanning = sandbox.scanDrive();
    await context.oldStatusStarted;
    const stopping = sandbox.cancelScan();
    eq(get('scanStatus').textContent, 'Stopping scan...', 'the old scan exposes its pending Stop state');
    context.releaseOldStatus();
    await scanning;
    eq(context.read('activeScanId'), null, 'the old scan reaches its terminal state before the new scan');
    return { stopping };
}

async function startNewScan(context, target) {
    context.get('scanTarget').value = target;
    const scanning = context.sandbox.scanDrive();
    await context.newStartStarted;
    eq(context.get('scanStatus').textContent, `Starting scan of ${target}...`, 'the newer scan owns the visible starting status');
    eq(context.read('scanStartPending'), true, 'the newer start request is still pending');
    return { scanning };
}

async function finishNewScan(context, scanning) {
    context.releaseNewStart();
    await scanning;
    context.fireAllTimers();
    eq(context.get('scanTarget').value, 'D:/new', 'the newer typed target survives the complete journey');
    eq(context.document.errors.filter(el => !el.removed).length, 0, 'the controlled journey finishes without an error dialog');
}

(async () => {
    // A late success from the old Stop request must not write over the new scan.
    {
        const context = run(() => response({ status: 'cancelling', scan_id: 'scan-current' }));
        const { stopping } = await oldScanWithPendingStop(context, 'D:/old');
        const { scanning } = await startNewScan(context, 'D:/new');
        context.resolveOldCancel(response({ status: 'cancelling', scan_id: 'scan-old' }));
        await stopping;
        eq(context.get('scanStatus').textContent, 'Starting scan of D:/new...', 'stale Stop success cannot replace the newer starting status');
        eq(context.get('scanTarget').value, 'D:/new', 'stale Stop success preserves the newer typed target');
        eq(context.read('scanStartPending'), true, 'stale Stop success does not settle the newer start');
        eq(context.document.errors.filter(el => !el.removed).length, 0, 'stale Stop success creates no error dialog');
        await finishNewScan(context, scanning);
    }

    // A late failure must not open an old error inside the newer scan dialog.
    {
        const context = run(() => response({ status: 'cancelling', scan_id: 'scan-current' }));
        const { stopping } = await oldScanWithPendingStop(context, 'D:/old');
        const { scanning } = await startNewScan(context, 'D:/new');
        context.resolveOldCancel(response({ error: 'Old Stop failed' }, false, 503));
        await stopping;
        eq(context.get('scanStatus').textContent, 'Starting scan of D:/new...', 'stale Stop failure cannot replace the newer starting status');
        eq(context.get('scanTarget').value, 'D:/new', 'stale Stop failure preserves the newer typed target');
        eq(context.document.errors.filter(el => !el.removed).length, 0, 'stale Stop failure creates no competing error dialog');
        eq(context.read('scanStartPending'), true, 'stale Stop failure does not settle the newer start');
        await finishNewScan(context, scanning);
    }

    // The current scan keeps its established failure, retry, and success path.
    {
        let attempt = 0;
        const context = run(() => {
            attempt += 1;
            return attempt === 1
                ? response({ error: 'Current Stop failed' }, false, 503)
                : response({ status: 'cancelling', scan_id: 'scan-current' });
        });
        const { sandbox, get } = context;
        sandbox.openScanModal();
        get('scanTarget').value = 'D:/current';
        vm.runInContext('activeScanId = "scan-current"', sandbox);
        sandbox.setScanRunning(true);
        await sandbox.cancelScan();
        eq(get('scanStatus').textContent, 'Stop request failed. Try again or wait for the scan to finish.', 'a current Stop failure keeps its retry explanation');
        eq(get('cancelScanButton').disabled, false, 'a current Stop failure re-enables Retry');
        eq(context.document.errors.filter(el => !el.removed).length, 0, 'a current Stop failure uses the inline status, not a nested dialog');
        await sandbox.cancelScan();
        eq(get('scanStatus').textContent, 'Stop requested. Finishing current file...', 'a current Stop retry keeps its success receipt');
        eq(get('cancelScanButton').disabled, true, 'a current Stop success prevents duplicate requests');
        eq(get('scanTarget').value, 'D:/current', 'current Stop paths preserve the typed target');
        ok(!context.calls.some(call => call.url.includes('/cleanup/')), 'Stop ownership checks never start cleanup');
    }

    console.log(`PASS: ${path.basename(__filename)} (${passed} checks)`);
})().catch(error => {
    console.error(`FAIL: ${path.basename(__filename)}: ${error.message}`);
    process.exit(1);
});
