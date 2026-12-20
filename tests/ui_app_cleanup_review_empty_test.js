// Empty cleanup reviews must explain the zero result without changing the
// preview-bound confirmation flow. Loads the real app.js in a VM with
// controlled fetch responses. EATUP_APP_SOURCE supports baseline A/B checks.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const sourcePath = process.env.EATUP_APP_SOURCE || path.join(__dirname, '..', 'static', 'app.js');
const htmlPath = process.env.EATUP_APP_HTML || path.join(__dirname, '..', 'app.html');
const source = fs.readFileSync(sourcePath, 'utf8');
const html = fs.readFileSync(htmlPath, 'utf8');
let passed = 0;
function ok(condition, message) { assert.ok(condition, message); passed++; }
function eq(actual, expected, message) { assert.strictEqual(actual, expected, message); passed++; }

function element(id, tagName) {
    const classes = new Set();
    let htmlValue = '';
    return {
        id,
        tagName: tagName || 'div',
        textContent: '',
        value: '',
        open: false,
        focused: false,
        disabled: false,
        removed: false,
        style: {},
        children: [],
        attrs: {},
        classes,
        listeners: {},
        get innerHTML() { return htmlValue; },
        set innerHTML(value) { htmlValue = String(value); if (value === '') this.children = []; },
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
        getClientRects() { return this.removed ? [] : [1]; },
        querySelector() { return element('query'); },
        remove() { this.removed = true; },
    };
}

function preview(overrides = {}) {
    return {
        status: 'preview',
        preview_id: 'review-temp',
        cleanup_type: 'temp',
        files_deleted: 0,
        space_freed_bytes: 0,
        intended_actions: [],
        skips: [],
        adapter_failures: [],
        ...overrides,
    };
}

function run(payload) {
    const nodes = new Map();
    const calls = [];
    const get = id => {
        if (!nodes.has(id)) nodes.set(id, element(id));
        return nodes.get(id);
    };
    const fetchStub = async (url, init) => {
        const body = JSON.parse((init && init.body) || '{}');
        calls.push({ url, body });
        if (url.includes('/cleanup/preview')) {
            return { ok: true, status: 200, json: async () => ({ ...payload, preview_id: 'review-' + body.type }) };
        }
        throw new Error('Unexpected request: ' + url);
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
        querySelectorAll: () => [],
        createElement: tag => element(tag, tag),
        body: { appendChild() {} },
        documentElement: { classList: { add() {}, remove() {}, contains() { return false; } } },
        activeElement: null,
        contains: () => true,
    };
    vm.createContext(sandbox);
    vm.runInContext(source, sandbox, { filename: sourcePath });
    return { sandbox, get, calls };
}

(async () => {
    // A valid empty preview opens a review, but explains that there is nothing
    // to move and gives a safe next step. No destructive request is made.
    {
        const { sandbox, get, calls } = run(preview());
        get('scanTarget').value = 'D:/typed';
        await sandbox.confirmCleanupFor(['temp']);
        eq(get('confirmDialog').open, true, 'empty preview opens its review');
        eq(get('reviewSummary').textContent,
            'This cleanup review found 0 file(s). Nothing will be moved. Run a new scan or choose another category.',
            'empty review explains the zero result and next step');
        ok(!get('reviewSummary').textContent.includes('Only the files listed below'),
            'empty review does not point to a nonexistent item list');
        eq(get('reviewActions').children.length, 0, 'empty review has no fabricated action rows');
        eq(get('reviewSkips').children.length, 0, 'empty review has no fabricated skip rows');
        eq(get('reviewFailures').children.length, 0, 'empty review has no fabricated failure rows');
        eq(get('confirmCleanupButton').disabled, true, 'empty review keeps confirmation disabled');
        eq(get('scanTarget').value, 'D:/typed', 'empty review preserves typed input');
        eq(calls.length, 1, 'empty review makes only its preview request');
        ok(!calls.some(call => call.url.includes('/cleanup/run')), 'empty review never runs cleanup');
        sandbox.closeDialog();
        eq(get('confirmDialog').open, false, 'empty review can be cancelled');
        eq(calls.length, 1, 'cancelling adds no destructive request');
    }

    // An ordinary non-empty review keeps its established receipt and enabled
    // confirmation rather than receiving the empty-state copy.
    {
        const { sandbox, get, calls } = run(preview({
            files_deleted: 1,
            space_freed_bytes: 1024 * 1024,
            intended_actions: ['C:/data/stale.tmp'],
        }));
        await sandbox.confirmCleanupFor(['temp']);
        ok(get('reviewSummary').textContent.includes('1 file(s)'), 'non-empty review keeps its file count');
        ok(get('reviewSummary').textContent.includes('would be moved to the Recycle Bin'), 'non-empty review keeps its receipt wording');
        ok(!get('reviewSummary').textContent.includes('Nothing will be moved'), 'non-empty review does not use empty copy');
        eq(get('reviewActions').children[1].textContent, 'C:/data/stale.tmp', 'non-empty review keeps its itemized path');
        eq(get('confirmCleanupButton').disabled, false, 'non-empty review keeps confirmation enabled');
        eq(calls.length, 1, 'non-empty review still makes only a preview request');
    }

    // Zero moved files with an exception is not an empty review: its skip
    // remains visible and the established exception summary is retained.
    {
        const { sandbox, get } = run(preview({
            skips: [{ path: 'C:/data/changed.tmp', reason: 'candidate_modified' }],
        }));
        await sandbox.confirmCleanupFor(['temp']);
        ok(!get('reviewSummary').textContent.includes('Nothing will be moved'), 'exception review does not use the completely-empty copy');
        ok(get('reviewSummary').textContent.includes('1 skipped'), 'exception review keeps its skip count');
        eq(get('reviewSkips').children[1].textContent, 'C:/data/changed.tmp — candidate_modified', 'exception review keeps its itemized skip');
        eq(get('confirmCleanupButton').disabled, true, 'zero-file exception review remains unconfirmable');
    }

    // The explanation uses the existing polite status region, so it does not
    // introduce a second live region or move focus unexpectedly.
    ok(html.includes('id="reviewSummary" role="status" aria-live="polite"'), 'review summary remains a polite status region');
    eq((html.match(/id="reviewSummary"/g) || []).length, 1, 'review summary id remains unique');

    console.log(`PASS: ${path.basename(__filename)} (${passed} checks)`);
})().catch(error => {
    console.error(`FAIL: ${path.basename(__filename)}: ${error.message}`);
    process.exit(1);
});
