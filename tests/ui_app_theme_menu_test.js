// UI-level check that phone-width users can switch theme: the mobile menu
// carries a theme entry that toggles the same theme as the desktop button,
// closes the menu behind it, returns focus to the menu button, persists the
// choice, and both triggers honestly name the action they perform.
// Loads the real static/app.js in a VM with a stub DOM, same harness as
// ui_app_mobile_menu_test.js.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const source = fs.readFileSync(path.join(__dirname, '..', 'static', 'app.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '..', 'app.html'), 'utf8');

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
    // --- The mobile menu markup carries the theme entry, desktop toggle intact ---
    {
        const menuStart = html.indexOf('id="mobileMenu"');
        ok(menuStart !== -1, 'mobile menu exists in app.html');
        const menuHtml = html.slice(menuStart);
        ok(menuHtml.includes('id="themeMenuButton"'), 'mobile menu contains the theme button');
        ok(menuHtml.includes('data-action="theme-menu"'), 'theme button uses the delegated action, no inline handler');
        ok(/id="themeMenuButton"[^>]*aria-label="[^"]+"/.test(menuHtml), 'theme button has an accessible name');
        ok(html.includes('id="themeToggle"'), 'desktop theme toggle still present');
        ok(!html.includes('onclick'), 'no inline onclick handlers introduced');
    }

    // --- Light theme: both triggers name the dark action ---
    {
        const { sandbox, get } = run();
        sandbox.reflectThemeState();
        eq(get('themeMenuButton').textContent, 'Dark mode', 'light theme: menu entry names the dark action');
        eq(get('themeMenuButton').attrs['aria-label'], 'Switch to dark mode', 'light theme: menu entry accessible name');
        eq(get('themeToggle').attrs['aria-label'], 'Switch to dark mode', 'light theme: desktop button accessible name');
    }

    // --- Dark theme: both triggers name the light action ---
    {
        const { sandbox, get } = run({ dark: true });
        sandbox.reflectThemeState();
        eq(get('themeMenuButton').textContent, 'Light mode', 'dark theme: menu entry names the light action');
        eq(get('themeMenuButton').attrs['aria-label'], 'Switch to light mode', 'dark theme: menu entry accessible name');
        eq(get('themeToggle').attrs['aria-label'], 'Switch to light mode', 'dark theme: desktop button accessible name');
    }

    // --- The menu action toggles the theme, closes the menu, returns focus ---
    {
        const { sandbox, get, events, localStore, rootClassList } = run();
        sandbox.document.activeElement = get('themeMenuButton');
        fireAction(events, 'theme-menu');
        eq(rootClassList.contains('dark'), true, 'menu action turns dark mode on');
        eq(localStore.get('theme'), 'dark', 'choice persists to localStorage');
        eq(get('mobileMenu').classes.has('hidden'), true, 'menu closes after choosing');
        eq(get('mobileMenuBtn').focused, true, 'focus returns to the menu button');
        eq(get('themeMenuButton').textContent, 'Light mode', 'menu entry now names the light action');
        eq(get('themeMenuButton').attrs['aria-label'], 'Switch to light mode', 'menu entry accessible name updates');
        eq(get('themeToggle').attrs['aria-label'], 'Switch to light mode', 'desktop button accessible name updates');
    }

    // --- A second press from dark returns to light and persists it ---
    {
        const { get, events, localStore, rootClassList } = run({ dark: true, localStorage: { theme: 'dark' } });
        fireAction(events, 'theme-menu');
        eq(rootClassList.contains('dark'), false, 'second press returns to light mode');
        eq(localStore.get('theme'), 'light', 'light choice persists');
        eq(get('themeMenuButton').textContent, 'Dark mode', 'menu entry names the dark action again');
        eq(get('mobileMenu').classes.has('hidden'), true, 'menu closes again');
    }

    // --- The desktop toggle keeps every trigger honest too ---
    {
        const { sandbox, get, rootClassList } = run();
        sandbox.toggleTheme();
        eq(rootClassList.contains('dark'), true, 'desktop toggle turns dark mode on');
        eq(get('themeToggle').attrs['aria-label'], 'Switch to light mode', 'desktop toggle keeps its own label honest');
        eq(get('themeMenuButton').textContent, 'Light mode', 'desktop toggle updates the menu entry too');
    }

    // --- Theme switching preserves user input (the stored API key) ---
    {
        const { events, sessionStore } = run();
        sessionStore.set('eatup_api_key', 'keep-me');
        fireAction(events, 'theme-menu');
        eq(sessionStore.get('eatup_api_key'), 'keep-me', 'theme toggle leaves the stored API key untouched');
    }

    console.log(`app.js mobile menu theme access: ${passed} checks passed`);
})().catch(error => {
    console.error(error);
    process.exit(1);
});
