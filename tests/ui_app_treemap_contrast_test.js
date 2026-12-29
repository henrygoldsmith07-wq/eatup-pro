// Treemap text must stay readable on every current tile color, and labels
// must not be painted inside tiles too small to contain them. Full category
// names and sizes remain available through the existing title, aria-label,
// activation details and category list. EATUP_APP_HTML, EATUP_APP_SOURCE and
// EATUP_APP_CSS support A/B checks against saved copies.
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
function luminance(parts) {
    const values = parts.map(value => {
        const c = value / 255;
        return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * values[0] + 0.7152 * values[1] + 0.0722 * values[2];
}
function contrastParts(foreground, background) {
    const a = luminance(foreground);
    const b = luminance(background);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
function contrast(foreground, background) {
    return contrastParts(rgb(foreground), rgb(background));
}
function composite(foreground, background, alpha) {
    return foreground.map((value, index) => value * alpha + background[index] * (1 - alpha));
}

ok(html.includes('id="storageMap"'), 'app.html keeps the storage-map hook');
ok(source.includes('treemap-label absolute inset-0'), 'the real renderer keeps the category-label hook');
ok(source.includes('absolute bottom-2 left-2 right-2 text-xs opacity-90 truncate'),
    'the real renderer keeps the size-label hook that the scoped rule overrides');

const tileColors = {
    'ui-tint-1': '#2f6bff',
    'ui-tint-2': '#5a8bff',
    'ui-tint-3': '#7fa6ff',
    'ui-tint-4': '#a3c0ff',
    'ui-tint-5': '#c7d9ff',
};
for (const name of Object.keys(tileColors)) {
    ok(source.includes(name), 'the real renderer keeps the ' + name + ' tile hook');
}

declaration('#storageMap .treemap-item', 'container-type', 'size');
declaration('#storageMap .treemap-item:hover', 'opacity', '1');
declaration('#storageMap .treemap-item:focus-visible', 'outline-color', '#000000');
declaration('#storageMap .treemap-label', 'display', 'block');
declaration('#storageMap .treemap-label', 'inset', '50% 0 auto 0');
declaration('#storageMap .treemap-label', 'height', '20px');
declaration('#storageMap .treemap-label', 'line-height', '20px');
declaration('#storageMap .treemap-label', 'white-space', 'nowrap');
declaration('#storageMap .treemap-label', 'overflow', 'hidden');
declaration('#storageMap .treemap-label', 'text-overflow', 'ellipsis');
declaration('#storageMap .treemap-label', 'color', '#000000');
declaration('#storageMap .treemap-item > div:last-child', 'color', '#000000');
declaration('#storageMap .treemap-item > div:last-child', 'opacity', '1');
declaration('#storageMap .treemap-item:hover > div:last-child', 'opacity', '0');
declaration('#storageMap .treemap-item:focus-visible > div:last-child', 'opacity', '0');

ok(css.includes('@container (max-width: 119px), (max-height: 23px)'),
    'the fit query names the narrow and short tile limits');
ok(/@container \(max-width: 119px\), \(max-height: 23px\) \{[\s\S]*?#storageMap \.treemap-label,[\s\S]*?#storageMap \.treemap-item > div:last-child \{ display: none; \}/.test(css),
    'the fit query suppresses both text layers on tiles that cannot contain them');

for (const [name, hex] of Object.entries(tileColors)) {
    const ratio = contrast('#000000', hex);
    ok(ratio >= 4.5, name + ' tile text meets 4.5:1 without rounding (' + ratio.toFixed(3) + ':1)');
    ok(ratio >= 3, name + ' tile focus outline meets 3:1 without rounding (' + ratio.toFixed(3) + ':1)');
}

const darkTints = {
    'ui-tint-1': '#2e5cd8',
    'ui-tint-2': '#2b55c4',
    'ui-tint-3': '#2546a2',
    'ui-tint-4': '#1f3880',
    'ui-tint-5': '#182a60',
};
for (const [name, hex] of Object.entries(darkTints)) {
    const ratio = contrast('#e6e9f0', hex);
    ok(ratio >= 4.5, 'dark ' + name + ' tile text meets 4.5:1 without rounding (' + ratio.toFixed(3) + ':1)');
}
ok(css.includes('.dark #storageMap .treemap-label,') && css.includes('color: #e6e9f0;'),
    'dark tiles switch the label and size text to the 90% white tone');
ok(contrast('#ffffff', '#7fa6ff') < 4.5, 'white text on the lightest tints would fail, so tiles keep dark text');

console.log(`PASS: ${path.basename(__filename)} (${passed} checks)`);
