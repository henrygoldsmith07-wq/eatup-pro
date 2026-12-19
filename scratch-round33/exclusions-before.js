// UI-level check of the protected-paths panel without a browser.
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
        value: '',
        disabled: false,
        className: '',
        style: {},
        children: [],
        classList: { add() {}, remove() {}, toggle() {} },
        appendChild(child) { this.children.push(child); },
        setAttribute() {},
        addEventListener() {},
        focus() {},
        showModal() { this.open = true; },
        close() { this.open = false; },
        querySelector() { return { focus() {} }; },
    };
    // Match the real DOM: assigning innerHTML replaces all children.
    Object.defineProperty(el, 'innerHTML', {
        get() { return this._html || ''; },
        set(value) { this._html = value; if (value === '') this.children = []; },
    });
    // Match the real DOM: dataset is a read-only DOMStringMap getter.
    // Assigning el.dataset = {...} silently fails in sloppy mode, so any
    // code that does that leaves the element without its data-* attributes.
    const datasetStore = {};
    Object.defineProperty(el, 'dataset', {
        get() { return datasetStore; },
        set() { /* read-only, like the real DOM in sloppy mode */ },
    });
    return el;
}

function ok(payload) {
    return { ok: true, status: 200, json: async () => payload };
}

function fail(payload, status) {
    return { ok: false, status, json: async () => payload };
}

function run() {
    const nodes = new Map();
    const get = id => {
        if (!nodes.has(id)) nodes.set(id, element(id));
        return nodes.get(id);
    };
    const calls = [];
    let paths = ['C:\\keep'];
    let failAdd = false;

    const fetchStub = async (url, init) => {
        const body = JSON.parse((init && init.body) || '{}');
        calls.push({ url, body, method: (init && init.method) || 'GET' });
        if (url.endsWith('/exclusions')) return ok({ status: 'ok', paths });
        if (url.endsWith('/exclusions/add')) {
            if (failAdd) return fail({ error: 'Cleanup blocked: exclusion list cannot be read.' }, 409);
            if (body.path && !paths.includes(body.path)) paths.push(body.path);
            return ok({ status: 'protected', path: body.path, paths });
        }
        if (url.endsWith('/exclusions/remove')) {
            paths = paths.filter(item => item !== body.path);
            return ok({ status: 'unprotected', path: body.path, paths });
        }
        throw new Error('unexpected URL: ' + url);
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
    };
    sandbox.fetch = (...args) => sandbox.window.fetch(...args);
    vm.createContext(sandbox);
    vm.runInContext(source, sandbox, { filename: 'app.js' });
    return {
        sandbox, get, calls,
        setFailAdd: value => { failAdd = value; },
        currentPaths: () => paths,
    };
}

(async () => {
    const { sandbox, get, calls, setFailAdd, currentPaths } = run();

    // Loading renders the server's protected paths as text, never as HTML.
    await sandbox.loadExclusions();
    assert.strictEqual(calls.length, 1);
    assert.ok(calls[0].url.endsWith('/exclusions'));
    assert.strictEqual(get('exclusionList').children[0].children[0].textContent, 'C:\\keep');
    assert.strictEqual(get('exclusionStatus').textContent, '');

    // The rendered Unprotect button carries its data-action and data-path,
    // so the delegated click handler can find it. (dataset is read-only on
    // real elements; assigning it wholesale silently fails.)
    const firstRemoveBtn = get('exclusionList').children[0].children[1];
    assert.strictEqual(firstRemoveBtn.dataset.action, 'removeExclusion');
    assert.strictEqual(firstRemoveBtn.dataset.path, 'C:\\keep');

    // Adding sends the typed path and clears the input on success.
    get('exclusionPath').value = 'C:\\data\\important.tmp';
    await sandbox.addExclusion();
    const addCall = calls.find(call => call.url.endsWith('/exclusions/add'));
    assert.ok(addCall);
    assert.deepStrictEqual(addCall.body, { path: 'C:\\data\\important.tmp' });
    assert.match(get('exclusionStatus').textContent, /Protected C:\\data\\important\.tmp/);
    assert.strictEqual(get('exclusionPath').value, '');
    assert.strictEqual(get('exclusionList').children.length, 2);

    // The newly rendered button for the added path also carries its dataset.
    const secondRemoveBtn = get('exclusionList').children[1].children[1];
    assert.strictEqual(secondRemoveBtn.dataset.action, 'removeExclusion');
    assert.strictEqual(secondRemoveBtn.dataset.path, 'C:\\data\\important.tmp');

    // Removing goes through its own endpoint and updates the list. Use the
    // real rendered button, not a mock, so the dataset wiring is exercised.
    await sandbox.removeExclusion(secondRemoveBtn);
    const removeCall = calls.find(call => call.url.endsWith('/exclusions/remove'));
    assert.ok(removeCall);
    assert.deepStrictEqual(removeCall.body, { path: 'C:\\data\\important.tmp' });
    assert.match(get('exclusionStatus').textContent, /Unprotected C:\\data\\important\.tmp/);
    assert.deepStrictEqual(currentPaths(), ['C:\\keep']);

    // A blank path is rejected locally; no request is made.
    const before = calls.length;
    get('exclusionPath').value = '   ';
    await sandbox.addExclusion();
    assert.strictEqual(calls.length, before);
    assert.match(get('exclusionStatus').textContent, /Enter a path/);

    // A fail-closed server response is shown to the user without a crash.
    setFailAdd(true);
    get('exclusionPath').value = 'C:\\data\\keep.tmp';
    await sandbox.addExclusion();
    assert.match(get('exclusionStatus').textContent, /Cleanup blocked/);
    assert.deepStrictEqual(currentPaths(), ['C:\\keep']);

    console.log('app.js protected-paths panel: 10 checks passed');
})().catch(error => {
    console.error(error);
    process.exit(1);
});
