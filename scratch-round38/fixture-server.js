// Round-38 fixture: real app.html/app.css plus selectable app.js/app.html and
// in-memory API responses for the result-state journey. No real backend, disk
// scan, cleanup, Recycle Bin operation or user file is touched.
const http = require('http');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const port = Number(process.env.EATUP_FIXTURE_PORT || 4343);
const appJsOverride = process.env.EATUP_APP_JS || '';
const appHtmlOverride = process.env.EATUP_APP_HTML || '';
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

function readOverride(response, file, contentType) {
  fs.readFile(file, (error, data) => {
    if (error) { response.writeHead(404); response.end('Not found'); return; }
    response.writeHead(200, { 'Content-Type': contentType, 'Cache-Control': 'no-store' });
    response.end(data);
  });
}

const scanResults = {
  drive: 'D:/Projects',
  scan_id: 'fixture-results',
  scan_date: '2026-12-19T03:00:00',
  total_used_gb: 10,
  total_space_gb: 100,
  utilization_percent: 10,
  files_scanned: 4,
  large_files_count: 1,
  large_files: [{ path: 'D:/Projects/big.iso', size_gb: 2, age_days: 4 }],
  duplicate_groups: 1,
  duplicate_gb: 1,
  temp_files_count: 1,
  temp_gb: 1,
  cleanable_gb: 3,
  categories: { Temporary: 1, Duplicates: 1, Other: 8 },
};

function previewFor(type) {
  return {
    status: 'preview',
    preview_id: `review-${type}`,
    cleanup_type: type,
    files_deleted: 1,
    space_freed_bytes: 1024 ** 3,
    intended_actions: [`C:/data/${type}.tmp`],
    skips: [],
    adapter_failures: [],
  };
}

function runFor(type) {
  const base = {
    status: 'success',
    cleanup_type: type,
    files_deleted: 1,
    space_freed_bytes: 1024 ** 3,
    space_freed_mb: 1024,
    intended_actions: [`C:/data/${type}.tmp`],
    skips: [],
    adapter_failures: [],
    errors: [],
    cleanup_id: `run-${type}`,
    timestamp: '2026-12-19T03:00:00',
  };
  if (type === 'temp') {
    // The reviewed file changed before the run: an honest zero outcome with
    // a skip, reachable through the normal enabled confirmation button.
    return { ...base, files_deleted: 0, space_freed_bytes: 0, space_freed_mb: 0,
      intended_actions: [], skips: [{ path: 'C:/data/temp.tmp', reason: 'candidate_modified' }] };
  }
  if (type === 'large') {
    // One moved file and one adapter failure: a partial-failure outcome.
    return { ...base, adapter_failures: [{ path: 'C:/data/locked.tmp', error: 'file is locked' }],
      errors: ['C:/data/locked.tmp: file is locked'] };
  }
  if (type === 'duplicates') {
    return { ...base, space_freed_bytes: 2 * 1024 ** 3, space_freed_mb: 2048 };
  }
  if (type === 'smart') {
    // A zero-byte file moved: distinct from moving nothing.
    return { ...base, space_freed_bytes: 0, space_freed_mb: 0 };
  }
  return base;
}

http.createServer((request, response) => {
  const pathname = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname);
  if (pathname === '/api/v1/exclusions' && request.method === 'GET') {
    json(response, 200, { status: 'ok', paths: [] });
    return;
  }
  if (pathname === '/api/v1/scan/start' && request.method === 'POST') {
    json(response, 200, { scan_id: 'fixture-results' });
    return;
  }
  if (pathname.startsWith('/api/v1/scan/status/')) {
    json(response, 200, { status: 'complete', files_scanned: 4, phase: 'done' });
    return;
  }
  if (pathname === '/api/v1/scan/results/fixture-results') {
    json(response, 200, scanResults);
    return;
  }
  if (pathname === '/api/v1/cleanup/preview' && request.method === 'POST') {
    let body = '';
    request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      const data = JSON.parse(body || '{}');
      json(response, 200, previewFor(data.type || 'smart'));
    });
    return;
  }
  if (pathname === '/api/v1/cleanup/run' && request.method === 'POST') {
    let body = '';
    request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      const data = JSON.parse(body || '{}');
      json(response, 200, runFor(data.type || 'smart'));
    });
    return;
  }
  if (pathname === '/static/app.js' && appJsOverride) {
    readOverride(response, appJsOverride, types['.js']);
    return;
  }
  if ((pathname === '/' || pathname === '/app.html') && appHtmlOverride) {
    readOverride(response, appHtmlOverride, types['.html']);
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
    if (error) { response.writeHead(404); response.end('Not found'); return; }
    response.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    response.end(data);
  });
}).listen(port, '127.0.0.1', () => {
  console.log(`Fixture server on http://127.0.0.1:${port} serving app.js from ${appJsOverride || 'repo static/app.js'} and app.html from ${appHtmlOverride || 'repo app.html'}`);
});
