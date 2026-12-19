// UI-level check that phone-width users can reach the API key dialog:
// the mobile menu carries an API key entry that opens the same in-page
// dialog, the menu closes behind it, focus returns sensibly on every close
// path, and both triggers (desktop button, menu entry) honestly reflect
// whether a key is stored.
// Loads the real static/app.js in a VM with a stub DOM, same harness as
// ui_app_dialogs_test.js.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const source = fs.readFileSync(path.join(__dirname, '..', 'static', 'app.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '..', 'app.html'), 'utf8');

let passed = 0;
function ok(cond, msg) { assert.ok(cond, msg); passed++; }
function eq(actual, expected, msg) { assert.strictEqual(actual, expected, msg); passed++; }

function element(id) {
    const classes = new Set();
    return {
        id,
        textContent: '',
        value: '',
        innerHTML: '',
        title: '',
        tabIndex: -1,
        open: false,
        focused: false,
        selected: false,
        disabled: false,
        style: {},
        children: [],
        attrs: {},
        classes,
        listeners: {},
        classList: {
            add: name => classes.add(name),
            remove: name => classes.delete(name),
            contains: name => classes.has(name),
            toggle: (name, on) => { if (on === undefined) on = !classes.has(name); on ? classes.add(name) : classes.delete(name); },
        },
        appendChild(child) { this.children.push(child); },
        setAttribute(name, value) { this.attrs[name] = value; },
        removeAttribute() {},
        addEventListener(type, fn) { this.listeners[type] = fn; },
        focus() { this.focused = true; },
        select() { this.selected = true; },
        showModal() { this.open = true; },
        close() { this.open = false; },
        getClientRects() { return [1]; },
        querySelector() { return element('query'); },
    };
}

function run(options = {}) {
    const nodes = new Map();
    const events = {};
    const get = id => {
        if (!nodes.has(id)) nodes.set(id, element(id));
        return nodes.get(id);
    };
    const store = new Map();
    const appended = [];
    const sandbox = {
        console,
        location: { protocol: options.protocol || 'http:' },
        sessionStorage: {
            getItem: k => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: k => store.delete(k),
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
        body: { appendChild(el) { appended.push(el); } },
        documentElement: { classList: { add() {}, remove() {} } },
        activeElement: null,
        contains: () => true,
    };
    vm.createContext(sandbox);
    vm.runInContext(source, sandbox, { filename: 'app.js' });
    return { sandbox, get, events, store, appended };
}

function fireAction(events, action) {
    const fakeTarget = { dataset: { action } };
    events.click({ target: { closest: () => fakeTarget } });
}

(async () => {
    // --- The mobile menu markup carries the key entry, desktop button intact ---
    {
        const menuStart = html.indexOf('id="mobileMenu"');
        ok(menuStart !== -1, 'mobile menu exists in app.html');
        const menuHtml = html.slice(menuStart);
        ok(menuHtml.includes('id="apiKeyMenuButton"'), 'mobile menu contains the API key button');
        ok(menuHtml.includes('data-action="api-key-menu"'), 'menu button uses the delegated action, no inline handler');
        ok(/id="apiKeyMenuButton"[^>]*aria-label="Set API key"/.test(menuHtml), 'menu button has an accessible name');
        ok(html.includes('id="apiKeyButton"'), 'desktop key button still present');
        ok(!html.includes('onclick'), 'no inline onclick handlers introduced');
    }

    // --- The menu action opens the dialog and closes the menu behind it ---
    {
        const { sandbox, get, events } = run();
        const menuButton = get('apiKeyMenuButton');
        sandbox.document.activeElement = menuButton;
        fireAction(events, 'api-key-menu');
        eq(get('apiKeyDialog').open, true, 'menu action opens the key dialog');
        eq(get('mobileMenu').classes.has('hidden'), true, 'menu closes behind the dialog');
        eq(get('apiKeyInput').focused, true, 'focus moves to the key input');
        eq(get('apiKeyInput').value, '', 'input starts empty when no key is stored');

        // Escape (native close) with the menu now closed: the browser sets
        // open=false, then fires close; the trigger is hidden, so focus
        // falls back to the still-visible menu button.
        menuButton.getClientRects = () => [];
        get('apiKeyDialog').open = false;
        get('apiKeyDialog').listeners.close();
        eq(get('apiKeyDialog').open, false, 'native close leaves the dialog closed');
        eq(get('mobileMenuBtn').focused, true, 'focus falls back to the mobile menu button');
    }

    // --- Close with the trigger still visible returns focus to it ---
    {
        const { sandbox, get, events } = run();
        const menuButton = get('apiKeyMenuButton');
        sandbox.document.activeElement = menuButton;
        fireAction(events, 'api-key-menu');
        sandbox.closeApiKeyDialog();
        eq(get('apiKeyDialog').open, false, 'cancel closes the dialog');
        eq(menuButton.focused, true, 'focus returns to the menu entry when it is still visible');
    }

    // --- Saving from the phone flow updates both triggers honestly ---
    {
        const { sandbox, get, events, store } = run();
        sandbox.document.activeElement = get('apiKeyMenuButton');
        fireAction(events, 'api-key-menu');
        get('apiKeyInput').value = 'phone-key';
        fireAction(events, 'saveApiKey');
        eq(store.get('eatup_api_key'), 'phone-key', 'save stores the trimmed key');
        eq(get('apiKeyDialog').open, false, 'save closes the dialog');
        eq(get('apiKeyButton').title, 'API key set', 'desktop button reflects the set key');
        eq(get('apiKeyMenuButton').textContent, 'API key (set)', 'menu entry reflects the set key');
        eq(get('apiKeyMenuButton').attrs['aria-label'], 'API key set', 'menu entry accessible name reflects the set key');

        // Blank save clears, exactly like the old prompt did.
        sandbox.openApiKeyDialog();
        eq(get('apiKeyInput').value, 'phone-key', 'reopen prefills the stored key');
        get('apiKeyInput').value = '   ';
        fireAction(events, 'saveApiKey');
        eq(store.has('eatup_api_key'), false, 'blank save clears the key');
        eq(get('apiKeyButton').title, 'Set API key', 'desktop button reflects the cleared key');
        eq(get('apiKeyMenuButton').textContent, 'API key', 'menu entry reflects the cleared key');
        eq(get('apiKeyMenuButton').attrs['aria-label'], 'Set API key', 'menu entry accessible name reflects the cleared key');
    }

    // --- Cancel changes nothing, and a stored key is reflected on load ---
    {
        const { sandbox, get, events, store } = run();
        store.set('eatup_api_key', 'stored-key');
        sandbox.reflectApiKeyState();
        eq(get('apiKeyMenuButton').textContent, 'API key (set)', 'load-time reflection labels a stored key on the menu entry');
        eq(get('apiKeyButton').title, 'API key set', 'load-time reflection labels a stored key on the desktop button');

        sandbox.document.activeElement = get('apiKeyMenuButton');
        fireAction(events, 'api-key-menu');
        get('apiKeyInput').value = 'replacement';
        fireAction(events, 'closeApiKeyDialog');
        eq(store.get('eatup_api_key'), 'stored-key', 'cancel keeps the stored key');
        eq(get('apiKeyMenuButton').textContent, 'API key (set)', 'cancel leaves the menu entry state unchanged');
    }

    console.log(`app.js mobile menu API key access: ${passed} checks passed`);
})().catch(error => {
    console.error(error);
    process.exit(1);
});
