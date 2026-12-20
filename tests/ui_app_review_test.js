// UI-level check of the preview -> review -> confirm flow without a browser.
// Loads the real static/app.js in a VM with a minimal DOM and stubbed fetch.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const source = fs.readFileSync(path.join(__dirname, '..', 'static', 'app.js'), 'utf8');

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

function runResponseSnapshot(overrides = {}) {
    return {
        status: 'success',
        cleanup_type: 'smart',
        files_deleted: 1,
        space_freed_bytes: 2 * 1024 ** 3,
        space_freed_mb: 2048,
        intended_actions: ['C:\\data\\stale.tmp'],
        skips: [],
        adapter_failures: [],
        errors: [],
        ...overrides,
    };
}

function run() {
    const nodes = new Map();
    const get = id => {
        if (!nodes.has(id)) nodes.set(id, element(id));
        return nodes.get(id);
    };
    const calls = [];
    let previewResponse = {
        status: 'preview',
        files_deleted: 2,
        space_freed_bytes: 2 * 1024 * 1024,
        intended_actions: ['C:\\data\\stale.tmp', 'C:\\data\\older.tmp'],
        skips: [{ path: 'C:\\data\\changed.bin', reason: 'candidate_modified' }],
        adapter_failures: [],
    };
    let runResponse = runResponseSnapshot();

    const fetchStub = async (url, init) => {
        const body = JSON.parse((init && init.body) || '{}');
        calls.push({ url, body });
        const payload = url.includes('/cleanup/preview')
            ? { ...previewResponse, preview_id: 'review-' + body.type, cleanup_type: body.type }
            : { ...runResponse, cleanup_type: body.type };
        return { ok: true, status: 200, get_json: null, json: async () => payload };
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
    return { sandbox, get, calls, setPreview: value => { previewResponse = value; }, setRun: value => { runResponse = value; } };
}

(async () => {
    const { sandbox, get, calls, setPreview, setRun } = run();

    // Preview is fetched, rendered, and nothing is deleted yet.
    await sandbox.confirmCleanupFor(['smart']);
    assert.strictEqual(calls.length, 1);
    assert.ok(calls[0].url.endsWith('/cleanup/preview'));
    assert.deepStrictEqual(calls[0].body, { type: 'smart' });
    assert.strictEqual(get('confirmDialog').open, true);
    assert.match(get('reviewSummary').textContent, /2 file\(s\)/);
    assert.match(get('reviewSummary').textContent, /Only the files listed below/);
    assert.strictEqual(get('reviewActions').children[1].textContent, 'C:\\data\\stale.tmp');
    assert.match(get('reviewSkips').children[1].textContent, /candidate_modified/);
    assert.strictEqual(get('confirmCleanupButton').disabled, false);

    // Confirmation is what actually calls the destructive endpoint.
    await sandbox.executeCleanup();
    assert.strictEqual(calls.length, 2);
    assert.ok(calls[1].url.endsWith('/cleanup/run'));
    assert.deepStrictEqual(calls[1].body, { type: 'smart', preview_id: 'review-smart' });
    assert.strictEqual(get('confirmDialog').open, false);
    assert.strictEqual(get('freedAmount').textContent, '2.0 GB');
    assert.strictEqual(get('resultsTitle').focused, true, 'focus lands on the results heading after a confirmed run');

    // Cancelling leaves the deletion endpoint untouched.
    calls.length = 0;
    setPreview({ ...previewResponseSnapshot(), files_deleted: 0, intended_actions: [], skips: [] });
    await sandbox.confirmCleanupFor(['temp']);
    assert.strictEqual(get('confirmCleanupButton').disabled, true);
    sandbox.closeDialog();
    await sandbox.executeCleanup();
    assert.strictEqual(calls.filter(call => call.url.includes('/cleanup/run')).length, 0);

    // Adapter failures are shown distinctly, not hidden in the count.
    calls.length = 0;
    setPreview({
        status: 'preview', files_deleted: 1, space_freed_bytes: 1024,
        intended_actions: ['C:\\data\\ok.tmp'],
        skips: [],
        adapter_failures: [{ path: 'C:\\data\\locked.tmp', error: 'injected adapter failure' }],
    });
    await sandbox.confirmCleanupFor(['temp']);
    assert.match(get('reviewFailures').children[1].textContent, /injected adapter failure/);

    // Each reviewed category carries its own id into its own run call.
    calls.length = 0;
    setPreview(previewResponseSnapshot());
    await sandbox.confirmCleanupFor(['temp', 'large']);
    assert.deepStrictEqual(calls.map(call => call.body), [{ type: 'temp' }, { type: 'large' }]);
    await sandbox.executeCleanup();
    assert.deepStrictEqual(
        calls.filter(call => call.url.includes('/cleanup/run')).map(call => call.body),
        [
            { type: 'temp', preview_id: 'review-temp' },
            { type: 'large', preview_id: 'review-large' },
        ]
    );

    function previewResponseSnapshot() {
        return {
            status: 'preview', files_deleted: 2, space_freed_bytes: 2 * 1024 * 1024,
            intended_actions: ['C:\\data\\stale.tmp', 'C:\\data\\older.tmp'], skips: [], adapter_failures: [],
        };
    }

    // A run that frees nothing must not be presented as a success.
    setRun(runResponseSnapshot({
        files_deleted: 0,
        space_freed_bytes: 0,
        space_freed_mb: 0,
        intended_actions: [],
    }));
    await sandbox.confirmCleanupFor(['temp']);
    await sandbox.executeCleanup();
    assert.strictEqual(get('resultsTitle').textContent, 'Nothing was removed');
    assert.strictEqual(get('resultsIntro').textContent, 'No files were changed.');
    assert.match(get('freedMessage').textContent, /Run a new scan/);
    assert.strictEqual(get('freedAmount').textContent, '0 GB');
    assert.strictEqual(get('resultsTitle').focused, true, 'focus lands on the results heading after a zero-freed run');

    // Cancelling returns keyboard focus to the control that opened the review.
    setRun(runResponseSnapshot());
    const trigger = element('reviewTrigger');
    sandbox.document.activeElement = trigger;
    setPreview(previewResponseSnapshot());
    await sandbox.confirmCleanupFor(['temp']);
    assert.strictEqual(get('confirmDialog').open, true);
    sandbox.closeDialog();
    assert.strictEqual(get('confirmDialog').open, false);
    assert.strictEqual(trigger.focused, true);

    // A confirmed run does not pull focus back to the trigger: the scan modal
    // takes focus next, so the return target is cleared before closing.
    const trigger2 = element('reviewTriggerConfirm');
    sandbox.document.activeElement = trigger2;
    await sandbox.confirmCleanupFor(['temp']);
    await sandbox.executeCleanup();
    assert.strictEqual(trigger2.focused, false);

    // A trigger that is hidden when the review closes (a quick-action card
    // after showSection switched to the cleanup section) cannot take focus;
    // focus falls back to the cleanup section's own review button.
    const hiddenTrigger = element('hiddenReviewTrigger');
    hiddenTrigger.getClientRects = () => [];
    sandbox.document.activeElement = hiddenTrigger;
    await sandbox.confirmCleanupFor(['temp']);
    assert.strictEqual(get('confirmDialog').open, true);
    sandbox.closeDialog();
    assert.strictEqual(hiddenTrigger.focused, false, 'hidden trigger is not focused');
    assert.strictEqual(get('reviewCleanupButton').focused, true, 'hidden trigger falls back to the cleanup review button');

    // When the review button is hidden too (no category selected, so the
    // preview panel is closed), focus falls back to the first enabled
    // category checkbox.
    const hiddenTrigger2 = element('hiddenReviewTrigger2');
    hiddenTrigger2.getClientRects = () => [];
    sandbox.document.activeElement = hiddenTrigger2;
    get('reviewCleanupButton').getClientRects = () => [];
    get('reviewCleanupButton').focused = false;
    const firstCheckbox = element('firstCategoryCheckbox');
    const originalQuerySelector = sandbox.document.querySelector;
    sandbox.document.querySelector = sel => (String(sel).includes('cleanupCategories') ? firstCheckbox : originalQuerySelector(sel));
    await sandbox.confirmCleanupFor(['temp']);
    sandbox.closeDialog();
    sandbox.document.querySelector = originalQuerySelector;
    assert.strictEqual(hiddenTrigger2.focused, false, 'second hidden trigger is not focused');
    assert.strictEqual(firstCheckbox.focused, true, 'focus falls back to the first category checkbox');

    // When no fallback control exists either (categories not rendered yet),
    // focus lands on the cleanup section heading, never on a hidden element.
    const hiddenTrigger3 = element('hiddenReviewTrigger3');
    hiddenTrigger3.getClientRects = () => [];
    sandbox.document.activeElement = hiddenTrigger3;
    get('reviewCleanupButton').focused = false;
    const originalQuerySelector2 = sandbox.document.querySelector;
    sandbox.document.querySelector = () => null;
    await sandbox.confirmCleanupFor(['temp']);
    sandbox.closeDialog();
    sandbox.document.querySelector = originalQuerySelector2;
    assert.strictEqual(hiddenTrigger3.focused, false, 'third hidden trigger is not focused');
    assert.strictEqual(get('cleanupHeading').focused, true, 'focus falls back to the cleanup heading');

    console.log('app.js review flow: 18 checks passed');
})().catch(error => {
    console.error(error);
    process.exit(1);
});
