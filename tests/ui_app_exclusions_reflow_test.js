// Protected-path rows must keep the complete Windows path readable instead
// of clipping it to a hover-only title. The browser check covers the actual
// layout; this suite protects the scoped CSS and the real renderer hooks.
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

ok(html.includes('id="exclusionList"'), 'app.html keeps the protected-path list hook');
ok(html.includes('id="exclusionPath"'), 'app.html keeps the protected-path input hook');

const rendererStart = source.indexOf('function renderExclusions');
const rendererEnd = source.indexOf('async function loadExclusions', rendererStart);
const renderer = source.slice(rendererStart, rendererEnd);
ok(rendererStart >= 0 && rendererEnd > rendererStart, 'the real protected-path renderer is present');
ok(renderer.includes("label.className = 'text-sm truncate min-w-0';"),
    'the existing shrinkable flex label hook remains');
ok(renderer.includes('label.textContent = path;'), 'the complete path remains text, not markup');
ok(renderer.includes('label.title = path;'), 'the existing full-path title remains');
ok(renderer.includes('remove.dataset.path = path;'), 'the exact removal key remains unchanged');
ok(renderer.includes('Unprotect ${path}'), 'the action keeps its path-specific accessible name');
ok(renderer.includes('No protected paths yet.'), 'the empty state remains explicit');

const label = '#exclusionList li > span:first-child';
declaration(label, 'white-space', 'normal');
declaration(label, 'overflow', 'visible');
declaration(label, 'text-overflow', 'clip');
declaration(label, 'overflow-wrap', 'anywhere');
ok(!declarations(label).includes('text-overflow: ellipsis'),
    'the protected-path label is not ellipsized');

console.log(`PASS: ${path.basename(__filename)} (${passed} checks)`);
