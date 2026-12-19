// Primary-action colors must keep normal-sized text readable in both themes.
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

for (const hook of [
    'data-action="quick-all"',
    'data-action="performCleanup"',
    'id="totalSpace"',
    'id="reviewCleanupButton"',
    'id="confirmCleanupButton"',
    'id="startScanButton"',
    'data-action="addExclusion"',
]) {
    ok(html.includes(hook), `app.html keeps ${hook}`);
}

declaration('button.bg-brand-500', 'background-color', '#2563eb');
declaration('button.bg-brand-500:hover', 'background-color', '#1d4ed8');
declaration('button[data-action="quick-all"]', 'background-image', 'linear-gradient(to right bottom, #2563eb, #1e40af)');
declaration('button[data-action="quick-all"] .opacity-90', 'opacity', '1');
declaration('#storageResults .from-green-500.to-emerald-600', 'background-image', 'linear-gradient(to right bottom, #15803d, #065f46)');
declaration('[data-action="performCleanup"]', 'color', '#15803d');
declaration('[data-action="performCleanup"]:hover', 'color', '#065f46');
declaration('#totalSpace', 'color', '#15803d');
declaration('.dark #totalSpace', 'color', '#4ade80');
declaration('#reviewCleanupButton.bg-green-500', 'background-color', '#15803d');
declaration('#reviewCleanupButton.bg-green-500:hover', 'background-color', '#166534');
declaration('#confirmCleanupButton.bg-red-500', 'background-color', '#dc2626');
declaration('#confirmCleanupButton.bg-red-500:hover', 'background-color', '#b91c1c');

readable('brand button', '#ffffff', '#2563eb');
readable('brand button hover', '#ffffff', '#1d4ed8');
readable('smart-card gradient end', '#ffffff', '#1e40af');
readable('smart-card description at full opacity', '#ffffff', '#2563eb');
readable('green button and gradient start', '#ffffff', '#15803d');
readable('green button hover', '#ffffff', '#166534');
readable('green gradient end', '#ffffff', '#065f46');
readable('Start Cleanup text', '#15803d', '#ffffff');
readable('Start Cleanup hover', '#065f46', '#f5f5f5');
readable('light-mode space estimate', '#15803d', '#ffffff');
readable('dark-mode space estimate on panel', '#4ade80', '#262626');
readable('dark-mode space estimate on page', '#4ade80', '#07090e');
readable('confirmation button', '#ffffff', '#dc2626');
readable('confirmation button hover', '#ffffff', '#b91c1c');

console.log(`PASS: ${path.basename(__filename)} (${passed} checks)`);
