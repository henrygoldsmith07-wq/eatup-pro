// Each protected-path action must name the exact path it affects, including
// when several rows have the same visible button text. Loads the real app.js
// in a VM with a minimal DOM and a controlled removal response.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const sourcePath = process.env.EATUP_APP_SOURCE || path.join(__dirname, '..', 'static', 'app.js');
const source = fs.readFileSync(sourcePath, 'utf8');
let passed = 0;
function ok(condition, message) { assert.ok(condition, message); passed++; }
function eq(actual, expected, message) { assert.strictEqual(actual, expected, message); passed++; }

function element(id) {
    const el = {
        id,
        textContent: '',
        value: '',
        disabled: false,
        className: '',
        style: {},
        children: [],
        attrs: {},
        dataset: {},
        classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
        appendChild(child) { this.children.push(child); },
        setAttribute(name, value) { this.attrs[name] = String(value); },
        removeAttribute(name) { delete this.attrs[name]; },
        addEventListener() {},
        focus() {},
        showModal() { this.open = true; },
        close() { this.open = false; },
        querySelector() { return { focus() {} }; },
    };
    Object.defineProperty(el, 'innerHTML', {
        get() { return this._html || ''; },
        set(value) { this._html = String(value); if (value === '') this.children = []; },
    });
    return el;
}

function run() {
    const nodes = new Map();
    const get = id => {
        if (!nodes.has(id)) nodes.set(id, element(id));
        return nodes.get(id);
    };
    const calls = [];
    const fetchStub = async (url, init) => {
        const body = JSON.parse((init && init.body) || '{}');
        calls.push({ url, body, method: (init && init.method) || 'GET' });
        if (url.endsWith('/exclusions/remove')) {
            return { ok: true, status: 200, json: async () => ({ status: 'unprotected', path: body.path, paths: [] }) };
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
        alert() { throw new Error('alert() must not be called'); },
    };
    sandbox.window = { fetch: fetchStub, addEventListener() {} };
    sandbox.fetch = (...args) => sandbox.window.fetch(...args);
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
    vm.createContext(sandbox);
    vm.runInContext(source, sandbox, { filename: sourcePath });
    return { sandbox, get, calls };
}

(async () => {
    const { sandbox, get, calls } = run();
    const paths = ['C:\\keep', 'D:\\important folder'];
    sandbox.renderExclusions(paths);
    const list = get('exclusionList');
    eq(list.children.length, 2, 'both protected paths render');
    const buttons = paths.map((path, index) => {
        const row = list.children[index];
        eq(row.children[0].textContent, path, `row ${index} keeps its exact path text`);
        const button = row.children[1];
        eq(button.textContent, 'Unprotect', `row ${index} keeps its visible action label`);
        eq(button.dataset.action, 'removeExclusion', `row ${index} keeps its delegated action`);
        eq(button.dataset.path, path, `row ${index} keeps the exact request path`);
        eq(button.attrs['aria-label'], `Unprotect ${path}`, `row ${index} names the path in its accessible name`);
        return button;
    });
    ok(buttons[0].attrs['aria-label'] !== buttons[1].attrs['aria-label'], 'different paths have different accessible names');

    // Path text is data, not markup, and remains intact in the accessible name.
    const hostile = '\"><img src=x onerror=alert(1)>';
    sandbox.renderExclusions([hostile]);
    const hostileRow = get('exclusionList').children[0];
    eq(hostileRow.children[0].textContent, hostile, 'hostile path remains text in the row');
    eq(hostileRow.children[1].attrs['aria-label'], `Unprotect ${hostile}`, 'hostile path is preserved as an attribute value');
    eq(hostileRow.children[1].dataset.path, hostile, 'hostile path remains the exact removal key');
    ok(!hostileRow.children[0].innerHTML.includes('<img'), 'hostile path is not parsed as row markup');

    // The empty state and the existing removal request remain unchanged.
    sandbox.renderExclusions([]);
    eq(get('exclusionList').children.length, 1, 'empty list has one explanation row');
    eq(get('exclusionList').children[0].textContent, 'No protected paths yet.', 'empty state keeps its plain explanation');
    eq(get('exclusionList').children[0].children.length, 0, 'empty state has no action button');

    sandbox.renderExclusions(['C:\\keep']);
    await sandbox.removeExclusion(get('exclusionList').children[0].children[1]);
    eq(calls.length, 1, 'removal still makes one request');
    eq(calls[0].url, '/api/v1/exclusions/remove', 'removal uses the existing endpoint');
    eq(calls[0].body.path, 'C:\\keep', 'accessible naming does not change the request payload');
    eq(get('exclusionStatus').textContent, 'Unprotected C:\\keep.', 'removal keeps its existing status message');

    console.log(`app.js protected-path accessible names: ${passed} checks passed`);
})().catch(error => {
    console.error(error);
    process.exit(1);
});
