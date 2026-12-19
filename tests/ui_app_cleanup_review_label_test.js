// The preview trigger must name the review it opens, not the later destructive
// action. EATUP_APP_HTML supports A/B checks against a saved pre-fix page.
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const htmlPath = process.env.EATUP_APP_HTML || path.join(__dirname, '..', 'app.html');
const html = fs.readFileSync(htmlPath, 'utf8');
let passed = 0;
function ok(condition, message) { assert.ok(condition, message); passed++; }
function eq(actual, expected, message) { assert.strictEqual(actual, expected, message); passed++; }

function elementById(tag, id) {
    const pattern = new RegExp(`<${tag}\\b(?=[^>]*\\bid=["']${id}["'])[^>]*>([\\s\\S]*?)</${tag}>`, 'i');
    const match = html.match(pattern);
    ok(match, `${tag}#${id} exists`);
    return match;
}

const review = elementById('button', 'reviewCleanupButton');
ok(/data-action="confirmCleanup"/.test(review[0]), 'the preview trigger keeps its review action');
ok(/aria-describedby="cleanupReviewNote"/.test(review[0]), 'the preview trigger references the review explanation');
eq(review[1].trim(), 'Review cleanup…', 'the preview trigger names the dialog it opens');
ok(!review[0].includes('Send to Recycle Bin'), 'the preview trigger does not promise an immediate move');

const note = elementById('p', 'cleanupReviewNote');
ok(note[1].includes('The review step lists exactly what would be removed before anything is deleted.'), 'the accessible description retains the review boundary');
eq((html.match(/\bid="cleanupReviewNote"/g) || []).length, 1, 'the review explanation id is unique');

const confirmation = elementById('button', 'confirmCleanupButton');
ok(/data-action="executeCleanup"/.test(confirmation[0]), 'the final button keeps the destructive action');
eq(confirmation[1].trim(), 'Move to Recycle Bin', 'only the final button names the Recycle Bin move');
ok(!html.includes('Send to Recycle Bin'), 'the misleading immediate-action label is gone from the page');

console.log(`app.html cleanup review label: ${passed} checks passed`);
