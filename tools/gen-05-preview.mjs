import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createMeanWellNdrResearchGenerator } from '../src/library/research/mean-well-ndr.ts';

const dir = new URL('../docs/fixtures/gen-05/', import.meta.url);

const esc = value => String(value).replace(/[&<>"']/g, ch =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

export function renderReviewFiles(fixtures = createMeanWellNdrResearchGenerator().generateAll()) {
  const cards = fixtures.map(f => {
    const { width, height, depth } = f.bodyMm;
    const blocks = f.terminalBlocks.map(block => `<div class="block"><b>${esc(block.id)}</b>`
      + block.pins.map(pin => `<span><small>${pin.number}</small> ${esc(pin.label)}</span>`).join('')
      + '</div>').join('\n');
    return `<article><p class="case">КОРПУС ${esc(f.caseId)}</p><h2>${esc(f.article)}</h2>
<p class="rating">${f.ratedOutput.vdc} В · ${f.ratedOutput.amperes} А · ${f.ratedOutput.watts} Вт</p>
<div class="drawing"><div class="shape" style="width:${width * 2}px;height:${height * 2}px">${f.envelopeSvg}</div></div>
<p class="size">${width} × ${height} × ${depth} мм</p><p class="bounds">Ш × В × Г · наружный габарит</p>
<div class="terminals">${blocks}</div></article>`;
  }).join('\n');
  return {
    'models.json': JSON.stringify(fixtures, null, 2) + '\n',
    'preview.html': `<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Точно · GEN-05 · NDR</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#edf2f5;color:#182735;font:16px/1.45 system-ui,sans-serif}
main{max-width:1320px;margin:auto;padding:40px 32px}.tag,.case{font-size:12px;letter-spacing:.12em;font-weight:700;color:#315d73}
h1{font-size:clamp(28px,4vw,47px);line-height:1.04;margin:10px 0 16px}
.intro{max-width:820px}.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,252px),1fr));gap:16px;margin:26px 0}
article{min-width:0;background:#fff;border:1px solid #cddbe3;border-radius:12px;padding:17px}
h2{font-size:22px;margin:2px 0}.case,.rating{margin:0}.rating,.bounds{color:#40586b}
.drawing{margin-top:16px;min-height:278px;display:grid;place-items:center;background:repeating-linear-gradient(90deg,transparent 0 15px,#dde7ee 15px 16px),repeating-linear-gradient(transparent 0 15px,#dde7ee 15px 16px);border:1px solid #dfe8ee;border-radius:7px}
.shape svg{width:100%;height:100%;display:block}
.size{font-size:15px;font-weight:700;margin:12px 0 0}.bounds{font-size:12px;margin:0 0 12px}
.terminals{border-top:1px solid #dfe8ee;padding-top:10px}
.block{display:flex;gap:4px;flex-wrap:wrap;font-size:12px;margin-bottom:6px;align-items:center}
.block b{margin-right:3px}.block span{padding:3px 4px;background:#edf4f8;border-radius:4px;white-space:nowrap}
small{font-size:10px;color:#40586b}.foot{padding:12px 15px;border-left:3px solid #937139;background:#fff8e9;font-size:14px}
@media(max-width:550px){main{padding:24px 16px}}
</style></head>
<body><main><p class="tag">ТОЧНО · ИССЛЕДОВАТЕЛЬСКИЙ СТЕНД GEN-05</p><h1>Mean Well NDR‑240 / NDR‑480</h1>
<p class="intro">Четыре подтверждённых артикула. Габариты показаны в едином масштабе друг к другу. Таблицы TB1/TB2 перечисляют номера по паспорту, а не физические места на рисунке.</p>
<section class="cards" aria-label="Четыре исследовательские модели">${cards}</section>
<p class="foot"><b>Не для выпуска.</b> Координаты контактов, монтажный базис и аппаратная ревизия не подтверждены. Нейтральный силуэт не является чертежом корпуса или схемой подключения.</p>
</main></body></html>
`,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args[0] !== undefined && args[0] !== '--check')) {
    throw new Error('Usage: node tools/gen-05-preview.mjs [--check]');
  }
  for (const [file, contents] of Object.entries(renderReviewFiles())) {
    const dest = new URL(file, dir);
    if (args[0] === '--check') {
      if (readFileSync(dest, 'utf8') !== contents) throw new Error(`Outdated GEN-05 fixture: ${file}`);
    } else writeFileSync(dest, contents, 'utf8');
  }
}
