// The storage summary must reflow long scan-API drive names and totals instead
// of widening the page or clipping the values on narrow screens. The browser
// check covers the actual layout; this suite protects the scoped CSS and the
// renderer hooks it uses. EATUP_APP_HTML, EATUP_APP_SOURCE and EATUP_APP_CSS
// support A/B checks against saved copies, including the pre-fix stylesheet.
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const htmlPath = process.env.EATUP_APP_HTML || path.join(__dirname, '..', 'app.html');
const sourcePath = process.env.EATUP_APP_SOURCE || path.join(__dirname, '..', 'static', 'app.js');
const cssPath = process.env.EATUP_APP_CSS || path.join(__dirname, '..', 'static', 'app.css');
const html = fs.readFileSync(htmlPath, 'utf8');
const source = fs.readFileSync(sourcePath, 'utf8');
const css = fs.readFileSync(cssPath, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

let passed = 0;
function ok(condition, message) { assert.ok(condition, message); passed++; }

function declarations(selector) {
    const start = css.indexOf(selector);
    ok(start >= 0, `app.css contains ${selector}`);
    if (start < 0) return '';
    const open = css.indexOf('{', start);
    const close = css.indexOf('}', open);
    ok(open >= 0 && close > open, `${selector} has a complete rule`);
    return open >= 0 && close > open ? css.slice(open + 1, close).replace(/\s+/g, ' ') : '';
}

function declaration(selector, property, value) {
    ok(declarations(selector).includes(`${property}: ${value}`), `${selector} sets ${property}: ${value}`);
}

ok(html.includes('id="storageResults"'), 'app.html keeps the storage-results hook');
ok(html.includes('id="storageDriveHeading"'), 'app.html keeps the drive-heading hook');
ok(html.includes('id="totalUsed"'), 'app.html keeps the used-total hook');
ok(html.includes('class="flex justify-between items-center mb-6"'),
    'the existing summary layout hook remains present');
ok(source.includes("document.getElementById('totalUsed').textContent = `${results.total_used_gb.toFixed(1)} GB used`;"),
    'the real renderer keeps the complete used total');
ok(source.includes('of ${results.total_space_gb.toFixed(1)} GB total'),
    'the real renderer keeps the complete disk total');
ok(source.includes('driveHeading.textContent = `Usage for ${drive}`;'),
    'the real renderer keeps the actual scan target in the heading');

const header = '#storageResults .glass-nav > div:first-child';
const heading = `${header} > h2`;
const total = `${header} > .text-right`;
const totalText = `${total} > p`;

declaration(header, 'flex-wrap', 'wrap');
declaration(header, 'row-gap', '.5rem');
declaration(heading, 'min-width', '0');
declaration(heading, 'max-width', '100%');
declaration(heading, 'overflow-wrap', 'anywhere');
declaration(total, 'min-width', '0');
declaration(total, 'max-width', '100%');
declaration(total, 'margin-left', 'auto');
declaration(totalText, 'overflow-wrap', 'anywhere');
ok(!declarations(heading).includes('text-overflow'), 'the drive heading is not ellipsized');
ok(!declarations(totalText).includes('text-overflow'), 'the storage totals are not ellipsized');
ok(!declarations(totalText).includes('display: none'), 'the storage totals are not hidden');

console.log(`PASS: ${path.basename(__filename)} (${passed} checks)`);
