// A protected-path add must clear only the value it submitted, not a newer
// path typed while its request is pending. Loads the real app.js in a VM with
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
    // A response for the first path must not erase a newer edit made while
    // that request was pending. The list still comes from the validated response.
    {
        let resolveAdd;
        const { sandbox, get, calls } = run(() => new Promise(resolve => { resolveAdd = resolve; }));
        sandbox.renderExclusions(['C:\keep']);
        const input = get('exclusionPath');
        input.value = 'D:/first';
        const adding = sandbox.addExclusion();
        eq(get('exclusionStatus').textContent, 'Protecting D:/first...', 'the first add announces its pending state');
        eq(get('exclusionForm').attrs['aria-busy'], 'true', 'the first add marks the form busy');
        input.value = 'D:/second';
        eq(input.value, 'D:/second', 'the newer path remains visible during the wait');
        resolveAdd(okResponse({ status: 'protected', path: 'D:/first', paths: ['C:\keep', 'D:/first'] }));
        await adding;
        eq(input.value, 'D:/second', 'a confirmed add preserves a newer typed path');
        eq(get('exclusionStatus').textContent, 'Protected D:/first.', 'the receipt names the path actually confirmed');
        eq(firstPath(get), 'C:\keep', 'the validated existing row remains');
        eq(get('exclusionList').children.length, 2, 'the validated new row is rendered');
        eq(get('exclusionList').children[1].children[0].textContent, 'D:/first', 'the confirmed path is the one added');
        eq(get('exclusionForm').attrs['aria-busy'], undefined, 'the settled add clears form busy state');
        eq(get('exclusionList').attrs['aria-busy'], 'false', 'the settled add clears list busy state');
        eq(calls.length, 1, 'the pending edit sends no extra write');
        ok(!calls.some(call => call.url.includes('/cleanup/')), 'the input-preservation check never runs cleanup');
    }

    // The established success behavior remains when nobody edited the field:
    // the exact submitted value is cleared after confirmation.
    {
        let resolveAdd;
        const { sandbox, get } = run(() => new Promise(resolve => { resolveAdd = resolve; }));
        const input = get('exclusionPath');
        input.value = '  D:/same  ';
        const adding = sandbox.addExclusion();
        resolveAdd(okResponse({ status: 'protected', path: 'D:/same', paths: ['D:/same'] }));
        await adding;
        eq(input.value, '', 'an unchanged submitted value is still cleared');
        eq(get('exclusionStatus').textContent, 'Protected D:/same.', 'the unchanged add keeps its success receipt');
    }

    console.log(`PASS: ${path.basename(__filename)} (${passed} checks)`);
})().catch(error => {
    console.error(`FAIL: ${path.basename(__filename)}: ${error.message}`);
    process.exit(1);
});
