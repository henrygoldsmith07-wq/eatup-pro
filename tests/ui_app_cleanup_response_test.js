// Cleanup preview JSON must be validated before it can open a review or
// supply a token to the destructive run request. Loads the real app.js in a
// VM with a stub DOM and stubbed fetch. EATUP_APP_SOURCE supports A/B checks.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const sourcePath = process.env.EATUP_APP_SOURCE || path.join(__dirname, '..', 'static', 'app.js');
const source = fs.readFileSync(sourcePath, 'utf8');

let passed = 0;
function ok(condition, message) { assert.ok(condition, message); passed++; }
function eq(actual, expected, message) { assert.strictEqual(actual, expected, message); passed++; }
function throws(fn, pattern, message) { assert.throws(fn, pattern, message); passed++; }

function element(id) {
    const classes = new Set();
    let html = '';
    return {
        id,
        textContent: '',
        value: '',
        title: '',
        tabIndex: -1,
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
        showModal() { this.open = true; },
        close() { this.open = false; },
        getClientRects() { return this.removed ? [] : [1]; },
        querySelector() { return element('query'); },
        remove() { this.removed = true; },
    };
}

function validPayload() {
    return {
        status: 'preview',
        preview_id: 'review-smart',
        cleanup_type: 'smart',
        files_deleted: 2,
        space_freed_bytes: 2 * 1024 * 1024,
        intended_actions: ['C:/data/stale.tmp', 'C:/data/older.tmp'],
        skips: [{ path: 'C:/data/changed.bin', reason: 'candidate_modified' }],
        adapter_failures: [{ path: 'C:/data/locked.tmp', error: 'file is locked' }],
    };
}

function run(payload, previewResponder) {
    const nodes = new Map();
    const appended = [];
    const calls = [];
    let responsePayload = payload;
    const get = id => {
        if (!nodes.has(id)) nodes.set(id, element(id));
        return nodes.get(id);
    };
    const response = body => ({ ok: true, status: 200, json: async () => body });
    const fetchStub = async (url, init) => {
        const body = JSON.parse((init && init.body) || '{}');
        calls.push({ url, body });
        if (url.includes('/cleanup/preview')) {
            return response(previewResponder ? previewResponder(body, calls.length) : responsePayload);
        }
        if (url.includes('/cleanup/run')) return response({ status: 'success', space_freed_mb: 0 });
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
        querySelectorAll: selector => selector === '[role="alertdialog"]' ? appended.filter(el => !el.removed) : [],
        createElement: tag => element(tag),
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
        read: expression => vm.runInContext(expression, sandbox),
        setPayload: value => { responsePayload = value; },
    };
}

(async () => {
    // A valid itemised preview still opens the complete review and preserves
    // the user's typed scan target. No destructive request is made yet.
    {
        const { sandbox, get, calls, appended, read } = run(validPayload());
        get('scanTarget').value = 'D:/Projects';
        await sandbox.confirmCleanupFor(['smart']);
        eq(calls.length, 1, 'valid preview makes one preview request');
        eq(get('confirmDialog').open, true, 'valid preview opens the review');
        ok(get('reviewSummary').textContent.includes('2 file(s)'), 'valid numeric count is rendered without coercion');
        eq(get('reviewActions').children[1].textContent, 'C:/data/stale.tmp', 'intended path is itemised');
        ok(get('reviewSkips').children[1].textContent.includes('candidate_modified'), 'skip reason is itemised');
        ok(get('reviewFailures').children[1].textContent.includes('file is locked'), 'adapter failure is itemised');
        eq(get('confirmCleanupButton').disabled, false, 'non-empty valid preview can be confirmed');
        eq(read('pendingPreviewIds').smart, 'review-smart', 'review token is retained for the run');
        eq(get('scanTarget').value, 'D:/Projects', 'valid preview preserves typed input');
        eq(appended.length, 0, 'valid preview shows no error dialog');
    }

    // This is the safety regression: the old code opened the review with no
    // token, and executeCleanup then omitted preview_id from the run request.
    {
        const payload = validPayload();
        delete payload.preview_id;
        const { sandbox, get, calls, appended } = run(payload);
        get('scanTarget').value = 'D:/Projects';
        await sandbox.confirmCleanupFor(['smart']);
        eq(get('confirmDialog').open, false, 'missing review token never opens the review');
        eq(appended.length, 1, 'missing review token shows one error dialog');
        ok(appended[0].innerHTML.includes('Cleanup review could not be read'), 'missing token has a specific error heading');
        ok(appended[0].innerHTML.includes('invalid review token'), 'missing token explains the invalid field');
        ok(appended[0].innerHTML.includes('Run a new scan and review again'), 'missing token gives retry guidance');
        eq(get('scanTarget').value, 'D:/Projects', 'missing token preserves typed input');
        ok(!calls.some(call => call.url.includes('/cleanup/run')), 'missing token cannot lead to an unbound cleanup run');
    }

    // Numeric strings, missing values, negative values and non-finite values
    // are rejected instead of being concatenated or displayed as plausible
    // totals. Each case also proves that no run request follows.
    for (const [field, value] of [
        ['files_deleted', '2'],
        ['space_freed_bytes', '2097152'],
        ['files_deleted', -1],
        ['space_freed_bytes', NaN],
        ['space_freed_bytes', Infinity],
    ]) {
        const payload = validPayload();
        payload[field] = value;
        const { sandbox, get, calls, appended } = run(payload);
        await sandbox.confirmCleanupFor(['smart']);
        eq(get('confirmDialog').open, false, `${field}=${String(value)} does not open a review`);
        eq(appended.length, 1, `${field}=${String(value)} shows an error`);
        ok(!calls.some(call => call.url.includes('/cleanup/run')), `${field}=${String(value)} cannot trigger a run`);
    }
    {
        const payload = validPayload();
        delete payload.space_freed_bytes;
        const { sandbox } = run(payload);
        throws(() => sandbox.validateCleanupPreviewResponse(payload), /invalid space total/, 'missing space total is rejected');
    }

    // The count must describe the exact itemised plan. A contradictory
    // preview cannot open a review or lead to a destructive request.
    for (const [label, filesDeleted] of [
        ['count above item list', 3],
        ['count below item list', 1],
        ['fractional count', 1.5],
    ]) {
        const payload = validPayload();
        payload.files_deleted = filesDeleted;
        const { sandbox, get, calls, appended } = run(payload);
        get('scanTarget').value = 'D:/Projects';
        await sandbox.confirmCleanupFor(['smart']);
        eq(get('confirmDialog').open, false, `${label} does not open a review`);
        eq(appended.length, 1, `${label} shows one error dialog`);
        eq(appended[0].attrs.role, 'alertdialog', `${label} uses the accessible error role`);
        ok(appended[0].innerHTML.includes('Cleanup review could not be read'), `${label} has the specific error heading`);
        ok(appended[0].innerHTML.includes('file count'), `${label} explains the invalid count`);
        eq(get('scanTarget').value, 'D:/Projects', `${label} preserves typed input`);
        ok(!calls.some(call => call.url.includes('/cleanup/run')), `${label} cannot trigger a run`);
    }

    // A bad second category stops the aggregate preview flow before a review
    // opens, so no later category request or destructive run can follow.
    {
        const first = validPayload();
        first.preview_id = 'review-temp';
        first.cleanup_type = 'temp';
        const second = validPayload();
        second.preview_id = 'review-large';
        second.cleanup_type = 'large';
        second.files_deleted = 3;
        const { sandbox, get, calls, appended } = run(null, body => body.type === 'temp' ? first : second);
        get('scanTarget').value = 'D:/Projects';
        await sandbox.confirmCleanupFor(['temp', 'large', 'duplicates']);
        const previewCalls = calls.filter(call => call.url.includes('/cleanup/preview'));
        eq(previewCalls.length, 2, 'bad second preview stops later category requests');
        eq(previewCalls[1].body.type, 'large', 'the malformed category was the second preview request');
        eq(get('confirmDialog').open, false, 'partial aggregate failure opens no review');
        eq(appended.length, 1, 'partial aggregate failure shows one error');
        ok(!calls.some(call => call.url.includes('/cleanup/run')), 'partial aggregate failure cannot trigger a run');
        eq(get('scanTarget').value, 'D:/Projects', 'partial aggregate failure preserves typed input');
    }

    // Collections and their records must have the shape the review renderer
    // expects; malformed values fail closed rather than throwing midway
    // through rendering or being printed as object Object.
    for (const [field, value] of [
        ['intended_actions', {}],
        ['intended_actions', ['']],
        ['skips', [{ path: 'C:/data/changed.bin' }]],
        ['adapter_failures', [null]],
    ]) {
        const payload = validPayload();
        payload[field] = value;
        const { sandbox } = run(payload);
        throws(() => sandbox.validateCleanupPreviewResponse(payload), /invalid/, `${field} malformed value is rejected`);
    }

    // Empty and zeroed previews remain valid, with confirmation disabled and
    // no fabricated files or error state.
    {
        const payload = validPayload();
        payload.files_deleted = 0;
        payload.space_freed_bytes = 0;
        payload.intended_actions = [];
        payload.skips = [];
        payload.adapter_failures = [];
        const { sandbox, get, appended } = run(payload);
        await sandbox.confirmCleanupFor(['smart']);
        eq(get('confirmDialog').open, true, 'empty valid preview still opens its review');
        eq(get('confirmCleanupButton').disabled, true, 'empty preview cannot be confirmed');
        ok(get('reviewSummary').textContent.includes('0 file(s)'), 'empty preview reports zero honestly');
        eq(appended.length, 0, 'empty valid preview shows no error');
    }

    // Ordinary connectivity errors keep their established copy; only the new
    // response-validation error uses the cleanup-review heading.
    {
        const { sandbox, appended } = run(validPayload());
        sandbox.showApiError('boom');
        eq(appended.length, 1, 'ordinary API error still shows one dialog');
        ok(appended[0].innerHTML.includes('Unable to reach the API'), 'ordinary API heading is unchanged');
        ok(appended[0].innerHTML.includes('python api_server.py'), 'ordinary API recovery advice is unchanged');
    }

    console.log(`app.js cleanup response validation: ${passed} checks passed`);
})().catch(error => {
    console.error(error);
    process.exit(1);
});
