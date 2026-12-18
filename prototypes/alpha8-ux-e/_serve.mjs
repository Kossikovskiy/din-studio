// ALPHA8-UX-E · Локальный сервер для изолированной проверки прототипа.
// Запуск: node _serve.mjs → http://127.0.0.1:8125/tochno-e-prototype.html
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const port = 8125;

createServer((req, res) => {
  try {
    const path = req.url === '/' ? '/tochno-e-prototype.html' : req.url.split('?')[0];
    const file = readFileSync(join(here, path));
    res.writeHead(200, { 'Content-Type': path.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/octet-stream' });
    res.end(file);
  } catch {
    res.writeHead(404); res.end('not found');
  }
}).listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}/tochno-e-prototype.html`));
