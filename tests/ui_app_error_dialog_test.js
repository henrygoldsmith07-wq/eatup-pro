// UI-level check of the in-page error dialog (role="alertdialog"): it claims
// aria-modal, so it must behave like the modal it claims to be - an
// accessible name, focus moves inside, Tab and Shift+Tab stay inside, Dismiss
// and Escape return focus to where the user was (never the page body), and a
// new error replaces the old dialog instead of stacking on top of it.
// Loads the real static/app.js in a VM with a stub DOM that models focus,
// containment and visibility the way a real browser does.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const source = fs.readFileSync(path.join(__dirname, '..', 'static', 'app.js'), 'utf8');

let passed = 0;
function ok(cond, msg) { assert.ok(cond, msg); passed++; }
function eq(actual, expected, msg) { assert.strictEqual(actual, expected, msg); passed++; }

function run() {
    const attached = new Set();
    const byId = new Map();
    const events = {};
    const scanButtons = [];
    let lastFocused = null;
    let bodyFocusCalls = 0;

    const documentRef = {
        activeElement: null,
        addEventListener(type, fn) { events[type] = fn; },
        getElementById(id) {
            if (!byId.has(id)) {
                const el = element(id);
                attached.add(el);
                byId.set(id, el);
            }
            return byId.get(id);
        },
        querySelector: () => null,
        querySelectorAll(sel) {
            if (sel === '[role="alertdialog"]') {
                return [...attached].filter(el => el.attrs.role === 'alertdialog');
            }
            if (sel === '[data-action="scanDrive"]') return scanButtons;
            return [];
        },
        createElement: tag => element(tag),
        contains: el => attached.has(el),
        documentElement: { classList: { add() {}, remove() {}, contains: () => false } },
    };

    function element(id) {
        const el = {
            id,
            textContent: '',
            value: '',
            innerHTML: '',
            title: '',
            tabIndex: -1,
            open: false,
            focused: false,
            disabled: false,
            hidden: false,
            style: {},
            children: [],
            attrs: {},
            dataset: {},
            listeners: {},
            parent: null,
            classList: {
                add() {}, remove() {}, contains: () => false, toggle: () => false,
            },
            appendChild(child) { this.children.push(child); attached.add(child); child.parent = this; },
            remove() {
                attached.delete(this);
                // A real browser moves focus to the body when the focused
                // element or one of its ancestors leaves the document.
                let node = documentRef.activeElement;
                while (node) {
                    if (node === this) {
                        if (lastFocused) lastFocused.focused = false;
                        documentRef.activeElement = documentRef.body;
                        break;
                    }
                    node = node.parent;
                }
            },
            setAttribute(name, value) { this.attrs[name] = value; },
            removeAttribute(name) { delete this.attrs[name]; },
            addEventListener(type, fn) { this.listeners[type] = fn; },
            focus() {
                if (this === documentRef.body) bodyFocusCalls++;
                if (lastFocused && lastFocused !== this) lastFocused.focused = false;
                this.focused = true;
                lastFocused = this;
                documentRef.activeElement = this;
            },
            select() {},
            showModal() { this.open = true; },
            close() { this.open = false; },
            getClientRects() { return this.hidden ? [] : [1]; },
            querySelector(sel) {
                if (!this._queried) this._queried = {};
                if (!this._queried[sel]) {
                    const child = element(sel);
                    child.parent = this;
                    const parent = this;
                    child.closest = s => {
                        if (s === '[role="alertdialog"]' || s === '.fixed') return parent;
                        if (s === '[data-action]') return child;
                        return null;
                    };
                    this._queried[sel] = child;
                }
                return this._queried[sel];
            },
            closest() { return null; },
        };
        return el;
    }

    const body = element('body');
    attached.add(body);
    documentRef.body = body;
    documentRef.activeElement = body;

    const store = new Map();
    const sandbox = {
        console,
        location: { protocol: 'http:' },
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
        document: documentRef,
    };
    sandbox.window = {
        fetch: async () => { throw new Error('no fetch expected'); },
        addEventListener() {},
        alert: sandbox.alert,
        prompt: sandbox.prompt,
    };
    sandbox.fetch = (...args) => sandbox.window.fetch(...args);
    vm.createContext(sandbox);
    vm.runInContext(source, sandbox, { filename: 'app.js' });

    const errorDialogs = () => [...attached].filter(el => el.attrs.role === 'alertdialog');
    return {
        sandbox, documentRef, events, attached, scanButtons, errorDialogs,
        get bodyFocusCalls() { return bodyFocusCalls; },
    };
}

(async () => {
    // --- The error dialog is a named modal and focus moves inside ---
    {
        const { sandbox, documentRef, errorDialogs } = run();
        const trigger = documentRef.getElementById('reviewCleanupButton');
        trigger.focus();
        sandbox.showApiError('boom');
        const dialogs = errorDialogs();
        eq(dialogs.length, 1, 'one error dialog is attached');
        const dialog = dialogs[0];
        eq(dialog.attrs['aria-modal'], 'true', 'dialog still claims aria-modal');
        eq(dialog.attrs['aria-labelledby'], 'apiErrorTitle', 'dialog references an accessible name');
        ok(dialog.innerHTML.includes('id="apiErrorTitle"'), 'the title element carries the referenced id');
        eq(dialog.attrs['aria-describedby'], 'apiErrorMessage', 'dialog references the alert message');
        ok(dialog.innerHTML.includes('id="apiErrorMessage"'), 'the message element carries the referenced id');
        ok(dialog.innerHTML.includes('boom'), 'dialog carries the message');
        const dismiss = dialog.querySelector('button');
        eq(documentRef.activeElement, dismiss, 'focus moves to the Dismiss button');
        eq(dismiss.focused, true, 'Dismiss button is focused');
    }

    // --- Tab and Shift+Tab stay inside the dialog ---
    {
        const { sandbox, documentRef, errorDialogs } = run();
        sandbox.showApiError('boom');
        const dialog = errorDialogs()[0];
        const dismiss = dialog.querySelector('button');
        eq(typeof dialog.listeners.keydown, 'function', 'dialog has a keydown handler');
        let prevented = 0;
        dialog.listeners.keydown({ key: 'Tab', preventDefault: () => prevented++ });
        eq(prevented, 1, 'Tab default is prevented');
        eq(documentRef.activeElement, dismiss, 'Tab keeps focus on the Dismiss button');
        dialog.listeners.keydown({ key: 'Tab', shiftKey: true, preventDefault: () => prevented++ });
        eq(prevented, 2, 'Shift+Tab default is prevented too');
        eq(documentRef.activeElement, dismiss, 'Shift+Tab keeps focus inside');
        dialog.listeners.keydown({ key: 'Enter', preventDefault: () => prevented++ });
        eq(prevented, 2, 'unrelated keys are not prevented');
    }

    // --- Escape returns focus to where the user was ---
    {
        const { sandbox, documentRef, events, attached, errorDialogs } = run();
        const trigger = documentRef.getElementById('reviewCleanupButton');
        trigger.focus();
        sandbox.showApiError('boom');
        const dialog = errorDialogs()[0];
        const dismiss = dialog.querySelector('button');
        events.keydown({ key: 'Escape' });
        eq(attached.has(dialog), false, 'Escape removes the dialog');
        eq(documentRef.activeElement, trigger, 'Escape returns focus to the previously focused control');
        eq(trigger.focused, true, 'the trigger is focused after Escape');
        eq(dismiss.focused, false, 'focus is not left inside the removed dialog');
    }

    // --- Escape with no error dialog open is a harmless no-op ---
    {
        const { documentRef, events } = run();
        const before = documentRef.activeElement;
        events.keydown({ key: 'Escape' });
        eq(documentRef.activeElement, before, 'Escape with no dialog changes nothing');
        events.keydown({ key: 'a' });
        eq(documentRef.activeElement, before, 'unrelated keys change nothing');
    }

    // --- The Dismiss button returns focus the same way ---
    {
        const { sandbox, documentRef, events, attached, errorDialogs } = run();
        const trigger = documentRef.getElementById('reviewCleanupButton');
        trigger.focus();
        sandbox.showApiError('boom');
        const dialog = errorDialogs()[0];
        const dismiss = dialog.querySelector('button');
        dismiss.dataset.action = 'dismissDialog';
        events.click({ target: dismiss });
        eq(attached.has(dialog), false, 'Dismiss removes the dialog');
        eq(documentRef.activeElement, trigger, 'Dismiss returns focus to the previously focused control');
    }

    // --- A new error replaces the old dialog instead of stacking ---
    {
        const { sandbox, attached, errorDialogs } = run();
        sandbox.showApiError('first');
        const first = errorDialogs()[0];
        sandbox.showApiError('second');
        const dialogs = errorDialogs();
        eq(dialogs.length, 1, 'only one error dialog is attached after two errors');
        eq(attached.has(first), false, 'the first dialog was removed');
        ok(dialogs[0].innerHTML.includes('second'), 'the remaining dialog carries the newest message');
        ok(!dialogs[0].innerHTML.includes('first'), 'the old message is gone');
    }

    // --- A trigger that is hidden at close falls back to a visible control ---
    {
        const { sandbox, documentRef, events, scanButtons } = run();
        const trigger = documentRef.getElementById('reviewCleanupButton');
        trigger.focus();
        trigger.hidden = true; // e.g. the section switched while the error showed
        const navScan = documentRef.getElementById('navScanButton');
        scanButtons.push(navScan);
        sandbox.showApiError('boom');
        events.keydown({ key: 'Escape' });
        eq(documentRef.activeElement, navScan, 'hidden trigger falls back to a visible Scan Drive button');
        eq(trigger.focused, false, 'the hidden trigger is not focused');
        eq(navScan.focused, true, 'the fallback control is focused');
    }

    // --- Focus on the page body is never treated as a return target ---
    {
        const { sandbox, documentRef, events, bodyFocusCalls } = run();
        // Models the executeCleanup error path: the review dialog closed and
        // focus fell to the body before the error appeared.
        documentRef.activeElement = documentRef.body;
        sandbox.showApiError('boom');
        events.keydown({ key: 'Escape' });
        eq(bodyFocusCalls, 0, 'focus is never sent to the page body');
        eq(documentRef.activeElement, documentRef.getElementById('reviewCleanupButton'),
            'body focus falls back to the first visible logical control');
    }

    // --- Every control hidden: focus lands on a visible section heading ---
    {
        const { sandbox, documentRef, events } = run();
        documentRef.activeElement = documentRef.body;
        for (const id of ['reviewCleanupButton', 'mobileMenuBtn', 'cleanupHeading', 'resultsTitle']) {
            documentRef.getElementById(id).hidden = true;
        }
        sandbox.showApiError('boom');
        events.keydown({ key: 'Escape' });
        eq(documentRef.activeElement, documentRef.getElementById('storageHeading'),
            'all controls hidden falls back to the visible storage heading');
    }

    // --- A trigger that left the document falls back too ---
    {
        const { sandbox, documentRef, events, attached } = run();
        const gone = documentRef.createElement('div');
        attached.add(gone);
        gone.focus();
        attached.delete(gone); // removed from the page while the error showed
        sandbox.showApiError('boom');
        events.keydown({ key: 'Escape' });
        eq(documentRef.activeElement, documentRef.getElementById('reviewCleanupButton'),
            'a detached trigger falls back to a visible logical control');
    }

    // --- The message stays escaped and no native dialog is used ---
    {
        const { sandbox, errorDialogs } = run();
        sandbox.showApiError('<img src=x onerror=alert(1)>');
        const dialog = errorDialogs()[0];
        ok(dialog.innerHTML.includes('&lt;img'), 'message HTML is escaped');
        ok(!dialog.innerHTML.includes('<img src=x'), 'no raw HTML from the message is injected');
    }

    console.log(`app.js error dialog keyboard behaviour: ${passed} checks passed`);
})().catch(error => {
    console.error(error);
    process.exit(1);
});
