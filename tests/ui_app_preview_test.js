// UI-level check of the cleanup preview panel: it must list files only for
// the categories actually selected, and its total must read as an estimate.
// Loads the real static/app.js in a VM with a stub DOM.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const source = fs.readFileSync(path.join(__dirname, '..', 'static', 'app.js'), 'utf8');

function element(id, tagName) {
    const classes = new Set();
    return {
        id,
        tagName: tagName || 'div',
        textContent: '',
        innerHTML: '',
        className: '',
        style: {},
        children: [],
        classes,
        classList: {
            add: name => classes.add(name),
            remove: name => classes.delete(name),
            contains: name => classes.has(name),
            toggle: (name, on) => { if (on === undefined) on = !classes.has(name); on ? classes.add(name) : classes.delete(name); },
        },
        appendChild(child) { this.children.push(child); },
        setAttribute() {},
        addEventListener() {},
        focus() {},
        querySelector() { return { focus() {} }; },
    };
}

function run(scanResults) {
    const nodes = new Map();
    const get = id => {
        if (!nodes.has(id)) nodes.set(id, element(id));
        return nodes.get(id);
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
    sandbox.window = { fetch: async () => { throw new Error('no fetch expected'); }, addEventListener() {} };
    sandbox.fetch = (...args) => sandbox.window.fetch(...args);
    sandbox.document = {
        addEventListener() {},
        getElementById: get,
        querySelector: () => element('query'),
        querySelectorAll: () => [],
        createElement: tag => element(tag, tag),
        body: { appendChild() {} },
        documentElement: { classList: { add() {}, remove() {} } },
        activeElement: null,
        contains: () => true,
    };
    vm.createContext(sandbox);
    vm.runInContext(source, sandbox, { filename: 'app.js' });
    vm.runInContext('lastScanResults = ' + JSON.stringify(scanResults), sandbox);
    return { sandbox, get };
}

const checkbox = id => ({ closest: () => ({ id: id + '-card' }) });
const notes = get => get('filesList').children.filter(c => c.tagName === 'p');
const fileItems = get => get('filesList').children.filter(c => c.tagName === 'div');

(async () => {
    // Large selected: its files are listed and counted in the total.
    {
        const { sandbox, get } = run({
            temp_gb: 1.25, duplicate_gb: 0.75,
            large_files: [
                { path: 'C:\\big.iso', size_gb: 3.5 },
                { path: 'D:\\movie.mkv', size_gb: 2 },
            ],
        });
        sandbox.renderFilesList([checkbox('large')]);
        assert.strictEqual(fileItems(get).length, 2, 'large files listed when large is selected');
        assert.strictEqual(notes(get).length, 0, 'no notes needed');
        assert.strictEqual(get('totalSpace').textContent, '5.50 GB', 'total includes the large files');
    }

    // Temp only: unselected large files must not be listed, total is temp only.
    {
        const { sandbox, get } = run({
            temp_gb: 1.25, duplicate_gb: 0.75,
            large_files: [{ path: 'C:\\big.iso', size_gb: 3.5 }],
        });
        sandbox.renderFilesList([checkbox('temp')]);
        assert.strictEqual(fileItems(get).length, 0, 'unselected large files are not listed');
        assert.strictEqual(notes(get).length, 1, 'one honest note instead');
        assert.match(notes(get)[0].textContent, /not itemised/);
        assert.strictEqual(get('totalSpace').textContent, '1.25 GB', 'total counts temp only');
    }

    // Large selected but the scan found none: honest empty note, zero total.
    {
        const { sandbox, get } = run({ temp_gb: 1.25, large_files: [] });
        sandbox.renderFilesList([checkbox('large')]);
        assert.strictEqual(fileItems(get).length, 0);
        assert.strictEqual(notes(get).length, 1);
        assert.match(notes(get)[0].textContent, /No large files/);
        assert.strictEqual(get('totalSpace').textContent, '0 B');
    }

    // Temp + duplicates: one note covers both, estimate combines them.
    {
        const { sandbox, get } = run({
            temp_gb: 1.25, duplicate_gb: 0.75,
            large_files: [{ path: 'C:\\big.iso', size_gb: 3.5 }],
        });
        sandbox.renderFilesList([checkbox('temp'), checkbox('duplicates')]);
        assert.strictEqual(fileItems(get).length, 0, 'large files still not listed');
        assert.strictEqual(notes(get).length, 1, 'one note covers both categories');
        assert.strictEqual(get('totalSpace').textContent, '2.00 GB');
    }

    // Large + temp: file listed plus the itemisation note, total adds both.
    {
        const { sandbox, get } = run({
            temp_gb: 1.25,
            large_files: [{ path: 'C:\\big.iso', size_gb: 3.5 }],
        });
        sandbox.renderFilesList([checkbox('large'), checkbox('temp')]);
        assert.strictEqual(fileItems(get).length, 1);
        assert.strictEqual(notes(get).length, 1);
        assert.strictEqual(get('totalSpace').textContent, '4.75 GB');
    }

    // Untrusted paths stay escaped in the file item markup.
    {
        const { sandbox, get } = run({
            large_files: [{ path: 'C:\\<img src=x onerror=alert(1)>.iso', size_gb: 1 }],
        });
        sandbox.renderFilesList([checkbox('large')]);
        const html = fileItems(get)[0].innerHTML;
        assert.ok(!html.includes('<img'), 'path HTML is escaped');
        assert.ok(html.includes('&lt;img'), 'escaped path shows as text');
    }

    // updateSelection wires the checked boxes into the panel and hides it
    // again when nothing is checked.
    {
        const { sandbox, get } = run({
            temp_gb: 1.25,
            large_files: [{ path: 'C:\\big.iso', size_gb: 3.5 }],
        });
        const boxes = [checkbox('temp')];
        sandbox.document.querySelectorAll = () => boxes;
        sandbox.updateSelection();
        assert.strictEqual(notes(get).length, 1);
        assert.strictEqual(get('totalSpace').textContent, '1.25 GB');
        assert.strictEqual(get('cleanupPreview').classes.has('hidden'), false, 'panel shown');
        boxes.length = 0;
        sandbox.updateSelection();
        assert.strictEqual(get('cleanupPreview').classes.has('hidden'), true, 'panel hidden when nothing is checked');
    }

    console.log('app.js preview panel: 23 checks passed');
})().catch(error => {
    console.error(error);
    process.exit(1);
});
