// The keyboard skip link keeps readable text on its white focus background
// in both themes. EATUP_APP_HTML and EATUP_APP_CSS support A/B checks.
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const htmlPath = process.env.EATUP_APP_HTML || path.join(__dirname, '..', 'app.html');
const cssPath = process.env.EATUP_APP_CSS || path.join(__dirname, '..', 'static', 'app.css');
const html = fs.readFileSync(htmlPath, 'utf8');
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

const linkMatch = html.match(/<a\b[^>]*href="#main-content"[^>]*>/);
ok(linkMatch, 'app.html keeps the main-content skip link');
const link = linkMatch ? linkMatch[0] : '';
ok(link.includes('id="skipToContent"'), 'the skip link has a stable scoped hook');
ok(link.includes('sr-only'), 'the unfocused link stays visually hidden');
ok(link.includes('focus:not-sr-only'), 'focus still reveals the link');
ok(link.includes('focus:bg-white'), 'the established white focus background remains');
ok(html.includes('>Skip to main content</a>'), 'the link wording remains unchanged');

const selector = '#skipToContent:focus';
declaration(selector, 'color', '#000000');
eq(contrast('#000000', '#ffffff'), 21, 'black on the focus background measures 21:1');
ok(contrast('#000000', '#ffffff') >= 4.5, 'the focused text meets 4.5:1 without rounding');
ok(contrast('#f5f5f5', '#ffffff') < 4.5,
    `the saved dark inherited color fails before the fix (${contrast('#f5f5f5', '#ffffff').toFixed(3)}:1)`);

console.log(`PASS: ${path.basename(__filename)} (${passed} checks)`);
