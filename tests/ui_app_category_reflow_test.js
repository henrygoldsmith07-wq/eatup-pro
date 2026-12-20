// Category Distribution rows must reflow long scan-API names and sizes instead
// of widening the page on narrow screens. The browser check covers the actual
// layout; this suite protects the scoped CSS and the renderer hooks it uses.
// EATUP_APP_HTML, EATUP_APP_SOURCE and EATUP_APP_CSS support A/B checks against
// saved copies, including the pre-fix stylesheet.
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

ok(html.includes('id="categoryBars"'), 'app.html keeps the category-list hook');
ok(source.includes("const container = document.getElementById('categoryBars');"),
    'the real renderer uses the category-list hook');
ok(source.includes('<div class="flex justify-between mb-2">'),
    'the renderer keeps the heading layout hook');
ok(source.includes('<div class="flex items-center gap-2">'),
    'the renderer keeps the category-name layout hook');
ok(source.includes('${escapeHtml(name)}'), 'category names remain escaped text');
ok(source.includes('${percentage}% (${formatSize(size)})'),
    'the percentage and formatted size remain in the row');
ok(source.includes('No category data in this scan. The selected location may be empty.'),
    'the empty category state remains explicit');

const rendererStart = source.indexOf('function renderCategoryBars');
const rendererEnd = source.indexOf('// Show category details', rendererStart);
const renderer = source.slice(rendererStart, rendererEnd);
ok(rendererStart >= 0 && rendererEnd > rendererStart, 'the category renderer is present');
ok(!renderer.includes('truncate'), 'category rows do not truncate their text');

const details = '#categoryDetails';
const heading = '#categoryBars > div > div:first-child';
const nameGroup = '#categoryBars > div > div:first-child > div:first-child';
const name = '#categoryBars > div > div:first-child > div:first-child > span:last-child';
const value = '#categoryBars > div > div:first-child > span:last-child';

declaration(details, 'overflow-wrap', 'anywhere');
declaration(heading, 'flex-wrap', 'wrap');
declaration(heading, 'row-gap', '.25rem');
declaration(nameGroup, 'min-width', '0');
declaration(name, 'min-width', '0');
declaration(name, 'overflow-wrap', 'anywhere');
declaration(value, 'min-width', '0');
declaration(value, 'overflow-wrap', 'anywhere');
ok(!declarations(name).includes('text-overflow'), 'the category name is not ellipsized');
ok(!declarations(value).includes('text-overflow'), 'the category value is not ellipsized');

console.log(`PASS: ${path.basename(__filename)} (${passed} checks)`);
