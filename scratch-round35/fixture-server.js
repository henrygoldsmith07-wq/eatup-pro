// Round-35 fixture: real app.html/app.js/app.css plus an in-memory API with a
// genuine deep unbroken path in the cleanup preview. No real backend, disk
// scan, or user file is touched.
const http = require('http');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const port = 4340;
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

// 125-character unbroken token: a realistic deep node_modules path with no
// spaces, the kind a real scan returns from a developer machine.
const LONG_PATH = 'C:\\Users\\rober\\Projects\\eatup-pro\\node_modules\\@typescript-eslint\\typescript-estree\\node_modules\\typescript\\lib\\typescript.js';

function json(response, status, payload) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(payload));
}

const scanResults = {
  drive: 'C:',
  total_used_gb: 197.5,
  total_space_gb: 476.9,
  utilization_percent: 41.4,
  files_scanned: 42,
  large_files_count: 1,
  duplicate_groups: 0,
  duplicate_gb: 0,
  temp_files_count: 2,
  temp_gb: 2,
  cleanable_gb: 2,
  categories: { 'Temporary Files': 2, Documents: 10 },
  large_files: [{ path: 'C:\\big\\file.bin', size_gb: 1.5, age_days: 30 }],
};

http.createServer((request, response) => {
  const pathname = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname);
  if (pathname === '/api/v1/exclusions' && request.method === 'GET') {
    json(response, 200, { status: 'ok', paths: [] });
    return;
  }
  if (pathname === '/api/v1/scan/start' && request.method === 'POST') {
    json(response, 200, { scan_id: 'fixture-scan-1' });
    return;
  }
  if (pathname === '/api/v1/scan/status/fixture-scan-1' && request.method === 'GET') {
    json(response, 200, { status: 'complete', files_scanned: 42, phase: 'done' });
    return;
  }
  if (pathname === '/api/v1/scan/results/fixture-scan-1' && request.method === 'GET') {
    json(response, 200, scanResults);
    return;
  }
  if (pathname === '/api/v1/cleanup/preview' && request.method === 'POST') {
    json(response, 200, {
      status: 'preview',
      preview_id: 'fixture-preview-temp',
      files_deleted: 2,
      space_freed_bytes: 2 * 1024 ** 3,
      intended_actions: [LONG_PATH, 'C:\\temp\\short.tmp'],
      skips: [],
      adapter_failures: [],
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
    response.writeHead(200, {
      'Content-Type': types[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    response.end(data);
  });
}).listen(port, '127.0.0.1', () => console.log(`round-35 fixture ready on ${port}; long path length ${LONG_PATH.length}`));
