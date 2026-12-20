// Regression coverage for the phone navigation's modal keyboard behavior:
// initial focus, forward and reverse containment, safe recovery, Escape,
// focus return, and native-dialog handoff. Loads the real app.js in a VM.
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

function classList(initial = []) {
    const classes = new Set(initial);
    return {
        add: name => classes.add(name),
        remove: name => classes.delete(name),
        contains: name => classes.has(name),
        toggle(name, force) {
            const enabled = force === undefined ? !classes.has(name) : force;
            if (enabled) classes.add(name); else classes.delete(name);
            return enabled;
        },
    };
}

function run() {
    const nodes = new Map();
    const events = {};
    const sessionStore = new Map();
    const localStore = new Map();
    let document;
    let menu;
    let menuButton;
    let menuTabbable;

    function element(id) {
        const el = {
            id,
            dataset: {},
            attrs: {},
            listeners: {},
            style: {},
            children: [],
            classList: classList(),
            textContent: '',
            innerHTML: '',
            value: '',
            disabled: false,
            open: false,
            setAttribute(name, value) { this.attrs[name] = String(value); },
            removeAttribute(name) { delete this.attrs[name]; },
            addEventListener(type, handler) { this.listeners[type] = handler; },
            appendChild(child) { this.children.push(child); },
            focus() { document.activeElement = el; },
            select() {},
            showModal() { this.open = true; },
            close() { this.open = false; },
            getClientRects() { return [1]; },
            contains(other) { return other === el || !!(el.descendants && el.descendants.has(other)); },
            closest(selector) {
                if (selector === '[data-action]') return el.dataset.action ? el : null;
                if (selector === '#mobileMenu, #mobileMenuBtn') {
                    if (el === menuButton) return menuButton;
                    if (el === menu || (menu.descendants && menu.descendants.has(el))) return menu;
                }
                return null;
            },
            querySelectorAll(selector) {
                return el === menu && selector.includes('button') ? menuTabbable : [];
            },
            querySelector() { return null; },
            matches() { return false; },
            remove() {},
        };
        return el;
    }

    const get = id => {
        if (!nodes.has(id)) nodes.set(id, element(id));
        return nodes.get(id);
    };

    menu = get('mobileMenu');
    menu.classList.add('hidden');
    menuButton = get('mobileMenuBtn');
    const close = get('mobileMenuClose');
    close.dataset.action = 'toggle-menu';
    const scan = get('scanMenuItem');
    scan.dataset.action = 'scan-menu';
    const storage = get('storageMenuItem');
    storage.dataset.action = 'storage-menu';
    const cleanup = get('cleanupMenuItem');
    cleanup.dataset.action = 'cleanup-menu';
    const api = get('apiKeyMenuButton');
    api.dataset.action = 'api-key-menu';
    const theme = get('themeMenuButton');
    theme.dataset.action = 'theme-menu';
    const quick = get('quickTemp');
    quick.dataset.action = 'quick-temp';
    menuTabbable = [close, scan, storage, cleanup, api, theme];
    menu.descendants = new Set(menuTabbable);
    get('cleanup-section').classList.add('hidden');
    get('results-section').classList.add('hidden');

    document = {
        activeElement: menuButton,
        getElementById: get,
        querySelectorAll(selector) {
            if (selector === 'main > section') {
                return [get('storage-section'), get('cleanup-section'), get('results-section')];
            }
            return [];
        },
        querySelector() { return null; },
        createElement: tag => element(tag),
        addEventListener(type, handler) { events[type] = handler; },
        contains: () => true,
        body: { appendChild() {} },
        documentElement: { classList: classList() },
    };

    const sandbox = {
        console,
        document,
        location: { protocol: 'http:', reload() {} },
        sessionStorage: {
            getItem: key => sessionStore.has(key) ? sessionStore.get(key) : null,
            setItem: (key, value) => sessionStore.set(key, String(value)),
            removeItem: key => sessionStore.delete(key),
        },
        localStorage: {
            getItem: key => localStore.has(key) ? localStore.get(key) : null,
            setItem: (key, value) => localStore.set(key, String(value)),
            removeItem: key => localStore.delete(key),
        },
        Headers: class { set() {} },
        setTimeout: handler => { handler(); return 0; },
        alert() { throw new Error('alert() must not be called'); },
        prompt() { throw new Error('prompt() must not be called'); },
    };
    sandbox.window = {
        fetch: async () => { throw new Error('no fetch expected'); },
        addEventListener() {},
        matchMedia: () => ({ matches: false }),
        alert: sandbox.alert,
        prompt: sandbox.prompt,
    };
    sandbox.fetch = (...args) => sandbox.window.fetch(...args);
    vm.createContext(sandbox);
    vm.runInContext(source, sandbox, { filename: 'app.js' });

    return { sandbox, document, events, get, menu, menuButton, close, scan, storage, cleanup, api, theme, quick, sessionStore, localStore };
}

function key(context, keyName, shiftKey = false) {
    let prevented = false;
    context.events.keydown({
        key: keyName,
        shiftKey,
        target: context.document.activeElement,
        preventDefault() { prevented = true; },
    });
    return prevented;
}

function action(context, target) {
    context.events.click({ target: { closest: selector => selector === '[data-action]' ? target : null } });
}

// The static relationship names the dialog and its visible title.
{
    const start = html.indexOf('<div id="mobileMenu"');
    const tag = html.slice(start, html.indexOf('>', start) + 1);
    ok(start >= 0, 'mobile menu exists');
    ok(tag.includes('role="dialog"'), 'mobile menu has dialog semantics');
    ok(tag.includes('aria-modal="true"'), 'mobile menu exposes its modal state');
    ok(tag.includes('aria-labelledby="mobileMenuTitle"'), 'dialog names its title element');
    ok(tag.includes('tabindex="-1"'), 'dialog container has a fallback focus target');
    ok(/<span id="mobileMenuTitle"[^>]*>Menu<\/span>/.test(html), 'visible Menu title has the referenced id');
    ok(/<button id="mobileMenuClose"[^>]*aria-label="Close navigation menu"/.test(html), 'Close button has a stable focus hook and accessible name');
    ok(!html.includes('onclick'), 'no inline click handler was introduced');
}

// Opening moves focus inside and both boundaries wrap without losing input.
{
    const context = run();
    context.get('scanTarget').value = 'D:/typed';
    context.get('exclusionPath').value = 'D:/keep';
    context.sandbox.toggleMobileMenu();
    eq(context.menu.classList.contains('hidden'), false, 'menu opens');
    eq(context.menuButton.attrs['aria-expanded'], 'true', 'trigger reports expanded');
    eq(context.document.activeElement, context.close, 'opening focuses Close inside the menu');
    eq(key(context, 'Tab', true), true, 'Shift+Tab on first prevents escape');
    eq(context.document.activeElement, context.theme, 'Shift+Tab on first wraps to last');
    eq(key(context, 'Tab'), true, 'Tab on last prevents escape');
    eq(context.document.activeElement, context.close, 'Tab on last wraps to first');
    eq(key(context, 'Tab'), false, 'Tab between boundaries keeps native behavior');
    context.quick.focus();
    eq(key(context, 'Tab'), true, 'forward Tab recovers from outside focus');
    eq(context.document.activeElement, context.close, 'outside forward Tab returns to first');
    context.quick.focus();
    eq(key(context, 'Tab', true), true, 'reverse Tab recovers from outside focus');
    eq(context.document.activeElement, context.theme, 'outside reverse Tab returns to last');
    context.menu.focus();
    eq(key(context, 'Tab'), true, 'container forward Tab is contained');
    eq(context.document.activeElement, context.close, 'container forward Tab chooses first');
    context.menu.focus();
    eq(key(context, 'Tab', true), true, 'container reverse Tab is contained');
    eq(context.document.activeElement, context.theme, 'container reverse Tab chooses last');
    eq(context.get('scanTarget').value, 'D:/typed', 'scan input survives containment');
    eq(context.get('exclusionPath').value, 'D:/keep', 'protection input survives containment');
}

// Escape and ordinary close paths retain their established focus return.
{
    const context = run();
    context.get('scanTarget').value = 'D:/typed';
    context.sandbox.toggleMobileMenu();
    eq(key(context, 'Escape'), true, 'Escape from the open menu is handled');
    eq(context.menu.classList.contains('hidden'), true, 'Escape closes the menu');
    eq(context.document.activeElement, context.menuButton, 'Escape restores trigger focus');
    eq(context.menuButton.attrs['aria-expanded'], 'false', 'trigger reports collapsed');
    eq(context.get('scanTarget').value, 'D:/typed', 'Escape preserves the typed target');

    context.sandbox.toggleMobileMenu();
    action(context, context.close);
    eq(context.menu.classList.contains('hidden'), true, 'Close action closes the menu');
    eq(context.document.activeElement, context.menuButton, 'Close action restores trigger focus');

    context.sandbox.toggleMobileMenu();
    action(context, context.storage);
    eq(context.get('storage-section').classList.contains('hidden'), false, 'Storage action still shows Storage');
    eq(context.get('cleanup-section').classList.contains('hidden'), true, 'Storage action keeps Cleanup hidden');
    eq(context.document.activeElement, context.menuButton, 'Storage action retains its focus return');
}

// Native dialogs take focus without the menu closing path stealing it back.
{
    const context = run();
    context.get('scanTarget').value = 'D:/typed';
    context.sessionStore.set('eatup_api_key', 'keep-me');
    context.sandbox.toggleMobileMenu();
    action(context, context.scan);
    eq(context.menu.classList.contains('hidden'), true, 'Scan entry closes the menu');
    eq(context.get('scanModal').open, true, 'Scan entry opens its native dialog');
    eq(context.document.activeElement, context.get('scanTarget'), 'Scan dialog keeps input focus');
    eq(context.get('scanTarget').value, 'D:/typed', 'Scan handoff preserves the typed target');

    context.sandbox.toggleMobileMenu();
    action(context, context.api);
    eq(context.menu.classList.contains('hidden'), true, 'API-key entry closes the menu');
    eq(context.get('apiKeyDialog').open, true, 'API-key entry opens its native dialog');
    eq(context.document.activeElement, context.get('apiKeyInput'), 'API-key dialog keeps input focus');
    eq(context.sessionStore.get('eatup_api_key'), 'keep-me', 'dialog handoff preserves the stored key');
}

// Closed menus do not trap Tab, and an empty open menu has a safe fallback.
{
    const context = run();
    context.quick.focus();
    eq(key(context, 'Tab'), false, 'closed menu leaves normal Tab order unchanged');
    eq(context.document.activeElement, context.quick, 'closed menu does not move focus');

    const empty = run();
    empty.sandbox.toggleMobileMenu();
    empty.menu.querySelectorAll = () => [];
    empty.menu.focus();
    eq(key(empty, 'Tab'), true, 'empty open menu prevents escape');
    eq(empty.document.activeElement, empty.menu, 'empty open menu focuses its container');
}

console.log(`app.js mobile menu focus containment: ${passed} checks passed`);
