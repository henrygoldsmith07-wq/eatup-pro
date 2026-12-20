// Regression coverage for the phone menu's modal background.
// The covered skip link, primary navigation, and main landmark must be inert
// only while the menu is open, including every existing close/handoff path.
// EATUP_APP_SOURCE and EATUP_APP_HTML support baseline A/B checks.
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
    const backdrop = get('menuBackdrop');
    backdrop.dataset.action = 'toggle-menu';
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
    menuTabbable = [close, scan, storage, cleanup, api, theme];
    menu.descendants = new Set([...menuTabbable, backdrop]);
    get('storage-section').classList.add('hidden');
    get('cleanup-section').classList.add('hidden');
    get('results-section').classList.add('hidden');

    const sections = [get('storage-section'), get('cleanup-section'), get('results-section')];
    document = {
        activeElement: menuButton,
        getElementById: get,
        querySelectorAll(selector) {
            if (selector === 'main > section') return sections;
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
        Headers: class { constructor() {} set() {} },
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
    vm.runInContext(source, sandbox, { filename: sourcePath });

    return { sandbox, document, events, get, menu, menuButton, close, backdrop, scan, storage, cleanup, api, theme, sessionStore };
}

function action(context, target) {
    context.events.click({ target: { closest: selector => selector === '[data-action]' ? target : null } });
}

function key(context, keyName) {
    let prevented = false;
    context.events.keydown({
        key: keyName,
        target: context.document.activeElement,
        preventDefault() { prevented = true; },
    });
    return prevented;
}

const backgroundIds = ['skipToContent', 'primaryNavigation', 'main-content'];
function assertBackground(context, inert, message) {
    for (const id of backgroundIds) {
        const hasInert = Object.prototype.hasOwnProperty.call(context.get(id).attrs, 'inert');
        eq(hasInert, inert, `${message}: ${id}`);
    }
}

function openMenu(context) {
    context.sandbox.toggleMobileMenu();
    eq(context.menu.classList.contains('hidden'), false, 'menu opens');
    assertBackground(context, true, 'open menu makes the background inert');
}

// The static hooks identify exactly the three existing background regions.
{
    const nav = html.match(/<nav\b[^>]*>/);
    ok(nav && nav[0].includes('id="primaryNavigation"'), 'primary navigation has a stable inertness hook');
    ok(html.includes('id="skipToContent"'), 'skip link keeps its stable hook');
    ok(/<main\b[^>]*id="main-content"/.test(html), 'main landmark keeps its stable hook');
    ok(html.includes('id="mobileMenu"'), 'existing mobile menu remains present');
}

// Opening and ordinary closing restore the same background and typed input.
{
    const context = run();
    context.get('scanTarget').value = 'D:/typed';
    context.get('exclusionPath').value = 'D:/keep';
    assertBackground(context, false, 'closed menu leaves background operable');
    openMenu(context);
    eq(context.document.activeElement, context.close, 'opening still focuses Close');
    eq(context.get('scanTarget').value, 'D:/typed', 'opening preserves scan input');
    eq(context.get('exclusionPath').value, 'D:/keep', 'opening preserves protection input');
    context.sandbox.toggleMobileMenu();
    assertBackground(context, false, 'direct close restores background');
    eq(context.get('scanTarget').value, 'D:/typed', 'direct close preserves scan input');
    eq(context.get('exclusionPath').value, 'D:/keep', 'direct close preserves protection input');
}

// Escape, Close, and backdrop all remove inertness before focus returns.
{
    const escape = run();
    openMenu(escape);
    eq(key(escape, 'Escape'), true, 'Escape is handled from the open menu');
    assertBackground(escape, false, 'Escape restores background');
    eq(escape.document.activeElement, escape.menuButton, 'Escape restores trigger focus');

    for (const [name, target] of [['Close', 'close'], ['backdrop', 'backdrop']]) {
        const context = run();
        openMenu(context);
        action(context, context[target]);
        eq(context.menu.classList.contains('hidden'), true, `${name} closes the menu`);
        assertBackground(context, false, `${name} restores background`);
        eq(context.document.activeElement, context.menuButton, `${name} restores trigger focus`);
    }
}

// Section and theme choices keep their established behavior and restore the page.
{
    for (const [name, target, section] of [
        ['Storage', 'storage', 'storage-section'],
        ['Cleanup', 'cleanup', 'cleanup-section'],
    ]) {
        const context = run();
        context.get('scanTarget').value = 'D:/typed';
        openMenu(context);
        action(context, context[target]);
        eq(context.get(section).classList.contains('hidden'), false, `${name} still shows its section`);
        assertBackground(context, false, `${name} restores background`);
        eq(context.document.activeElement, context.menuButton, `${name} restores trigger focus`);
        eq(context.get('scanTarget').value, 'D:/typed', `${name} preserves typed input`);
    }
    const theme = run();
    openMenu(theme);
    action(theme, theme.theme);
    eq(theme.document.documentElement.classList.contains('dark'), true, 'theme action still toggles theme');
    assertBackground(theme, false, 'theme action restores background');
    eq(theme.document.activeElement, theme.menuButton, 'theme action restores trigger focus');
}

// Native-dialog handoffs close the menu and never leave the page inert.
{
    const scan = run();
    scan.get('scanTarget').value = 'D:/typed';
    openMenu(scan);
    action(scan, scan.scan);
    eq(scan.get('scanModal').open, true, 'Scan still opens its native dialog');
    eq(scan.document.activeElement, scan.get('scanTarget'), 'Scan keeps input focus');
    assertBackground(scan, false, 'Scan handoff restores background');
    eq(scan.get('scanTarget').value, 'D:/typed', 'Scan handoff preserves typed input');

    const api = run();
    api.sessionStore.set('eatup_api_key', 'keep-me');
    openMenu(api);
    action(api, api.api);
    eq(api.get('apiKeyDialog').open, true, 'API key still opens its native dialog');
    eq(api.document.activeElement, api.get('apiKeyInput'), 'API key keeps input focus');
    assertBackground(api, false, 'API-key handoff restores background');
    eq(api.sessionStore.get('eatup_api_key'), 'keep-me', 'API-key handoff preserves the stored key');
}

// Repeated use cannot leave a stale inert attribute behind.
{
    const context = run();
    for (let i = 0; i < 2; i++) {
        openMenu(context);
        action(context, context.close);
        assertBackground(context, false, `close cycle ${i + 1} restores background`);
    }
}

console.log(`PASS: ${path.basename(__filename)} (${passed} checks)`);
