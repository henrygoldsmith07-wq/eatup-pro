// UI-level check that cleanup review lines wrap long unbroken API-derived
// tokens (deep file paths, skip reasons, adapter errors) instead of overflowing
// the review dialog sideways on narrow screens. Loads the real static/app.js in
// a VM with a minimal DOM and stubbed fetch, like tests/ui_app_review_test.js.
// Usage: node tests/ui_app_review_wrap_test.js [alternate app.js path]
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const source = fs.readFileSync(
    process.argv[2] || path.join(__dirname, '..', 'static', 'app.js'),
    'utf8'
);

// A realistic deep path with no spaces: 125 unbroken characters.
const LONG_PATH = 'C:\\Users\\rober\\Projects\\eatup-pro\\node_modules\\@typescript-eslint\\typescript-estree\\node_modules\\typescript\\lib\\typescript.js';

function element(id) {
    const el = {
        id,
        textContent: '',
        innerHTML: '',
        disabled: false,
        className: '',
        style: {},
        children: [],
        focused: false,
        classList: { add() {}, remove() {}, toggle() {} },
        appendChild(child) { this.children.push(child); },
        setAttribute() {},
        removeAttribute() {},
        addEventListener() {},
        focus() { this.focused = true; },
        showModal() { this.open = true; },
        close() { this.open = false; },
        querySelector() { return { focus() {} }; },
    };
    return el;
}

function run() {
    const nodes = new Map();
    const get = id => {
        if (!nodes.has(id)) nodes.set(id, element(id));
        return nodes.get(id);
    };
    const calls = [];
    const previewResponse = {
        status: 'preview',
        preview_id: 'review-temp',
        files_deleted: 2,
        space_freed_bytes: 2 * 1024 ** 3,
        intended_actions: [LONG_PATH, 'C:\\temp\\short.tmp'],
        skips: [{ path: LONG_PATH, reason: 'candidate_modified' }],
        adapter_failures: [{ path: LONG_PATH, error: 'EACCES: permission denied' }],
    };
    const runResponse = {
        status: 'success',
        cleanup_type: 'temp',
        files_deleted: 1,
        space_freed_bytes: 1024 ** 3,
        space_freed_mb: 1024,
        intended_actions: [LONG_PATH],
        skips: [],
        adapter_failures: [],
        errors: [],
    };

    const fetchStub = async (url, init) => {
        const body = JSON.parse((init && init.body) || '{}');
        calls.push({ url, body });
        const payload = url.includes('/cleanup/preview')
            ? { ...previewResponse, preview_id: 'review-' + body.type, cleanup_type: body.type }
            : { ...runResponse, cleanup_type: body.type };
        return { ok: true, status: 200, json: async () => payload };
    };

    const sandbox = {
        console,
        location: { protocol: 'http:' },
        sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        localStorage: { getItem: () => null, setItem() {} },
        Headers: class { constructor() {} set() {} },
        setTimeout: fn => { fn(); return 0; },
        alert() {},
    };
    sandbox.window = { fetch: fetchStub, addEventListener() {} };
    sandbox.document = {
        addEventListener() {},
        getElementById: get,
        querySelector: () => element('query'),
        querySelectorAll: () => [],
        createElement: tag => element(tag),
        body: { appendChild() {} },
        documentElement: { classList: { add() {}, remove() {} } },
        activeElement: null,
        contains: () => true,
    };
    sandbox.fetch = (...args) => sandbox.window.fetch(...args);
    vm.createContext(sandbox);
    vm.runInContext(source, sandbox, { filename: 'app.js' });
    return { sandbox, get, calls };
}

(async () => {
    const { sandbox, get } = run();
    let checks = 0;
    const check = (fn, message) => { fn(); checks += 1; };

    await sandbox.confirmCleanupFor(['temp']);
    check(() => assert.strictEqual(get('confirmDialog').open, true), 'review dialog opens');

    // Every rendered review line carries the wrap, whatever its length.
    const actionLines = get('reviewActions').children.slice(1);
    check(() => assert.strictEqual(actionLines.length, 2), 'both intended actions render');
    for (const line of actionLines) {
        check(() => assert.strictEqual(line.style.overflowWrap, 'anywhere'),
            `action line wraps: ${line.textContent.slice(0, 24)}`);
    }
    // The full path text is preserved; wrapping is visual, never truncation.
    check(() => assert.strictEqual(actionLines[0].textContent, LONG_PATH), 'long path text intact');
    check(() => assert.strictEqual(actionLines[1].textContent, 'C:\\temp\\short.tmp'), 'short path text intact');

    const skipLine = get('reviewSkips').children[1];
    check(() => assert.strictEqual(skipLine.style.overflowWrap, 'anywhere'), 'skip line wraps');
    check(() => assert.strictEqual(skipLine.textContent, `${LONG_PATH} — candidate_modified`), 'skip text intact');

    const failureLine = get('reviewFailures').children[1];
    check(() => assert.strictEqual(failureLine.style.overflowWrap, 'anywhere'), 'failure line wraps');
    check(() => assert.strictEqual(failureLine.textContent, `${LONG_PATH} — EACCES: permission denied`), 'failure text intact');

    // Headings are local constants and keep their own styling.
    check(() => assert.strictEqual(get('reviewActions').children[0].textContent, 'Would remove'), 'heading unchanged');
    check(() => assert.strictEqual(get('reviewActions').children[0].style.overflowWrap, undefined), 'heading untouched');

    // The same renderer feeds the post-run result details, so those lines wrap too.
    await sandbox.executeCleanup();
    const resultLine = get('cleanupResultActions').children[1];
    check(() => assert.strictEqual(resultLine.style.overflowWrap, 'anywhere'), 'result line wraps');
    check(() => assert.strictEqual(resultLine.textContent, LONG_PATH), 'result text intact');

    // Empty sections still render nothing at all.
    const fresh = run();
    const emptyPreviewFetch = async (url, init) => ({
        ok: true, status: 200,
        json: async () => ({
            status: 'preview', preview_id: 'review-temp', cleanup_type: 'temp', files_deleted: 0,
            space_freed_bytes: 0, intended_actions: [], skips: [], adapter_failures: [],
        }),
    });
    fresh.sandbox.window.fetch = emptyPreviewFetch;
    fresh.sandbox.fetch = (...args) => fresh.sandbox.window.fetch(...args);
    await fresh.sandbox.confirmCleanupFor(['temp']);
    check(() => assert.strictEqual(fresh.get('reviewActions').children.length, 0), 'empty actions render no lines');
    check(() => assert.strictEqual(fresh.get('reviewSkips').children.length, 0), 'empty skips render no lines');
    check(() => assert.strictEqual(fresh.get('confirmCleanupButton').disabled, true), 'confirm disabled at zero files');

    console.log(`app.js review wrap: ${checks} checks passed`);
})().catch(error => {
    console.error(error);
    process.exit(1);
});
