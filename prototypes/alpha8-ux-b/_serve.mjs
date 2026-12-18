// Временный статический сервер для проверки прототипа (только для разработки).
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png' };
createServer((req, res) => {
  const p = join(here, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!existsSync(p) || !p.startsWith(here)) { res.writeHead(404); res.end('not found'); return; }
  res.writeHead(200, { 'content-type': types[p.slice(p.lastIndexOf('.'))] || 'application/octet-stream' });
  res.end(readFileSync(p));
}).listen(8123, '127.0.0.1', () => console.log('serving on http://127.0.0.1:8123'));