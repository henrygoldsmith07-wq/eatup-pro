// UI-level check of drive selection, honest status and cancellation.
// Loads the real static/app.js in a VM with a stub DOM and stubbed fetch.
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
        disabled: false,
        focused: false,
        style: {},
        children: [],
        classes,
        listeners: {},
        classList: {
            add: name => classes.add(name),
            remove: name => classes.delete(name),
            contains: name => classes.has(name),
            toggle: (name, on) => { if (on === undefined) on = !classes.has(name); on ? classes.add(name) : classes.delete(name); },
        },
        appendChild(child) { this.children.push(child); },
        setAttribute() {},
        removeAttribute() {},
        addEventListener(type, fn) { this.listeners[type] = fn; },
        focus() { this.focused = true; },
        showModal() { this.open = true; },
        close() { this.open = false; },
        querySelector() { return { focus() {} }; },
    };
}

function run() {
    const nodes = new Map();
    const events = {};
    const get = id => {
        if (!nodes.has(id)) nodes.set(id, element(id));
        return nodes.get(id);
    };
    const calls = [];
    const seen = [];
    const progressStates = [];
    let statusPolls = 0;
    let cancelPrevented = false;
    let openAfterEscape = null;

    const fetchStub = async (url, init) => {
        const body = JSON.parse((init && init.body) || '{}');
        calls.push({ url, body });
        if (url.includes('/scan/start')) {
            return { ok: true, status: 200, json: async () => ({ scan_id: 'scan-1' }) };
        }
        if (url.includes('/scan/cancel/')) {
            return { ok: true, status: 200, json: async () => ({ status: 'cancelling', scan_id: 'scan-1' }) };
        }
        if (url.includes('/scan/status/')) {
            seen.push(get('scanStatus').textContent);
            progressStates.push(get('scanProgress').classes.has('progress-indeterminate'));
            if (statusPolls++ === 0) {
                // User presses Escape while the scan runs: the dialog's
                // cancel event must be prevented so the modal stays open,
                // and the scan is stopped through the API.
                const modal = get('scanModal');
                modal.listeners.cancel({ preventDefault: () => { cancelPrevented = true; } });
                openAfterEscape = modal.open;
            }
            const payload = statusPolls === 1
                ? { status: 'running', phase: 'walking', files_scanned: 42 }
                : { status: 'cancelled', message: 'Scan cancelled. No files were changed.' };
            return { ok: true, status: 200, json: async () => payload };
        }
        throw new Error('Unexpected fetch: ' + url);
    };

    const sandbox = {
        console,
        location: { protocol: 'http:' },
        sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        localStorage: { getItem: () => null, setItem() {} },
        Headers: class { set() {} },
        setTimeout: fn => { fn(); return 0; },
        alert() {},
    };
    sandbox.window = { fetch: fetchStub, addEventListener() {} };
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
    vm.runInContext(source, sandbox, { filename: 'app.js' });
    return {
        sandbox, get, calls, seen, progressStates,
        cancelState: () => ({ cancelPrevented, openAfterEscape }),
    };
}

(async () => {
    const { sandbox, get, calls, seen, progressStates, cancelState } = run();

    // The Scan Drive button opens the modal as a native dialog and focus
    // moves inside it.
    const trigger = element('scanTrigger');
    sandbox.document.activeElement = trigger;
    sandbox.openScanModal();
    assert.strictEqual(get('scanModal').open, true, 'modal opens as a native dialog');
    assert.strictEqual(get('scanTarget').focused, true, 'focus moves inside the dialog on open');

    // First open with an empty field defaults to 'C:'.
    assert.strictEqual(get('scanTarget').value, 'C:', 'empty field defaults to C: on first open');

    // Reopening the dialog must preserve whatever the user typed earlier,
    // not silently reset it to 'C:'.
    get('scanTarget').value = 'D:/Projects';
    sandbox.closeScanModal();
    sandbox.openScanModal();
    assert.strictEqual(get('scanTarget').value, 'D:/Projects', 'reopening preserves the typed drive');

    // An explicit drive argument still sets the field.
    sandbox.closeScanModal();
    sandbox.openScanModal('E:/Backup');
    assert.strictEqual(get('scanTarget').value, 'E:/Backup', 'explicit drive argument sets the field');

    // Reopening after an explicit drive preserves that value too.
    sandbox.closeScanModal();
    sandbox.openScanModal();
    assert.strictEqual(get('scanTarget').value, 'E:/Backup', 'reopening after explicit drive preserves it');

    // Reset for the scan flow below.
    sandbox.closeScanModal();
    get('scanTarget').value = '';
    sandbox.document.activeElement = trigger;
    sandbox.openScanModal();

    get('scanTarget').value = 'D:/fixture';

    await sandbox.scanDrive();

    assert.ok(calls.some(call => call.url.endsWith('/scan/start')));
    assert.deepStrictEqual(calls.find(call => call.url.endsWith('/scan/start')).body, { drive: 'D:/fixture' });
    assert.ok(seen.some(text => text.includes('walking') && text.includes('42 files examined')), seen.join(' | '));
    assert.ok(progressStates.includes(true), 'progress must be indeterminate while scanning');
    const { cancelPrevented, openAfterEscape } = cancelState();
    assert.strictEqual(cancelPrevented, true, 'Escape during a scan must not close the dialog');
    assert.strictEqual(openAfterEscape, true, 'dialog stays open while the scan stops');
    assert.ok(calls.some(call => call.url.includes('/scan/cancel/scan-1')), 'Escape must stop the scan');
    assert.ok(!calls.some(call => call.url.includes('/cleanup/run')));
    assert.match(get('scanStatus').textContent, /Scan cancelled/);
    assert.strictEqual(get('scanModal').open, false, 'dialog closes after the cancelled scan');
    assert.strictEqual(trigger.focused, true, 'focus returns to the control that opened the dialog');

    // A trigger that is hidden when the dialog closes (the mobile menu item,
    // whose menu closed as the modal opened) cannot take focus; the visible
    // menu button is the fallback.
    const hiddenTrigger = element('hiddenTrigger');
    hiddenTrigger.getClientRects = () => [];
    sandbox.document.activeElement = hiddenTrigger;
    sandbox.openScanModal();
    sandbox.closeScanModal();
    assert.strictEqual(get('mobileMenuBtn').focused, true, 'hidden trigger falls back to the visible menu button');
    assert.strictEqual(hiddenTrigger.focused, false, 'hidden trigger is not focused');

    // Desktop width: the trigger is hidden and the menu button is hidden too
    // (md:hidden), so focus must walk on to a visible Scan Drive button
    // instead of landing on the hidden menu button.
    {
        const desktopTrigger = element('desktopHiddenTrigger');
        desktopTrigger.getClientRects = () => [];
        const menuBtn = get('mobileMenuBtn');
        menuBtn.focused = false;
        menuBtn.getClientRects = () => [];
        const navScanButton = element('navScanDrive');
        sandbox.document.querySelectorAll = selector =>
            selector === '[data-action="scanDrive"]' ? [navScanButton] : [];
        sandbox.document.activeElement = desktopTrigger;
        sandbox.openScanModal();
        sandbox.closeScanModal();
        assert.strictEqual(navScanButton.focused, true, 'hidden trigger and menu button fall back to a visible Scan Drive button');
        assert.strictEqual(menuBtn.focused, false, 'hidden menu button is not focused');
        assert.strictEqual(desktopTrigger.focused, false, 'hidden trigger is not focused');
    }

    // Last resort: with the trigger, menu button and Scan Drive buttons all
    // hidden, focus lands on the storage section heading, never on a hidden
    // element.
    {
        const lastTrigger = element('lastHiddenTrigger');
        lastTrigger.getClientRects = () => [];
        const menuBtn = get('mobileMenuBtn');
        menuBtn.focused = false;
        sandbox.document.querySelectorAll = () => [];
        const heading = get('storageHeading');
        sandbox.document.activeElement = lastTrigger;
        sandbox.openScanModal();
        sandbox.closeScanModal();
        assert.strictEqual(heading.focused, true, 'all controls hidden falls back to the storage heading');
        assert.strictEqual(menuBtn.focused, false, 'hidden menu button is not focused');
        assert.strictEqual(lastTrigger.focused, false, 'hidden trigger is not focused');
    }

    console.log('app.js scan flow: 26 checks passed');
})().catch(error => {
    console.error(error);
    process.exit(1);
});
