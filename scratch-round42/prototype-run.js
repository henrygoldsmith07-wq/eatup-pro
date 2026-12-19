await navigate('http://127.0.0.1:4880/');
await waitFor('Storage Overview');
const initial = await evaluate(async () => {
  const payload = {
    drive: 'D:/Projects', scan_id: 'round42-prototype', scan_date: '2026-12-19T03:57:00Z',
    total_used_gb: 102.5, total_space_gb: 256, utilization_percent: 40.04,
    categories: { Applications: 45, Videos: 24, Documents: 18, Images: 8, Music: 3, Downloads: 1, System: 1, Temporary: 2, Other: 0.5 },
    files_scanned: 100, large_files_count: 0, large_files: [], duplicate_groups: 0,
    duplicate_gb: 0, temp_files_count: 0, temp_gb: 0, cleanable_gb: 0
  };
  document.getElementById('scanTarget').value = 'D:/Projects';
  await displayScanResults(payload, 'round42-prototype');
  const style = document.createElement('style');
  style.id = 'round42-prototype';
  style.textContent = [
    '#storageMap .treemap-item { container-type: size; }',
    '#storageMap .treemap-item:hover { opacity: 1; }',
    '#storageMap .treemap-item:focus-visible { outline-color: #000000; }',
    '#storageMap .treemap-label { display: block; inset: 50% 0 auto 0; transform: translateY(-50%); height: 20px; line-height: 20px; padding: 0 .25rem; text-align: center; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: #000000; }',
    '#storageMap .treemap-item > div:last-child { color: #000000; opacity: 1; }',
    '#storageMap .treemap-item:hover > div:last-child,',
    '#storageMap .treemap-item:focus-visible > div:last-child { opacity: 0; }',
    '@container (max-width: 119px), (max-height: 23px) {',
    '#storageMap .treemap-label,',
    '#storageMap .treemap-item > div:last-child { display: none; }',
    '}'
  ].join(' ');
  document.head.appendChild(style);
  await new Promise(resolve => setTimeout(resolve, 500));
  const map = document.getElementById('storageMap');
  return {
    map: { width: map.getBoundingClientRect().width, height: map.getBoundingClientRect().height, scrollWidth: map.scrollWidth, scrollHeight: map.scrollHeight, rows: getComputedStyle(map).gridTemplateRows },
    viewport: { width: innerWidth, height: innerHeight },
    document: { width: document.documentElement.scrollWidth, bodyWidth: document.body.scrollWidth },
    target: document.getElementById('scanTarget').value,
    tiles: [...map.children].map((tile, index) => {
      const label = tile.querySelector('.treemap-label');
      const size = tile.children[1];
      const rect = tile.getBoundingClientRect();
      return { index, name: tile.getAttribute('aria-label'), width: rect.width, height: rect.height, labelDisplay: getComputedStyle(label).display, labelColor: getComputedStyle(label).color, sizeDisplay: getComputedStyle(size).display, sizeColor: getComputedStyle(size).color, sizeOpacity: getComputedStyle(size).opacity };
    })
  };
});
await hover('#storageMap .treemap-item:nth-child(3)');
await sleep(400);
const hovered = await evaluate(() => {
  const tile = document.querySelector('#storageMap .treemap-item:nth-child(3)');
  const label = tile.querySelector('.treemap-label');
  const size = tile.children[1];
  return { tileOpacity: getComputedStyle(tile).opacity, labelOpacity: getComputedStyle(label).opacity, labelColor: getComputedStyle(label).color, labelDisplay: getComputedStyle(label).display, labelHeight: label.getBoundingClientRect().height, sizeOpacity: getComputedStyle(size).opacity, sizeDisplay: getComputedStyle(size).display, background: getComputedStyle(tile).backgroundColor };
});
await hover('#storageDriveHeading');
await press('Tab');
const focused = await evaluate(async () => {
  const tile = document.querySelector('#storageMap .treemap-item:nth-child(4)');
  tile.focus();
  await new Promise(resolve => setTimeout(resolve, 400));
  const label = tile.querySelector('.treemap-label');
  const size = tile.children[1];
  return { focusVisible: tile.matches(':focus-visible'), outlineColor: getComputedStyle(tile).outlineColor, outlineWidth: getComputedStyle(tile).outlineWidth, labelOpacity: getComputedStyle(label).opacity, labelDisplay: getComputedStyle(label).display, labelColor: getComputedStyle(label).color, sizeOpacity: getComputedStyle(size).opacity, sizeDisplay: getComputedStyle(size).display, details: document.getElementById('categoryDetails').textContent };
});
await press('Enter');
const activated = await evaluate(() => ({ details: document.getElementById('categoryDetails').textContent, target: document.getElementById('scanTarget').value }));
const longName = await evaluate(async () => {
  await displayScanResults({
    drive: 'D:/Projects', scan_id: 'round42-long', scan_date: '2026-12-19T03:57:00Z',
    total_used_gb: 87, total_space_gb: 256, utilization_percent: 33.98,
    categories: { Applications: 45, ExtraordinarilyLongCategoryName: 24, Documents: 18 },
    files_scanned: 100, large_files_count: 0, large_files: [], duplicate_groups: 0,
    duplicate_gb: 0, temp_files_count: 0, temp_gb: 0, cleanable_gb: 0
  }, 'round42-long');
  await new Promise(resolve => setTimeout(resolve, 400));
  const tile = document.querySelector('#storageMap .treemap-item:nth-child(2)');
  const label = tile.querySelector('.treemap-label');
  return { name: tile.getAttribute('aria-label'), tileWidth: tile.getBoundingClientRect().width, labelClientWidth: label.clientWidth, labelScrollWidth: label.scrollWidth, labelDisplay: getComputedStyle(label).display, textOverflow: getComputedStyle(label).textOverflow, whiteSpace: getComputedStyle(label).whiteSpace, documentWidth: document.documentElement.scrollWidth };
});
return { initial, hovered, focused, activated, longName };
