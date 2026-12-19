// Focused regression for Stop and Escape while the scan-start request is
// pending. Loads the real static/app.js with a controlled DOM and fetch.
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

function run(statusResponder) {
    const nodes = new Map();
    const events = {};
    const appended = [];
    const calls = [];
    const get = id => {
        if (!nodes.has(id)) nodes.set(id, element(id));
        return nodes.get(id);
    };
    let releaseStart;
    const startGate = new Promise(resolve => { releaseStart = resolve; });
    let startCalls = 0;
    const fetchStub = async (url, init) => {
        calls.push({ url, body: JSON.parse((init && init.body) || '{}') });
        if (url.includes('/scan/start')) {
            startCalls += 1;
            return await startGate;
        }
        if (url.includes('/scan/cancel/')) {
            return response({ status: 'cancelling', scan_id: 'scan-1' });
        }
        if (url.includes('/scan/status/')) {
            if (statusResponder) return statusResponder(url);
            return response({ status: 'cancelled', message: 'Scan cancelled. No files were changed.' });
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
    return {
        sandbox, get, calls, appended,
        releaseStart: value => releaseStart(value),
        startCalls: () => startCalls,
    };
}

function beginScan(context, target) {
    context.sandbox.openScanModal();
    context.get('scanTarget').value = target;
    return context.sandbox.scanDrive();
}

const count = (calls, part) => calls.filter(call => call.url.includes(part)).length;

(async () => {
    // Stop is visible before the start response arrives. It must acknowledge
    // the request, keep the dialog open, and send one cancel when the id lands.
    {
        const context = run();
        const scanning = beginScan(context, 'D:/Projects');
        const stopFocusedAtStart = context.get('cancelScanButton').focused;
        eq(context.startCalls(), 1, 'one start request is made');
        eq(context.get('cancelScanButton').disabled, false, 'Stop is operable while start is pending');
        await context.sandbox.cancelScan();
        eq(context.get('scanStatus').textContent, 'Stop will be sent when the scan starts. Waiting...', 'Stop acknowledges the startup wait honestly');
        eq(stopFocusedAtStart, true, 'Start moves focus to the visible Stop control');
        eq(context.get('scanStatus').focused, true, 'a queued Stop moves focus to the live status');
        eq(context.get('cancelScanButton').disabled, true, 'a queued Stop prevents repeat presses');
        eq(context.get('scanModal').open, true, 'Stop keeps the startup dialog open');
        eq(count(context.calls, '/scan/cancel/'), 0, 'no cancel is sent before a scan id exists');
        await context.sandbox.cancelScan();
        eq(context.get('scanStatus').textContent, 'Stop will be sent when the scan starts. Waiting...', 'a repeated Stop does not replace the queued state');
        context.releaseStart(response({ scan_id: ' scan-1 ' }));
        await scanning;
        eq(count(context.calls, '/scan/cancel/'), 1, 'the queued Stop sends exactly one cancellation');
        ok(context.calls.some(call => call.url.endsWith('/scan/cancel/scan-1')), 'the validated and trimmed scan id is used');
        eq(count(context.calls, '/scan/status/'), 1, 'the cancelled status is read once');
        eq(context.get('scanTarget').value, 'D:/Projects', 'the typed target survives queued cancellation');
        eq(context.appended.length, 0, 'successful queued cancellation shows no error');
        ok(!context.calls.some(call => call.url.includes('/cleanup/')), 'scan cancellation never starts cleanup');
        eq(context.get('scanModal').open, false, 'the dialog closes after confirmed cancellation');
    }

    // Escape follows the same queued path instead of closing the native dialog
    // and leaving the start request running out of sight.
    {
        const context = run();
        const scanning = beginScan(context, 'E:/Phone');
        let prevented = false;
        context.get('scanModal').listeners.cancel({ preventDefault: () => { prevented = true; } });
        eq(prevented, true, 'Escape is prevented while start is pending');
        eq(context.get('scanModal').open, true, 'Escape keeps the startup dialog open');
        eq(context.get('scanStatus').textContent, 'Stop will be sent when the scan starts. Waiting...', 'Escape announces the queued Stop');
        eq(count(context.calls, '/scan/cancel/'), 0, 'Escape sends no id-less cancellation');
        context.releaseStart(response({ scan_id: 'scan-escape' }));
        await scanning;
        ok(context.calls.some(call => call.url.endsWith('/scan/cancel/scan-escape')), 'Escape sends one cancellation after the id arrives');
        eq(context.get('scanTarget').value, 'E:/Phone', 'Escape preserves the phone journey target');
    }

    // A failed start must not turn the queued intention into a cancel or poll.
    {
        const context = run();
        const scanning = beginScan(context, 'F:/Retry');
        await context.sandbox.cancelScan();
        context.releaseStart(response({ error: 'Start unavailable' }, false, 503));
        await scanning;
        eq(count(context.calls, '/scan/cancel/'), 0, 'a failed start sends no cancellation');
        eq(count(context.calls, '/scan/status/'), 0, 'a failed start sends no status poll');
        eq(context.appended.length, 1, 'a failed start keeps one readable error dialog');
        ok(context.appended[0].innerHTML.includes('Start unavailable'), 'the start failure explanation is preserved');
        eq(context.get('scanTarget').value, 'F:/Retry', 'a failed start preserves the typed target');
        eq(context.get('scanModal').open, false, 'a failed start closes the scan dialog before its error');
    }

    // Rapid repeat starts cannot create competing requests, and a new scan
    // re-arms a Stop button disabled by an earlier cancellation.
    {
        const context = run();
        context.get('cancelScanButton').disabled = true;
        const first = beginScan(context, 'G:/Once');
        const second = context.sandbox.scanDrive();
        eq(context.startCalls(), 1, 'a rapid second start is ignored');
        eq(context.get('cancelScanButton').disabled, false, 'a new scan re-arms Stop');
        context.releaseStart(response({ scan_id: 'scan-once' }));
        await Promise.all([first, second]);
        eq(context.startCalls(), 1, 'only one start request reaches the API');
        eq(count(context.calls, '/scan/cancel/'), 0, 'an unrequested stop is never invented');
        eq(context.appended.length, 0, 'the single valid start shows no error');
    }

    // A scan that never reaches a terminal state stops after the restored
    // 600-poll bound instead of polling forever.
    {
        const context = run(() => response({
            status: 'running', phase: 'walking', files_scanned: 42, message: 'Scanning',
        }));
        const scanning = beginScan(context, 'H:/Bounded');
        context.releaseStart(response({ scan_id: 'scan-bounded' }));
        await scanning;
        eq(count(context.calls, '/scan/status/'), 600, 'a non-terminal scan stops after exactly 600 polls');
        eq(context.appended.length, 1, 'the poll bound shows one readable error dialog');
        ok(context.appended[0].innerHTML.includes('Scan timed out'), 'the timeout explanation is preserved');
        eq(context.get('scanTarget').value, 'H:/Bounded', 'the timeout preserves the typed target');
        eq(context.get('scanModal').open, false, 'the timeout closes the scan dialog before its error');
    }

    console.log(`app.js scan startup cancellation: ${passed} checks passed`);
})().catch(error => {
    console.error(error);
    process.exit(1);
});
