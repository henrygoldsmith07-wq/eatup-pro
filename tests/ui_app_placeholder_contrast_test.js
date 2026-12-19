// The protected-path example remains readable as normal-sized placeholder
// text in both themes. EATUP_APP_HTML and EATUP_APP_CSS support A/B checks
// against saved copies; the original light gray is pinned as a failure.
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const htmlPath = process.env.EATUP_APP_HTML || path.join(__dirname, '..', 'app.html');
const cssPath = process.env.EATUP_APP_CSS || path.join(__dirname, '..', 'static', 'app.css');
const html = fs.readFileSync(htmlPath, 'utf8');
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
    ok(ratio >= 4.5, `${label} meets 4.5:1 without rounding (${ratio.toFixed(3)}:1)`);
}

ok(html.includes('id="exclusionPath"'), 'app.html keeps the protected-path input hook');
ok(html.includes('for="exclusionPath"'), 'the input keeps its explicit label');
ok(html.includes('Path to protect'), 'the accessible label keeps its plain meaning');
ok(html.includes('placeholder='), 'the input keeps its example guidance');

declaration('#exclusionPath::placeholder', 'color', '#737373');
declaration('#exclusionPath::placeholder', 'opacity', '1');
declaration('.dark #exclusionPath::placeholder', 'color', '#d4d4d8');
declaration('.dark #exclusionPath::placeholder', 'opacity', '1');

readable('light placeholder on the white input', '#737373', '#ffffff');
readable('dark placeholder on the neutral-900 input', '#d4d4d8', '#171717');
ok(contrast('#9ca3af', '#ffffff') < 4.5,
    `the original light placeholder fails before the fix (${contrast('#9ca3af', '#ffffff').toFixed(3)}:1)`);
ok(contrast('#9ca3af', '#171717') >= 4.5,
    'the original dark placeholder was already passing and remains a valid comparison');

console.log(`PASS: ${path.basename(__filename)} (${passed} checks)`);
