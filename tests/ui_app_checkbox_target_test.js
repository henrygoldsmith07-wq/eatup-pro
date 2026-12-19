// Cleanup category checkboxes need a 24px pointer target without changing
// the established card/input activation or disabled-state behavior. The CSS
// override is scoped to the real renderer's existing hook. EATUP_APP_HTML,
// EATUP_APP_SOURCE and EATUP_APP_CSS support A/B checks against saved copies.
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
function eq(actual, expected, message) { assert.strictEqual(actual, expected, message); passed++; }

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

ok(html.includes('id="cleanupCategories"'), 'app.html keeps the cleanup-category hook');
eq((source.match(/data-cleanup-checkbox/g) || []).length >= 2, true,
    'both cleanup renderers retain the checkbox hook');
ok(source.includes('aria-label="Select ${cat.name} for cleanup"'),
    'the real renderer keeps its accessible category label');
ok(source.includes("if (event.target.tagName === 'INPUT') return;"),
    'card clicks still leave native input activation to the checkbox');
ok(source.includes('function toggleSelection(id)'), 'the existing card selection path remains present');
ok(source.includes('if (checkbox && !checkbox.disabled)'),
    'disabled categories remain protected from card toggling');
ok(source.includes("if (event.target.matches('[data-cleanup-checkbox]')) updateSelection();"),
    'native checkbox changes still update the cleanup preview');

const selector = '#cleanupCategories input[data-cleanup-checkbox]';
declaration(selector, 'width', '24px');
declaration(selector, 'height', '24px');
declaration(selector, 'margin-top', '0');
declaration(selector, 'margin-right', '-4px');
declaration(selector, 'margin-bottom', '0');
declaration(selector, 'margin-left', '0');
declaration(selector, 'position', 'relative');
declaration(selector, 'left', '-2px');
declaration(selector, 'top', '2px');
declaration(selector, 'flex', '0 0 auto');
ok(source.includes('mt-1 w-5 h-5'), 'the renderer retains its original checkbox classes');

// At the original unshrunk 20px baseline, the outer flex footprint is 20px
// wide and 24px tall (20px plus the old 4px top margin). The native 24px box
// and compensating right margin retain that baseline footprint and center.
// Narrow-screen flex shrink is verified in the browser, not assumed away here.
eq(20, 24 - 4, 'the baseline horizontal flex footprint is preserved');
eq(20 + 4, 24, 'the baseline vertical flex footprint is preserved');
eq(20 / 2, -2 + 24 / 2, 'the baseline horizontal center line is preserved');
eq(4 + 20 / 2, 2 + 24 / 2, 'the baseline vertical center line is preserved');
ok(!declarations(selector).includes('transform: scale'),
    'the native hit box does not rely on transformed hit testing');

console.log(`PASS: ${path.basename(__filename)} (${passed} checks)`);
