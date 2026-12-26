import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { extname, join } from 'node:path';

const types = { '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png' };
createServer((req, res) => {
  const name = req.url === '/' ? 'gallery.html' : req.url.slice(1);
  try {
    res.writeHead(200, { 'content-type': types[extname(name)] ?? 'text/plain' });
    res.end(readFileSync(join(import.meta.dirname, name)));
  } catch {
    res.writeHead(404).end('not found');
  }
}).listen(8123);
console.log('http://127.0.0.1:8123/gallery.html');
