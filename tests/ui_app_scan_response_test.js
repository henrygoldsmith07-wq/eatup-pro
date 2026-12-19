// Validates the scan API response at the fetch boundary, before rendering or
// cleanup estimates consume it. Loads the real static/app.js in a VM with a
// stub DOM and stubbed fetch.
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
        getClientRects() { return [1]; },
        querySelector() { return element('query'); },
    };
}

function validPayload() {
    return {
        drive: 'D:/Projects',
        scan_id: 'scan-1',
        scan_date: '2026-12-18T20:00:00',
        total_used_gb: 197,
        total_space_gb: 256,
        utilization_percent: 76.95,
        categories: { Applications: 45, Temporary: 2, Other: 0.5 },
        files_scanned: 42,
        large_files_count: 1,
        large_files: [{ path: 'D:/Projects/big.iso', size_gb: 3.5, age_days: 4 }],
        duplicate_groups: 2,
        duplicate_gb: 4.8,
        temp_files_count: 3,
        temp_gb: 2.3,
        cleanable_gb: 12.1,
    };
}

function run(payload, overrides = {}) {
    const nodes = new Map();
    const events = {};
    const appended = [];
    const calls = [];
    let statusCalls = 0;
    const get = id => {
        if (!nodes.has(id)) nodes.set(id, element(id));
        return nodes.get(id);
    };
    const response = (body, jsonFailure = false) => ({
        ok: true,
        status: 200,
        json: async () => {
            if (jsonFailure) throw new SyntaxError('invalid JSON fixture');
            return body;
        },
    });
    const fetchStub = async (url, init) => {
        calls.push({ url, body: JSON.parse((init && init.body) || '{}') });
        if (url.includes('/scan/start')) {
            return response(
                overrides.startPayload !== undefined ? overrides.startPayload : { scan_id: 'scan-1' },
                overrides.startJsonFailure
            );
        }
        if (url.includes('/scan/status/')) {
            statusCalls += 1;
            // An invalid status must not lead to an endless polling loop.
            if (overrides.statusPayload !== undefined && statusCalls > 1) {
                throw new Error('unexpected extra status poll');
            }
            return response(
                overrides.statusPayload !== undefined
                    ? overrides.statusPayload
                    : { status: 'complete', phase: 'saving', files_scanned: 42 },
                overrides.statusJsonFailure
            );
        }
        if (url.includes('/scan/results/')) {
            return response(
                overrides.resultsPayload !== undefined ? overrides.resultsPayload : payload,
                overrides.resultsJsonFailure
            );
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
        addEventListener(type, fn) { events[type] = fn; },
        getElementById: get,
        querySelector: selector => get('query:' + selector),
        querySelectorAll: selector => selector === '[role="alertdialog"]' ? appended : [],
        createElement: tag => element(tag),
        body: { appendChild(el) { appended.push(el); } },
        documentElement: { classList: { add() {}, remove() {}, contains() { return false; } } },
        activeElement: null,
        contains: () => true,
    };
    vm.createContext(sandbox);
    vm.runInContext(source, sandbox, { filename: sourcePath });
    return { sandbox, get, calls, appended };
}

(async () => {
    // Every numeric field in the current serializer must be a non-negative
    // finite JSON number, not a coercible string or a missing value.
    {
        const { sandbox } = run(validPayload());
        const fields = [
            'total_used_gb', 'total_space_gb', 'utilization_percent',
            'files_scanned', 'large_files_count', 'duplicate_groups',
            'duplicate_gb', 'temp_files_count', 'temp_gb', 'cleanable_gb',
        ];
        for (const field of fields) {
            const payload = validPayload();
            payload[field] = '1';
            throws(() => sandbox.validateScanResults(payload), /The scan returned an invalid/, `${field} rejects a numeric string`);
            delete payload[field];
            throws(() => sandbox.validateScanResults(payload), /The scan returned an invalid/, `${field} rejects a missing value`);
        }
        for (const value of [-1, NaN, Infinity]) {
            const payload = validPayload();
            payload.temp_gb = value;
            throws(() => sandbox.validateScanResults(payload), /invalid temporary-file size/, `temp_gb rejects ${String(value)}`);
        }
    }

    // Category and large-file collections are validated before their values
    // reach treemap arithmetic, bars, or file-row formatting.
    {
        const { sandbox } = run(validPayload());
        const badCategory = validPayload();
        badCategory.categories = { Applications: '45' };
        throws(() => sandbox.validateScanResults(badCategory), /invalid category size/, 'category strings are rejected');
        const badCategories = validPayload();
        badCategories.categories = [];
        throws(() => sandbox.validateScanResults(badCategories), /invalid category breakdown/, 'category arrays are rejected');
        const badLargeFile = validPayload();
        badLargeFile.large_files = [{ path: 'D:/big.iso', size_gb: '3.5', age_days: 4 }];
        throws(() => sandbox.validateScanResults(badLargeFile), /invalid large-file entry/, 'large-file size strings are rejected');
        const badAge = validPayload();
        badAge.large_files = [{ path: 'D:/big.iso', size_gb: 3.5, age_days: Infinity }];
        throws(() => sandbox.validateScanResults(badAge), /invalid large-file entry/, 'non-finite ages are rejected');
        const badList = validPayload();
        badList.large_files = {};
        throws(() => sandbox.validateScanResults(badList), /invalid large-file list/, 'large-file objects are rejected');
        const badDrive = validPayload();
        badDrive.drive = ' ';
        throws(() => sandbox.validateScanResults(badDrive), /invalid drive/, 'a blank scan target is rejected');
        throws(() => sandbox.validateScanResults(null), /invalid response/, 'null responses are rejected');
    }

    // Zeroes and empty collections are valid, and validation does not mutate
    // the response object.
    {
        const { sandbox } = run(validPayload());
        const empty = validPayload();
        empty.total_used_gb = 0;
        empty.utilization_percent = 0;
        empty.categories = {};
        empty.files_scanned = 0;
        empty.large_files_count = 0;
        empty.large_files = [];
        empty.duplicate_groups = 0;
        empty.duplicate_gb = 0;
        empty.temp_files_count = 0;
        empty.temp_gb = 0;
        empty.cleanable_gb = 0;
        eq(sandbox.validateScanResults(empty), empty, 'empty and zeroed scans pass validation unchanged');
    }

    // A valid response still completes the real scan journey and renders its
    // categories without changing the drive the person entered.
    {
        const payload = validPayload();
        const { sandbox, get, appended } = run(payload);
        sandbox.openScanModal();
        get('scanTarget').value = 'D:/Projects';
        await sandbox.scanDrive();
        eq(get('storageMap').children.length, 3, 'valid response renders every category');
        eq(get('totalUsed').textContent, '197.0 GB used', 'valid total is formatted');
        eq(get('storageDriveHeading').textContent, 'Usage for D:/Projects', 'heading names the actual scan target');
        eq(get('scanTarget').value, 'D:/Projects', 'valid scan preserves the typed drive');
        eq(appended.length, 0, 'valid scan does not show an error dialog');
    }

    // A bad numeric value takes the existing error path instead of rejecting
    // asynchronously or crashing formatSize; the input remains available for
    // correction and no cleanup request is made.
    {
        const payload = validPayload();
        payload.temp_gb = '2.3';
        const { sandbox, get, calls, appended } = run(payload);
        sandbox.openScanModal();
        get('scanTarget').value = 'D:/Projects';
        await sandbox.scanDrive();
        eq(get('storageMap').children.length, 0, 'invalid response is not rendered as scan results');
        eq(appended.length, 1, 'invalid response shows one in-page error dialog');
        ok(appended[0].innerHTML.includes('invalid temporary-file size'), 'error explains the invalid temporary-file size');
        ok(appended[0].innerHTML.includes('Scan results could not be read'), 'response errors do not claim the API was unreachable');
        ok(!appended[0].innerHTML.includes('python api_server.py'), 'response errors do not give irrelevant server-restart advice');
        eq(get('scanTarget').value, 'D:/Projects', 'error preserves the typed drive for retry');
        eq(get('scanModal').open, false, 'error closes the scan dialog');
        ok(!calls.some(call => call.url.includes('/cleanup/')), 'invalid response never triggers cleanup');
    }

    // A result without its scan target cannot leave a stale or invented drive
    // heading on screen; it takes the same preserving error path as other bad
    // scan data.
    {
        const payload = validPayload();
        payload.drive = '';
        const { sandbox, get, appended } = run(payload);
        sandbox.openScanModal();
        get('scanTarget').value = 'D:/Projects';
        await sandbox.scanDrive();
        eq(appended.length, 1, 'missing result drive shows one error dialog');
        ok(appended[0].innerHTML.includes('invalid drive'), 'missing result drive explains the invalid field');
        eq(get('storageMap').children.length, 0, 'missing result drive renders no results');
        eq(get('scanTarget').value, 'D:/Projects', 'missing result drive preserves the typed target');
    }

    // Start, status and results envelopes must be readable before the scan
    // journey can continue. These are journey-level checks, not just validator
    // calls, so a bad response cannot leave a spinner running or show results.
    async function expectScanResponseError(overrides, label) {
        const { sandbox, get, calls, appended } = run(validPayload(), overrides);
        sandbox.openScanModal();
        get('scanTarget').value = 'D:/Projects';
        await sandbox.scanDrive();
        eq(appended.length, 1, `${label} shows one error dialog`);
        ok(appended[0].innerHTML.includes('Scan results could not be read'), `${label} uses the scan-response heading`);
        eq(get('scanTarget').value, 'D:/Projects', `${label} preserves the typed drive`);
        eq(get('storageMap').children.length, 0, `${label} renders no scan results`);
        eq(get('scanModal').open, false, `${label} closes the scan dialog`);
        return calls;
    }

    for (const [label, startPayload] of [
        ['missing start id', {}],
        ['empty start id', { scan_id: '' }],
        ['numeric start id', { scan_id: 7 }],
        ['null start response', null],
    ]) {
        const calls = await expectScanResponseError({ startPayload }, label);
        eq(calls.filter(call => call.url.includes('/scan/status/')).length, 0, `${label} never starts polling`);
    }

    {
        const calls = await expectScanResponseError({ startJsonFailure: true }, 'malformed start JSON');
        eq(calls.filter(call => call.url.includes('/scan/status/')).length, 0, 'malformed start JSON never starts polling');
    }

    for (const [label, statusPayload] of [
        ['unknown status', { status: 'paused' }],
        ['missing status', {}],
        ['string status count', { status: 'running', files_scanned: '42' }],
        ['negative status count', { status: 'running', files_scanned: -1 }],
        ['object status phase', { status: 'running', phase: {} }],
        ['object status message', { status: 'running', message: {} }],
    ]) {
        const calls = await expectScanResponseError({ statusPayload }, label);
        eq(calls.filter(call => call.url.includes('/scan/status/')).length, 1, `${label} stops after the first status response`);
    }

    {
        const calls = await expectScanResponseError({ statusJsonFailure: true }, 'malformed status JSON');
        eq(calls.filter(call => call.url.includes('/scan/status/')).length, 1, 'malformed status JSON stops after one status response');
    }

    {
        const calls = await expectScanResponseError({ resultsJsonFailure: true }, 'malformed results JSON');
        eq(calls.filter(call => call.url.includes('/scan/results/')).length, 1, 'malformed results JSON makes one results request');
    }

    // A valid id is trimmed before it reaches the status and results URLs,
    // while the existing result heading and typed target remain unchanged.
    {
        const { sandbox, get, calls, appended } = run(validPayload(), { startPayload: { scan_id: ' scan-1 ' } });
        sandbox.openScanModal();
        get('scanTarget').value = 'D:/Projects';
        await sandbox.scanDrive();
        ok(calls.some(call => call.url.includes('/scan/status/scan-1')), 'trimmed scan id is used for status polling');
        ok(calls.some(call => call.url.includes('/scan/results/scan-1')), 'trimmed scan id is used for results');
        eq(get('storageDriveHeading').textContent, 'Usage for D:/Projects', 'valid start envelope preserves the actual-target heading');
        eq(get('scanTarget').value, 'D:/Projects', 'valid start envelope preserves the typed target');
        eq(appended.length, 0, 'valid start envelope does not show an error');
    }

    // The validators accept the real running, cancelled and failed shapes,
    // including a cancelled response that omits the optional progress count.
    {
        const { sandbox } = run(validPayload());
        const running = { status: 'running', phase: 'walking', files_scanned: 0 };
        eq(sandbox.validateScanStatusResponse(running), running, 'valid running status passes unchanged');
        const starting = { status: 'running', phase: null, files_scanned: 0, message: 'Scanning: starting' };
        eq(sandbox.validateScanStatusResponse(starting), starting, 'null starting phase passes unchanged');
        const cancelled = { status: 'cancelled', message: 'Scan cancelled. No files were changed.' };
        eq(sandbox.validateScanStatusResponse(cancelled), cancelled, 'valid cancelled status passes without a count');
        const failed = { status: 'failed', phase: 'walking', files_scanned: 4, message: 'Scan failed: fixture' };
        eq(sandbox.validateScanStatusResponse(failed), failed, 'valid failed status passes unchanged');
        for (const value of [null, {}, { scan_id: '' }, { scan_id: 7 }, []]) {
            throws(() => sandbox.validateScanStartResponse(value), /invalid scan id/, 'invalid start envelope is rejected');
        }
    }

    // Other API failures keep the established connectivity dialog unchanged.
    {
        const { sandbox, appended } = run(validPayload());
        sandbox.showApiError('boom');
        eq(appended.length, 1, 'ordinary API errors still show one dialog');
        ok(appended[0].innerHTML.includes('Unable to reach the API'), 'ordinary API errors keep their existing heading');
        ok(appended[0].innerHTML.includes('python api_server.py'), 'ordinary API errors keep their existing recovery advice');
    }

    console.log(`app.js scan response validation: ${passed} checks passed`);
})().catch(error => {
    console.error(error);
    process.exit(1);
});
