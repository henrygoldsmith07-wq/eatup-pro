// A cleanup preview must belong to the scan operation that was current when
// it was requested. Loads the real static/app.js with controlled responses.
// EATUP_APP_SOURCE supports an A/B check against the saved round-start source.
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

function validPreview(type) {
    return {
        status: 'preview',
        preview_id: `review-${type}`,
        cleanup_type: type,
        files_deleted: 1,
        space_freed_bytes: 1024 ** 2,
        intended_actions: [`C:/data/${type}.tmp`],
        skips: [],
        adapter_failures: [],
    };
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

function run(previewHandler) {
    const nodes = new Map();
    const appended = [];
    const calls = [];
    const triggers = [];
    const timers = new Map();
    const statusGate = deferred();
    const statusStarted = deferred();
    let nextTimer = 1;
    const documentRef = {
        activeElement: null,
        addEventListener() {},
        getElementById: id => get(id),
        querySelector: selector => get(`query:${selector}`),
        querySelectorAll: selector => {
            if (selector === '[role="alertdialog"]') return appended.filter(el => !el.removed);
            if (String(selector).includes('data-action="confirmCleanup"')) return triggers;
            return [];
        },
        createElement: tag => element(tag, tag, documentRef),
        body: null,
        documentElement: { classList: { add() {}, remove() {}, contains() { return false; } } },
        contains: el => !!el && !el.removed,
    };
    documentRef.body = element('body', 'body', documentRef);
    documentRef.body.appendChild = child => {
        appended.push(child);
        child.parentNode = documentRef.body;
        return child;
    };
    const get = id => {
        if (!nodes.has(id)) nodes.set(id, element(id, 'div', documentRef));
        return nodes.get(id);
    };
    const fetchStub = (url, init) => {
        const body = JSON.parse((init && init.body) || '{}');
        calls.push({ url, body });
        if (url.includes('/cleanup/preview')) return previewHandler(body);
        if (url.includes('/scan/start')) return response({ scan_id: 'scan-new' });
        if (url.includes('/scan/status/scan-new')) {
            statusStarted.resolve();
            return statusGate.promise;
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
            if (delay === 1000) {
                fn();
                return 0;
            }
            const id = nextTimer++;
            timers.set(id, { fn, delay });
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
        sandbox,
        get,
        calls,
        appended,
        triggers,
        document: documentRef,
        statusStarted: statusStarted.promise,
        releaseStatus: () => statusGate.resolve(response({ status: 'cancelled', message: 'Scan cancelled.' })),
        fireAllTimers() {
            for (const [id, timer] of [...timers.entries()]) {
                timers.delete(id);
                timer.fn();
            }
        },
        read: expression => vm.runInContext(expression, sandbox),
    };
}

function prepare(context) {
    const reviewButton = context.get('reviewCleanupButton');
    reviewButton.textContent = 'Review cleanup…';
    context.triggers.push(reviewButton, context.get('quickAction'));
    context.document.activeElement = reviewButton;
    return reviewButton;
}

async function beginScan(context, target) {
    context.get('scanTarget').value = target;
    const scanning = context.sandbox.scanDrive();
    await context.statusStarted;
    eq(context.read('activeScanId'), 'scan-new', 'the new scan owns the active scan id');
    eq(context.get('scanStatus').textContent, `Starting scan of ${target}...`, 'the new scan owns the visible status');
    return { scanning };
}

async function finishScan(context, scanning) {
    context.releaseStatus();
    await scanning;
}

(async () => {
    // A late successful preview must not open over a newer scan.
    {
        const oldPreview = deferred();
        const context = run(() => oldPreview.promise);
        const { sandbox, get } = context;
        const reviewButton = prepare(context);
        get('scanTarget').value = 'D:/Old';
        const pending = sandbox.confirmCleanupFor(['temp']);
        const { scanning } = await beginScan(context, 'D:/New');
        try {
            oldPreview.resolve(response(validPreview('temp')));
            await pending;
            eq(get('confirmDialog').open, false, 'a stale success never opens the old review');
            eq(context.appended.length, 0, 'a stale success creates no competing error');
            eq(get('scanStatus').textContent, 'Starting scan of D:/New...', 'a stale success preserves the new scan status');
            eq(get('scanTarget').value, 'D:/New', 'a stale success preserves the typed target');
            eq(reviewButton.disabled, false, 'scan invalidation restores the cleanup action');
            eq(reviewButton.attrs['aria-busy'], undefined, 'scan invalidation clears the old busy state');
            eq(context.read('pendingCleanupTypes.length'), 0, 'a stale success stores no review operation');
            ok(!context.calls.some(call => call.url.includes('/cleanup/run')), 'the race never runs cleanup');
        } finally {
            await finishScan(context, scanning);
        }
    }

    // A late failed preview must not replace the newer scan with an old error.
    {
        const oldPreview = deferred();
        const context = run(() => oldPreview.promise);
        const { sandbox, get } = context;
        prepare(context);
        const pending = sandbox.confirmCleanupFor(['temp']);
        const { scanning } = await beginScan(context, 'D:/New-error');
        try {
            oldPreview.resolve(response({ error: 'Old preview failed' }, false, 503));
            await pending;
            eq(get('confirmDialog').open, false, 'a stale failure opens no review');
            eq(context.appended.length, 0, 'a stale failure creates no old error dialog');
            eq(get('scanStatus').textContent, 'Starting scan of D:/New-error...', 'a stale failure preserves the new scan status');
            eq(get('scanTarget').value, 'D:/New-error', 'a stale failure preserves the typed target');
            ok(!context.calls.some(call => call.url.includes('/cleanup/run')), 'the failure race never runs cleanup');
        } finally {
            await finishScan(context, scanning);
        }
    }

    // An older request must not settle the shared controls of a newer preview.
    {
        const oldPreview = deferred();
        const newPreview = deferred();
        const context = run(body => body.type === 'temp' ? oldPreview.promise : newPreview.promise);
        const { sandbox, get } = context;
        const reviewButton = prepare(context);
        const oldPending = sandbox.confirmCleanupFor(['temp']);
        const { scanning } = await beginScan(context, 'D:/Newest');
        await finishScan(context, scanning);
        context.fireAllTimers();
        const newPending = sandbox.confirmCleanupFor(['large']);
        try {
            eq(context.calls.filter(call => call.url.includes('/cleanup/preview')).length, 2, 'a fresh preview can start after scan invalidation');
            oldPreview.resolve(response(validPreview('temp')));
            await oldPending;
            eq(reviewButton.disabled, true, 'the old completion cannot re-enable the newer pending action');
            eq(reviewButton.attrs['aria-busy'], 'true', 'the old completion cannot clear the newer busy state');
            eq(get('confirmDialog').open, false, 'the old completion cannot open its review over the newer wait');
            newPreview.resolve(response(validPreview('large')));
            await newPending;
            eq(get('confirmDialog').open, true, 'the newer valid preview opens its own review');
            ok(get('reviewSummary').textContent.includes('1 file(s)'), 'the newer review renders its own result');
            eq(context.read('pendingPreviewIds.large'), 'review-large', 'the newer token remains bound to its category');
            eq(context.read('pendingPreviewIds.temp'), undefined, 'the stale token is never stored');
            eq(reviewButton.disabled, false, 'the newer completion restores the action');
            eq(reviewButton.attrs['aria-busy'], undefined, 'the newer completion clears its own busy state');
            eq(get('scanTarget').value, 'D:/Newest', 'the complete race preserves typed input');
            ok(!context.calls.some(call => call.url.includes('/cleanup/run')), 'the ownership check never runs cleanup');
        } finally {
            oldPreview.resolve(response(validPreview('temp')));
            newPreview.resolve(response(validPreview('large')));
            await oldPending;
            await newPending;
        }
    }

    console.log(`PASS: ${path.basename(__filename)} (${passed} checks)`);
})().catch(error => {
    console.error(`FAIL: ${path.basename(__filename)}: ${error.message}`);
    process.exit(1);
});
