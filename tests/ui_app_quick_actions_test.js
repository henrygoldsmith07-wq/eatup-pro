// Storage quick actions must describe the review they open, not an immediate
// find or delete. The real app.js is exercised with controlled preview responses.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const htmlPath = process.env.EATUP_APP_HTML || path.join(__dirname, '..', 'app.html');
const sourcePath = process.env.EATUP_APP_SOURCE || path.join(__dirname, '..', 'static', 'app.js');
const html = fs.readFileSync(htmlPath, 'utf8');
const source = fs.readFileSync(sourcePath, 'utf8');
let passed = 0;
function ok(condition, message) { assert.ok(condition, message); passed++; }
function eq(actual, expected, message) { assert.strictEqual(actual, expected, message); passed++; }

function element(id, tagName = 'div') {
    const classes = new Set();
    let markup = '';
    return {
        id,
        tagName,
        textContent: '',
        value: '',
        disabled: false,
        open: false,
        focused: false,
        removed: false,
        style: {},
        children: [],
        attrs: {},
        listeners: {},
        classes,
        get innerHTML() { return markup; },
        set innerHTML(value) { markup = String(value); if (value === '') this.children = []; },
        classList: {
            add: name => classes.add(name),
            remove: name => classes.delete(name),
            contains: name => classes.has(name),
            toggle: (name, force) => {
                if (force === undefined) force = !classes.has(name);
                force ? classes.add(name) : classes.delete(name);
            },
        },
        appendChild(child) { this.children.push(child); },
        setAttribute(name, value) { this.attrs[name] = String(value); },
        removeAttribute(name) { delete this.attrs[name]; },
        addEventListener(type, handler) { this.listeners[type] = handler; },
        focus() { this.focused = true; },
        showModal() { this.open = true; },
        close() { this.open = false; },
        getClientRects() { return this.removed ? [] : [1]; },
        contains(child) { return this.children.includes(child); },
        querySelector(selector) {
            if (selector === 'button') {
                if (!this.dismissButton) this.dismissButton = element('dismiss', 'button');
                return this.dismissButton;
            }
            return element(`${this.id}:query:${selector}`);
        },
        remove() { this.removed = true; },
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

function validPreview(type) {
    return {
        status: 'preview',
        preview_id: `review-${type}`,
        cleanup_type: type,
        files_deleted: 1,
        space_freed_bytes: 1024,
        intended_actions: [`C:/data/${type}.tmp`],
        skips: [],
        adapter_failures: [],
    };
}

function run(previewHandler) {
    const nodes = new Map();
    const appended = [];
    const calls = [];
    const get = id => {
        if (!nodes.has(id)) nodes.set(id, element(id));
        return nodes.get(id);
    };
    const fetchStub = async (url, init) => {
        const body = JSON.parse((init && init.body) || '{}');
        calls.push({ url, body });
        if (url.includes('/cleanup/preview')) {
            return previewHandler ? previewHandler(body) : response(validPreview(body.type));
        }
        throw new Error(`Unexpected request: ${url}`);
    };
    const store = new Map();
    const sandbox = {
        console: { error() {} },
        location: { protocol: 'http:' },
        sessionStorage: {
            getItem: key => store.has(key) ? store.get(key) : null,
            setItem: (key, value) => store.set(key, String(value)),
            removeItem: key => store.delete(key),
        },
        localStorage: { getItem: () => null, setItem() {} },
        Headers: class { constructor() {} set() {} },
        setTimeout: handler => { handler(); return 0; },
        alert() { throw new Error('alert() must not be called'); },
    };
    sandbox.window = { fetch: fetchStub, addEventListener() {} };
    sandbox.fetch = (...args) => sandbox.window.fetch(...args);
    sandbox.document = {
        addEventListener() {},
        getElementById: get,
        querySelector: selector => get(`query:${selector}`),
        querySelectorAll: selector => selector === '[role="alertdialog"]'
            ? appended.filter(item => !item.removed && item.attrs.role === 'alertdialog')
            : [],
        createElement: tag => element(tag, tag),
        body: { appendChild(item) { appended.push(item); } },
        documentElement: { classList: { add() {}, remove() {}, contains() { return false; } } },
        activeElement: null,
        contains: item => !!item && !item.removed,
    };
    vm.createContext(sandbox);
    vm.runInContext(source, sandbox, { filename: sourcePath });
    return { sandbox, get, calls, appended };
}

const expected = {
    temp: ['Review temporary files', 'Preview temporary files first', 'Clear Temp Files'],
    duplicates: ['Review duplicate files', 'Preview duplicate files first', 'Find Duplicates'],
    large: ['Review large files', 'Preview files over 1 GB first', 'Large Files'],
    all: ['Review smart cleanup', 'Preview recommended files first', 'Smart Cleanup'],
};

(async () => {
    const buttons = [...html.matchAll(/<button\b([^>]*data-action="quick-(temp|duplicates|large|all)"[^>]*)>([\s\S]*?)<\/button>/g)];
    eq(buttons.length, 4, 'all four Storage quick actions remain present');
    for (const match of buttons) {
        const [, attributes, action, body] = match;
        const [heading, description, oldHeading] = expected[action];
        ok(body.includes(`<h2 class="font-bold">${heading}</h2>`), `${action} names the review action`);
        ok(body.includes(`<p class="text-sm ${action === 'all' ? 'opacity-90' : 'text-neutral-500'}">${description}</p>`), `${action} explains the preview step`);
        ok(!body.includes(oldHeading), `${action} removes the misleading old heading`);
        ok(attributes.includes('aria-describedby="quickActionNote"'), `${action} exposes the shared review explanation`);
        ok(body.includes('aria-hidden="true"'), `${action} hides its decorative icon from screen readers`);
    }
    ok(html.includes('id="quickActionNote"'), 'the shared review explanation has a stable accessible reference');
    ok(html.includes('Every quick action opens a review. Nothing moves to the Recycle Bin until you confirm.'), 'the explanation says when deletion can happen');

    // Each visible action keeps its existing preview type and opens a review;
    // none of these entry points may call the destructive run endpoint.
    {
        const context = run();
        const { sandbox, get, calls } = context;
        vm.runInContext('lastScanResults = { drive: "D:/Projects" }', sandbox);
        get('scanTarget').value = 'D:/Projects';
        for (const [action, type] of [['temp', 'temp'], ['duplicates', 'duplicates'], ['large', 'large'], ['all', 'smart']]) {
            await sandbox.quickClean(action);
            const previews = calls.filter(call => call.url.includes('/cleanup/preview'));
            eq(previews.length, 1, `${action} makes one preview request`);
            eq(previews[0].body.type, type, `${action} keeps its established cleanup type`);
            eq(get('confirmDialog').open, true, `${action} opens the review dialog`);
            eq(get('scanTarget').value, 'D:/Projects', `${action} preserves the typed target`);
            eq(calls.filter(call => call.url.includes('/cleanup/run')).length, 0, `${action} never runs deletion before confirmation`);
            calls.length = 0;
            sandbox.closeDialog();
        }
    }

    // The no-scan and failed-preview states remain honest and non-destructive.
    {
        const context = run();
        await context.sandbox.quickClean('duplicates');
        eq(context.calls.length, 0, 'no scan means no preview or deletion request');
        eq(context.appended.length, 1, 'no scan shows one readable error');
        ok(context.appended[0].innerHTML.includes('Run a scan first'), 'the no-scan error explains the next step');
    }
    {
        const context = run(() => response({ error: 'Preview unavailable' }, { ok: false, status: 503 }));
        vm.runInContext('lastScanResults = { drive: "E:/Phone" }', context.sandbox);
        context.get('scanTarget').value = 'E:/Phone';
        await context.sandbox.quickClean('temp');
        eq(context.get('confirmDialog').open, false, 'a failed preview does not open a review');
        eq(context.appended.length, 1, 'a failed preview shows one readable error');
        ok(context.appended[0].innerHTML.includes('Preview unavailable'), 'the preview failure remains visible');
        eq(context.get('scanTarget').value, 'E:/Phone', 'a failed preview preserves the typed target');
        eq(context.calls.filter(call => call.url.includes('/cleanup/run')).length, 0, 'a failed preview never runs deletion');
    }

    console.log(`app.js quick-action review wording: ${passed} checks passed`);
})().catch(error => {
    console.error(error);
    process.exit(1);
});
