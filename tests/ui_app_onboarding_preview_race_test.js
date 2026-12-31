// Onboarding payoff preview must not show data for a goal the user already
// left. A slow /scan/latest response from the opening "all" request must not
// overwrite the payoff of the goal picked afterwards (Kilo review, PR #9).
// Loads the real static/app.js in a VM with a stub DOM, same harness as
// ui_app_theme_menu_test.js, with a fetch whose promises resolve on demand.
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
        id, textContent: '', value: '', innerHTML: '', title: '', tabIndex: -1,
        open: false, focused: false, selected: false, disabled: false,
        style: {}, children: [], attrs: {}, classes, listeners: {},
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

const pending = [];
function run() {
    const nodes = new Map();
    const events = {};
    const get = id => { if (!nodes.has(id)) nodes.set(id, element(id)); return nodes.get(id); };
    const sessionStore = new Map();
    const localStore = new Map(Object.entries({ theme: 'light' }));
    const sandbox = {
        console,
        location: { protocol: 'http:' },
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
        setInterval: () => 0,
        alert() { throw new Error('alert() must not be called'); },
        prompt() { throw new Error('prompt() must not be called'); },
    };
    sandbox.window = {
        fetch: (url) => new Promise((resolve) => { pending.push({ url, resolve }); }),
        addEventListener() {},
        matchMedia: () => ({ matches: false }),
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
        documentElement: { classList: { add() {}, remove() {}, contains: () => false } },
        activeElement: null,
        contains: () => true,
    };
    vm.createContext(sandbox);
    vm.runInContext(source, sandbox, { filename: 'app.js' });
    return { sandbox, get };
}

(async () => {
    ok(html.includes('id="onboardingDialog"'), 'app.html carries the onboarding dialog');
    ok(html.includes('id="onbPayoffBig"'), 'app.html carries the payoff numeral hook');
    ok(html.includes('data-action="onb-goal"'), 'goal answers use the delegated action');

    const { sandbox, get } = run();
    const dialog = get('onboardingDialog');
    sandbox.openOnboarding();
    eq(dialog.open, true, 'openOnboarding opens the dialog');
    const first = pending.shift();
    ok(first && first.url.includes('/scan/latest'), 'opening the dialog requests the latest scan');

    sandbox.onbChooseGoal('duplicates');
    const second = pending.shift();
    ok(second && second.url.includes('/scan/latest'), 'choosing a goal requests the latest scan');
    eq(get('onbPayoffLabel').textContent, 'Duplicate files', 'the label names the chosen goal');

    // The goal-specific response lands first, then the stale opening response.
    second.resolve({ ok: true, json: async () => ({ cleanable_gb: 12.4, duplicate_groups: 7 }) });
    await new Promise(r => setImmediate(r));
    eq(get('onbPayoffBig').textContent, '7 groups', 'the duplicate goal shows its own payoff');
    eq(get('onbPayoffNote').textContent, 'same content, different names', 'the duplicate note matches');

    first.resolve({ ok: true, json: async () => ({ cleanable_gb: 12.4, duplicate_groups: 7 }) });
    await new Promise(r => setImmediate(r));
    eq(get('onbPayoffBig').textContent, '7 groups', 'the late opening response does not overwrite the chosen goal');
    eq(get('onbPayoffNote').textContent, 'same content, different names', 'the note stays with the chosen goal');

    // A goal with no honest figure keeps the neutral placeholder until a real one arrives.
    sandbox.onbChooseGoal('large');
    eq(get('onbPayoffBig').textContent, '1 GB+', 'the large-file goal shows its own static threshold');
    const third = pending.shift();
    ok(third && third.url.includes('/scan/latest'), 'the large-file goal also refreshes the preview');
    third.resolve({ ok: true, json: async () => ({ cleanable_gb: 12.4, duplicate_groups: 7 }) });
    await new Promise(r => setImmediate(r));
    eq(get('onbPayoffBig').textContent, '1 GB+', 'cleanable GB never appears under a large-file label');

    // Value pages advance to the last page and the Next button keeps its label.
    sandbox.openOnboarding();
    pending.shift();
    for (let i = 0; i < 4; i += 1) sandbox.onbNext();
    eq(get('onbValueTitle').textContent, 'Storage map', 'four answers reach the first value page');
    for (let i = 0; i < 2; i += 1) sandbox.onbNext();
    eq(get('onbValueTitle').textContent, 'Recycle Bin first', 'the value pages reach the last page');
    eq(get('onbValueNext').textContent, 'Next', 'the Next label stays Next on every value page');
    eq(get('onbStepFinish').classList.contains('hidden'), true, 'the finish step stays hidden until the last value page is left');

    console.log('PASS: ' + path.basename(__filename) + ' (' + passed + ' checks)');
})().catch(err => { console.error(err); process.exit(1); });
