const http = require('http');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const port = 4339;
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};
let paths = ['C:\\keep', 'D:\\important folder'];

function json(response, status, payload) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(payload));
}

http.createServer((request, response) => {
  const pathname = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname);
  if (pathname === '/api/v1/exclusions' && request.method === 'GET') {
    json(response, 200, { status: 'ok', paths });
    return;
  }
  if (pathname === '/api/v1/exclusions/add' && request.method === 'POST') {
    let body = '';
    request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      const input = JSON.parse(body || '{}');
      if (input.path && !paths.includes(input.path)) paths.push(input.path);
      json(response, 200, { status: 'protected', path: input.path, paths });
    });
    return;
  }
  if (pathname === '/api/v1/exclusions/remove' && request.method === 'POST') {
    let body = '';
    request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      const input = JSON.parse(body || '{}');
      paths = paths.filter(item => item !== input.path);
      json(response, 200, { status: 'unprotected', path: input.path, paths });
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
}).listen(port, '127.0.0.1', () => console.log(`fixture server ready on ${port}`));
