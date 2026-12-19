// UI-level check that every way of closing the phone menu returns keyboard
// focus to the menu button: the Storage, Cleanup and theme entries, and the
// close (X) button and backdrop, while the entries that open a dialog leave
// focus inside that dialog instead of stealing it. Loads the real
// static/app.js in a VM with a stub DOM, same harness as
// ui_app_theme_menu_test.js.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const sourcePath = process.env.EATUP_APP_SOURCE || path.join(__dirname, '..', 'static', 'app.js');
const htmlPath = process.env.EATUP_APP_HTML || path.join(__dirname, '..', 'app.html');
const source = fs.readFileSync(sourcePath, 'utf8');
const html = fs.readFileSync(htmlPath, 'utf8');

let passed = 0;
function ok(cond, msg) { assert.ok(cond, msg); passed++; }
function eq(actual, expected, msg) { assert.strictEqual(actual, expected, msg); passed++; }

function makeRootClassList(initial = []) {
    const classes = new Set(initial);
    return {
        classes,
        add: name => classes.add(name),
        remove: name => classes.delete(name),
        contains: name => classes.has(name),
        toggle: (name, on) => {
            if (on === undefined) on = !classes.has(name);
            on ? classes.add(name) : classes.delete(name);
            return classes.has(name);
        },
    };
}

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
        listeners: {},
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
    const sessionStore = new Map();
    const localStore = new Map(Object.entries(options.localStorage || {}));
    const rootClassList = makeRootClassList(options.dark ? ['dark'] : []);
    const sandbox = {
        console,
        location: { protocol: options.protocol || 'http:' },
        sessionStorage: {
            getItem: k => (sessionStore.has(k) ? sessionStore.get(k) : null),
            setItem: (k, v) => sessionStore.set(k, String(v)),
            removeItem: k => sessionStore.delete(k),
        },
        localStorage: {
            getItem: k => (localStore.has(k) ? localStore.get(k) : null),
            setItem: (k, v) => localStore.set(k, String(v)),
            removeItem: k => localStore.delete(k),
        },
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
        documentElement: { classList: rootClassList },
        activeElement: null,
        contains: () => true,
    };
    vm.createContext(sandbox);
    vm.runInContext(source, sandbox, { filename: 'app.js' });
    return { sandbox, get, events, sessionStore, localStore, rootClassList };
}

function fireAction(events, action) {
    const fakeTarget = { dataset: { action } };
    events.click({ target: { closest: () => fakeTarget } });
}

(async () => {
    // --- Phone menu Escape closes only from its own keyboard path ---
    {
        const { sandbox, get, events } = run();
        get('scanTarget').value = 'D:/Projects';
        get('mobileMenu').classes.add('hidden');
        fireAction(events, 'toggle-menu');
        get('mobileMenuBtn').attrs['aria-expanded'] = 'true';
        get('mobileMenuBtn').attrs['aria-label'] = 'Close navigation menu';
        const menuTarget = { closest: selector => selector.includes('#mobileMenu') ? get('mobileMenu') : null };
        let prevented = false;
        events.keydown({ key: 'Escape', target: menuTarget, preventDefault: () => { prevented = true; } });
        eq(prevented, true, 'Escape from the menu prevents the browser default');
        eq(get('mobileMenu').classes.has('hidden'), true, 'Escape closes the open phone menu');
        eq(get('mobileMenuBtn').attrs['aria-expanded'], 'false', 'Escape reports the menu collapsed');
        eq(get('mobileMenuBtn').attrs['aria-label'], 'Open navigation menu', 'Escape restores the toggle name');
        eq(get('mobileMenuBtn').focused, true, 'Escape returns focus to the menu toggle');
        eq(get('scanTarget').value, 'D:/Projects', 'Escape preserves the typed scan target');
        const menuStart = html.indexOf('id="mobileMenu"');
        const menuHtml = html.slice(menuStart);
        ok(/<button(?=[^>]*data-action="toggle-menu")(?=[^>]*aria-label="Close navigation menu")[^>]*>/.test(menuHtml), 'the close (X) button has an accessible name');
    }

    // --- Escape also works when the toggle itself has focus ---
    {
        const { get, events } = run();
        get('mobileMenu').classes.add('hidden');
        fireAction(events, 'toggle-menu');
        get('mobileMenuBtn').attrs['aria-expanded'] = 'true';
        let prevented = false;
        events.keydown({ key: 'Escape', target: get('mobileMenuBtn'), preventDefault: () => { prevented = true; } });
        eq(prevented, true, 'Escape from the toggle prevents the browser default');
        eq(get('mobileMenu').classes.has('hidden'), true, 'Escape from the toggle closes the menu');
        eq(get('mobileMenuBtn').focused, true, 'Escape from the toggle keeps focus on the toggle');
    }

    // --- Escape with the menu already closed remains a harmless no-op ---
    {
        const { sandbox, get, events } = run();
        get('mobileMenu').classes.add('hidden');
        const before = element('before');
        sandbox.document.activeElement = before;
        let prevented = false;
        events.keydown({ key: 'Escape', target: get('mobileMenuBtn'), preventDefault: () => { prevented = true; } });
        eq(prevented, false, 'closed-menu Escape does not prevent unrelated behavior');
        eq(get('mobileMenuBtn').focused, false, 'closed-menu Escape does not steal focus');
        eq(sandbox.document.activeElement, before, 'closed-menu Escape preserves the current focus');
    }

    // --- The mobile menu markup carries every close path, no inline handlers ---
    {
        const menuStart = html.indexOf('id="mobileMenu"');
        ok(menuStart !== -1, 'mobile menu exists in app.html');
        const menuHtml = html.slice(menuStart, html.indexOf('</div>\n    </div>', menuStart) === -1 ? undefined : html.indexOf('</div>\n    </div>', menuStart));
        ok(menuHtml.includes('data-action="storage-menu"'), 'menu carries the Storage entry');
        ok(menuHtml.includes('data-action="cleanup-menu"'), 'menu carries the Cleanup entry');
        ok(menuHtml.includes('data-action="theme-menu"'), 'menu carries the theme entry');
        ok(menuHtml.includes('data-action="toggle-menu"'), 'menu carries a close (X/backdrop) control');
        ok(!html.includes('onclick'), 'no inline onclick handlers introduced');
    }

    // --- Storage entry: shows the section, closes the menu, returns focus ---
    {
        const { get, events } = run();
        get('storage-section').classes.add('hidden');
        get('cleanup-section').classes.add('hidden');
        get('scanTarget').value = 'D:';
        fireAction(events, 'storage-menu');
        eq(get('storage-section').classes.has('hidden'), false, 'storage section is shown');
        eq(get('cleanup-section').classes.has('hidden'), true, 'cleanup section stays hidden');
        eq(get('mobileMenu').classes.has('hidden'), true, 'menu closes after choosing Storage');
        eq(get('mobileMenuBtn').focused, true, 'focus returns to the menu button');
        eq(get('mobileMenuBtn').attrs['aria-expanded'], 'false', 'menu button reports collapsed');
        eq(get('mobileMenuBtn').attrs['aria-label'], 'Open navigation menu', 'menu button label resets');
        eq(get('scanTarget').value, 'D:', 'user input in the scan field is preserved');
    }

    // --- Cleanup entry: shows the section, closes the menu, returns focus ---
    {
        const { get, events } = run();
        get('storage-section').classes.add('hidden');
        get('cleanup-section').classes.add('hidden');
        fireAction(events, 'cleanup-menu');
        eq(get('cleanup-section').classes.has('hidden'), false, 'cleanup section is shown');
        eq(get('storage-section').classes.has('hidden'), true, 'storage section stays hidden');
        eq(get('mobileMenu').classes.has('hidden'), true, 'menu closes after choosing Cleanup');
        eq(get('mobileMenuBtn').focused, true, 'focus returns to the menu button');
    }

    // --- Theme entry keeps its focus return after the refactor ---
    {
        const { get, events, rootClassList } = run();
        fireAction(events, 'theme-menu');
        eq(rootClassList.contains('dark'), true, 'theme entry still toggles the theme');
        eq(get('mobileMenu').classes.has('hidden'), true, 'menu closes after choosing theme');
        eq(get('mobileMenuBtn').focused, true, 'focus returns to the menu button');
    }

    // --- Close (X) button and backdrop: menu closes, focus returns ---
    {
        const { get, events } = run();
        fireAction(events, 'toggle-menu');
        eq(get('mobileMenu').classes.has('hidden'), true, 'menu closes via the close control');
        eq(get('mobileMenuBtn').focused, true, 'focus returns to the menu button');
        eq(get('mobileMenuBtn').attrs['aria-expanded'], 'false', 'menu button reports collapsed');
    }

    // --- Scan entry: focus goes into the dialog, not to the menu button ---
    {
        const { sandbox, get, events } = run();
        sandbox.document.activeElement = get('scanMenuItem');
        fireAction(events, 'scan-menu');
        eq(get('scanModal').open, true, 'scan dialog opens');
        eq(get('scanTarget').focused, true, 'focus moves into the scan dialog');
        eq(get('mobileMenuBtn').focused, false, 'menu button does not steal focus from the dialog');
        eq(get('mobileMenu').classes.has('hidden'), true, 'menu closes behind the dialog');
    }

    // --- API key entry: focus goes into the dialog, not to the menu button ---
    {
        const { sandbox, get, events } = run();
        sandbox.document.activeElement = get('apiKeyMenuButton');
        fireAction(events, 'api-key-menu');
        eq(get('apiKeyDialog').open, true, 'key dialog opens');
        eq(get('apiKeyInput').focused, true, 'focus moves into the key dialog');
        eq(get('mobileMenuBtn').focused, false, 'menu button does not steal focus from the dialog');
        eq(get('mobileMenu').classes.has('hidden'), true, 'menu closes behind the dialog');
    }

    // --- Menu navigation preserves the stored API key ---
    {
        const { events, sessionStore } = run();
        sessionStore.set('eatup_api_key', 'keep-me');
        fireAction(events, 'storage-menu');
        fireAction(events, 'cleanup-menu');
        eq(sessionStore.get('eatup_api_key'), 'keep-me', 'menu navigation leaves the stored key untouched');
    }

    console.log(`app.js mobile menu focus return: ${passed} checks passed`);
})().catch(error => {
    console.error(error);
    process.exit(1);
});
