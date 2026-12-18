// ALPHA8-UX-C · Сборка автономного HTML из исходников src/.
// Запуск: node build.mjs (из каталога prototypes/alpha8-ux-c)
// Без внешних зависимостей: конкатенация CSS и JS в шаблон.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, 'src');

const template = readFileSync(join(src, 'index.template.html'), 'utf8');
const css = readFileSync(join(src, 'styles.css'), 'utf8');
const jsFiles = ['data.js', 'icons.js', 'views-base.js', 'views-modules.js', 'views-extra.js', 'app-core.js', 'app-ui.js'];
const js = jsFiles
  .map(f => `/* ===== ${f} ===== */\n` + readFileSync(join(src, f), 'utf8'))
  .join('\n');

const out = template
  .replace('/*@CSS*/', () => css)
  .replace('/*@JS*/', () => js);

const target = join(here, 'tochno-prototype.html');
writeFileSync(target, out, 'utf8');
console.log(`Собрано: ${target} (${(out.length / 1024).toFixed(1)} КБ)`);
