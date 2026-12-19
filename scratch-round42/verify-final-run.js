await evaluate(() => localStorage.removeItem('theme'));
await navigate('http://127.0.0.1:4880/');
await waitFor('Storage Overview');
const initial = await evaluate(async () => {
  const parse = value => (value.match(/[0-9.]+/g) || []).map(Number);
  const luminance = rgb => {
    const c = rgb.slice(0, 3).map(v => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const ratio = (a, b) => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const within = (el, rect) => {
    const r = el.getBoundingClientRect();
    return r.left >= rect.left - 1 && r.right <= rect.right + 1 && r.top >= rect.top - 1 && r.bottom <= rect.bottom + 1;
  };
  window.__round42Measure = tile => {
    const label = tile.querySelector('.treemap-label');
    const size = tile.children[1];
    const ts = getComputedStyle(tile), ls = getComputedStyle(label), ss = getComputedStyle(size);
    const rect = tile.getBoundingClientRect();
    const labelVisible = ls.display !== 'none' && Number(ls.opacity) > 0.01;
    const sizeVisible = ss.display !== 'none' && Number(ss.opacity) > 0.01;
    const background = parse(ts.backgroundColor);
    return {
      name: tile.getAttribute('aria-label'), title: tile.title,
      width: rect.width, height: rect.height, background: ts.backgroundColor, tileOpacity: ts.opacity,
      containerType: ts.containerType, outlineColor: ts.outlineColor, outlineWidth: ts.outlineWidth,
      outlineRatio: ratio(parse(ts.outlineColor), background),
      label: { display: ls.display, opacity: ls.opacity, color: ls.color, fontSize: ls.fontSize, textOverflow: ls.textOverflow, visible: labelVisible, ratio: labelVisible && Number(ts.opacity) === 1 ? ratio(parse(ls.color), background) : null, withinTile: !labelVisible || within(label, rect), clientWidth: label.clientWidth, scrollWidth: label.scrollWidth, clientHeight: label.clientHeight, scrollHeight: label.scrollHeight, text: label.textContent.trim() },
      size: { display: ss.display, opacity: ss.opacity, color: ss.color, fontSize: ss.fontSize, visible: sizeVisible, ratio: sizeVisible && Number(ts.opacity) === 1 ? ratio(parse(ss.color), background) : null, withinTile: !sizeVisible || within(size, rect), clientWidth: size.clientWidth, scrollWidth: size.scrollWidth, clientHeight: size.clientHeight, scrollHeight: size.scrollHeight, text: size.textContent.trim() }
    };
  };
  const payload = {
    drive: 'D:/Projects', scan_id: 'round42-final', scan_date: '2026-12-19T04:00:00Z',
    total_used_gb: 102.5, total_space_gb: 256, utilization_percent: 40.04,
    categories: { Applications: 45, Videos: 24, Documents: 18, Images: 8, Music: 3, Downloads: 1, System: 1, Temporary: 2, Other: 0.5 },
    files_scanned: 100, large_files_count: 0, large_files: [], duplicate_groups: 0,
    duplicate_gb: 0, temp_files_count: 0, temp_gb: 0, cleanable_gb: 0
  };
  document.getElementById('scanTarget').value = 'D:/Projects';
  await displayScanResults(payload, 'round42-final');
  await new Promise(resolve => setTimeout(resolve, 500));
  const map = document.getElementById('storageMap');
  map.scrollIntoView({ block: 'center' });
  await new Promise(resolve => setTimeout(resolve, 200));
  const tiles = [...map.children].map(tile => window.__round42Measure(tile));
  return {
    fixture: 'Controlled in-memory scan data on the real local page and external stylesheet; no backend, user files or Recycle Bin operation',
    prototypeStylePresent: !!document.getElementById('round42-prototype'),
    viewport: { width: innerWidth, height: innerHeight },
    document: { width: document.documentElement.scrollWidth, bodyWidth: document.body.scrollWidth },
    theme: document.documentElement.className,
    reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
    target: document.getElementById('scanTarget').value,
    details: document.getElementById('categoryDetails').textContent,
    map: { width: map.getBoundingClientRect().width, height: map.getBoundingClientRect().height, scrollWidth: map.scrollWidth, scrollHeight: map.scrollHeight, rows: getComputedStyle(map).gridTemplateRows },
    tiles,
    visibleTextWithinTiles: tiles.every(tile => tile.label.withinTile && tile.size.withinTile)
  };
});
const hovers = [];
for (const index of [1, 2, 3, 4]) {
  await hover('#storageDriveHeading');
  await sleep(200);
  await hover(`#storageMap .treemap-item:nth-child(${index})`);
  await sleep(800);
  hovers.push(await evaluate(`(() => {
    const tile = document.querySelector('#storageMap .treemap-item:nth-child(${index})');
    return { index: ${index}, hover: tile.matches(':hover'), focusVisible: tile.matches(':focus-visible'), ...window.__round42Measure(tile) };
  })()`));
}
await hover('#storageDriveHeading');
await press('Tab');
const focusMedium = await evaluate(async () => {
  const tile = document.querySelector('#storageMap .treemap-item:nth-child(3)');
  tile.focus();
  await new Promise(resolve => setTimeout(resolve, 800));
  return { focusVisible: tile.matches(':focus-visible'), ...window.__round42Measure(tile) };
});
await press('Enter');
const activatedMedium = await evaluate(() => ({ details: document.getElementById('categoryDetails').textContent, target: document.getElementById('scanTarget').value }));
const focusSmall = await evaluate(async () => {
  const tile = document.querySelector('#storageMap .treemap-item:nth-child(4)');
  tile.focus();
  await new Promise(resolve => setTimeout(resolve, 800));
  return { focusVisible: tile.matches(':focus-visible'), ...window.__round42Measure(tile) };
});
await press('Enter');
const activatedSmall = await evaluate(() => ({ details: document.getElementById('categoryDetails').textContent, target: document.getElementById('scanTarget').value }));
const longName = await evaluate(async () => {
  await displayScanResults({
    drive: 'D:/Projects', scan_id: 'round42-long-final', scan_date: '2026-12-19T04:00:00Z',
    total_used_gb: 87, total_space_gb: 256, utilization_percent: 33.98,
    categories: { Applications: 45, ExtraordinarilyLongCategoryName: 24, Documents: 18 },
    files_scanned: 100, large_files_count: 0, large_files: [], duplicate_groups: 0,
    duplicate_gb: 0, temp_files_count: 0, temp_gb: 0, cleanable_gb: 0
  }, 'round42-long-final');
  await new Promise(resolve => setTimeout(resolve, 300));
  const tile = document.querySelector('#storageMap .treemap-item:nth-child(2)');
  tile.onclick();
  const measured = window.__round42Measure(tile);
  return { measured, details: document.getElementById('categoryDetails').textContent, documentWidth: document.documentElement.scrollWidth, viewportWidth: innerWidth, categoryBarsScrollWidth: document.getElementById('categoryBars').scrollWidth, categoryBarsClientWidth: document.getElementById('categoryBars').clientWidth };
});
const empty = await evaluate(async () => {
  await displayScanResults({
    drive: 'D:/Empty', scan_id: 'round42-empty-final', scan_date: '2026-12-19T04:00:00Z',
    total_used_gb: 0, total_space_gb: 0, utilization_percent: 0, categories: {},
    files_scanned: 0, large_files_count: 0, large_files: [], duplicate_groups: 0,
    duplicate_gb: 0, temp_files_count: 0, temp_gb: 0, cleanable_gb: 0
  }, 'round42-empty-final');
  await new Promise(resolve => setTimeout(resolve, 300));
  const map = document.getElementById('storageMap');
  return { tileCount: map.children.length, details: document.getElementById('categoryDetails').textContent, categoryBars: document.getElementById('categoryBars').textContent.trim(), target: document.getElementById('scanTarget').value, documentWidth: document.documentElement.scrollWidth, viewportWidth: innerWidth };
});
return { initial, hovers, focusMedium, activatedMedium, focusSmall, activatedSmall, longName, empty };
