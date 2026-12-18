// Временный статический сервер для локальной проверки прототипа (только для разработки).
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png' };
createServer((req, res) => {
  const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/+/, '') || 'tochno-prototype.html';
  const p = normalize(join(here, rel));
  if (!existsSync(p) || !p.startsWith(here)) { res.writeHead(404); res.end('not found'); return; }
  res.writeHead(200, { 'content-type': types[p.slice(p.lastIndexOf('.'))] || 'application/octet-stream' });
  res.end(readFileSync(p));
}).listen(8124, '127.0.0.1', () => console.log('serving on http://127.0.0.1:8124'));
