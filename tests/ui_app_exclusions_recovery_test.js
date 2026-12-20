// Protected-path loading and recovery must never turn an unreadable response
// into a false empty safety list. Loads the real app.js in a VM with controlled
// fetch responses. EATUP_APP_SOURCE and EATUP_APP_HTML support baseline A/B checks.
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
        disabled: false,
        focused: false,
        style: {},
        children: [],
        attrs: {},
        dataset: {},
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
        getClientRects() { return [1]; },
        querySelector() { return element('query'); },
    };
}

function okResponse(payload) {
    return { ok: true, status: 200, json: async () => payload };
}

function failResponse(payload, status = 409) {
    return { ok: false, status, json: async () => payload };
}

function run(fetchImpl) {
    const nodes = new Map();
    const calls = [];
    const get = id => {
        if (!nodes.has(id)) nodes.set(id, element(id, id === 'exclusionList' ? 'ul' : 'div'));
        return nodes.get(id);
    };
    let implementation = fetchImpl;
    const fetchStub = async (url, init) => {
        calls.push({ url, method: (init && init.method) || 'GET', body: init && init.body });
        return implementation(url, init);
    };
    const sandbox = {
        console,
        location: { protocol: 'http:' },
        sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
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
    return {
        sandbox, get, calls,
        setFetch: next => { implementation = next; },
        retry: () => vm.runInContext('actionHandlers.retryExclusions()', sandbox),
    };
}

(async () => {
    // A slow initial request has a real loading state, then renders the exact
    // server paths and clears the busy state without touching typed input.
    {
        let resolveRequest;
        const { sandbox, get, calls } = run(() => new Promise(resolve => { resolveRequest = resolve; }));
        get('exclusionPath').value = 'D:/typed';
        const pending = sandbox.loadExclusions();
        eq(get('exclusionStatus').textContent, 'Loading protected paths...', 'initial request announces loading');
        eq(get('exclusionList').attrs['aria-busy'], 'true', 'initial request marks the list busy');
        eq(get('retryExclusionsButton').disabled, true, 'retry cannot duplicate an in-flight request');
        eq(get('exclusionPath').value, 'D:/typed', 'loading preserves typed input');
        resolveRequest(okResponse({ status: 'ok', paths: ['C:\\keep'] }));
        await pending;
        eq(get('exclusionList').children[0].children[0].textContent, 'C:\\keep', 'valid paths render as text');
        eq(get('exclusionStatus').textContent, '', 'successful initial load keeps the established clear status');
        eq(get('exclusionList').attrs['aria-busy'], 'false', 'successful load clears busy state');
        eq(get('retryExclusionsButton').classList.contains('hidden'), true, 'successful load hides retry');
        eq(calls.length, 1, 'successful load makes one request');
        eq(calls[0].url, '/api/v1/exclusions', 'load uses the existing read endpoint');
        ok(!calls.some(call => call.url.includes('/cleanup/run')), 'loading never runs cleanup');
    }

    // An initial failure is explicit and offers a working retry. The retry
    // uses the same GET endpoint and can reach the genuine empty state.
    {
        let request = 0;
        const { sandbox, get, calls, retry } = run(() => {
            request += 1;
            return request === 1
                ? failResponse({ error: 'Cleanup blocked: exclusion list cannot be read.' })
                : okResponse({ status: 'ok', paths: [] });
        });
        get('exclusionPath').value = 'D:/typed';
        await sandbox.loadExclusions();
        ok(get('exclusionStatus').textContent.includes('Cleanup blocked'), 'server failure remains visible');
        ok(get('exclusionStatus').textContent.includes('No protected-path list is available'), 'initial failure says no list is available');
        ok(get('exclusionStatus').textContent.includes('Use Retry'), 'initial failure names the next action');
        eq(get('exclusionList').children[0].textContent, 'Protected paths are unavailable. No list was loaded.', 'initial failure does not leave a blank list');
        eq(get('retryExclusionsButton').classList.contains('hidden'), false, 'failure reveals retry');
        eq(get('retryExclusionsButton').disabled, false, 'failure enables retry');
        eq(get('exclusionList').attrs['aria-busy'], 'false', 'failed load clears busy state');
        eq(get('exclusionPath').value, 'D:/typed', 'failed load preserves typed input');
        const retryButton = get('retryExclusionsButton');
        retryButton.focus();
        sandbox.document.activeElement = retryButton;
        await retry();
        eq(calls.length, 2, 'retry makes one additional request');
        ok(calls.every(call => call.url === '/api/v1/exclusions' && call.method === 'GET'), 'retry repeats only the read request');
        eq(get('exclusionList').children[0].textContent, 'No protected paths yet.', 'retry can render a verified empty list');
        eq(get('exclusionStatus').textContent, '', 'successful retry clears the error');
        eq(get('retryExclusionsButton').classList.contains('hidden'), true, 'successful retry hides retry');
        eq(get('exclusionPath').focused, true, 'successful keyboard retry moves focus to the path input');
        eq(get('exclusionPath').value, 'D:/typed', 'focus recovery preserves typed input');
    }

    // Focus moves before a delayed retry hides its trigger, so the pending
    // state never leaves keyboard focus on the body.
    {
        let request = 0;
        let resolveRetry;
        const { sandbox, get, retry } = run(() => {
            request += 1;
            if (request === 1) return failResponse({ error: 'First failure.' });
            return new Promise(resolve => { resolveRetry = resolve; });
        });
        await sandbox.loadExclusions();
        const retryButton = get('retryExclusionsButton');
        retryButton.focus();
        sandbox.document.activeElement = retryButton;
        get('exclusionPath').value = 'D:/typed';
        const pending = retry();
        eq(get('exclusionPath').focused, true, 'retry focuses the input before the pending wait');
        eq(get('exclusionPath').value, 'D:/typed', 'pending retry preserves typed input');
        eq(get('exclusionList').attrs['aria-busy'], 'true', 'delayed retry exposes its busy state');
        resolveRetry(okResponse({ status: 'ok', paths: [] }));
        await pending;
        eq(get('exclusionPath').focused, true, 'successful delayed retry keeps input focus');
    }

    // A failed refresh keeps the last rendered rows but labels them as
    // potentially stale instead of presenting them as freshly confirmed.
    {
        let request = 0;
        const { sandbox, get } = run(() => {
            request += 1;
            return request === 1
                ? okResponse({ status: 'ok', paths: ['C:\\keep'] })
                : failResponse({ error: 'Network unavailable.' }, 503);
        });
        await sandbox.loadExclusions();
        get('exclusionPath').value = 'D:/typed';
        await sandbox.loadExclusions();
        eq(get('exclusionList').children[0].children[0].textContent, 'C:\\keep', 'failed refresh preserves the previous row');
        ok(get('exclusionStatus').textContent.includes('The list below may be out of date'), 'failed refresh labels the old list as potentially stale');
        eq(get('retryExclusionsButton').classList.contains('hidden'), false, 'failed refresh offers retry');
        eq(get('exclusionPath').value, 'D:/typed', 'failed refresh preserves typed input');
    }

    // Malformed success payloads follow the error path rather than becoming
    // "No protected paths yet" or throwing an unhandled rendering error.
    {
        const { sandbox, get, calls } = run(() => okResponse({ status: 'ok', paths: 'not-an-array' }));
        await sandbox.loadExclusions();
        ok(get('exclusionStatus').textContent.includes('invalid response'), 'malformed success is explained');
        eq(get('exclusionList').children[0].textContent, 'Protected paths are unavailable. No list was loaded.', 'malformed success never renders a false empty state');
        eq(get('retryExclusionsButton').classList.contains('hidden'), false, 'malformed success offers retry');
        eq(calls.length, 1, 'malformed success makes no follow-up request automatically');
    }

    // The static hooks keep the status semantics and the delegated retry action
    // unique and keyboard-operable.
    eq((html.match(/id="retryExclusionsButton"/g) || []).length, 1, 'retry button id is unique');
    ok(html.includes('data-action="retryExclusions"'), 'retry button uses the delegated action');
    ok(html.includes('aria-describedby="exclusionStatus"'), 'retry button is described by the recovery status');
    ok(html.includes('id="exclusionStatus" role="status" aria-live="polite"'), 'existing polite status semantics remain');
    eq((html.match(/id="exclusionStatus"/g) || []).length, 1, 'status id remains unique');

    console.log(`PASS: ${path.basename(__filename)} (${passed} checks)`);
})().catch(error => {
    console.error(`FAIL: ${path.basename(__filename)}: ${error.message}`);
    process.exit(1);
});
