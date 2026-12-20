// Regression for truthful scan progress semantics. Loads the real app.js in a
// VM with a controlled DOM; EATUP_APP_SOURCE and EATUP_APP_HTML support A/B
// checks against saved pre-fix copies.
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

function element(id) {
    const classes = new Set();
    let htmlValue = '';
    return {
        id,
        textContent: '',
        value: '',
        title: '',
        open: false,
        focused: false,
        disabled: false,
        style: {},
        children: [],
        attrs: {},
        listeners: {},
        classes,
        get innerHTML() { return htmlValue; },
        set innerHTML(value) { htmlValue = String(value); if (value === '') this.children = []; },
        classList: {
            add: name => classes.add(name),
            remove: name => classes.delete(name),
            contains: name => classes.has(name),
            toggle: (name, on) => {
                if (on === undefined) on = !classes.has(name);
                on ? classes.add(name) : classes.delete(name);
            },
        },
        appendChild(child) { this.children.push(child); },
        setAttribute(name, value) { this.attrs[name] = String(value); },
        removeAttribute(name) { delete this.attrs[name]; },
        addEventListener(type, fn) { this.listeners[type] = fn; },
        focus() { this.focused = true; },
        showModal() { this.open = true; },
        close() { this.open = false; },
        getClientRects() { return [1]; },
        querySelector() { return element(`${id}:query`); },
        contains(child) { return this.children.includes(child); },
    };
}

function run() {
    const nodes = new Map();
    const events = {};
    const appended = [];
    const get = id => {
        if (!nodes.has(id)) nodes.set(id, element(id));
        return nodes.get(id);
    };
    const fetchStub = async url => { throw new Error('Unexpected fetch: ' + url); };
    const store = new Map();
    const sandbox = {
        console: { error() {} },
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
    return { sandbox, get, appended };
}

(async () => {
    const progressTag = html.match(/<div id="scanProgress"[^>]*>/)?.[0] || '';
    ok(progressTag.includes('role="progressbar"'), 'the existing progressbar role remains');
    ok(progressTag.includes('aria-describedby="scanStatus"'), 'the progressbar references the live scan status');
    ok(html.includes('id="scanStatus"'), 'the referenced live status exists');

    const { sandbox, get, appended } = run();
    const bar = get('scanProgress');
    const modal = get('scanModal');
    const target = get('scanTarget');
    target.value = 'D:/typed';

    // Simulate a previous determinate operation before reopening the dialog.
    bar.attrs['aria-valuenow'] = '40';
    bar.attrs['aria-valuetext'] = 'stale value';
    sandbox.openScanModal();
    eq(target.value, 'D:/typed', 'opening preserves the typed scan target');
    eq(bar.style.width, '0%', 'opening resets the visual width');
    eq(bar.attrs['aria-valuenow'], undefined, 'opening removes the previous numeric value');
    eq(bar.attrs['aria-valuetext'], undefined, 'opening removes previous value text');
    eq(modal.attrs['aria-busy'], undefined, 'an idle scan dialog is not busy');

    sandbox.setProgress('40%');
    eq(bar.attrs['aria-valuenow'], '40', 'a determinate update exposes its numeric value');
    eq(bar.attrs['aria-valuetext'], undefined, 'a determinate update leaves no overriding value text');

    sandbox.setScanRunning(true);
    eq(bar.classes.has('progress-indeterminate'), true, 'the running visual state remains indeterminate');
    eq(bar.attrs['aria-valuenow'], undefined, 'an indeterminate scan omits the stale numeric value');
    eq(bar.attrs['aria-valuetext'], undefined, 'an indeterminate scan omits stale value text');
    eq(modal.attrs['aria-busy'], 'true', 'a running scan exposes its busy state');

    // Results can still be loading after the spinner stops, so busy belongs
    // to the dialog lifetime rather than only the indeterminate CSS class.
    sandbox.setScanRunning(false);
    eq(bar.attrs['aria-valuetext'], undefined, 'stopping the spinner leaves no stale value text');
    eq(modal.attrs['aria-busy'], 'true', 'the open scan journey remains busy through results loading');
    sandbox.setProgress('100%');
    eq(bar.attrs['aria-valuenow'], '100', 'completion restores a determinate value');
    eq(bar.attrs['aria-valuetext'], undefined, 'completion has no overriding value text');

    sandbox.closeScanModal();
    eq(modal.open, false, 'the existing close path closes the dialog');
    eq(modal.attrs['aria-busy'], undefined, 'closing clears the busy state');
    eq(target.value, 'D:/typed', 'closing preserves the typed target');
    eq(appended.length, 0, 'the controlled state sequence creates no error dialog');

    sandbox.openScanModal();
    eq(bar.attrs['aria-valuenow'], undefined, 'reopening after completion clears the old value');
    eq(bar.attrs['aria-valuetext'], undefined, 'reopening after completion clears old value text');
    eq(bar.style.width, '0%', 'reopening resets the visual progress');
    eq(target.value, 'D:/typed', 'reopening still preserves the typed target');

    console.log(`PASS: ${path.basename(__filename)} (${passed} checks)`);
})().catch(error => {
    console.error(error);
    process.exit(1);
});
