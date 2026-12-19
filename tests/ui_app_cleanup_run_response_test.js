// Cleanup-run JSON must be validated before it can become a success or zero
// result. Loads the real app.js in a VM with a stub DOM and controlled fetch.
// EATUP_APP_SOURCE supports an A/B check against the saved pre-fix source.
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

function element(id, tagName) {
    const classes = new Set();
    let html = '';
    return {
        id,
        tagName: tagName || 'div',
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

function validRun(overrides = {}) {
    return {
        status: 'success',
        cleanup_type: 'smart',
        files_deleted: 1,
        space_freed_bytes: 2 * 1024 ** 3,
        space_freed_mb: 2048,
        intended_actions: ['C:/data/stale.tmp'],
        skips: [],
        adapter_failures: [],
        errors: [],
        cleanup_id: 'run-1',
        timestamp: '2026-12-18T21:00:00',
        ...overrides,
    };
}

function run(runResponder, options = {}) {
    const nodes = new Map();
    const appended = [];
    const calls = [];
    const get = id => {
        if (!nodes.has(id)) nodes.set(id, element(id));
        return nodes.get(id);
    };
    const response = (body, init = {}) => ({
        ok: init.ok === undefined ? true : init.ok,
        status: init.status || 200,
        statusText: init.statusText || 'OK',
        json: async () => body,
    });
    const fetchStub = async (url, init) => {
        const body = JSON.parse((init && init.body) || '{}');
        calls.push({ url, body });
        if (url.includes('/cleanup/preview')) return response(validPreview(body.type));
        if (url.includes('/cleanup/run')) {
            const result = runResponder ? runResponder(body, calls.length) : validRun();
            const respond = () => {
                if (result && result.__response) return result.__response;
                return response(result);
            };
            return options.runGate ? options.runGate.then(respond) : respond();
        }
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
    return { sandbox, get, calls, appended, read: expression => vm.runInContext(expression, sandbox) };
}

async function confirmedRun(runResponder, types = ['smart']) {
    const context = run(runResponder);
    context.get('scanTarget').value = 'D:/Projects';
    await context.sandbox.confirmCleanupFor(types);
    eq(context.get('confirmDialog').open, true, 'valid preview opens review for ' + types.join('+'));
    await context.sandbox.executeCleanup();
    return context;
}

(async () => {
    // A valid positive result keeps the established success rendering and focus.
    {
        const { get, appended, calls } = await confirmedRun(() => validRun());
        eq(calls.filter(call => call.url.includes('/cleanup/run')).length, 1, 'valid run makes one run request');
        eq(get('resultsTitle').textContent, 'Cleanup Complete!', 'valid positive run shows success');
        eq(get('freedAmount').textContent, '2.0 GB', 'valid numeric total is rendered');
        eq(get('resultsTitle').focused, true, 'valid result focuses its heading');
        eq(get('scanTarget').value, 'D:/Projects', 'valid run preserves typed input');
        eq(appended.length, 0, 'valid run shows no error dialog');
    }

    // The wait dialog names the cleanup job and hides scan-only controls
    // while the run is pending. The typed drive is preserved, and closing
    // restores the ordinary scan dialog for the next journey.
    {
        let releaseRun;
        const runGate = new Promise(resolve => { releaseRun = resolve; });
        const context = run(() => validRun(), { runGate });
        const { get, sandbox } = context;
        get('scanTarget').value = 'D:/Projects';
        get('scanTitle').textContent = 'Scan a drive';
        get('scanProgress').attrs['aria-label'] = 'Scan progress';
        await sandbox.confirmCleanupFor(['smart']);
        const execution = sandbox.executeCleanup();
        eq(get('scanModal').open, true, 'cleanup wait opens the native dialog');
        eq(get('scanTitle').textContent, 'Cleanup in progress', 'cleanup wait does not say Scan a drive');
        eq(get('scanTargetLabel').classList.contains('hidden'), true, 'cleanup wait hides the drive label');
        eq(get('scanTarget').classList.contains('hidden'), true, 'cleanup wait hides the drive input');
        eq(get('scanActions').classList.contains('hidden'), true, 'cleanup wait hides scan actions');
        eq(get('startScanButton').disabled, true, 'cleanup wait disables Start scan');
        eq(get('cancelScanButton').disabled, true, 'cleanup wait disables Stop scan');
        eq(get('scanProgress').attrs['aria-label'], 'Cleanup progress', 'progress bar names cleanup');
        eq(get('scanModal').attrs['aria-busy'], 'true', 'cleanup wait exposes its busy state');
        eq(get('scanStatus').focused, true, 'cleanup wait focuses its live status');
        eq(get('scanTarget').value, 'D:/Projects', 'cleanup wait preserves typed input');
        releaseRun();
        await execution;
        eq(get('scanModal').open, false, 'successful cleanup closes the wait dialog');
        eq(get('scanTitle').textContent, 'Scan a drive', 'closing cleanup restores the scan title');
        eq(get('scanTargetLabel').classList.contains('hidden'), false, 'closing cleanup restores the drive label');
        eq(get('scanActions').classList.contains('hidden'), false, 'closing cleanup restores scan actions');
        eq(get('startScanButton').disabled, false, 'closing cleanup re-enables Start scan');
        eq(get('scanProgress').attrs['aria-label'], 'Scan progress', 'closing cleanup restores the progress label');
        eq(get('scanModal').attrs['aria-busy'], undefined, 'closing cleanup clears the busy state');
        eq(get('scanTarget').value, 'D:/Projects', 'closing cleanup still preserves typed input');
        eq(get('resultsTitle').textContent, 'Cleanup Complete!', 'successful cleanup keeps its result journey');
        sandbox.openScanModal();
        eq(get('scanTarget').focused, true, 'the next scan focuses its drive input');
        eq(get('scanTarget').value, 'D:/Projects', 'the next scan retains the typed drive');
        sandbox.closeScanModal();
    }

    // A valid empty result remains an honest zero state, not an error.
    {
        const { get, appended } = await confirmedRun(() => validRun({
            files_deleted: 0,
            space_freed_bytes: 0,
            space_freed_mb: 0,
            intended_actions: [],
        }));
        eq(get('resultsTitle').textContent, 'Nothing was removed', 'valid zero run keeps zero wording');
        eq(get('resultsIntro').textContent, 'No files were changed.', 'valid zero run explains the empty result');
        eq(get('freedAmount').textContent, '0 GB', 'valid zero run renders zero');
        eq(appended.length, 0, 'valid zero run shows no error dialog');
    }

    // A validated run leaves an itemised receipt behind the aggregate total.
    // Paths are rendered as text, including a hostile-looking filename.
    {
        const hostilePath = 'C:/data/<img src=x onerror=alert(1)>.tmp';
        const payload = validRun({
            files_deleted: 2,
            intended_actions: ['C:/data/ok.tmp', hostilePath],
            skips: [{ path: 'C:/data/changed.tmp', reason: 'candidate_modified' }],
            adapter_failures: [{ path: 'C:/data/locked.tmp', error: 'file is locked' }],
            errors: ['C:/data/locked.tmp: file is locked'],
        });
        const { get, appended } = await confirmedRun(() => payload);
        eq(get('cleanupResultDetails').classList.contains('hidden'), false, 'run receipt is visible');
        eq(get('cleanupResultSummary').textContent, '2 file(s) moved to the Recycle Bin; 1 skipped; 1 could not be moved.', 'receipt summarizes every outcome');
        eq(get('cleanupResultActions').children[0].tagName, 'h3', 'receipt groups follow the results heading level');
        eq(get('cleanupResultActions').children[1].textContent, 'C:/data/ok.tmp', 'moved path is itemised');
        eq(get('cleanupResultActions').children[2].textContent, hostilePath, 'hostile path remains text');
        eq(get('cleanupResultActions').children[2].innerHTML, '', 'hostile path is not parsed as markup');
        ok(get('cleanupResultSkips').children[1].textContent.includes('candidate_modified'), 'skip reason is itemised after the run');
        ok(get('cleanupResultFailures').children[1].textContent.includes('file is locked'), 'adapter failure is itemised after the run');
        eq(get('resultsTitle').textContent, 'Cleanup finished with failures', 'partial failure is not called an unqualified success');
        eq(get('scanTarget').value, 'D:/Projects', 'receipt preserves typed input');
        eq(appended.length, 0, 'valid itemised run shows no error dialog');
    }

    // Multiple reviewed categories contribute their own validated records to
    // one receipt while the established numeric MB aggregation remains intact.
    {
        const temp = validRun({
            cleanup_type: 'temp',
            space_freed_bytes: 1024 ** 3,
            space_freed_mb: 1024,
            intended_actions: ['C:/data/temp.tmp'],
            skips: [{ path: 'C:/data/protected.tmp', reason: 'excluded' }],
        });
        const large = validRun({
            cleanup_type: 'large',
            space_freed_bytes: 2 * 1024 ** 3,
            space_freed_mb: 2048,
            intended_actions: ['C:/data/large.tmp'],
            adapter_failures: [{ path: 'C:/data/locked-large.tmp', error: 'access denied' }],
            errors: ['C:/data/locked-large.tmp: access denied'],
        });
        const { get } = await confirmedRun(body => body.type === 'temp' ? temp : large, ['temp', 'large']);
        eq(get('freedAmount').textContent, '3.0 GB', 'multi-category MB total is unchanged');
        eq(get('cleanupResultSummary').textContent, '2 file(s) moved to the Recycle Bin; 1 skipped; 1 could not be moved.', 'multi-category receipt aggregates counts');
        eq(get('cleanupResultActions').children.length, 3, 'multi-category receipt has one heading and two moved paths');
        eq(get('cleanupResultActions').children[1].textContent, 'C:/data/temp.tmp', 'first category path is retained');
        eq(get('cleanupResultActions').children[2].textContent, 'C:/data/large.tmp', 'second category path is retained');
        ok(get('cleanupResultSkips').children[1].textContent.includes('excluded'), 'multi-category skip is retained');
        ok(get('cleanupResultFailures').children[1].textContent.includes('access denied'), 'multi-category failure is retained');
    }

    // Empty detail arrays are an explicit empty receipt, not stale content or
    // a fabricated file list.
    {
        const { get } = await confirmedRun(() => validRun({
            files_deleted: 0,
            space_freed_bytes: 0,
            space_freed_mb: 0,
            intended_actions: [],
        }));
        eq(get('cleanupResultDetails').classList.contains('hidden'), false, 'empty run still has a readable receipt');
        eq(get('cleanupResultSummary').textContent, 'No files were moved, skipped, or failed.', 'empty receipt states the zero state');
        eq(get('cleanupResultActions').children.length, 0, 'empty receipt has no fabricated moved paths');
        eq(get('cleanupResultSkips').children.length, 0, 'empty receipt has no fabricated skips');
        eq(get('cleanupResultFailures').children.length, 0, 'empty receipt has no fabricated failures');
    }

    // Moving a zero-byte file is not the same as moving nothing.
    {
        const { get } = await confirmedRun(() => validRun({
            files_deleted: 1,
            space_freed_bytes: 0,
            space_freed_mb: 0,
            intended_actions: ['C:/data/empty.tmp'],
        }));
        eq(get('resultsTitle').textContent, 'Cleanup finished', 'zero-byte move has its own honest heading');
        eq(get('resultsIntro').textContent, '1 file(s) moved, but no measurable space was freed.', 'zero-byte move explains the total');
        eq(get('freedAmount').textContent, '0 GB', 'zero-byte move keeps a zero amount');
        eq(get('cleanupResultActions').children[1].textContent, 'C:/data/empty.tmp', 'zero-byte moved path remains visible');
    }

    // Numeric fields must be actual finite non-negative JSON numbers. Each
    // case goes through the real confirmation flow and must not render a result.
    for (const [field, value] of [
        ['space_freed_mb', '2'],
        ['space_freed_mb', -1],
        ['space_freed_mb', NaN],
        ['space_freed_mb', Infinity],
        ['space_freed_bytes', '2097152'],
        ['space_freed_bytes', -1],
        ['files_deleted', '1'],
        ['files_deleted', -1],
        ['files_deleted', 1.5],
    ]) {
        const payload = validRun();
        payload[field] = value;
        const { get, appended } = await confirmedRun(() => payload);
        eq(get('resultsTitle').textContent, '', `${field}=${String(value)} never renders a result heading`);
        eq(appended.length, 1, `${field}=${String(value)} shows one error dialog`);
        ok(appended[0].innerHTML.includes('Cleanup result could not be read'), `${field}=${String(value)} has a specific heading`);
        ok(appended[0].innerHTML.includes('Check the Recycle Bin'), `${field}=${String(value)} gives truthful recovery guidance`);
        eq(get('scanTarget').value, 'D:/Projects', `${field}=${String(value)} preserves typed input`);
    }
    {
        const payload = validRun();
        delete payload.space_freed_mb;
        const { get, appended } = await confirmedRun(() => payload);
        eq(get('resultsTitle').textContent, '', 'missing run total never renders a result');
        eq(appended.length, 1, 'missing run total shows an error');
    }

    // Itemised records and the error list must have the shape documented by
    // the API, rather than being ignored or coerced into a plausible result.
    for (const [field, value] of [
        ['intended_actions', {}],
        ['intended_actions', ['']],
        ['skips', [null]],
        ['skips', [{ path: 'C:/data/changed.tmp' }]],
        ['adapter_failures', [{ path: 'C:/data/locked.tmp' }]],
        ['errors', {}],
        ['errors', [null]],
    ]) {
        const payload = validRun();
        payload[field] = value;
        const { sandbox } = run(() => payload);
        throws(() => sandbox.validateCleanupRunResponse(payload), /invalid/, `${field} malformed value is rejected`);
    }
    {
        const payload = validRun({
            skips: [{ path: 'C:/data/changed.tmp', reason: 'candidate_modified' }],
            adapter_failures: [{ path: 'C:/data/locked.tmp', error: 'file is locked' }],
            errors: ['C:/data/locked.tmp: file is locked'],
        });
        const { sandbox } = run(() => payload);
        eq(sandbox.validateCleanupRunResponse(payload), payload, 'valid itemised records are accepted');
    }

    // The server increments the count and item list together, and derives MB
    // from bytes. Contradictory values must not become a plausible result.
    for (const [label, overrides] of [
        ['count above item list', { files_deleted: 2 }],
        ['count below item list', { files_deleted: 0 }],
        ['MB below byte-derived total', { space_freed_mb: 1 }],
        ['MB above byte-derived total', { space_freed_mb: 4096 }],
        ['nonzero MB with zero bytes', {
            files_deleted: 0,
            space_freed_bytes: 0,
            space_freed_mb: Number.EPSILON,
            intended_actions: [],
        }],
        ['nonzero bytes with zero file count', {
            files_deleted: 0,
            space_freed_bytes: 1024 * 1024,
            space_freed_mb: 1,
            intended_actions: [],
        }],
    ]) {
        const { get, appended } = await confirmedRun(() => validRun(overrides));
        eq(get('resultsTitle').textContent, '', `${label} never renders a result heading`);
        eq(appended.length, 1, `${label} shows one error dialog`);
        ok(appended[0].innerHTML.includes('Cleanup result could not be read'), `${label} has the specific error heading`);
        eq(get('scanTarget').value, 'D:/Projects', `${label} preserves typed input`);
    }
    {
        const payload = validRun({
            space_freed_bytes: 12345,
            space_freed_mb: 12345 / (1024 ** 2),
        });
        const { sandbox } = run(() => payload);
        eq(sandbox.validateCleanupRunResponse(payload), payload, 'odd-byte totals derived by the server remain valid');
    }

    // A bad second category stops the aggregate flow: no later destructive
    // request and no success/zero screen that would hide the error.
    {
        const payloads = {
            temp: validRun({ cleanup_type: 'temp', space_freed_mb: 1, space_freed_bytes: 1024 * 1024 }),
            large: validRun({ cleanup_type: 'large', space_freed_mb: 'bad' }),
            duplicates: validRun({ cleanup_type: 'duplicates' }),
        };
        const { get, calls, appended } = await confirmedRun(body => payloads[body.type], ['temp', 'large', 'duplicates']);
        const runCalls = calls.filter(call => call.url.includes('/cleanup/run'));
        eq(runCalls.length, 2, 'bad second category prevents the third run request');
        eq(runCalls[1].body.type, 'large', 'the malformed category was the second request');
        eq(get('resultsTitle').textContent, '', 'partial aggregate failure renders no outcome heading');
        eq(appended.length, 1, 'partial aggregate failure shows one error');
        ok(appended[0].innerHTML.includes('Cleanup result could not be read'), 'partial failure keeps the specific error heading');
    }

    // An ordinary run failure also stops the aggregate flow and must not claim
    // that no files changed after a destructive request may have run.
    {
        const failure = { __response: { ok: false, status: 500, statusText: 'Server error', json: async () => ({ error: 'boom' }) } };
        const { get, appended } = await confirmedRun(() => failure);
        eq(get('resultsTitle').textContent, '', 'HTTP failure renders no outcome heading');
        eq(get('scanTitle').textContent, 'Scan a drive', 'HTTP failure restores the scan dialog title');
        eq(get('startScanButton').disabled, false, 'HTTP failure re-enables the next scan action');
        eq(get('scanTarget').value, 'D:/Projects', 'HTTP failure preserves typed input');
        eq(appended.length, 1, 'HTTP failure shows one error dialog');
        ok(appended[0].innerHTML.includes('Cleanup could not be completed'), 'HTTP failure has a cleanup-specific heading');
        ok(!appended[0].innerHTML.includes('No files were changed'), 'HTTP failure does not make an unverified no-change claim');
    }

    console.log(`app.js cleanup run response validation: ${passed} checks passed`);
})().catch(error => {
    console.error(error);
    process.exit(1);
});
