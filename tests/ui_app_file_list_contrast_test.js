// Large-file sizes must remain readable on their actual light and dark panels.
// EATUP_APP_HTML, EATUP_APP_SOURCE and EATUP_APP_CSS support A/B checks.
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

ok(html.includes('id="filesList"'), 'app.html keeps the file-list hook');
ok(source.includes('font-bold text-brand-500 whitespace-nowrap'), 'the real file-size renderer keeps its scoped brand-text hook');
declaration('#filesList .text-brand-500', 'color', '#2563eb');
declaration('.dark #filesList .text-brand-500', 'color', '#60a5fa');

readable('light file panel', '#2563eb', '#fafafa');
readable('light file panel on white', '#2563eb', '#ffffff');
readable('dark file panel', '#60a5fa', '#171717');
ok(contrast('#3b82f6', '#fafafa') < 4.5, 'the saved original light color is below the threshold');
ok(contrast('#3b82f6', '#171717') >= 4.5, 'the original dark color remains a passing comparison');

console.log(`PASS: ${path.basename(__filename)} (${passed} checks)`);
