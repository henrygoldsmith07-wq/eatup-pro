const fs = require('fs');
const path = require('path');
const assert = require('assert');

const dir = __dirname;
const cases = ['desktop-light', 'desktop-dark', 'phone-light', 'phone-dark'];
let checks = 0;
function ok(condition, message) { assert.ok(condition, message); checks++; }
for (const name of cases) {
  const file = path.join(dir, `browser-after-${name}.json`);
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const initial = data.initial;
  ok(initial.prototypeStylePresent === false, `${name}: no prototype style remains`);
  ok(initial.target === 'D:/Projects', `${name}: typed target is preserved`);
  ok(initial.visibleTextWithinTiles === true, `${name}: every visible text layer stays inside its tile`);
  ok(initial.document.width <= initial.viewport.width, `${name}: real fixture has no page-level sideways overflow`);
  ok(initial.map.scrollWidth <= initial.map.width + 1, `${name}: map has no horizontal overflow`);
  ok(initial.map.scrollHeight <= initial.map.height + 1, `${name}: map has no vertical overflow`);
  const visibleSizes = initial.tiles.filter(tile => tile.size.visible);
  ok(visibleSizes.length === 3, `${name}: three large-enough tiles show size text`);
  for (const tile of visibleSizes) {
    ok(tile.size.ratio >= 4.5, `${name}: ${tile.name} size text meets 4.5:1`);
    ok(tile.size.withinTile, `${name}: ${tile.name} size text fits`);
  }
  const suppressed = initial.tiles.filter(tile => tile.label.display === 'none' && tile.size.display === 'none');
  ok(suppressed.length === 6, `${name}: six undersized tiles suppress both text layers`);
  ok(data.hovers.length === 4, `${name}: four hover targets were exercised`);
  for (const hover of data.hovers) {
    ok(hover.hover === true, `${name}: hover ${hover.index} landed on its tile`);
    ok(hover.tileOpacity === '1', `${name}: hover ${hover.index} removes the parent fade`);
    if (hover.index <= 3) {
      ok(hover.label.opacity === '1', `${name}: hover ${hover.index} reveals the category label`);
      ok(hover.label.ratio >= 4.5, `${name}: hover ${hover.index} label meets 4.5:1`);
      ok(hover.label.withinTile, `${name}: hover ${hover.index} label fits`);
      ok(hover.size.opacity === '0', `${name}: hover ${hover.index} yields the size text`);
    } else {
      ok(hover.label.display === 'none' && hover.size.display === 'none', `${name}: tiny hover target suppresses clipped text`);
    }
  }
  ok(data.focusMedium.focusVisible === true, `${name}: medium tile has keyboard focus`);
  ok(data.focusMedium.label.opacity === '1' && data.focusMedium.label.ratio >= 4.5, `${name}: focused category label is readable`);
  ok(data.focusMedium.size.opacity === '0', `${name}: focused tile yields size text`);
  ok(data.focusMedium.outlineRatio >= 3, `${name}: medium focus outline meets 3:1`);
  ok(data.focusSmall.focusVisible === true, `${name}: small tile has keyboard focus`);
  ok(data.focusSmall.label.display === 'none' && data.focusSmall.size.display === 'none', `${name}: focused small tile suppresses clipped text`);
  ok(data.focusSmall.outlineRatio >= 3, `${name}: small focus outline meets 3:1`);
  ok(data.activatedMedium.details.startsWith('Documents files: 18.00 GB.'), `${name}: Enter reveals medium-tile details`);
  ok(data.activatedSmall.details.startsWith('Images files: 8.00 GB.'), `${name}: Enter reveals small-tile details`);
  ok(data.activatedMedium.target === 'D:/Projects' && data.activatedSmall.target === 'D:/Projects', `${name}: activation preserves typed input`);
  ok(data.longName.measured.label.textOverflow === 'ellipsis', `${name}: long treemap label uses ellipsis`);
  ok(data.longName.details.startsWith('ExtraordinarilyLongCategoryName files: 24.00 GB.'), `${name}: long category remains available in details`);
  if (name.startsWith('phone')) {
    ok(data.longName.documentWidth === 396 && data.longName.viewportWidth === 375, `${name}: known separate category-list overflow is recorded, not hidden`);
    ok(data.longName.categoryBarsScrollWidth > data.longName.categoryBarsClientWidth, `${name}: parked overflow is isolated to the category list`);
  } else {
    ok(data.longName.documentWidth <= data.longName.viewportWidth, `${name}: long-name desktop fixture has no page overflow`);
  }
  ok(data.empty.tileCount === 0, `${name}: empty scan renders no tiles`);
  ok(data.empty.details.includes('No storage categories'), `${name}: empty scan explains missing tiles`);
  ok(data.empty.categoryBars.includes('No category data'), `${name}: empty scan explains missing category bars`);
  ok(data.empty.documentWidth <= data.empty.viewportWidth, `${name}: empty state has no page overflow`);
  console.log(`PASS ${name}: settled browser evidence validated`);
}
for (const image of ['desktop-after-light.png', 'desktop-after-dark.png', 'phone-after-light.png', 'phone-after-dark.png', 'desktop-after-light-focus.png']) {
  ok(fs.statSync(path.join(dir, image)).size > 1000, `${image}: final screenshot exists and is nonempty`);
}
console.log(`Evidence validation: ${checks} checks passed; the synthetic phone category-list overflow remains explicitly parked.`);
