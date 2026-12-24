// Result-screen visuals must describe the outcome, not always look successful.
// Loads the real app.js in a VM with a stub DOM. EATUP_APP_SOURCE and
// EATUP_APP_HTML support A/B checks against saved pre-fix copies.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const sourcePath = process.env.EATUP_APP_SOURCE || path.join(__dirname, '..', 'static', 'app.js');
const htmlPath = process.env.EATUP_APP_HTML || path.join(__dirname, '..', 'app.html');
const cssPath = process.env.EATUP_APP_CSS || path.join(__dirname, '..', 'static', 'app.css');
const source = fs.readFileSync(sourcePath, 'utf8');
const html = fs.readFileSync(htmlPath, 'utf8');
const css = fs.readFileSync(cssPath, 'utf8');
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

function run() {
    const nodes = new Map();
    const get = id => {
        if (!nodes.has(id)) nodes.set(id, element(id));
        return nodes.get(id);
    };
    const fetchStub = async () => { throw new Error('Unexpected fetch in result rendering test'); };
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
    sandbox.fetch = fetchStub;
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
    return { sandbox, get };
}

function receipt(overrides = {}) {
    return {
        status: 'success',
        cleanup_type: 'smart',
        files_deleted: 1,
        space_freed_bytes: 1024 ** 3,
        space_freed_mb: 1024,
        intended_actions: ['C:/data/ok.tmp'],
        skips: [],
        adapter_failures: [],
        errors: [],
        ...overrides,
    };
}

const CHECK_PATH = 'M5 13l4 4L19 7';
const WARNING_PATH = 'M12 9v4m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z';
const INFO_PATH = 'M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z';

function render(overrides = {}) {
    const context = run();
    const data = receipt(overrides);
    context.sandbox.displayCleanupResults(data.space_freed_mb, data.cleanup_type, [data]);
    return context;
}

function visual(get) {
    return {
        tone: get('results-section').attrs['data-result-tone'],
        path: get('resultsIconPath').attrs.d,
        label: get('resultsAmountLabel').textContent,
        title: get('resultsTitle').textContent,
        intro: get('resultsIntro').textContent,
        message: get('freedMessage').textContent,
        amount: get('freedAmount').textContent,
    };
}

(async () => {
    // The ordinary positive result keeps the established green check and label.
    {
        const { get } = render({ space_freed_bytes: 2 * 1024 ** 3, space_freed_mb: 2048 });
        const state = visual(get);
        eq(state.tone, 'success', 'positive clean run uses the success tone');
        eq(state.path, CHECK_PATH, 'positive clean run keeps the check shape');
        eq(state.label, 'Space Freed', 'positive clean run keeps the amount label');
        eq(state.title, 'Cleanup complete', 'positive clean run keeps its heading');
        eq(state.intro, '', 'positive clean run has no repeated intro line');
        eq(state.message, '', 'positive clean run has no marketing message');
        eq(state.amount, '2.0 GB', 'positive clean run keeps its total');
    }

    // A positive run with skips is not presented as an unqualified success.
    {
        const { get } = render({ skips: [{ path: 'C:/data/changed.tmp', reason: 'candidate_modified' }] });
        const state = visual(get);
        eq(state.tone, 'warning', 'skipped run uses the warning tone');
        eq(state.path, WARNING_PATH, 'skipped run replaces the check with a warning shape');
        eq(state.label, 'Space freed with skips', 'skipped run names the exception in the amount panel');
        eq(state.title, 'Cleanup finished with skips', 'skipped run keeps its honest heading');
    }

    // A positive run with an adapter failure has a distinct failure treatment.
    {
        const { get } = render({
            adapter_failures: [{ path: 'C:/data/locked.tmp', error: 'file is locked' }],
            errors: ['C:/data/locked.tmp: file is locked'],
        });
        const state = visual(get);
        eq(state.tone, 'failure', 'failed run uses the failure tone');
        eq(state.path, WARNING_PATH, 'failed run uses a warning shape as well as color');
        eq(state.label, 'Space freed with failures', 'failed run names the failure in the amount panel');
        eq(state.title, 'Cleanup finished with failures', 'failed run keeps its honest heading');
    }

    // No moved files and no exceptions is a neutral empty outcome.
    {
        const { get } = render({ files_deleted: 0, space_freed_bytes: 0, space_freed_mb: 0, intended_actions: [] });
        const state = visual(get);
        eq(state.tone, 'neutral', 'empty run does not use the success tone');
        eq(state.path, INFO_PATH, 'empty run uses an information shape, not a check');
        eq(state.label, 'No space freed', 'empty run does not claim space was freed');
        eq(state.title, 'Nothing was removed', 'empty run keeps its zero heading');
        eq(state.amount, '0 GB', 'empty run keeps its zero amount');
    }

    // No moved files with an exception remains visible as a warning, not green.
    {
        const { get } = render({
            files_deleted: 0,
            space_freed_bytes: 0,
            space_freed_mb: 0,
            intended_actions: [],
            skips: [{ path: 'C:/data/changed.tmp', reason: 'candidate_modified' }],
        });
        const state = visual(get);
        eq(state.tone, 'warning', 'zero run with a skip uses the warning tone');
        eq(state.path, WARNING_PATH, 'zero run with a skip has a non-success shape');
        eq(state.label, 'No space freed', 'zero run with a skip still reports no freed space');
    }

    // Moving a zero-byte file is distinct from moving nothing, but still must
    // not show a green space-freed panel for a zero total.
    {
        const { get } = render({ space_freed_bytes: 0, space_freed_mb: 0 });
        const state = visual(get);
        eq(state.tone, 'neutral', 'zero-byte move uses the neutral tone');
        eq(state.path, INFO_PATH, 'zero-byte move uses an information shape');
        eq(state.label, 'No measurable space freed', 'zero-byte move explains the zero total');
        eq(state.title, 'Cleanup finished', 'zero-byte move keeps its distinct heading');
    }

    // A zero-byte move with an exception uses the warning treatment.
    {
        const { get } = render({
            space_freed_bytes: 0,
            space_freed_mb: 0,
            adapter_failures: [{ path: 'C:/data/locked.tmp', error: 'file is locked' }],
            errors: ['C:/data/locked.tmp: file is locked'],
        });
        const state = visual(get);
        eq(state.tone, 'warning', 'zero-byte move with an exception uses warning');
        eq(state.label, 'No measurable space freed', 'zero-byte exception keeps the measurable-total wording');
        eq(state.title, 'Cleanup finished with exceptions', 'zero-byte exception keeps its heading');
    }

    // A later result must reset every visual field, not inherit an earlier tone.
    {
        const context = run();
        const failure = receipt({
            adapter_failures: [{ path: 'C:/data/locked.tmp', error: 'file is locked' }],
            errors: ['C:/data/locked.tmp: file is locked'],
        });
        context.sandbox.displayCleanupResults(failure.space_freed_mb, failure.cleanup_type, [failure]);
        eq(visual(context.get).tone, 'failure', 'first result sets failure tone');
        const success = receipt({ space_freed_bytes: 2 * 1024 ** 3, space_freed_mb: 2048 });
        context.sandbox.displayCleanupResults(success.space_freed_mb, success.cleanup_type, [success]);
        const state = visual(context.get);
        eq(state.tone, 'success', 'later success resets the tone');
        eq(state.path, CHECK_PATH, 'later success restores the check shape');
        eq(state.label, 'Space Freed', 'later success restores the label');
    }

    // The real HTML and CSS contain the hooks and non-color cues used above.
    for (const hook of ['id="resultsIcon"', 'id="resultsIconPath"', 'id="resultsAmountPanel"', 'id="resultsAmountLabel"', 'data-result-tone="success"', 'aria-hidden="true"']) {
        ok(html.includes(hook), `app.html contains ${hook}`);
    }
    for (const tone of ['success', 'warning', 'failure', 'neutral']) {
        ok(css.includes(`[data-result-tone="${tone}"]`), `app.css contains the ${tone} result treatment`);
    }
    ok(css.includes('#15803d') && css.includes('#065f46'), 'app.css keeps the success gradient dark enough for white text');
    ok(css.includes('#resultsAmountPanel'), 'app.css styles the amount panel for every result state');

    console.log(`PASS: ${path.basename(__filename)} (${passed} checks)`);
})().catch(error => {
    console.error(`FAIL: ${path.basename(__filename)}: ${error.message}`);
    process.exit(1);
});
