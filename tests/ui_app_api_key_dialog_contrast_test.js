// Scoped dark API-key dialog contrast regression. EATUP_APP_CSS and
// EATUP_APP_HTML support A/B checks against saved pre-fix copies.
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const cssPath = process.env.EATUP_APP_CSS || path.join(__dirname, '..', 'static', 'app.css');
const htmlPath = process.env.EATUP_APP_HTML || path.join(__dirname, '..', 'app.html');
const css = fs.readFileSync(cssPath, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const html = fs.readFileSync(htmlPath, 'utf8');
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
function rgb(hex) {
    return [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16));
}
function luminance(hex) {
    const parts = rgb(hex).map(value => {
        const c = value / 255;
        return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * parts[0] + 0.7152 * parts[1] + 0.0722 * parts[2];
}
function contrast(foreground, background) {
    const a = luminance(foreground);
    const b = luminance(background);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
function readable(label, foreground, background) {
    const ratio = contrast(foreground, background);
    ok(ratio >= 4.5, `${label} meets 4.5:1 without rounding (${ratio.toFixed(6)}:1)`);
}

ok(html.includes('id="apiKeyDialog"'), 'app.html keeps the native API-key dialog hook');
ok(html.includes('id="apiKeyTitle"'), 'app.html keeps the API-key heading hook');
ok(html.includes('id="apiKeyInput"'), 'app.html keeps the API-key input hook');
ok(html.includes('data-action="closeApiKeyDialog"'), 'app.html keeps the Cancel action hook');
ok(html.includes('data-action="saveApiKey"'), 'app.html keeps the Save action hook');
declaration('.dark dialog#apiKeyDialog', 'color', '#f5f5f5');
declaration('.dark dialog#scanModal', 'color', '#f5f5f5');
ok(!css.includes('.dark dialog#confirmDialog { color:'), 'the review dialog remains outside this scoped correction');

// Computed browser surfaces from the reproduced dark API-key dialog and the
// unchanged light and Save button surfaces.
readable('light dialog foreground on dark dialog', '#f5f5f5', '#262626');
readable('light input foreground on dark input', '#f5f5f5', '#171717');
readable('existing description foreground on dark dialog', '#d4d4d8', '#262626');
readable('existing Save foreground on its blue background', '#ffffff', '#2563eb');
readable('unchanged light dialog foreground', '#000000', '#ffffff');
ok(contrast('#000000', '#262626') < 4.5, `the original dialog foreground fails before the fix (${contrast('#000000', '#262626').toFixed(6)}:1)`);
ok(contrast('#000000', '#171717') < 4.5, `the original input foreground fails before the fix (${contrast('#000000', '#171717').toFixed(6)}:1)`);

console.log(`PASS: ${path.basename(__filename)} (${passed} checks)`);
