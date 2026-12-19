// Meaningful progress fills must remain distinguishable from their tracks in
// both themes, including the scan's indeterminate gradient. EATUP_APP_HTML,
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
    ok(ratio >= 3, `${label} meets 3:1 without rounding (${ratio.toFixed(3)}:1)`);
}

ok(html.includes('id="categoryBars"'), 'app.html keeps the category progress hook');
ok(html.includes('id="scanProgress"'), 'app.html keeps the scan progress hook');
ok(source.includes('progress-indeterminate'), 'the real scan renderer keeps its indeterminate state');
ok(source.includes('bg-brand-500 h-full rounded-full progress-bar'), 'the real category renderer keeps its progress-fill hook');
ok(css.includes('animation: scan-indeterminate'), 'the existing indeterminate animation remains present');
ok(css.includes('width: 40% !important'), 'the existing indeterminate width remains present');

declaration('#categoryBars .progress-bar, #scanProgress', 'background-color', '#2563eb');
declaration('#scanProgress.progress-indeterminate', 'background-image', 'linear-gradient(90deg, #2563eb, #1d4ed8, #2563eb)');
declaration('.dark #categoryBars .progress-bar, .dark #scanProgress', 'background-color', '#60a5fa');
declaration('.dark #scanProgress.progress-indeterminate', 'background-image', 'linear-gradient(90deg, #60a5fa, #93c5fd, #60a5fa)');

// These are the computed neutral track colors in the real browser fixture.
const lightTrack = '#e5e5e5';
const darkTrack = '#404040';
for (const color of ['#2563eb', '#1d4ed8']) readable(`light progress stop ${color}`, color, lightTrack);
for (const color of ['#60a5fa', '#93c5fd']) readable(`dark progress stop ${color}`, color, darkTrack);

// Pin the original failure so this suite cannot pass by merely adding rules.
ok(contrast('#3b82f6', lightTrack) < 3, `the original light fill fails before the fix (${contrast('#3b82f6', lightTrack).toFixed(3)}:1)`);
ok(contrast('#3b82f6', darkTrack) < 3, `the original dark fill fails before the fix (${contrast('#3b82f6', darkTrack).toFixed(3)}:1)`);
ok(contrast('#93c5fd', lightTrack) < 3, 'the original light indeterminate middle stop fails before the fix');

console.log(`PASS: ${path.basename(__filename)} (${passed} checks)`);
