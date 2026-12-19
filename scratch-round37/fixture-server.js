// Round-37 fixture: real app.html/app.css plus a selectable app.js and an
// in-memory API returning a full nine-category scan in the live backend's
// own order (cleaner.py CATEGORIES). Verifies that category bar icons pair
// with category names, not payload positions. No real backend, disk scan,
// cleanup, Recycle Bin operation or user file is touched.
const http = require('http');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const port = Number(process.env.EATUP_FIXTURE_PORT || 4342);
// Which app.js to serve at /static/app.js: the pre-fix copy or the fixed one.
const appJsOverride = process.env.EATUP_APP_JS || '';
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function json(response, status, payload) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(payload));
}

// A normal non-zero scan with every live-backend category present, in the
// backend's serialization order.
const scanResults = {
  drive: 'D:/Projects',
  total_used_gb: 136.5,
  total_space_gb: 476.9,
  utilization_percent: 28.6,
  files_scanned: 42,
  large_files_count: 1,
  duplicate_groups: 0,
  duplicate_gb: 0,
  temp_files_count: 2,
  temp_gb: 2,
  cleanable_gb: 12.1,
  categories: {
    'Applications': 45,
    'Videos': 30,
    'Documents': 20,
    'Images': 15,
    'Music': 10,
    'Downloads': 8,
    'System': 6,
    'Temporary': 2,
    'Other': 0.5,
  },
  large_files: [{ path: 'D:/Projects/big.iso', size_gb: 3.5, age_days: 4 }],
};

http.createServer((request, response) => {
  const pathname = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname);
  if (pathname === '/api/v1/exclusions' && request.method === 'GET') {
    json(response, 200, { status: 'ok', paths: [] });
    return;
  }
  if (pathname === '/api/v1/scan/start' && request.method === 'POST') {
    json(response, 200, { scan_id: 'fixture-icons' });
    return;
  }
  if (pathname.startsWith('/api/v1/scan/status/')) {
    json(response, 200, { status: 'complete', files_scanned: 42, phase: 'done' });
    return;
  }
  if (pathname === '/api/v1/scan/results/fixture-icons') {
    json(response, 200, scanResults);
    return;
  }
  if (pathname === '/static/app.js' && appJsOverride) {
    fs.readFile(appJsOverride, (error, data) => {
      if (error) { response.writeHead(404); response.end('Not found'); return; }
      response.writeHead(200, { 'Content-Type': types['.js'], 'Cache-Control': 'no-store' });
      response.end(data);
    });
    return;
  }
  const relative = pathname === '/' ? '/app.html' : pathname;
  const file = path.resolve(root, `.${relative}`);
  if (!file.startsWith(`${root}${path.sep}`)) {
    response.writeHead(403);
    response.end('Forbidden');
    return;
  }
  fs.readFile(file, (error, data) => {
    if (error) {
      response.writeHead(404);
      response.end('Not found');
      return;
    }
    response.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    response.end(data);
  });
}).listen(port, '127.0.0.1', () => {
  console.log(`Fixture server on http://127.0.0.1:${port} serving app.js from ${appJsOverride || 'repo static/app.js'}`);
});
