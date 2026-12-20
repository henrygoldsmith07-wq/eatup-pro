// Cleanup failures must preserve actionable API detail and classify malformed
// preview JSON as a response problem. Loads the real static/app.js with a
// controlled DOM and fetch. EATUP_APP_SOURCE supports baseline A/B checks;
// EATUP_TEST_CASE can isolate one named case for the baseline evidence.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const sourcePath = process.env.EATUP_APP_SOURCE || path.join(__dirname, '..', 'static', 'app.js');
const source = fs.readFileSync(sourcePath, 'utf8');
const onlyCase = process.env.EATUP_TEST_CASE || 'all';
let passed = 0;
let documentRef = null;

function eq(actual, expected, message) { assert.strictEqual(actual, expected, message); passed++; }
function ok(condition, message) { assert.ok(condition, message); passed++; }

function element(id, tagName = 'div') {
    const classes = new Set();
    let html = '';
    const el = {
        id,
        tagName,
        textContent: '',
        value: '',
        title: '',
        open: false,
        focused: false,
        disabled: false,
        removed: false,
        hidden: false,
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
        appendChild(child) { this.children.push(child); child.parent = this; return child; },
        setAttribute(name, value) { this.attrs[name] = String(value); },
        removeAttribute(name) { delete this.attrs[name]; },
        addEventListener(type, fn) { this.listeners[type] = fn; },
        focus() {
            if (documentRef && documentRef.activeElement && documentRef.activeElement !== this) {
                documentRef.activeElement.focused = false;
            }
            this.focused = true;
            if (documentRef) documentRef.activeElement = this;
        },
        select() {},
        showModal() { this.open = true; },
        close() { this.open = false; },
        getClientRects() { return this.removed || this.hidden ? [] : [1]; },
        contains(child) { return this.children.includes(child); },
        querySelector(selector) {
            if (this.id === 'scanModal' && selector === '[role="alertdialog"]') return null;
            if (!this.queried) this.queried = {};
            if (!this.queried[selector]) {
                const child = element(`${this.id}:${selector}`, selector === 'button' ? 'button' : 'div');
                child.parent = this;
                this.queried[selector] = child;
            }
            return this.queried[selector];
        },
        remove() {
            this.removed = true;
            if (documentRef && documentRef.activeElement === this) documentRef.activeElement = documentRef.body;
        },
        closest() { return null; },
    };
    return el;
}

function response(body, overrides = {}) {
    return {
        ok: overrides.ok === undefined ? true : overrides.ok,
        status: overrides.status || 200,
        statusText: overrides.statusText === undefined ? 'OK' : overrides.statusText,
        json: overrides.json || (async () => body),
    };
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

function validRun(type) {
    return {
        status: 'success',
        cleanup_type: type,
        files_deleted: 1,
        space_freed_bytes: 1024 ** 2,
        space_freed_mb: 1,
        intended_actions: [`C:/data/${type}.tmp`],
        skips: [],
        adapter_failures: [],
        errors: [],
        cleanup_id: `run-${type}`,
        timestamp: '2026-12-19T18:00:00',
    };
}

function run(options = {}) {
    const nodes = new Map();
    const appended = [];
    const calls = [];
    const events = {};
    const get = id => {
        if (!nodes.has(id)) nodes.set(id, element(id));
        return nodes.get(id);
    };
    const fetchStub = async (url, init) => {
        const body = JSON.parse((init && init.body) || '{}');
        calls.push({ url, body });
        if (url.includes('/cleanup/preview')) {
            return options.previewResponse
                ? options.previewResponse(body)
                : response(validPreview(body.type));
        }
        if (url.includes('/cleanup/run')) {
            return options.runResponse
                ? options.runResponse(body)
                : response(validRun(body.type));
        }
        throw new Error('Unexpected fetch: ' + url);
    };
    const store = new Map();
    const body = element('body', 'body');
    body.appendChild = child => { appended.push(child); child.parent = body; return child; };
    documentRef = {
        activeElement: body,
        body,
        addEventListener(type, fn) { events[type] = fn; },
        getElementById: get,
        querySelector: selector => get(`query:${selector}`),
        querySelectorAll: selector => selector === '[role="alertdialog"]'
            ? appended.filter(el => !el.removed && el.attrs.role === 'alertdialog')
            : [],
        createElement: tag => element(tag, tag),
        documentElement: { classList: { add() {}, remove() {}, contains() { return false; } } },
        contains: el => !!el && !el.removed,
    };
    const sandbox = {
        console: { error() {} },
        location: { protocol: 'http:', reload() {} },
        sessionStorage: {
            getItem: key => (store.has(key) ? store.get(key) : null),
            setItem: (key, value) => store.set(key, String(value)),
            removeItem: key => store.delete(key),
        },
        localStorage: { getItem: () => null, setItem() {} },
        Headers: class { constructor() {} set() {} },
        setTimeout: fn => { fn(); return 0; },
        clearTimeout() {},
        alert() { throw new Error('alert() must not be called'); },
        document: documentRef,
    };
    sandbox.window = { fetch: fetchStub, addEventListener() {} };
    sandbox.fetch = (...args) => sandbox.window.fetch(...args);
    vm.createContext(sandbox);
    vm.runInContext(source, sandbox, { filename: sourcePath });
    return { sandbox, get, calls, appended, events };
}

async function openValidReview(context, target = 'D:/Projects') {
    context.get('scanTarget').value = target;
    context.get('reviewCleanupButton').textContent = 'Review cleanup…';
    await context.sandbox.confirmCleanupFor(['smart']);
    eq(context.get('confirmDialog').open, true, 'the controlled valid preview opens its review');
}

async function testCase(name, fn) {
    if (onlyCase === 'all' || onlyCase === name) await fn();
}

(async () => {
    await testCase('run-detail', async () => {
        const detail = 'Cleanup review expired. Review again. No files were changed.';
        const context = run({
            runResponse: () => response({ error: detail }, { ok: false, status: 409, statusText: 'Conflict' }),
        });
        await openValidReview(context);
        await context.sandbox.executeCleanup();
        const runCalls = context.calls.filter(call => call.url.includes('/cleanup/run'));
        eq(runCalls.length, 1, 'run detail makes one reviewed run request');
        eq(runCalls[0].body.preview_id, 'review-smart', 'run detail keeps the review token');
        eq(context.appended.length, 1, 'run detail shows one error dialog');
        ok(context.appended[0].innerHTML.includes(detail), 'run detail preserves the server refusal verbatim');
        ok(context.appended[0].innerHTML.includes('Cleanup could not be completed'), 'run detail keeps the cleanup error heading');
        ok(context.appended[0].innerHTML.includes('Check the Recycle Bin'), 'run detail keeps conservative recovery guidance');
        eq(context.get('resultsTitle').textContent, '', 'run detail renders no success or zero result');
        eq(context.get('scanTarget').value, 'D:/Projects', 'run detail preserves typed input');
        eq(context.appended[0].querySelector('button').focused, true, 'run detail focuses Dismiss');
    });

    await testCase('run-fallback', async () => {
        const context = run({
            runResponse: () => response(null, {
                ok: false,
                status: 503,
                statusText: '',
                json: async () => { throw new SyntaxError('invalid error JSON'); },
            }),
        });
        await openValidReview(context, 'E:/Fallback');
        await context.sandbox.executeCleanup();
        eq(context.appended.length, 1, 'run fallback shows one error dialog');
        ok(context.appended[0].innerHTML.includes('Cleanup failed: 503'), 'run fallback includes the numeric status when status text is empty');
        ok(!context.appended[0].innerHTML.includes('invalid error JSON'), 'run fallback does not leak a parser exception as user guidance');
        eq(context.get('scanTarget').value, 'E:/Fallback', 'run fallback preserves typed input');
    });

    await testCase('preview-json', async () => {
        const context = run({
            previewResponse: () => response(null, {
                json: async () => { throw new SyntaxError('invalid preview JSON'); },
            }),
        });
        context.get('scanTarget').value = 'F:/Preview';
        context.get('reviewCleanupButton').textContent = 'Review cleanup…';
        await context.sandbox.confirmCleanupFor(['smart']);
        eq(context.get('confirmDialog').open, false, 'malformed preview JSON opens no review');
        eq(context.appended.length, 1, 'malformed preview JSON shows one error dialog');
        ok(context.appended[0].innerHTML.includes('Cleanup review could not be read'), 'malformed preview JSON uses the response-error heading');
        ok(context.appended[0].innerHTML.includes('invalid JSON'), 'malformed preview JSON explains the unreadable body');
        ok(context.appended[0].innerHTML.includes('Run a new scan and review again'), 'malformed preview JSON gives review recovery guidance');
        ok(!context.appended[0].innerHTML.includes('Unable to reach the API'), 'malformed preview JSON is not mislabeled as connectivity');
        eq(context.get('reviewCleanupButton').disabled, false, 'malformed preview JSON re-enables the review trigger');
        eq(context.get('reviewCleanupButton').textContent, 'Review cleanup…', 'malformed preview JSON restores the trigger label');
        eq(context.get('scanTarget').value, 'F:/Preview', 'malformed preview JSON preserves typed input');
        eq(context.appended[0].querySelector('button').focused, true, 'malformed preview JSON focuses Dismiss');
        ok(!context.calls.some(call => call.url.includes('/cleanup/run')), 'malformed preview JSON cannot trigger a run');
    });

    await testCase('hostile-detail', async () => {
        const context = run({
            runResponse: () => response(
                { error: '<img src=x onerror=alert(1)> Review again.' },
                { ok: false, status: 409, statusText: 'Conflict' }
            ),
        });
        await openValidReview(context);
        await context.sandbox.executeCleanup();
        eq(context.appended.length, 1, 'hostile detail shows one error dialog');
        ok(context.appended[0].innerHTML.includes('&lt;img src=x onerror=alert(1)&gt; Review again.'), 'hostile detail remains escaped text');
        ok(!context.appended[0].innerHTML.includes('<img src=x'), 'hostile detail is not injected as markup');
    });

    await testCase('success-control', async () => {
        const context = run();
        await openValidReview(context, 'G:/Success');
        await context.sandbox.executeCleanup();
        eq(context.get('resultsTitle').textContent, 'Cleanup Complete!', 'valid success keeps its result heading');
        eq(context.appended.length, 0, 'valid success shows no error dialog');
        eq(context.get('scanTarget').value, 'G:/Success', 'valid success preserves typed input');
        const runCalls = context.calls.filter(call => call.url.includes('/cleanup/run'));
        eq(runCalls.length, 1, 'valid success makes one run request');
        eq(runCalls[0].body.preview_id, 'review-smart', 'valid success keeps its review token');
    });

    console.log(`app.js cleanup error detail: ${passed} checks passed`);
})().catch(error => {
    console.error(error);
    process.exit(1);
});
