// One scripted gate for eatup-pro's recurring miss classes. Run before every PR:
//   node scripts/factory_check.js
// With playwright + axe-core resolvable, also run the browser axe gate:
//   EATUP_AXE=1 NODE_PATH=<folder with playwright and axe-core> node scripts/factory_check.js
//
// Miss classes it covers (add a new one here whenever a miss ships):
//   1. screens that render but are never mounted / classes with no CSS rule
//   2. hard-coded light palettes in dark mode (token parity + token contrast)
//   3. contrast token pairings below AA (theme tokens and treemap labels)
//   4. QA gates that pass on the wrong page (page identity check before axe)
//   5. links and CTAs that name something that does not exist (dead href="#", missing file, missing #anchor, data-action with no handler)
//   6. regressions already covered by the node test suite
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const root = path.join(__dirname, '..');

const results = [];
function record(name, failures, detail) {
  results.push({ name, ok: failures.length === 0 });
  console.log((failures.length ? 'FAIL ' : 'PASS ') + name + (detail ? ' - ' + detail : ''));
  for (const f of failures.slice(0, 15)) console.log('   - ' + f);
  if (failures.length > 15) console.log('   ... ' + (failures.length - 15) + ' more');
}

function read(rel) { return fs.readFileSync(path.join(root, rel), 'utf8'); }
function block(css, selector) {
  const start = css.indexOf(selector + ' {');
  if (start < 0) return '';
  const open = css.indexOf('{', start);
  const close = css.indexOf('}', open);
  return open >= 0 && close > open ? css.slice(open + 1, close) : '';
}
function hexColor(text) {
  const m = /color:\s*(#[0-9a-fA-F]{6})/.exec(text || '');
  return m ? m[1] : null;
}
function background(text) {
  const m = /background:\s*(#[0-9a-fA-F]{6})/.exec(text || '');
  return m ? m[1] : null;
}
function hexTokens(css, selector) {
  const out = {};
  for (const m of block(css, selector).matchAll(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) out['--' + m[1]] = m[2];
  return out;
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

const SPECIAL = String.fromCharCode(33,34,35,36,37,38,39,40,41,42,43,44,46,47,58,59,60,61,62,63,64,91,93,94,96,123,124,125,126);
function escapeClass(cls) {
  let out = '';
  for (const ch of cls) out += SPECIAL.indexOf(ch) >= 0 ? '\\' + ch : ch;
  return out;
}
function hasRule(css, cls) {
  const needle = '.' + escapeClass(cls);
  let idx = css.indexOf(needle);
  while (idx !== -1) {
    const next = css.charAt(idx + needle.length);
    if (next === '' || !/[A-Za-z0-9_-]/.test(next)) return true;
    idx = css.indexOf(needle, idx + 1);
  }
  return false;
}
const ALLOWED = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_:/-.[]%';
function isToken(t) {
  if (!t) return false;
  for (const ch of t) if (ALLOWED.indexOf(ch) < 0) return false;
  return true;
}
function collectClasses(html, script) {
  const set = new Set();
  const add = (raw) => { for (const t of String(raw).split(/\s+/)) if (isToken(t)) set.add(t); };
  const strip = (s) => s.replace(/[$][{][^}]*[}]/g, ' ');
  for (const m of html.matchAll(/class="([^"]+)"/g)) add(m[1]);
  for (const m of html.matchAll(/class='([^']+)'/g)) add(m[1]);
  for (const m of script.matchAll(/className\s*=\s*'([^']*)'/g)) add(strip(m[1]));
  for (const m of script.matchAll(/className\s*=\s*"([^"]*)"/g)) add(strip(m[1]));
  for (const m of script.matchAll(/className\s*=\s*\x60([^\x60]*)\x60/g)) add(strip(m[1]));
  for (const m of script.matchAll(/classList\.(?:add|remove|toggle)\(\s*'([^']+)'/g)) add(m[1]);
  for (const m of script.matchAll(/classList\.(?:add|remove|toggle)\(\s*"([^"]+)"/g)) add(m[1]);
  return set;
}

const PAGES = [
  { html: 'index.html', css: 'static/index.css', js: 'static/index.js' },
  { html: 'app.html', css: 'static/app.css', js: 'static/app.js' },
  { html: 'features.html', css: 'static/features.css', js: 'static/features.js' },
  { html: 'analytics_dashboard.html', css: 'static/analytics_dashboard.css', js: 'static/analytics_dashboard.js' },
];

// 1. Every class used by a page or its script has a rule in the CSS the page loads.
const coverageFailures = [];
for (const p of PAGES) {
  const html = read(p.html);
  const inlineScripts = [...html.matchAll(/<script(?![^>]*src=)[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]).join('\n');
  const script = read(p.js) + '\n' + inlineScripts;
  let css = read('static/tailwind.css') + '\n' + read(p.css);
  for (const m of html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) css += '\n' + m[1];
  const refs = collectClasses(html, script);
  const missing = [...refs].filter(cls => !hasRule(css, cls)).sort();
  if (missing.length) coverageFailures.push(p.html + ' (' + missing.length + '): ' + missing.join(' '));
}
record('class-coverage (every class in the 4 pages + scripts has a rule)', coverageFailures);

// 2 + 3. Theme tokens: same keys in light and dark, and every text/background pairing >= 4.5:1.
const PAIRS = [
  ['--ink', '--bg'], ['--ink', '--surface'], ['--ink', '--surface-2'],
  ['--muted', '--bg'], ['--muted', '--surface'], ['--muted', '--surface-2'],
  ['--accent-ink', '--bg'], ['--accent-ink', '--surface'], ['--accent-ink', '--surface-2'],
  ['--accent-on', '--accent'],
];
const tokenFailures = [];
for (const cssFile of ['static/index.css', 'static/app.css', 'static/features.css', 'static/analytics_dashboard.css']) {
  const css = read(cssFile);
  const light = hexTokens(css, ':root');
  const dark = hexTokens(css, '.dark');
  for (const key of Object.keys(light)) if (!(key in dark)) tokenFailures.push(cssFile + ': dark is missing ' + key);
  for (const key of Object.keys(dark)) if (!(key in light)) tokenFailures.push(cssFile + ': light is missing ' + key);
  for (const [theme, toks] of [['light', light], ['dark', dark]]) {
    for (const [fg, bg] of PAIRS) {
      if (!toks[fg] || !toks[bg]) { tokenFailures.push(cssFile + ' ' + theme + ': no hex value for ' + fg + ' or ' + bg); continue; }
      const ratio = contrast(toks[fg], toks[bg]);
      if (ratio < 4.5) tokenFailures.push(cssFile + ' ' + theme + ' ' + fg + ' on ' + bg + ' = ' + ratio.toFixed(2) + ':1');
    }
  }
}
record('theme-tokens (light and dark parity, token pairs >= 4.5:1)', tokenFailures);

// 4. Treemap labels on tinted tiles: features.html (labelled tiles) and app.html (app.css palette).
const tileFailures = [];
{
  const css = read('static/features.css');
  const html = read('features.html');
  const inkLight = hexTokens(css, ':root')['--ink'];
  const inkDark = hexTokens(css, '.dark')['--ink'];
  const accentLabel = hexColor(block(css, '.treemap-on-accent'));
  const inkLabel = /color:\s*var\(--ink\)/.test(block(css, '.treemap-ink'));
  if (!accentLabel) tileFailures.push('features.css: .treemap-on-accent has no hex colour');
  if (!inkLabel) tileFailures.push('features.css: .treemap-ink does not use var(--ink)');
  const tiles = [...html.matchAll(/<div class="([^"]*treemap-item[^"]*)"[^>]*>([\s\S]*?)<\/div>/g)].map(m => ({ cls: m[1], inner: m[2] }));
  if (tiles.length < 12) tileFailures.push('features.html: expected the treemap tiles, found ' + tiles.length);
  for (const tile of tiles.filter(t => /<span/.test(t.inner))) {
    const tint = (/ui-tint-(\d)/.exec(tile.cls) || [])[1];
    if (!tint) { tileFailures.push('features.html: labelled tile without a tint (' + tile.cls.slice(0, 40) + ')'); continue; }
    const onAccent = /treemap-on-accent/.test(tile.inner);
    const onInk = /treemap-ink/.test(tile.inner);
    if (onAccent === onInk) { tileFailures.push('features.html: ui-tint-' + tint + ' label needs exactly one of treemap-on-accent / treemap-ink'); continue; }
    if (/text-(black|white|neutral-\d+)/.test(tile.inner)) tileFailures.push('features.html: ui-tint-' + tint + ' label uses an unthemed text utility');
    const bgLight = background(block(css, '.ui-tint-' + tint));
    const bgDark = background(block(css, '.dark .ui-tint-' + tint));
    if (!bgLight || !bgDark) { tileFailures.push('features.css: ui-tint-' + tint + ' needs light and dark backgrounds'); continue; }
    const fgLight = onAccent ? accentLabel : inkLight;
    const fgDark = onAccent ? accentLabel : inkDark;
    const rl = contrast(fgLight, bgLight);
    const rd = contrast(fgDark, bgDark);
    if (rl < 4.5) tileFailures.push('features light ui-tint-' + tint + ': ' + fgLight + ' on ' + bgLight + ' = ' + rl.toFixed(2) + ':1');
    if (rd < 4.5) tileFailures.push('features dark ui-tint-' + tint + ': ' + fgDark + ' on ' + bgDark + ' = ' + rd.toFixed(2) + ':1');
  }
}
{
  const css = read('static/app.css');
  const labelLight = hexColor(block(css, '#storageMap .treemap-label'));
  const darkAt = css.indexOf('.dark #storageMap .treemap-label');
  const labelDark = darkAt >= 0 ? hexColor(css.slice(darkAt, darkAt + 240)) : null;
  if (!labelLight || !labelDark) tileFailures.push('app.css: needs light and dark #storageMap label colours');
  for (let n = 1; n <= 5; n++) {
    const bgLight = background(block(css, '.ui-tint-' + n));
    const bgDark = background(block(css, '.dark .ui-tint-' + n));
    if (!bgLight || !bgDark) { tileFailures.push('app.css: ui-tint-' + n + ' needs light and dark backgrounds'); continue; }
    if (labelLight) { const r = contrast(labelLight, bgLight); if (r < 4.5) tileFailures.push('app light ui-tint-' + n + ': ' + labelLight + ' on ' + bgLight + ' = ' + r.toFixed(2) + ':1'); }
    if (labelDark) { const r = contrast(labelDark, bgDark); if (r < 4.5) tileFailures.push('app dark ui-tint-' + n + ': ' + labelDark + ' on ' + bgDark + ' = ' + r.toFixed(2) + ':1'); }
  }
}
record('tile-contrast (features and app treemap labels >= 4.5:1 in both themes)', tileFailures);

// 5. Links and actions: no dead href="#", every internal href/src resolves to a
// real file, every #anchor exists on its page, every data-action has a handler.
const linkFailures = [];
for (const p of PAGES) {
  const html = read(p.html);
  const script = read(p.js);
  const ids = new Set([...html.matchAll(/id="([^"]+)"/g)].map(m => m[1]));
  for (const m of html.matchAll(/href="(#[^"]*)"/g)) {
    const frag = m[1].slice(1);
    if (!frag) linkFailures.push(p.html + ': dead href="#"');
    else if (!ids.has(frag)) linkFailures.push(p.html + ': missing anchor #' + frag);
  }
  for (const m of html.matchAll(/(?:href|src)="([^"#:]+)"/g)) {
    const rel = m[1].charAt(0) === '/' ? m[1].slice(1) : m[1];
    if (!fs.existsSync(path.join(root, rel))) linkFailures.push(p.html + ': missing file ' + m[1]);
  }
  for (const m of html.matchAll(/<a [^>]*href="([^"]+)"/g)) {
    const v = m[1];
    if (v.indexOf('http') === 0 || v.indexOf('#') === 0 || v.indexOf('/') === 0 || v.indexOf('.html') > 0) continue;
    linkFailures.push(p.html + ': unexpected link target ' + v);
  }
  for (const m of html.matchAll(/data-action="([^"]+)"/g)) {
    if (script.indexOf(m[1]) < 0) linkFailures.push(p.html + ': data-action ' + m[1] + ' has no handler in ' + p.js);
  }
}
record('links-and-actions (no dead href="#", internal files and anchors exist, every data-action has a handler)', linkFailures);

// 6. Existing node test suite.
const testFiles = fs.readdirSync(path.join(root, 'tests')).filter(f => f.endsWith('.js')).sort().map(f => path.join('tests', f));
const suite = spawnSync(process.execPath, ['--test', ...testFiles], { cwd: root, encoding: 'utf8', maxBuffer: 128 * 1024 * 1024, timeout: 300000 });
const combined = (suite.stdout || '') + (suite.stderr || '');
const passCount = (combined.match(/\bpass (\d+)/) || [])[1];
const failCount = (combined.match(/\bfail (\d+)/) || [])[1];
const unitFailures = [];
if (suite.status !== 0) unitFailures.push('node --test exited with ' + suite.status);
if (failCount && Number(failCount) > 0) unitFailures.push(failCount + ' tests failed');
record('unit-tests (node --test tests/*.js)', unitFailures, (passCount || '?') + ' pass, ' + (failCount || '?') + ' fail');

// 7. Browser axe gate (optional; needs playwright + axe-core on NODE_PATH).
if (process.env.EATUP_AXE === '1') {
  const axe = spawnSync(process.execPath, [path.join('scripts', 'axe_pages.js')], { cwd: root, stdio: 'inherit', env: process.env, timeout: 300000 });
  if (axe.status === 2) console.log('SKIP axe-browser - playwright/axe-core not resolvable');
  else record('axe-browser (4 pages x light/dark, page identity checked)', axe.status === 0 ? [] : ['scripts/axe_pages.js exited with ' + axe.status]);
} else {
  console.log('SKIP axe-browser - set EATUP_AXE=1 with playwright + axe-core on NODE_PATH');
}

const failed = results.filter(r => !r.ok);
console.log('factory check: ' + results.length + ' classes, ' + failed.length + ' failed');
process.exit(failed.length ? 1 : 0);

