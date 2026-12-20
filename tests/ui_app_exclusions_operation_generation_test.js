// Protected-path responses must belong to the newest operation. Loads the real
// app.js in a VM with controlled, out-of-order fetch responses. EATUP_APP_SOURCE
// and EATUP_APP_HTML support A/B checks against the saved round-start files.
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
        getClientRects() { return [1]; },
        querySelector() { return null; },
        showModal() { this.open = true; },
        close() { this.open = false; },
    };
}

function okResponse(payload) {
    return { ok: true, status: 200, json: async () => payload };
}

function deferred() {
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
}

function run(fetchImpl) {
    const nodes = new Map();
    const calls = [];
    const get = id => {
        if (!nodes.has(id)) nodes.set(id, element(id, id === 'exclusionList' ? 'ul' : 'div'));
        return nodes.get(id);
    };
    const fetchStub = async (url, init) => {
        calls.push({ url, method: (init && init.method) || 'GET', body: init && init.body });
        return fetchImpl(url, init);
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

function renderedPaths(get) {
    return get('exclusionList').children.map(row =>
        row.children && row.children[0] ? row.children[0].textContent : row.textContent
    );
}

(async () => {
    // An older initial read must not erase a newer confirmed add or its receipt.
    {
        const oldRead = deferred();
        const add = deferred();
        const { sandbox, get, calls } = run(url => {
            if (url.endsWith('/exclusions')) return oldRead.promise;
            if (url.endsWith('/exclusions/add')) return add.promise;
            throw new Error('unexpected URL: ' + url);
        });
        get('exclusionPath').value = 'D:/new';
        const loading = sandbox.loadExclusions();
        eq(get('exclusionStatus').textContent, 'Loading protected paths...', 'old read starts with its established loading state');
        const adding = sandbox.addExclusion();
        eq(get('exclusionStatus').textContent, 'Protecting D:/new...', 'newer add owns the pending status');
        eq(get('exclusionForm').attrs['aria-busy'], 'true', 'newer add marks the form busy');
        eq(get('exclusionList').attrs['aria-busy'], 'true', 'newer add keeps the list busy while the old read is unresolved');
        eq(calls.length, 2, 'one read and one write are in flight');
        add.resolve(okResponse({ status: 'protected', path: 'D:/new', paths: ['C:\\keep', 'D:/new'] }));
        await adding;
        eq(renderedPaths(get).join('|'), 'C:\\keep|D:/new', 'confirmed add renders both authoritative rows');
        eq(get('exclusionStatus').textContent, 'Protected D:/new.', 'confirmed add writes its success receipt');
        eq(get('exclusionPath').value, '', 'confirmed add clears only its own typed path');
        oldRead.resolve(okResponse({ status: 'ok', paths: ['C:\\keep'] }));
        await loading;
        eq(renderedPaths(get).join('|'), 'C:\\keep|D:/new', 'stale read cannot overwrite the newer add');
        eq(get('exclusionStatus').textContent, 'Protected D:/new.', 'stale read cannot clear the newer success receipt');
        eq(get('exclusionPath').value, '', 'stale read cannot restore or clear input');
        eq(get('exclusionList').attrs['aria-busy'], 'false', 'stale read cannot leave the list busy');
        eq(get('exclusionForm').attrs['aria-busy'], undefined, 'settled add clears form busy state');
        eq(calls.filter(call => call.url.includes('/cleanup/')).length, 0, 'race check never runs cleanup');
    }

    // Two reads can also settle out of order; only the newer read may render.
    {
        const first = deferred();
        const second = deferred();
        let request = 0;
        const { sandbox, get } = run(() => {
            request += 1;
            return request === 1 ? first.promise : second.promise;
        });
        const oldLoad = sandbox.loadExclusions();
        const newLoad = sandbox.loadExclusions();
        second.resolve(okResponse({ status: 'ok', paths: ['D:/newest'] }));
        await newLoad;
        first.resolve(okResponse({ status: 'ok', paths: ['C:/older'] }));
        await oldLoad;
        eq(renderedPaths(get).join('|'), 'D:/newest', 'older read cannot replace a newer refresh');
        eq(get('exclusionStatus').textContent, '', 'newer successful refresh keeps its clear status');
        eq(get('exclusionList').attrs['aria-busy'], 'false', 'older read cannot clear or hold the newer busy state');
    }

    // A stale failure is equally unable to replace a newer successful list.
    {
        const oldRead = deferred();
        const newRead = deferred();
        let request = 0;
        const { sandbox, get } = run(() => {
            request += 1;
            return request === 1 ? oldRead.promise : newRead.promise;
        });
        const oldLoad = sandbox.loadExclusions();
        const newLoad = sandbox.loadExclusions();
        newRead.resolve(okResponse({ status: 'ok', paths: ['D:/verified'] }));
        await newLoad;
        oldRead.reject(new Error('old network failure'));
        await oldLoad;
        eq(renderedPaths(get).join('|'), 'D:/verified', 'stale failure preserves the newer verified rows');
        eq(get('exclusionStatus').textContent, '', 'stale failure cannot overwrite the newer success status');
        eq(get('retryExclusionsButton').classList.contains('hidden'), true, 'stale failure cannot reveal an obsolete Retry');
    }

    // A read requested while a write is pending is not allowed to race the
    // authoritative write response. Retry is disabled during that write.
    {
        const write = deferred();
        const { sandbox, get, calls } = run(url => {
            if (url.endsWith('/exclusions/add')) return write.promise;
            throw new Error('unexpected URL: ' + url);
        });
        sandbox.renderExclusions(['C:\\keep']);
        get('exclusionPath').value = 'D:/new';
        const adding = sandbox.addExclusion();
        const before = calls.length;
        eq(get('retryExclusionsButton').disabled, true, 'Retry is disabled during a pending write');
        await sandbox.loadExclusions();
        eq(calls.length, before, 'read during a pending write sends no competing GET');
        eq(get('exclusionStatus').textContent, 'Protecting D:/new...', 'ignored read preserves the write pending message');
        write.resolve(okResponse({ status: 'protected', path: 'D:/new', paths: ['C:\\keep', 'D:/new'] }));
        await adding;
        eq(renderedPaths(get).join('|'), 'C:\\keep|D:/new', 'write response remains authoritative after the ignored read');
        eq(get('retryExclusionsButton').disabled, false, 'Retry state is restored after the write');
        eq(get('exclusionPath').value, '', 'write success still clears the confirmed input');
    }

    // The existing semantic hooks remain unique and no new live region is needed.
    eq((html.match(/id="exclusionStatus"/g) || []).length, 1, 'status id remains unique');
    ok(html.includes('id="exclusionStatus" role="status" aria-live="polite"'), 'existing polite status semantics remain');
    eq((html.match(/id="exclusionList"/g) || []).length, 1, 'protected-path list id remains unique');

    console.log(`PASS: ${path.basename(__filename)} (${passed} checks)`);
})().catch(error => {
    console.error(`FAIL: ${path.basename(__filename)}: ${error.message}`);
    process.exit(1);
});
