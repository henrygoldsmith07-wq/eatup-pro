// A cleanup review is a single pending operation. Rapid repeat actions must
// not create overlapping previews or let a stale response choose the review.
// Loads the real static/app.js in a VM with controlled fetch responses.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const sourcePath = process.env.EATUP_APP_SOURCE || path.join(__dirname, '..', 'static', 'app.js');
const source = fs.readFileSync(sourcePath, 'utf8');
let passed = 0;
function ok(condition, message) { assert.ok(condition, message); passed++; }
function eq(actual, expected, message) { assert.strictEqual(actual, expected, message); passed++; }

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
        showModal() {
            if (this.open) throw new Error('dialog already open');
            this.open = true;
        },
        close() { this.open = false; },
        getClientRects() { return this.removed ? [] : [1]; },
        querySelector(selector) {
            if (selector === 'button') {
                if (!this.dismissButton) this.dismissButton = element('dismiss', 'button');
                return this.dismissButton;
            }
            return element('query');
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
        space_freed_bytes: 1024 * 1024,
        intended_actions: ['C:/data/' + type + '.tmp'],
        skips: [],
        adapter_failures: [],
    };
}

function response(body, overrides = {}) {
    return {
        ok: overrides.ok === undefined ? true : overrides.ok,
        status: overrides.status || 200,
        json: async () => body,
    };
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
    let handler = previewHandler;
    const get = id => {
        if (!nodes.has(id)) nodes.set(id, element(id));
        return nodes.get(id);
    };
    const fetchStub = (url, init) => {
        const body = JSON.parse((init && init.body) || '{}');
        calls.push({ url, body });
        if (url.includes('/cleanup/preview')) return handler(body, calls.length);
        if (url.includes('/cleanup/run')) return response({ status: 'success' });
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
        addEventListener() {},
        getElementById: get,
        querySelector: selector => get('query:' + selector),
        querySelectorAll: selector => {
            if (selector === '[role="alertdialog"]') return appended.filter(el => !el.removed);
            if (String(selector).includes('data-action="confirmCleanup"')) return triggers;
            return [];
        },
        createElement: tag => element(tag, tag),
        body: { appendChild(el) { appended.push(el); } },
        documentElement: { classList: { add() {}, remove() {}, contains() { return false; } } },
        activeElement: null,
        contains: el => !el || !el.removed,
    };
    vm.createContext(sandbox);
    vm.runInContext(source, sandbox, { filename: sourcePath });
    return {
        sandbox,
        get,
        calls,
        appended,
        triggers,
        document: sandbox.document,
        read: expression => vm.runInContext(expression, sandbox),
        setPreviewHandler: value => { handler = value; },
    };
}

(async () => {
    // A held preview exposes one busy operation. A second action is ignored
    // rather than issuing a competing request or replacing the requested type.
    {
        const gate = deferred();
        const context = run(() => gate.promise);
        const { sandbox, get, calls, triggers, document } = context;
        const reviewButton = get('reviewCleanupButton');
        const quickButton = get('quickAction');
        reviewButton.textContent = 'Review cleanup…';
        triggers.push(reviewButton, quickButton);
        get('scanTarget').value = 'D:/Projects';
        document.activeElement = reviewButton;

        const first = sandbox.confirmCleanupFor(['temp']);
        eq(calls.length, 1, 'the first action makes one preview request');
        const second = sandbox.confirmCleanupFor(['large']);
        eq(calls.length, 1, 'a rapid second action does not make another preview request');
        eq(reviewButton.disabled, true, 'the review action is disabled while pending');
        eq(quickButton.disabled, true, 'other cleanup entry points are disabled while pending');
        eq(reviewButton.attrs['aria-busy'], 'true', 'the pending state is exposed to assistive technology');
        eq(reviewButton.attrs['data-cleanup-pending'], 'true', 'the pending state has a visible disabled treatment');
        eq(reviewButton.textContent, 'Preparing review...', 'the pending label explains the wait');

        gate.resolve(response(validPreview('temp')));
        await first;
        await second;

        eq(get('confirmDialog').open, true, 'the first valid preview opens its review');
        ok(get('reviewActions').children.some(child => child.textContent === 'C:/data/temp.tmp'), 'the review keeps the first requested category');
        eq(readType(context), 'temp', 'the pending review token belongs to the first request');
        eq(reviewButton.disabled, false, 'the review action is re-enabled after success');
        eq(quickButton.disabled, false, 'other cleanup entry points are re-enabled after success');
        eq(reviewButton.attrs['aria-busy'], undefined, 'the busy state is cleared after success');
        eq(reviewButton.attrs['data-cleanup-pending'], undefined, 'the visible pending treatment is cleared after success');
        eq(reviewButton.textContent, 'Review cleanup…', 'the original action label is restored');
        eq(get('scanTarget').value, 'D:/Projects', 'the typed scan target is preserved');
        eq(context.read('reviewReturnFocus && reviewReturnFocus.id'), 'reviewCleanupButton', 'the original trigger is retained for focus return');
        eq(calls.filter(call => call.url.includes('/cleanup/run')).length, 0, 'preparing a review never runs cleanup');

        sandbox.closeDialog();
        eq(reviewButton.focused, true, 'closing the review returns focus to its original trigger');
    }

    // A failed preview clears the same pending state, preserves the trigger
    // for the error dialog, and allows a fresh retry without a duplicate run.
    {
        const gate = deferred();
        const context = run(() => gate.promise);
        const { sandbox, get, calls, triggers, document, appended } = context;
        const reviewButton = get('reviewCleanupButton');
        reviewButton.textContent = 'Review cleanup…';
        triggers.push(reviewButton);
        document.activeElement = reviewButton;
        const pending = sandbox.confirmCleanupFor(['temp']);
        gate.resolve(response({ error: 'Preview temporarily unavailable' }, { ok: false, status: 503 }));
        await pending;

        eq(get('confirmDialog').open, false, 'a failed preview does not open a review');
        eq(reviewButton.disabled, false, 'a failed preview re-enables the review action');
        eq(reviewButton.attrs['aria-busy'], undefined, 'a failed preview clears the busy state');
        eq(reviewButton.textContent, 'Review cleanup…', 'a failed preview restores the action label');
        eq(appended.length, 1, 'a failed preview shows one error dialog');
        ok(appended[0].innerHTML.includes('Preview temporarily unavailable'), 'the server error remains readable');
        eq(context.read('apiErrorReturnFocus && apiErrorReturnFocus.id'), 'reviewCleanupButton', 'the error returns focus to the original trigger');
        eq(calls.filter(call => call.url.includes('/cleanup/run')).length, 0, 'a failed preview never runs cleanup');

        sandbox.closeApiErrorDialog(appended[0]);
        context.setPreviewHandler(() => response(validPreview('temp')));
        await sandbox.confirmCleanupFor(['temp']);
        eq(calls.filter(call => call.url.includes('/cleanup/preview')).length, 2, 'a retry makes one fresh preview request');
        eq(get('confirmDialog').open, true, 'the retry can open a valid review');
    }

    console.log(`app.js cleanup review pending state: ${passed} checks passed`);
})().catch(error => {
    console.error(error);
    process.exit(1);
});

function readType(context) {
    return context.read('pendingCleanupTypes[0]');
}
