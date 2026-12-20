// Regression coverage for the keyboard skip link's stable focus target.
// The main landmark remains present when Storage, Cleanup, or Results is visible.
// EATUP_APP_HTML supports an A/B check against the saved round-start page.
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const htmlPath = process.env.EATUP_APP_HTML || path.join(__dirname, '..', 'app.html');
const html = fs.readFileSync(htmlPath, 'utf8');
let passed = 0;
function ok(condition, message) { assert.ok(condition, message); passed++; }

const linkMatch = html.match(/<a\b[^>]*id="skipToContent"[^>]*>/);
ok(linkMatch, 'app.html contains the skip link');
const link = linkMatch ? linkMatch[0] : '';
ok(link.includes('href="#main-content"'), 'the skip link targets the main landmark');
ok(!link.includes('href="#storage-section"'), 'the skip link does not target a section that can be hidden');

const mainMatch = html.match(/<main\b[^>]*>/);
ok(mainMatch, 'app.html contains one main landmark');
const main = mainMatch ? mainMatch[0] : '';
ok(main.includes('id="main-content"'), 'the main landmark has the fragment target id');
ok(main.includes('tabindex="-1"'), 'the main landmark can receive programmatic focus');
ok((html.match(/<main\b/g) || []).length === 1, 'the page keeps a single main landmark');

const mainStart = html.indexOf('<main');
const mainEnd = html.indexOf('</main>', mainStart);
ok(mainStart >= 0 && mainEnd > mainStart, 'the main landmark has a complete boundary');
for (const id of ['storage-section', 'cleanup-section', 'results-section']) {
    const sectionAt = html.indexOf(`id="${id}"`);
    ok(sectionAt > mainStart && sectionAt < mainEnd, `${id} remains inside the stable main target`);
}

console.log(`PASS: ${path.basename(__filename)} (${passed} checks)`);
