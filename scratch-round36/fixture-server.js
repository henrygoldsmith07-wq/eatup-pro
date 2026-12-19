// Round-36 fixture: real app.html/app.js/app.css plus an in-memory API that
// returns a fully zeroed scan (empty folder). Verifies honest zero display
// and empty-state messages. No real backend, disk scan, or user file is touched.
const http = require('http');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const port = 4341;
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

// A fully zeroed but valid scan: an empty folder.
const zeroScanResults = {
  drive: 'D:/Empty',
  total_used_gb: 0,
  total_space_gb: 0,
  utilization_percent: 0,
  files_scanned: 0,
  large_files_count: 0,
  duplicate_groups: 0,
  duplicate_gb: 0,
  temp_files_count: 0,
  temp_gb: 0,
  cleanable_gb: 0,
  categories: {},
  large_files: [],
};

// A normal non-zero scan for comparison.
const normalScanResults = {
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

let scanCount = 0;

http.createServer((request, response) => {
  const pathname = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname);
  if (pathname === '/api/v1/exclusions' && request.method === 'GET') {
    json(response, 200, { status: 'ok', paths: [] });
    return;
  }
  if (pathname === '/api/v1/scan/start' && request.method === 'POST') {
    scanCount += 1;
    const id = scanCount === 1 ? 'fixture-zero' : 'fixture-normal';
    json(response, 200, { scan_id: id });
    return;
  }
  if (pathname.startsWith('/api/v1/scan/status/')) {
    json(response, 200, { status: 'complete', files_scanned: 0, phase: 'done' });
    return;
  }
  if (pathname === '/api/v1/scan/results/fixture-zero') {
    json(response, 200, zeroScanResults);
    return;
  }
  if (pathname === '/api/v1/scan/results/fixture-normal') {
    json(response, 200, normalScanResults);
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
    response.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
    response.end(data);
  });
}).listen(port, '127.0.0.1', () => {
  console.log(`Fixture server on http://127.0.0.1:${port}`);
});
