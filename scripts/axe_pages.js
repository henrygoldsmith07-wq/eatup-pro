// Self-contained axe-core gate: serves the repo root with stubbed /api/v1 JSON
// responses, opens each page in light and dark at phone width, checks the page
// identity (HTTP 200 and the expected <h1> text so a 404 page can never pass
// as the real page), then runs axe-core. Exits 0 when clean, 1 on any
// violation, identity mismatch or page error, 2 when playwright or axe-core is
// not resolvable (set NODE_PATH to a folder that has both).
const http = require('http');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');

const PAGES = [
  { file: 'index.html', expect: "See what's" },
  { file: 'app.html', expect: 'Storage Overview' },
  { file: 'features.html', expect: 'Storage map' },
  { file: 'analytics_dashboard.html', expect: 'EatUp' },
];

const SCANS = [
  { timestamp: '2026-11-01T10:00:00', total_used_gb: 180.2 },
  { timestamp: '2026-11-15T10:00:00', total_used_gb: 184.0 },
  { timestamp: '2026-12-01T10:00:00', total_used_gb: 189.4 },
  { timestamp: '2026-12-12T10:00:00', total_used_gb: 193.1 },
  { timestamp: '2026-12-23T10:00:00', total_used_gb: 197.5 },
];
const API = {
  '/api/v1/usage/stats': { used_gb: 197.5 },
  '/api/v1/analytics/statistics': { total_space_freed_mb: 4096, total_scans: 12 },
  '/api/v1/analytics/trends': { data_points: 5, daily_growth_mb: 120.5 },
  '/api/v1/analytics/scans': { scans: SCANS },
  '/api/v1/analytics/cleanup-history': {
    cleanups: [
      { timestamp: '2026-12-23T09:12:00', type: 'smart', files_deleted: 14, space_freed_mb: 512, success: true },
      { timestamp: '2026-12-20T18:40:00', type: 'temp', files_deleted: 6, space_freed_mb: 128, success: false },
      { timestamp: '2026-12-18T08:05:00', type: 'large', files_deleted: 2, space_freed_mb: 2048, success: true },
    ],
  },
  '/api/v1/ai/prediction': {
    available: true, predicted_full_date: '2027-03-14', data_points: 5,
    trend_direction: 'increasing', average_daily_growth_mb: 120.5,
  },
  '/api/v1/scan/latest': {
    files_scanned: 48213, cleanable_gb: 12.4, duplicate_groups: 7,
    categories: { Applications: 89, Videos: 47, Documents: 31 },
  },
  '/api/v1/exclusions': { status: 'ok', paths: ['C:\\Users\\me\\Documents\\keep'] },
};

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname.indexOf('/api/') === 0) {
    const data = API[url.pathname];
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(data || {}));
    return;
  }
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/') rel = '/index.html';
  const file = path.join(root, rel);
  if (file.indexOf(root) !== 0 || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('not found');
    return;
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});

let chromium, axePath;
try {
  chromium = require('playwright').chromium;
  axePath = require.resolve('axe-core/axe.min.js');
} catch (e) {
  console.log('SKIP axe: playwright/axe-core not resolvable (' + String(e.message).split('\n')[0] + ')');
  process.exit(2);
}

(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const browser = await chromium.launch();
  let checks = 0, failures = 0;
  for (const mode of ['light', 'dark']) {
    for (const p of PAGES) {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: mode, isMobile: true, hasTouch: true });
      await ctx.addInitScript((m) => { try { localStorage.setItem('theme', m); } catch (e) {} }, mode);
      const page = await ctx.newPage();
      const pageErrors = [];
      page.on('pageerror', e => pageErrors.push(String(e).slice(0, 80)));
      const resp = await page.goto('http://127.0.0.1:' + port + '/' + p.file, { waitUntil: 'networkidle', timeout: 30000 });
      await page.waitForTimeout(1000);
      const status = resp ? resp.status() : 0;
      const h1 = await page.evaluate(() => { const el = document.querySelector('h1'); return el ? el.textContent.trim() : ''; });
      checks++;
      if (status !== 200 || h1.indexOf(p.expect) < 0) {
        failures++;
        console.log('FAIL identity ' + p.file + ' ' + mode + ' status=' + status + ' h1=' + JSON.stringify(h1.slice(0, 40)));
      }
      await page.addScriptTag({ path: axePath });
      const run = async (label) => {
        const res = await page.evaluate(async () => await axe.run(document, {
          resultTypes: ['violations'],
          runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] },
        }));
        const violations = res.violations || [];
        checks++;
        if (violations.length) {
          failures++;
          console.log('FAIL axe ' + p.file + ' ' + mode + ' ' + label + ' violations=' + violations.length);
          for (const v of violations) {
            console.log('   - ' + v.id + ' ' + v.impact + ' nodes=' + v.nodes.length + ' | ' + v.nodes.slice(0, 2).map(n => n.target.join(' ')).join(' ; ').slice(0, 140));
          }
        } else {
          console.log('ok   axe ' + p.file + ' ' + mode + ' ' + label);
        }
      };
      await run('page');
      if (p.file === 'app.html') {
        const skip = await page.$('[data-action="onb-skip"]');
        if (skip) {
          await skip.click().catch(() => {});
          await page.waitForTimeout(600);
          await run('after-onboarding-skip');
        }
      }
      if (pageErrors.length) {
        failures++;
        console.log('FAIL pageerror ' + p.file + ' ' + mode + ' ' + pageErrors.slice(0, 2).join(' | '));
      }
      await ctx.close();
    }
  }
  await browser.close();
  server.close();
  console.log('axe gate: ' + checks + ' checks, ' + failures + ' failures');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('axe gate fatal', e); process.exit(1); });

