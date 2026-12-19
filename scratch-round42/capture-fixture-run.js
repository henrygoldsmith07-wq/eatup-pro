await evaluate(() => localStorage.removeItem('theme'));
await navigate('http://127.0.0.1:4880/');
await waitFor('Storage Overview');
const result = await evaluate(async () => {
  const payload = {
    drive: 'D:/Projects', scan_id: 'round42-capture', scan_date: '2026-12-19T04:00:00Z',
    total_used_gb: 102.5, total_space_gb: 256, utilization_percent: 40.04,
    categories: { Applications: 45, Videos: 24, Documents: 18, Images: 8, Music: 3, Downloads: 1, System: 1, Temporary: 2, Other: 0.5 },
    files_scanned: 100, large_files_count: 0, large_files: [], duplicate_groups: 0,
    duplicate_gb: 0, temp_files_count: 0, temp_gb: 0, cleanable_gb: 0
  };
  document.getElementById('scanTarget').value = 'D:/Projects';
  await displayScanResults(payload, 'round42-capture');
  await new Promise(resolve => setTimeout(resolve, 500));
  const map = document.getElementById('storageMap');
  map.scrollIntoView({ block: 'center' });
  await new Promise(resolve => setTimeout(resolve, 200));
  return {
    viewport: { width: innerWidth, height: innerHeight },
    document: { width: document.documentElement.scrollWidth, bodyWidth: document.body.scrollWidth },
    theme: document.documentElement.className,
    reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
    target: document.getElementById('scanTarget').value,
    map: { width: map.getBoundingClientRect().width, height: map.getBoundingClientRect().height, scrollWidth: map.scrollWidth, scrollHeight: map.scrollHeight },
    tiles: [...map.children].map((tile, index) => {
      const label = tile.querySelector('.treemap-label');
      const size = tile.children[1];
      const rect = tile.getBoundingClientRect();
      return { index, name: tile.getAttribute('aria-label'), width: rect.width, height: rect.height, labelDisplay: getComputedStyle(label).display, labelColor: getComputedStyle(label).color, labelOpacity: getComputedStyle(label).opacity, sizeDisplay: getComputedStyle(size).display, sizeColor: getComputedStyle(size).color, sizeOpacity: getComputedStyle(size).opacity };
    })
  };
});
return result;
