// A cleanup review must describe the category and operation that was requested.
// Loads the real static/app.js with controlled fetch responses and no live backend.
// EATUP_APP_SOURCE supports an A/B check against the saved round-start source.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const sourcePath = process.env.EATUP_APP_SOURCE || path.join(__dirname, '..', 'static', 'app.js');
const source = fs.readFileSync(sourcePath, 'utf8');
let passed = 0;
const failures = [];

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
        querySelector(selector) {
            if (selector === 'button') {
                if (!this.dismissButton) this.dismissButton = element('dismiss', 'button', documentRef);
                return this.dismissButton;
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

function response(body) {
    return { ok: true, status: 200, statusText: 'OK', json: async () => body };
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
    const documentRef = {
        activeElement: null,
        addEventListener() {},
        getElementById: id => get(id),
        querySelector: selector => get(`query:${selector}`),
        querySelectorAll: selector => selector === '[role="alertdialog"]'
            ? appended.filter(el => !el.removed)
            : [],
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
    const fetchStub = async (url, init) => {
        const body = JSON.parse((init && init.body) || '{}');
        calls.push({ url, body });
        if (url.includes('/cleanup/preview')) return previewHandler(body);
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
    sandbox.document = documentRef;
    vm.createContext(sandbox);
    vm.runInContext(source, sandbox, { filename: sourcePath });
    get('reviewCleanupButton').textContent = 'Review cleanup…';
    return {
        sandbox, get, calls, appended, document: documentRef,
        read: expression => vm.runInContext(expression, sandbox),
    };
}

async function check(name, fn) {
    try {
        await fn();
        console.log(`PASS ${name}`);
    } catch (error) {
        failures.push(`${name}: ${error.message}`);
        console.error(`FAIL ${name}: ${error.message}`);
    }
}

function expectRejected(context, requestedType, field) {
    const { get, calls, appended } = context;
    eq(get('confirmDialog').open, false, `${field} mismatch never opens the review`);
    eq(appended.length, 1, `${field} mismatch shows one error dialog`);
    eq(appended[0].attrs.role, 'alertdialog', `${field} mismatch keeps the accessible error role`);
    ok(appended[0].innerHTML.includes('Cleanup review could not be read'), `${field} mismatch uses the review-error heading`);
    ok(appended[0].innerHTML.includes(`invalid ${field}`), `${field} mismatch names the invalid field`);
    eq(get('scanTarget').value, 'D:/Projects', `${field} mismatch preserves the typed scan target`);
    eq(get('reviewCleanupButton').disabled, false, `${field} mismatch restores the review action`);
    eq(get('reviewCleanupButton').attrs['aria-busy'], undefined, `${field} mismatch clears the busy state`);
    eq(get('reviewCleanupButton').textContent, 'Review cleanup…', `${field} mismatch restores the action label`);
    ok(!calls.some(call => call.url.includes('/cleanup/run')), `${field} mismatch cannot trigger a destructive run`);
    eq(context.read('pendingCleanupTypes.length'), 0, `${field} mismatch leaves no pending review`);
}

(async () => {
    await check('matching preview success', async () => {
        const context = run(body => response(validPreview(body.type)));
        const { sandbox, get, calls, appended } = context;
        get('scanTarget').value = 'D:/Projects';
        await sandbox.confirmCleanupFor(['temp']);
        eq(get('confirmDialog').open, true, 'a matching preview opens its review');
        ok(get('reviewSummary').textContent.includes('1 file(s)'), 'the matching count is rendered');
        eq(get('confirmCleanupButton').disabled, false, 'a non-empty matching review can be confirmed');
        eq(context.read('pendingPreviewIds').temp, 'review-temp', 'the matching token is retained');
        eq(get('scanTarget').value, 'D:/Projects', 'success preserves typed input');
        eq(appended.length, 0, 'success shows no error');
        ok(!calls.some(call => call.url.includes('/cleanup/run')), 'preparing a review makes no destructive request');
    });

    await check('matching empty preview', async () => {
        const payload = validPreview('temp');
        payload.files_deleted = 0;
        payload.space_freed_bytes = 0;
        payload.intended_actions = [];
        const context = run(() => response(payload));
        const { sandbox, get, appended } = context;
        await sandbox.confirmCleanupFor(['temp']);
        eq(get('confirmDialog').open, true, 'an empty matching preview still opens');
        eq(get('confirmCleanupButton').disabled, true, 'an empty review cannot be confirmed');
        ok(get('reviewSummary').textContent.includes('0 file(s)'), 'the empty state reports zero honestly');
        eq(appended.length, 0, 'the empty state is not an error');
    });

    await check('category binding', async () => {
        const context = run(() => response(validPreview('large')));
        context.get('scanTarget').value = 'D:/Projects';
        await context.sandbox.confirmCleanupFor(['temp']);
        expectRejected(context, 'temp', 'cleanup category');
    });

    await check('operation status binding', async () => {
        const payload = validPreview('temp');
        payload.status = 'success';
        const context = run(() => response(payload));
        context.get('scanTarget').value = 'D:/Projects';
        await context.sandbox.confirmCleanupFor(['temp']);
        expectRejected(context, 'temp', 'status');
    });

    await check('required category field', async () => {
        const payload = validPreview('temp');
        delete payload.cleanup_type;
        const context = run(() => response(payload));
        context.get('scanTarget').value = 'D:/Projects';
        await context.sandbox.confirmCleanupFor(['temp']);
        expectRejected(context, 'temp', 'cleanup category');
    });

    await check('loading and recovery', async () => {
        const gate = deferred();
        const context = run(() => gate.promise);
        const { sandbox, get } = context;
        const pending = sandbox.confirmCleanupFor(['temp']);
        eq(get('reviewCleanupButton').disabled, true, 'the review action is disabled while loading');
        eq(get('reviewCleanupButton').attrs['aria-busy'], 'true', 'loading is exposed to assistive technology');
        eq(get('reviewCleanupButton').textContent, 'Preparing review...', 'the loading label explains the wait');
        gate.resolve(response(validPreview('temp')));
        await pending;
        eq(get('confirmDialog').open, true, 'the loaded matching review opens');
        eq(get('reviewCleanupButton').disabled, false, 'the action recovers after loading');
        eq(get('reviewCleanupButton').attrs['aria-busy'], undefined, 'the busy state clears after loading');
        eq(get('reviewCleanupButton').textContent, 'Review cleanup…', 'the action label recovers after loading');
    });

    if (failures.length) {
        throw new Error(`${failures.length} focused case(s) failed: ${failures.join(' | ')}`);
    }
    console.log(`PASS: ${path.basename(__filename)} (${passed} checks)`);
})().catch(error => {
    console.error(`FAIL: ${path.basename(__filename)}: ${error.message}`);
    process.exit(1);
});
