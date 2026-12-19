// UI-level check of the in-page dialogs and the keyboard-accessible treemap:
// no alert()/prompt() may remain, tiles must be operable by keyboard, and the
// API key dialog must keep the old prompt() semantics (blank clears, cancel
// changes nothing, focus returns to the trigger).
// Loads the real static/app.js in a VM with a stub DOM.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const source = fs.readFileSync(path.join(__dirname, '..', 'static', 'app.js'), 'utf8');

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

(async () => {
    // --- Treemap tiles are keyboard-operable buttons, details in-page ---
    {
        const { sandbox, get } = run();
        sandbox.displayScanResults({
            total_used_gb: 197, total_space_gb: 256, cleanable_gb: 12.1,
            categories: { Applications: 45, Videos: 24 },
        });
        const tiles = get('storageMap').children;
        assert.strictEqual(tiles.length, 2, 'two tiles rendered');
        for (const tile of tiles) {
            assert.strictEqual(tile.tabIndex, 0, 'tile is focusable');
            assert.strictEqual(tile.attrs.role, 'button', 'tile has button role');
            assert.ok(tile.attrs['aria-label'], 'tile has an aria-label');
            assert.strictEqual(typeof tile.listeners.keydown, 'function', 'tile has a keydown handler');
        }
        assert.match(tiles[0].attrs['aria-label'], /Applications: 45\.00 GB/, 'label names category and size');

        // A fresh scan resets the details line to its hint, so no stale
        // detail from a previous scan's tiles lingers under the new map.
        assert.strictEqual(
            get('categoryDetails').textContent,
            'Select a category tile or a Details button in Category Distribution for storage information. Keyboard users can Tab to a control and press Enter or Space.',
            'new scan resets the details line to the hint'
        );

        // Enter activates the tile and writes the in-page details region.
        let prevented = false;
        tiles[0].listeners.keydown({ key: 'Enter', preventDefault: () => { prevented = true; } });
        assert.strictEqual(prevented, true, 'Enter default is prevented');
        assert.match(get('categoryDetails').textContent, /Applications files: 45\.00 GB/, 'Enter shows details in-page');

        // Space activates too; an unrelated key does nothing.
        tiles[1].listeners.keydown({ key: ' ', preventDefault() {} });
        assert.match(get('categoryDetails').textContent, /Videos files: 24\.00 GB/, 'Space shows details in-page');
        tiles[1].listeners.keydown({ key: 'x', preventDefault() {} });
        assert.match(get('categoryDetails').textContent, /Videos/, 'unrelated keys leave details unchanged');

        // Mouse path still works and never calls alert().
        tiles[0].onclick();
        assert.match(get('categoryDetails').textContent, /Applications/, 'click shows the same details');
    }

    // --- showCategoryDetails writes the live region, never alert() ---
    {
        const { sandbox, get } = run();
        sandbox.showCategoryDetails('Documents', 18);
        assert.strictEqual(
            get('categoryDetails').textContent,
            'Documents files: 18.00 GB. This details view only shows storage information. Use the Cleanup screen to review files before anything moves to the Recycle Bin.',
            'details region separates storage information from the cleanup review'
        );
    }

    // --- API key dialog keeps the old prompt() semantics ---
    {
        const { sandbox, get, store } = run();
        const button = get('apiKeyButton');
        sandbox.document.activeElement = button;

        // Open: native dialog, input prefilled (empty), focus inside.
        sandbox.openApiKeyDialog();
        assert.strictEqual(get('apiKeyDialog').open, true, 'key dialog opens as a native dialog');
        assert.strictEqual(get('apiKeyInput').value, '', 'input starts empty when no key is stored');
        assert.strictEqual(get('apiKeyInput').focused, true, 'focus moves to the input');

        // Save trims and stores; dialog closes; focus returns to the button.
        get('apiKeyInput').value = '  secret-key  ';
        sandbox.saveApiKey();
        assert.strictEqual(store.get('eatup_api_key'), 'secret-key', 'key is stored trimmed');
        assert.strictEqual(get('apiKeyDialog').open, false, 'dialog closes on save');
        assert.strictEqual(button.title, 'API key set', 'button title reflects the stored key');
        assert.strictEqual(button.focused, true, 'focus returns to the key button');

        // Reopen prefills the stored key.
        button.focused = false;
        sandbox.document.activeElement = button;
        sandbox.openApiKeyDialog();
        assert.strictEqual(get('apiKeyInput').value, 'secret-key', 'stored key is prefilled');

        // Blank save clears the key, like the old prompt did.
        get('apiKeyInput').value = '   ';
        sandbox.saveApiKey();
        assert.strictEqual(store.has('eatup_api_key'), false, 'blank save clears the key');
        assert.strictEqual(button.title, 'Set API key', 'button title resets after clearing');

        // Cancel changes nothing.
        store.set('eatup_api_key', 'keep-me');
        sandbox.document.activeElement = button;
        sandbox.openApiKeyDialog();
        get('apiKeyInput').value = 'typed-but-cancelled';
        sandbox.closeApiKeyDialog();
        assert.strictEqual(store.get('eatup_api_key'), 'keep-me', 'cancel leaves the stored key untouched');
        assert.strictEqual(get('apiKeyDialog').open, false, 'cancel closes the dialog');

        // Escape (native close event) also returns focus to the trigger.
        button.focused = false;
        sandbox.document.activeElement = button;
        sandbox.openApiKeyDialog();
        get('apiKeyDialog').open = false;
        get('apiKeyDialog').listeners.close();
        assert.strictEqual(button.focused, true, 'native close returns focus to the key button');

        // A hidden trigger falls back to the visible mobile menu button.
        const hiddenTrigger = element('hiddenTrigger');
        hiddenTrigger.getClientRects = () => [];
        sandbox.document.activeElement = hiddenTrigger;
        sandbox.openApiKeyDialog();
        sandbox.closeApiKeyDialog();
        assert.strictEqual(get('mobileMenuBtn').focused, true, 'hidden trigger falls back to the menu button');
        assert.strictEqual(hiddenTrigger.focused, false, 'hidden trigger is not focused');

        // Enter in the input saves, matching the old prompt() key.
        sandbox.document.activeElement = button;
        sandbox.openApiKeyDialog();
        get('apiKeyInput').value = 'entered-key';
        let enterPrevented = false;
        get('apiKeyInput').listeners.keydown({ key: 'Enter', preventDefault: () => { enterPrevented = true; } });
        assert.strictEqual(enterPrevented, true, 'Enter default is prevented');
        assert.strictEqual(store.get('eatup_api_key'), 'entered-key', 'Enter saves the key');
        assert.strictEqual(get('apiKeyDialog').open, false, 'Enter closes the dialog');
    }

    // --- Click delegation reaches the new dialog actions ---
    {
        const { sandbox, get, events, store } = run();
        get('apiKeyInput').value = 'delegated-key';
        get('apiKeyDialog').open = true;
        const fakeTarget = { dataset: { action: 'saveApiKey' } };
        events.click({ target: { closest: () => fakeTarget } });
        assert.strictEqual(store.get('eatup_api_key'), 'delegated-key', 'data-action saveApiKey stores the key');
        assert.strictEqual(get('apiKeyDialog').open, false, 'data-action saveApiKey closes the dialog');

        get('apiKeyDialog').open = true;
        const cancelTarget = { dataset: { action: 'closeApiKeyDialog' } };
        events.click({ target: { closest: () => cancelTarget } });
        assert.strictEqual(get('apiKeyDialog').open, false, 'data-action closeApiKeyDialog closes the dialog');
        assert.strictEqual(store.get('eatup_api_key'), 'delegated-key', 'cancel action keeps the stored key');
    }

    // --- showApiError is in-page in both normal and demo mode ---
    {
        const { sandbox, appended } = run();
        sandbox.showApiError('boom');
        assert.strictEqual(appended.length, 1, 'error shows an in-page dialog');
        assert.match(appended[0].innerHTML, /boom/, 'dialog carries the message');
    }
    {
        const { sandbox, appended } = run({ protocol: 'file:' });
        sandbox.showApiError('boom');
        assert.strictEqual(appended.length, 1, 'demo mode also uses the in-page dialog, not alert()');
        assert.match(appended[0].innerHTML, /Demo mode: boom/, 'demo mode keeps its label');
    }

    // --- Focus fallback walks past hidden controls at desktop width ---
    {
        const { sandbox, get } = run();
        // Trigger hidden and the menu button hidden too (md:hidden at
        // desktop width): focus must reach the visible desktop nav key
        // button, not the hidden menu button.
        const trigger = element('hiddenDesktopTrigger');
        trigger.getClientRects = () => [];
        const menuBtn = get('mobileMenuBtn');
        menuBtn.getClientRects = () => [];
        const navButton = get('apiKeyButton');
        sandbox.document.activeElement = trigger;
        sandbox.openApiKeyDialog();
        sandbox.closeApiKeyDialog();
        assert.strictEqual(navButton.focused, true, 'hidden trigger and menu button fall back to the desktop key button');
        assert.strictEqual(menuBtn.focused, false, 'hidden menu button is not focused');
        assert.strictEqual(trigger.focused, false, 'hidden trigger is not focused');

        // Last resort: every control hidden, focus lands on the page heading.
        const lastTrigger = element('hiddenDesktopTrigger2');
        lastTrigger.getClientRects = () => [];
        navButton.getClientRects = () => [];
        navButton.focused = false;
        const heading = get('storageHeading');
        sandbox.document.activeElement = lastTrigger;
        sandbox.openApiKeyDialog();
        sandbox.closeApiKeyDialog();
        assert.strictEqual(heading.focused, true, 'all controls hidden falls back to the storage heading');
        assert.strictEqual(navButton.focused, false, 'hidden key button is not focused');
        assert.strictEqual(menuBtn.focused, false, 'hidden menu button is still not focused');
    }

    console.log('app.js dialogs and treemap keyboard access: 49 checks passed');
})().catch(error => {
    console.error(error);
    process.exit(1);
});
