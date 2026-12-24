// Every non-empty category row is one full-row target with a 44px minimum
// height and a visible keyboard focus indicator. The old small "Details"
// button repeated on the right is gone. The treemap geometry and cleanup
// journey are not part of this renderer.
// EATUP_APP_HTML, EATUP_APP_SOURCE and EATUP_APP_CSS support A/B checks.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const htmlPath = process.env.EATUP_APP_HTML || path.join(__dirname, '..', 'app.html');
const sourcePath = process.env.EATUP_APP_SOURCE || path.join(__dirname, '..', 'static', 'app.js');
const cssPath = process.env.EATUP_APP_CSS || path.join(__dirname, '..', 'static', 'app.css');
const html = fs.readFileSync(htmlPath, 'utf8');
const source = fs.readFileSync(sourcePath, 'utf8');
const css = fs.readFileSync(cssPath, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
let passed = 0;
function ok(condition, message) { assert.ok(condition, message); passed++; }
function eq(actual, expected, message) { assert.strictEqual(actual, expected, message); passed++; }

function declarations(selector) {
    const start = css.indexOf(selector);
    ok(start >= 0, `app.css contains ${selector}`);
    if (start < 0) return '';
    const open = css.indexOf('{', start);
    const close = css.indexOf('}', open);
    ok(open >= 0 && close > open, `${selector} has a complete rule`);
    return open >= 0 && close > open ? css.slice(open + 1, close).replace(/\s+/g, ' ') : '';
}
function declaration(selector, property, value) {
    ok(declarations(selector).includes(`${property}: ${value}`), `${selector} sets ${property}: ${value}`);
}

function element(id) {
    const classes = new Set();
    const queries = new Map();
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
        querySelector(selector) {
            if (!queries.has(selector)) queries.set(selector, element(selector));
            return queries.get(selector);
        },
    };
}

function run() {
    const nodes = new Map();
    const events = {};
    const get = id => {
        if (!nodes.has(id)) nodes.set(id, element(id));
        return nodes.get(id);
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
        Headers: class { set() {} },
        setTimeout: fn => { fn(); return 0; },
        alert() { throw new Error('alert() must not be called'); },
        prompt() { throw new Error('prompt() must not be called'); },
    };
    sandbox.window = {
        fetch: async () => { throw new Error('no fetch expected'); },
        addEventListener() {},
        alert: sandbox.alert,
        prompt: sandbox.prompt,
    };
    sandbox.fetch = (...args) => sandbox.window.fetch(...args);
    sandbox.document = {
        addEventListener(type, fn) { events[type] = fn; },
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
    return { sandbox, get };
}

function render(categories) {
    const { sandbox, get } = run();
    get('scanTarget').value = 'D:/Projects';
    sandbox.renderCategoryBars(categories);
    return { sandbox, get, bars: get('categoryBars') };
}

ok(html.includes('id="categoryBars"'), 'app.html keeps the category-list hook');
ok(html.includes('id="categoryDetails"'), 'app.html keeps the shared details live region');
const expectedHint = 'Select a category to see its storage details.';
ok(html.includes(expectedHint), 'the static hint names the category details control');
ok(source.includes(`const CATEGORY_DETAILS_HINT = '${expectedHint}';`), 'the scan renderer uses the same hint as the static page');
ok(source.includes("barContainer.className = 'category-row mb-6'"), 'the real renderer adds the full-row target hook');
ok(source.includes("barContainer.setAttribute('role', 'button')"), 'the full row exposes the button role');
ok(source.includes('barContainer.tabIndex = 0'), 'the full row is keyboard focusable');
ok(source.includes('barContainer.setAttribute(\'aria-label\', `Show ${name} details`)'), 'the accessible name names the category');
ok(!source.includes('category-details-button'), 'the repeated small Details button is gone');
ok(!source.includes('>Details</button>'), 'no small Details button markup remains');
ok(source.includes("barContainer.addEventListener('click', () => showCategoryDetails(name, size))"),
    'the full row opens the same category details as the tile');
ok(source.includes("barContainer.addEventListener('keydown', event => {"),
    'the full row handles keyboard activation');

const selector = '#categoryBars .category-row';
declaration(selector, 'min-height', '44px');
declaration(selector, 'cursor', 'pointer');
declaration(selector, 'border-radius', '.5rem');
declaration(`${selector}:hover`, 'background-color', 'rgba(37, 99, 235, 0.06)');
declaration(`${selector}:focus-visible`, 'outline', '2px solid #2563eb');
declaration(`.dark ${selector}:hover`, 'background-color', 'rgba(96, 165, 250, 0.12)');
declaration(`.dark ${selector}:focus-visible`, 'outline-color', '#60a5fa');

{
    const { sandbox, get, bars } = render({ Applications: 45, Temporary: 2, Other: 0.5 });
    eq(bars.children.length, 3, 'each non-empty category renders one row');
    const expected = [['Applications', 45], ['Temporary', 2], ['Other', 0.5]];
    bars.children.forEach((bar, index) => {
        const [name, size] = expected[index];
        eq(bar.attrs.role, 'button', `${name} row is a button target`);
        eq(bar.tabIndex, 0, `${name} row is keyboard focusable`);
        eq(bar.attrs['aria-label'], `Show ${name} details`, `${name} row names its category`);
        eq(typeof bar.listeners.click, 'function', `${name} row has a click listener`);
        eq(typeof bar.listeners.keydown, 'function', `${name} row has a keydown listener`);
        bar.listeners.click();
        eq(get('categoryDetails').textContent,
            `${name} files: ${sandbox.formatSize(size)}. Review files on the Cleanup screen before removing anything.`,
            `${name} row reveals the same details as its tile`);
        eq(get('scanTarget').value, 'D:/Projects', `${name} row preserves the typed scan target`);
    });
}

{
    const { sandbox, get, bars } = render({ Temporary: 2, Other: 1 });
    const first = bars.children[0];
    const second = bars.children[1];
    let prevented = false;
    first.listeners.keydown({ key: 'Enter', preventDefault: () => { prevented = true; } });
    ok(prevented, 'Enter activation prevents the default');
    ok(get('categoryDetails').textContent.startsWith('Temporary files:'), 'the first row follows its category key, not its position');
    second.listeners.keydown({ key: ' ', preventDefault() {} });
    ok(get('categoryDetails').textContent.startsWith('Other files:'), 'Space activates the second row with its own category key');
    second.listeners.keydown({ key: 'Tab', preventDefault() { throw new Error('unrelated key must not be prevented'); } });
    eq(get('scanTarget').value, 'D:/Projects', 'reordered category rows preserve input');
    ok(sandbox.formatSize(2).length > 0, 'the real formatter remains available to the renderer');
}

{
    const payload = '<img src=x onerror=alert(1)>';
    const { get, bars } = render({ [payload]: 5 });
    const html = bars.children[0].innerHTML;
    ok(!html.includes('<img'), 'a hostile category name never becomes markup in the row');
    ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'), 'the hostile name is escaped in the row');
    bars.children[0].listeners.click();
    ok(get('categoryDetails').textContent.startsWith(`${payload} files:`), 'activation keeps the hostile name as inert text');
}

for (const categories of [{}, { Applications: 0, Documents: 0 }]) {
    const { get, bars } = render(categories);
    eq(bars.children.length, 1, 'empty or all-zero categories keep one explicit empty state');
    ok(get('categoryBars').children[0].textContent.includes('No category data'), 'the empty state remains visible');
    eq(get('scanTarget').value, 'D:/Projects', 'empty rendering preserves the typed target');
}

console.log(`PASS: ${path.basename(__filename)} (${passed} checks)`);
