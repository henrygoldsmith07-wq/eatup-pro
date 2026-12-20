// Protected-path writes must not turn an unreadable response into a false
// empty safety list or a confirmed success. Loads the real app.js in a VM with
// controlled fetch responses. EATUP_APP_SOURCE and EATUP_APP_HTML support A/B
// checks against the saved round-start source.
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
        querySelector() { return null; },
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
        querySelectorAll: selector => {
            if (selector === '#exclusionList button[data-action="removeExclusion"]') {
                return get('exclusionList').children.flatMap(row =>
                    row.children.filter(child => child.dataset && child.dataset.action === 'removeExclusion')
                );
            }
            return [];
        },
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

function firstPath(get) {
    const row = get('exclusionList').children[0];
    return row && row.children[0] ? row.children[0].textContent : '';
}

(async () => {
    // A delayed valid add exposes a real pending state, ignores a duplicate
    // activation, and renders only the authoritative response after success.
    {
        let resolveAdd;
        const { sandbox, get, calls } = run(() => new Promise(resolve => { resolveAdd = resolve; }));
        sandbox.renderExclusions(['C:\\keep']);
        get('exclusionPath').value = 'D:/new';
        const first = sandbox.addExclusion();
        eq(get('exclusionStatus').textContent, 'Protecting D:/new...', 'add announces its pending operation');
        eq(get('exclusionForm').attrs['aria-busy'], 'true', 'add marks the form busy');
        eq(get('exclusionPath').value, 'D:/new', 'pending add preserves typed input');
        const duplicate = sandbox.addExclusion();
        eq(calls.length, 1, 'duplicate pending add sends no second write');
        resolveAdd(okResponse({ status: 'protected', path: 'D:/new', paths: ['C:\\keep', 'D:/new'] }));
        await Promise.all([first, duplicate]);
        eq(get('exclusionList').children.length, 2, 'valid add renders the authoritative rows');
        eq(get('exclusionStatus').textContent, 'Protected D:/new.', 'valid add keeps the established success message');
        eq(get('exclusionPath').value, '', 'confirmed add clears the input');
        eq(get('exclusionForm').attrs['aria-busy'], undefined, 'settled add clears the busy state');
        eq(calls.length, 1, 'successful add makes one request');
        eq(calls[0].url, '/api/v1/exclusions/add', 'add uses the existing endpoint');
        eq(calls[0].method, 'POST', 'add remains a POST');
        eq(JSON.parse(calls[0].body).path, 'D:/new', 'add payload is unchanged');
        ok(!calls.some(call => call.url.includes('/cleanup/')), 'add never runs cleanup');
    }

    // A missing paths array is not a successful empty list. The previous
    // verified row and the typed path survive the uncertain result.
    {
        const { sandbox, get, calls } = run(() => okResponse({ status: 'protected', path: 'D:/new' }));
        sandbox.renderExclusions(['C:\\keep']);
        get('exclusionPath').value = 'D:/new';
        await sandbox.addExclusion();
        eq(firstPath(get), 'C:\\keep', 'malformed add preserves the previous row');
        eq(get('exclusionList').children.length, 1, 'malformed add does not render a false empty list');
        eq(get('exclusionPath').value, 'D:/new', 'malformed add preserves typed input');
        ok(get('exclusionStatus').textContent.includes('invalid response'), 'malformed add explains the invalid response');
        ok(get('exclusionStatus').textContent.includes('No change was confirmed'), 'malformed add does not claim success');
        ok(get('exclusionStatus').textContent.includes('may be out of date'), 'malformed add labels the preserved list as potentially stale');
        eq(calls.length, 1, 'malformed add makes no automatic follow-up request');
    }

    // Invalid JSON follows the same fail-closed path instead of falling back
    // to an empty object and a success receipt.
    {
        const { sandbox, get } = run(() => ({ ok: true, status: 200, json: async () => { throw new Error('bad JSON'); } }));
        sandbox.renderExclusions(['C:\\keep']);
        get('exclusionPath').value = 'D:/new';
        await sandbox.addExclusion();
        eq(firstPath(get), 'C:\\keep', 'unreadable add JSON preserves the previous row');
        eq(get('exclusionPath').value, 'D:/new', 'unreadable add JSON preserves typed input');
        ok(get('exclusionStatus').textContent.includes('No change was confirmed'), 'unreadable add JSON is not a success');
    }

    // A malformed remove response cannot erase the row or move keyboard focus
    // away from the still-present Unprotect action.
    {
        const { sandbox, get, calls } = run(() => okResponse({ status: 'unprotected', path: 'C:\\keep', paths: {} }));
        sandbox.renderExclusions(['C:\\keep', 'D:/other']);
        const target = get('exclusionList').children[0].children[1];
        sandbox.document.activeElement = target;
        target.focused = true;
        get('exclusionPath').value = 'D:/typed';
        await sandbox.removeExclusion(target);
        eq(get('exclusionList').children.length, 2, 'malformed remove preserves all current rows');
        eq(firstPath(get), 'C:\\keep', 'malformed remove preserves the exact path');
        eq(target.focused, true, 'malformed remove keeps focus on the existing action');
        eq(get('exclusionPath').value, 'D:/typed', 'malformed remove preserves typed input');
        ok(get('exclusionStatus').textContent.includes('invalid response'), 'malformed remove explains the invalid response');
        eq(calls.length, 1, 'malformed remove makes one request only');
        eq(calls[0].url, '/api/v1/exclusions/remove', 'remove uses the existing endpoint');
    }

    // An HTTP failure keeps its established server error and leaves the
    // current safety ledger and typed input available for a deliberate retry.
    {
        const { sandbox, get } = run(() => failResponse({ error: 'Cleanup blocked: exclusion list cannot be read.' }));
        sandbox.renderExclusions(['C:\\keep']);
        get('exclusionPath').value = 'D:/typed';
        await sandbox.addExclusion();
        eq(firstPath(get), 'C:\\keep', 'HTTP failure preserves the current row');
        eq(get('exclusionPath').value, 'D:/typed', 'HTTP failure preserves typed input');
        eq(get('exclusionStatus').textContent, 'Cleanup blocked: exclusion list cannot be read.', 'HTTP failure keeps the established server error');
    }

    // A validated empty array is still a genuine empty state, and removing the
    // final row retains the established focus fallback.
    {
        const { sandbox, get } = run(() => okResponse({ status: 'unprotected', path: 'C:\\keep', paths: [] }));
        sandbox.renderExclusions(['C:\\keep']);
        const target = get('exclusionList').children[0].children[1];
        sandbox.document.activeElement = target;
        target.focused = true;
        await sandbox.removeExclusion(target);
        eq(get('exclusionList').children.length, 1, 'verified empty remove renders one explanation row');
        eq(get('exclusionList').children[0].textContent, 'No protected paths yet.', 'verified empty remove keeps the empty explanation');
        eq(get('exclusionPath').focused, true, 'verified final removal focuses the path input');
        eq(get('exclusionStatus').textContent, 'Unprotected C:\\keep.', 'verified removal keeps its success message');
    }

    // The existing semantic hooks remain unique and the new busy state is
    // attached to the existing form rather than a competing live region.
    eq((html.match(/id="exclusionStatus"/g) || []).length, 1, 'status id remains unique');
    ok(html.includes('id="exclusionStatus" role="status" aria-live="polite"'), 'existing polite status semantics remain');
    eq((html.match(/id="exclusionForm"/g) || []).length, 1, 'protected-path form id remains unique');

    console.log(`PASS: ${path.basename(__filename)} (${passed} checks)`);
})().catch(error => {
    console.error(`FAIL: ${path.basename(__filename)}: ${error.message}`);
    process.exit(1);
});
