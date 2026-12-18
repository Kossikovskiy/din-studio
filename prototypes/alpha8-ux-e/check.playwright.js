// Временный скрипт проверки прототипа ALPHA8-UX-E (Playwright, Chromium).
async (page) => {
  const out = { errors: [], warnings: [], metrics: {}, steps: [], screenshots: [] };
  page.on('console', m => {
    if (m.type() === 'error') out.errors.push(m.text());
    if (m.type() === 'warning') out.warnings.push(m.text());
  });
  page.on('pageerror', e => out.errors.push('pageerror: ' + e.message));

  const dir = 'C:/Users/Михаил/.codex/worktrees/alpha8-ux-e-visual-redesign/prototypes/alpha8-ux-e/screenshots';
  const shot = async (name) => {
    await page.screenshot({ path: dir + '/' + name });
    out.screenshots.push(name);
  };

  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('http://127.0.0.1:8125/tochno-e-prototype.html', { waitUntil: 'load' });
  await page.waitForSelector('.app');
  await page.waitForTimeout(400);

  out.metrics['load-1920-e1'] = await page.evaluate(() => ({
    scrollW: document.documentElement.scrollWidth,
    clientW: document.documentElement.clientWidth,
    resources: performance.getEntriesByType('resource').length,
    devs: document.querySelectorAll('svg .dev').length,
    rails: document.querySelectorAll('.rail-name').length,
    wires: document.querySelectorAll('.wire-layer line, .wire-layer path').length,
    treeNodes: document.querySelectorAll('.t-node').length,
  }));
  await shot('e1-panel-1920x1080.png');

  // Вариант E2
  await page.click('[data-variant="e2"]');
  await page.waitForTimeout(300);
  await shot('e2-panel-1920x1080.png');

  // Компактный режим
  await page.click('[data-density="compact"]');
  await page.waitForTimeout(300);
  await shot('e2-compact-1920x1080.png');
  out.metrics['compact-1920'] = await page.evaluate(() => ({
    row: getComputedStyle(document.documentElement).getPropertyValue('--row').trim(),
    fs: getComputedStyle(document.documentElement).getPropertyValue('--fs').trim(),
  }));
  await page.click('[data-density="standard"]');
  await page.waitForTimeout(200);

  // Палитра поиска
  await page.keyboard.press('Control+k');
  await page.waitForTimeout(250);
  await page.keyboard.type('QF1');
  await page.waitForTimeout(250);
  await shot('e2-palette-1920x1080.png');
  out.steps.push('palette');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);

  // Контекстное меню аппарата
  await page.locator('svg .dev').nth(3).click({ button: 'right' });
  await page.waitForTimeout(250);
  out.steps.push('ctx-menu-visible:' + (await page.locator('.ctx-menu').count()));
  await shot('e2-ctxmenu-1920x1080.png');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);

  // Диалог «О прототипе»
  await page.click('[data-action="about"]');
  await page.waitForTimeout(250);
  await shot('e2-dialog-1920x1080.png');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);

  // Библиотека
  await page.click('[data-module="library"]');
  await page.waitForTimeout(400);
  out.metrics['library-cards'] = await page.locator('.lib-card').count();
  await shot('e2-library-1920x1080.png');

  // UI-кит
  await page.click('[data-module="uikit"]');
  await page.waitForTimeout(400);
  await shot('e2-uikit-1920x1080.png');

  // Документация
  await page.click('[data-module="documentation"]');
  await page.waitForTimeout(400);
  out.metrics['docs-rows'] = await page.locator('.spec tbody tr').count();
  await shot('e2-docs-1920x1080.png');

  // Щитовая + зум «по ширине»
  await page.click('[data-module="panel"]');
  await page.waitForTimeout(300);
  await page.click('[data-fit]');
  await page.waitForTimeout(300);
  out.metrics['fit-zoom'] = await page.evaluate(() => document.querySelector('.tool-btn.zoom-val').textContent.trim());
  await shot('e2-panel-fit-1920x1080.png');
  await page.click('[data-zoom="reset"]');

  // 1366×768: E1 и E2
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.waitForTimeout(400);
  await page.click('[data-variant="e1"]');
  await page.waitForTimeout(250);
  out.metrics['load-1366-e1'] = await page.evaluate(() => ({
    scrollW: document.documentElement.scrollWidth,
    clientW: document.documentElement.clientWidth,
  }));
  await shot('e1-panel-1366x768.png');
  await page.click('[data-variant="e2"]');
  await page.waitForTimeout(250);
  await shot('e2-panel-1366x768.png');

  // Выбор аппарата в дереве → инспектор
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.waitForTimeout(300);
  const devNode = page.locator('.t-node[data-tree-node="dev"]').first();
  await devNode.click();
  await page.waitForTimeout(250);
  out.steps.push('inspector-title:' + (await page.locator('.insp-title').first().textContent()).trim().slice(0, 60));

  // Редактирование свойства (имя аппарата)
  const nameInput = page.locator('[data-insp="name"]');
  if (await nameInput.count()) {
    await nameInput.fill('Г1 · свет, коридор (ред.)');
    await nameInput.press('Enter');
    await page.waitForTimeout(200);
    out.steps.push('rename-ok');
  }

  // Слои: скрыть сетку и проводники
  await page.click('[data-insp-tab="layers"]');
  await page.waitForTimeout(200);
  await page.locator('[data-layer="grid"]').uncheck();
  await page.waitForTimeout(200);
  out.steps.push('grid-hidden:' + await page.evaluate(() => document.getElementById('canvasWrap').classList.contains('hide-grid')));
  await page.locator('[data-layer="grid"]').check();

  out.resources = await page.evaluate(() => performance.getEntriesByType('resource').map(r => r.name));
  return out;
}
