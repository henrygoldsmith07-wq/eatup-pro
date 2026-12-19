// Every non-empty category row offers the same details as its treemap tile
// through a native, keyboard-focusable button with a minimum 24px target.
// The treemap geometry and cleanup journey are not part of this renderer.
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
const expectedHint = 'Select a category tile or a Details button in Category Distribution for storage information. Keyboard users can Tab to a control and press Enter or Space.';
ok(html.includes(expectedHint), 'the static hint names both category details controls');
ok(source.includes(`const CATEGORY_DETAILS_HINT = '${expectedHint}';`), 'the scan renderer uses the same hint as the static page');
ok(source.includes('class="category-details-button"'), 'the real renderer adds the details-button hook');
ok(source.includes('type="button" class="category-details-button"'), 'the details control is a native non-submit button');
ok(source.includes('aria-label="Show ${escapeHtml(name)} details"'), 'the accessible name escapes the scan category');
ok(source.includes("detailsButton.addEventListener('click', () => showCategoryDetails(name, size))"),
    'the button opens the same category details as the tile');

const selector = '#categoryBars .category-details-button';
declaration(selector, 'display', 'inline-flex');
declaration(selector, 'min-width', '24px');
declaration(selector, 'min-height', '24px');
declaration(selector, 'border', '1px solid currentColor');
declaration(selector, 'cursor', 'pointer');
declaration(`${selector}:focus-visible`, 'outline', '2px solid #2563eb');
declaration(`.dark ${selector}:focus-visible`, 'outline-color', '#60a5fa');

{
    const { sandbox, get, bars } = render({ Applications: 45, Temporary: 2, Other: 0.5 });
    eq(bars.children.length, 3, 'each non-empty category renders one row');
    const expected = [['Applications', 45], ['Temporary', 2], ['Other', 0.5]];
    bars.children.forEach((bar, index) => {
        const [name, size] = expected[index];
        ok(bar.innerHTML.includes('category-details-button'), `${name} row contains the native button markup`);
        const button = bar.querySelector('.category-details-button');
        eq(typeof button.listeners.click, 'function', `${name} button has a click listener`);
        button.listeners.click();
        eq(get('categoryDetails').textContent,
            `${name} files: ${sandbox.formatSize(size)}. This details view only shows storage information. Use the Cleanup screen to review files before anything moves to the Recycle Bin.`,
            `${name} button reveals the same details as its tile`);
        eq(get('scanTarget').value, 'D:/Projects', `${name} button preserves the typed scan target`);
    });
}

{
    const { sandbox, get, bars } = render({ Temporary: 2, Other: 1 });
    const first = bars.children[0].querySelector('.category-details-button');
    const second = bars.children[1].querySelector('.category-details-button');
    first.listeners.click();
    ok(get('categoryDetails').textContent.startsWith('Temporary files:'), 'the first button follows its category key, not its position');
    second.listeners.click();
    ok(get('categoryDetails').textContent.startsWith('Other files:'), 'the second button follows its own category key');
    eq(get('scanTarget').value, 'D:/Projects', 'reordered category buttons preserve input');
    ok(sandbox.formatSize(2).length > 0, 'the real formatter remains available to the renderer');
}

{
    const payload = '<img src=x onerror=alert(1)>';
    const { get, bars } = render({ [payload]: 5 });
    const html = bars.children[0].innerHTML;
    ok(!html.includes('<img'), 'a hostile category name never becomes markup in the row');
    ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'), 'the hostile name is escaped in the row');
    bars.children[0].querySelector('.category-details-button').listeners.click();
    ok(get('categoryDetails').textContent.startsWith(`${payload} files:`), 'activation keeps the hostile name as inert text');
}

for (const categories of [{}, { Applications: 0, Documents: 0 }]) {
    const { get, bars } = render(categories);
    eq(bars.children.length, 1, 'empty or all-zero categories keep one explicit empty state');
    ok(get('categoryBars').children[0].textContent.includes('No category data'), 'the empty state remains visible');
    eq(get('scanTarget').value, 'D:/Projects', 'empty rendering preserves the typed target');
}

console.log(`PASS: ${path.basename(__filename)} (${passed} checks)`);
