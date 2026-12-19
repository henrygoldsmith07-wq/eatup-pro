// Cleanup-result secondary text must remain readable on every outcome tone.
// EATUP_APP_HTML and EATUP_APP_CSS support A/B checks against saved copies.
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
function rgb(hex) {
    return [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16));
}
function luminance(parts) {
    const values = parts.map(value => {
        const c = value / 255;
        return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * values[0] + 0.7152 * values[1] + 0.0722 * values[2];
}
function contrast(foreground, background) {
    const a = luminance(rgb(foreground));
    const b = luminance(rgb(background));
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
function readable(label, background) {
    const ratio = contrast('#ffffff', background);
    ok(ratio >= 4.5, `${label} meets 4.5:1 without rounding (${ratio.toFixed(3)}:1)`);
}

for (const hook of ['id="resultsAmountPanel"', 'id="resultsAmountLabel"', 'id="freedMessage"']) {
    ok(html.includes(hook), `app.html keeps ${hook}`);
}
ok(/id="resultsAmountLabel"[^>]*class="[^"]*opacity-90/.test(html) || /class="[^"]*opacity-90[^"]*"[^>]*id="resultsAmountLabel"/.test(html),
    'the result label retains its existing secondary-text hook');
ok(/id="freedMessage"[^>]*class="[^"]*opacity-90/.test(html) || /class="[^"]*opacity-90[^"]*"[^>]*id="freedMessage"/.test(html),
    'the result message retains its existing secondary-text hook');

const rule = declarations('#resultsAmountLabel, #freedMessage');
ok(rule.includes('opacity: 1'), 'result secondary text is fully opaque');

readable('success gradient start', '#15803d');
readable('success gradient end', '#065f46');
readable('warning panel', '#b45309');
readable('failure panel', '#b91c1c');
readable('neutral panel', '#475569');

console.log(`PASS: ${path.basename(__filename)} (${passed} checks)`);
