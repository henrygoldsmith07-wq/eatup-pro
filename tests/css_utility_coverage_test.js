// Guard against a stale compiled stylesheet: every class referenced by the
// app page and its script must have a rule in the CSS the page actually
// loads. Classes added to the HTML/JS after the last Tailwind build otherwise
// render unstyled with no error anywhere. Extraction is deliberately
// approximate (static class attributes and string literals only); it errs
// toward checking too much, and any uncovered dynamic class is a known limit.
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'app.html'), 'utf8');
const appjs = fs.readFileSync(path.join(root, 'static', 'app.js'), 'utf8');

const cssSources = [
    fs.readFileSync(path.join(root, 'static', 'tailwind.css'), 'utf8'),
    fs.readFileSync(path.join(root, 'static', 'app.css'), 'utf8'),
];
for (const m of html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) cssSources.push(m[1]);
const css = cssSources.join('\n');

const TOKEN = /^[a-zA-Z0-9_:\/.\-\[\]%]+$/;
const referenced = new Set();
function collect(raw) {
    for (const token of raw.split(/\s+/)) {
        if (token && TOKEN.test(token)) referenced.add(token);
    }
}

for (const m of html.matchAll(/class="([^"]+)"/g)) collect(m[1]);
for (const m of appjs.matchAll(/className\s*=\s*(?:'([^']*)'|"([^"]*)"|`([^`]*)`)/g)) {
    // Strip template interpolations so only static class tokens are checked.
    collect((m[1] ?? m[2] ?? m[3] ?? '').replace(/\$\{[^}]*\}/g, ' '));
}
for (const m of appjs.matchAll(/classList\.(?:add|remove|toggle)\(\s*(?:'([^']+)'|"([^"]+)")\s*\)/g)) {
    collect(m[1] ?? m[2] ?? '');
}

// Escape a class name as Tailwind escapes it in a selector, then as a RegExp.
function selectorRegex(cls) {
    const cssEscaped = cls.replace(/([\\!"#$%&'()*+,.\/:;<=>?@[\]^`{|}~])/g, '\\$1');
    const reEscaped = cssEscaped.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // The lookahead stops py-1 from matching the py-10 rule.
    return new RegExp('\\.' + reEscaped + '(?![\\w-])');
}

const missing = [...referenced].filter(cls => !selectorRegex(cls).test(css)).sort();
assert.deepStrictEqual(
    missing,
    [],
    `Classes referenced by app.html/static/app.js but missing from the loaded CSS:\n${missing.join('\n')}\nRebuild the compiled stylesheet or add the missing rule.`
);
console.log(`css utility coverage ok: ${referenced.size} referenced classes all have rules`);
