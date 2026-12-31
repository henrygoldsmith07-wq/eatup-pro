// Features page treemap: every labelled tile must meet WCAG AA (4.5:1) in both
// themes. The tile tints are hard-coded per theme in features.css and each
// label picks a colour class, so a palette or class change can silently drop
// contrast; this pins both sides.
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'features.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'static', 'features.css'), 'utf8');
let passed = 0;
function ok(condition, message) { assert.ok(condition, message); passed++; }

function ruleBody(selector) {
    const start = css.indexOf(selector + ' {');
    if (start < 0) return '';
    const open = css.indexOf('{', start);
    const close = css.indexOf('}', open);
    return open >= 0 && close > open ? css.slice(open + 1, close) : '';
}
function background(selector) {
    const m = ruleBody(selector).match(/background:\s*(#[0-9a-fA-F]{6})/);
    return m ? m[1] : null;
}
function ink(selector) {
    const m = ruleBody(selector).match(/--ink:\s*(#[0-9a-fA-F]{6})/);
    return m ? m[1] : null;
}
function rgb(hex) { return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)); }
function luminance(parts) {
    const v = parts.map(x => { const c = x / 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); });
    return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
}
function contrast(fg, bg) {
    const a = luminance(rgb(fg)), b = luminance(rgb(bg));
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

ok(ruleBody('.treemap-on-accent').includes('color: #ffffff'), 'features.css sets the on-accent tile label to white');
ok(ruleBody('.treemap-ink').includes('color: var(--ink)'), 'features.css sets the ink tile label to the theme ink');
const inkLight = ink(':root');
const inkDark = ink('.dark');
ok(inkLight && inkDark, 'features.css defines --ink for both themes');

const tiles = [...html.matchAll(/<div class="([^"]*treemap-item[^"]*)"[^>]*>([\s\S]*?)<\/div>/g)].map(m => ({ cls: m[1], inner: m[2] }));
ok(tiles.length >= 12, 'features.html renders the treemap tiles (' + tiles.length + ')');
const labelled = tiles.filter(t => /<span/.test(t.inner));
ok(labelled.length === 5, 'five treemap tiles carry labels (' + labelled.length + ')');
const seen = new Set();
for (const tile of labelled) {
    const tintMatch = tile.cls.match(/ui-tint-(\d)/);
    ok(tintMatch, 'labelled tile names its tint: ' + tile.cls);
    const tint = 'ui-tint-' + tintMatch[1];
    seen.add(tint);
    const onAccent = /treemap-on-accent/.test(tile.inner);
    const onInk = /treemap-ink/.test(tile.inner);
    ok(onAccent !== onInk, tint + ' label uses exactly one tile label colour class');
    ok(!/text-(black|white|neutral-\d+)/.test(tile.inner), tint + ' label does not use an unthemed text colour utility');
    const lightBg = background('.' + tint);
    const darkBg = background('.dark .' + tint);
    ok(lightBg && darkBg, 'features.css defines light and dark backgrounds for ' + tint);
    const fgLight = onAccent ? '#ffffff' : inkLight;
    const fgDark = onAccent ? '#ffffff' : inkDark;
    const rl = contrast(fgLight, lightBg);
    const rd = contrast(fgDark, darkBg);
    ok(rl >= 4.5, 'light ' + tint + ' label ' + fgLight + ' on ' + lightBg + ' = ' + rl.toFixed(2) + ':1 (needs 4.5)');
    ok(rd >= 4.5, 'dark ' + tint + ' label ' + fgDark + ' on ' + darkBg + ' = ' + rd.toFixed(2) + ':1 (needs 4.5)');
}
for (const tint of ['ui-tint-1', 'ui-tint-2', 'ui-tint-3', 'ui-tint-4', 'ui-tint-5']) {
    ok(seen.has(tint), 'a labelled tile uses ' + tint);
}
console.log('PASS: ' + path.basename(__filename) + ' (' + passed + ' checks)');

