// Escape during an in-flight Recycle Bin cleanup must not hide the work or
// invent a cancellation. Loads the real static/app.js with controlled fetch.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const sourcePath = process.env.EATUP_APP_SOURCE || path.join(__dirname, '..', 'static', 'app.js');
const source = fs.readFileSync(sourcePath, 'utf8');
let passed = 0;
function eq(actual, expected, message) { assert.strictEqual(actual, expected, message); passed++; }
function ok(condition, message) { assert.ok(condition, message); passed++; }

function element(id, tagName) {
    const classes = new Set();
    let html = '';
    return {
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
            },
        },
        appendChild(child) { this.children.push(child); },
        setAttribute(name, value) { this.attrs[name] = String(value); },
        removeAttribute(name) { delete this.attrs[name]; },
        addEventListener(type, fn) { this.listeners[type] = fn; },
        focus() { this.focused = true; },
        showModal() { this.open = true; },
        close() { this.open = false; },
        getClientRects() { return this.removed ? [] : [1]; },
        contains(child) { return this.children.includes(child); },
        querySelector(selector) {
            if (this.id === 'scanModal' && selector === '[role="alertdialog"]') return null;
            if (selector === 'button') {
                if (!this.dismissButton) this.dismissButton = element('dismiss', 'button');
                return this.dismissButton;
            }
            return element(`${this.id}:query:${selector}`);
        },
        remove() { this.removed = true; },
    };
}

function validPreview(type) {
    return {
        status: 'preview',
        preview_id: 'review-' + type,
        cleanup_type: type,
        files_deleted: 1,
        space_freed_bytes: 1024 ** 2,
        intended_actions: ['C:/data/' + type + '.tmp'],
        skips: [],
        adapter_failures: [],
    };
}

function validRun(overrides = {}) {
    return {
        status: 'success',
        cleanup_type: 'smart',
        files_deleted: 1,
        space_freed_bytes: 1024 ** 2,
        space_freed_mb: 1,
        intended_actions: ['C:/data/stale.tmp'],
        skips: [],
        adapter_failures: [],
        errors: [],
        cleanup_id: 'run-1',
        timestamp: '2026-12-19T01:00:00',
        ...overrides,
    };
}

function response(body, overrides = {}) {
    return {
        ok: overrides.ok === undefined ? true : overrides.ok,
        status: overrides.status || 200,
        statusText: overrides.statusText || 'OK',
        json: async () => body,
    };
}

function deferred() {
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
}

function run(runResponder, options = {}) {
    const nodes = new Map();
    const events = {};
    const appended = [];
    const calls = [];
    const get = id => {
        if (!nodes.has(id)) nodes.set(id, element(id));
        return nodes.get(id);
    };
    const fetchStub = (url, init) => {
        const body = JSON.parse((init && init.body) || '{}');
        calls.push({ url, body });
        if (url.includes('/cleanup/preview')) {
            return Promise.resolve(response(validPreview(body.type)));
        }
        if (url.includes('/cleanup/run')) {
            const respond = () => {
                const result = runResponder ? runResponder(body) : validRun();
                return result && result.__response ? result.__response : response(result);
            };
            return options.runGate ? options.runGate.then(respond) : Promise.resolve().then(respond);
        }
        if (url.includes('/scan/cancel/')) {
            return Promise.resolve(response({ status: 'cancelling' }));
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
        querySelectorAll: selector => {
            if (selector === '[role="alertdialog"]') {
                return appended.filter(el => !el.removed && el.attrs.role === 'alertdialog');
            }
            return [];
        },
        createElement: tag => element(tag, tag),
        body: { appendChild(el) { appended.push(el); } },
        documentElement: { classList: { add() {}, remove() {}, contains() { return false; } } },
        activeElement: null,
        contains: el => !!el && !el.removed,
    };
    vm.createContext(sandbox);
    vm.runInContext(source, sandbox, { filename: sourcePath });
    return {
        sandbox,
        get,
        calls,
        appended,
        events,
        read: expression => vm.runInContext(expression, sandbox),
    };
}

async function reviewCleanup(context, target = 'D:/Projects') {
    context.get('scanTarget').value = target;
    context.documentActiveElement = context.get('confirmCleanupButton');
    await context.sandbox.confirmCleanupFor(['smart']);
    eq(context.get('confirmDialog').open, true, 'the controlled preview opens its review');
}

function pressNativeEscape(context, id) {
    const dialog = context.get(id);
    let prevented = false;
    const event = { preventDefault: () => { prevented = true; } };
    if (dialog.listeners.cancel) dialog.listeners.cancel(event);
    // A real native dialog closes after an unprevented cancel event.
    if (!prevented) {
        dialog.close();
        if (dialog.listeners.close) dialog.listeners.close();
    }
    return { prevented, open: dialog.open };
}

const count = (calls, part) => calls.filter(call => call.url.includes(part)).length;
const waitMessage = 'Cleanup is still running. Wait for the result before closing this window.';

(async () => {
    // A held destructive request stays visible through repeated Escape and a
    // repeated confirmation action, then reaches its validated success receipt.
    {
        const gate = deferred();
        const context = run(() => validRun(), { runGate: gate.promise });
        const { sandbox, get, calls, appended } = context;
        await reviewCleanup(context);
        const execution = sandbox.executeCleanup();
        eq(get('scanModal').open, true, 'cleanup opens its visible wait');
        eq(context.read('scanModalMode'), 'cleanup', 'the wait is in cleanup mode');
        eq(count(calls, '/cleanup/run'), 1, 'one reviewed run starts');
        eq(calls.find(call => call.url.includes('/cleanup/run')).body.preview_id, 'review-smart', 'the run keeps its review token');

        await sandbox.executeCleanup();
        eq(count(calls, '/cleanup/run'), 1, 'a repeated confirmation cannot duplicate the run');

        const firstEscape = pressNativeEscape(context, 'scanModal');
        eq(firstEscape.open, true, 'Escape keeps the cleanup wait open');
        eq(firstEscape.prevented, true, 'Escape cancel is prevented during cleanup');
        eq(get('scanStatus').textContent, waitMessage, 'Escape explains that cleanup is still running');
        eq(get('scanStatus').focused, true, 'Escape keeps focus on the live status');
        eq(get('scanModal').attrs['aria-busy'], 'true', 'the wait remains busy for assistive technology');
        eq(context.read('scanModalMode'), 'cleanup', 'Escape does not reset the operation mode');
        eq(get('scanTarget').value, 'D:/Projects', 'Escape preserves the typed target');
        eq(count(calls, '/scan/cancel/'), 0, 'Escape does not invent a scan cancellation');
        eq(count(calls, '/cleanup/run'), 1, 'Escape does not duplicate cleanup');

        const secondEscape = pressNativeEscape(context, 'scanModal');
        eq(secondEscape.open, true, 'repeated Escape still cannot hide the wait');
        eq(get('scanStatus').textContent, waitMessage, 'repeated Escape keeps the same honest status');
        eq(count(calls, '/cleanup/run'), 1, 'repeated Escape still makes no new run');

        gate.resolve();
        await execution;
        eq(get('resultsTitle').textContent, 'Cleanup Complete!', 'the held success reaches its result');
        eq(get('scanModal').open, false, 'success closes the wait');
        eq(context.read('scanModalMode'), 'scan', 'success restores the ordinary dialog mode');
        eq(get('scanTarget').value, 'D:/Projects', 'success still preserves the typed target');
        eq(appended.length, 0, 'success shows no error dialog');
        eq(count(calls, '/cleanup/run'), 1, 'the complete journey makes one destructive request');
    }

    // A failure after the Escape attempt still closes the wait into the
    // established truthful error, and Escape can dismiss that error.
    {
        const gate = deferred();
        const failure = {
            __response: response({ error: 'boom' }, { ok: false, status: 503, statusText: 'Server error' }),
        };
        const context = run(() => failure, { runGate: gate.promise });
        const { sandbox, get, appended } = context;
        await reviewCleanup(context, 'E:/Phone');
        const execution = sandbox.executeCleanup();
        const escapeState = pressNativeEscape(context, 'scanModal');
        eq(escapeState.open, true, 'the phone cleanup wait survives Escape');
        eq(get('scanStatus').textContent, waitMessage, 'the phone wait explains the continuing work');
        gate.resolve();
        await execution;
        eq(get('scanModal').open, false, 'failure closes the cleanup wait');
        eq(context.read('scanModalMode'), 'scan', 'failure restores the ordinary dialog mode');
        eq(appended.length, 1, 'failure shows one readable error');
        ok(appended[0].innerHTML.includes('Cleanup could not be completed'), 'failure keeps its cleanup-specific heading');
        ok(!appended[0].innerHTML.includes('No files were changed'), 'failure makes no unverified no-change claim');
        eq(get('scanTarget').value, 'E:/Phone', 'failure preserves the phone target');
        context.events.keydown({ key: 'Escape', target: null });
        eq(appended[0].removed, true, 'Escape still dismisses the resulting error');
    }

    // A validated zero result remains an honest empty outcome after Escape.
    {
        const gate = deferred();
        const zero = validRun({
            files_deleted: 0,
            space_freed_bytes: 0,
            space_freed_mb: 0,
            intended_actions: [],
        });
        const context = run(() => zero, { runGate: gate.promise });
        const { sandbox, get, appended } = context;
        await reviewCleanup(context, 'F:/Empty');
        const execution = sandbox.executeCleanup();
        eq(pressNativeEscape(context, 'scanModal').open, true, 'the zero-result wait also survives Escape');
        gate.resolve();
        await execution;
        eq(get('resultsTitle').textContent, 'Nothing was removed', 'zero remains an honest empty result');
        eq(get('resultsIntro').textContent, 'No files were changed.', 'zero keeps its established explanation');
        eq(appended.length, 0, 'zero shows no error dialog');
    }

    // The guard is scoped to cleanup; an idle ordinary scan dialog keeps its
    // native Escape behavior and never starts a destructive request.
    {
        const context = run(() => validRun());
        context.sandbox.openScanModal();
        const escapeState = pressNativeEscape(context, 'scanModal');
        eq(escapeState.prevented, false, 'idle scan Escape is not blocked');
        eq(escapeState.open, false, 'idle scan Escape still closes the dialog');
        eq(context.read('scanModalMode'), 'scan', 'idle scan remains in scan mode');
        eq(count(context.calls, '/cleanup/run'), 0, 'idle scan Escape starts no cleanup');
    }

    console.log(`app.js cleanup wait Escape guard: ${passed} checks passed`);
})().catch(error => {
    console.error(error);
    process.exit(1);
});
