// DIN-0022: рабочая раскладка редактора на 1366x768, 1024x600 и 900x600.
// Запуск после npm run build: node tools/workspace-layout-smoke.mjs
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const executablePath = process.env.CHROME_PATH || ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find(existsSync);
const browser = await chromium.launch({ executablePath, headless: true });
const url = new URL('../dist/index.html', import.meta.url).href;
const wide = { swapped: false, leftOpen: true, rightOpen: true, leftWidth: 470, rightWidth: 470 };
const errors = [];
const layoutKey = 'din-studio-pane-layout';
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const cap = width => clamp(Math.round(width * 0.26), 180, 470);

const paneWidth = (page, selector) => page.locator(selector).evaluate(el => Math.round(el.getBoundingClientRect().width));
const stored = page => page.evaluate(key => JSON.parse(localStorage.getItem(key) || 'null'), layoutKey);

async function dragPane(page, grip, pane, swapped, viewport) {
  const before = await paneWidth(page, pane);
  const direction = grip === '.left-grip' ? (swapped ? -1 : 1) : (swapped ? 1 : -1);
  const step = Math.min(60, Math.max(10, Math.floor((cap(viewport.width) - 180) / 2)));
  const delta = before - step >= 185 ? -step : step;
  const dx = delta / direction;
  const box = await page.locator(grip).boundingBox();
  assert.ok(box, `разделитель ${grip} не виден`);
  const x = box.x + box.width / 2, y = box.y + Math.min(30, box.height / 2);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + Math.round(dx / 2), y, { steps: 4 });
  const mid = await paneWidth(page, pane);
  await page.mouse.move(x + dx, y, { steps: 4 });
  await page.mouse.up();
  const after = await paneWidth(page, pane);
  const expected = clamp(before + delta, 180, cap(viewport.width));
  assert.notEqual(mid, before, `${grip}: панель не двигалась во время перетаскивания`);
  assert.equal(after, expected, `${grip}: показанная ширина ${after}, ожидалась ${expected}`);
  const field = grip === '.left-grip' ? 'leftWidth' : 'rightWidth';
  assert.equal((await stored(page))[field], expected, `${grip}: сохранённое поле ${field} расходится с показанной шириной`);
}

try {
  for (const viewport of [{ width: 1366, height: 768 }, { width: 1024, height: 600 }, { width: 900, height: 600 }]) {
    for (const saved of [null, wide]) {
      const page = await browser.newPage({ viewport });
      page.on('pageerror', error => errors.push(error.message));
      if (saved) await page.addInitScript(([key, value]) => localStorage.setItem(key, JSON.stringify(value)), [layoutKey, saved]);
      await page.goto(url);
      await page.getByText('Открыть пример', { exact: true }).click();
      await page.waitForTimeout(150);
      const m = await page.evaluate(() => {
        const rect = el => el.getBoundingClientRect();
        const width = el => Math.round(rect(el).width);
        const shown = el => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
        const toolbar = document.querySelector('.canvas-toolbar');
        const limits = rect(toolbar);
        const pins = [...toolbar.querySelectorAll('.toolbar-pins button')].filter(shown).map(el => {
          const r = rect(el);
          return (el.getAttribute('aria-label') || '').trim().slice(0, 18) + ':' + (r.left >= limits.left - 1 && r.right <= limits.right + 1);
        });
        const actions = [...document.querySelectorAll('.file-actions button')].filter(shown);
        const printButton = document.querySelector('.project-actions button');
        const library = document.querySelector('.library');
        const order = [...library.children].filter(el => el.classList.contains('pane-heading') || el.classList.contains('search') || el.classList.contains('figure-actions'))
          .map(el => el.classList.contains('pane-heading') ? 'heading' : el.classList.contains('search') ? 'search' : 'actions');
        return {
          docWidth: document.documentElement.scrollWidth,
          navRight: Math.round(rect(document.querySelector('.navigation')).right),
          actionsLeft: Math.round(rect(document.querySelector('.file-actions')).left),
          actionsRight: Math.round(rect(document.querySelector('.file-actions')).right),
          actionNames: actions.map(el => (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 18)),
          titleRight: Math.round(rect(document.querySelector('#project-title')).right),
          printLeft: Math.round(rect(printButton).left),
          printRight: Math.round(rect(printButton).right),
          library: width(library),
          canvas: width(document.querySelector('.drawing-area')),
          inspector: width(document.querySelector('.inspector')),
          order,
          closeInHeading: !!library.querySelector('.pane-heading .icon-button'),
          assemblyInActions: (library.querySelector('.figure-actions')?.textContent || '').includes('Клеммная сборка'),
          pins,
          stored: JSON.parse(localStorage.getItem('din-studio-pane-layout') || 'null')
        };
      });
      assert.ok(m.docWidth <= viewport.width, `горизонтальная прокрутка: ${m.docWidth}`);
      assert.ok(m.actionsRight <= viewport.width, `файловые действия выходят за экран: ${m.actionsRight}`);
      assert.ok(m.navRight <= m.actionsLeft, 'навигация перекрывает файловые действия');
      assert.ok(m.titleRight <= m.printLeft, 'название проекта перекрывает кнопку печати');
      assert.ok(m.printRight <= viewport.width, 'кнопка печати выходит за экран');
      assert.ok(m.canvas >= viewport.width * 0.4, `холст слишком узкий: ${m.canvas}`);
      assert.ok(m.library + m.inspector + m.canvas <= viewport.width, 'сумма панелей больше окна');
      assert.deepEqual(m.order, ['heading', 'search', 'actions'], 'порядок заголовка, поиска и действий каталога нарушен');
      assert.ok(m.closeInHeading, 'кнопка закрытия каталога не в заголовке');
      assert.ok(m.assemblyInActions, 'клеммная сборка отсутствует среди действий каталога');
      assert.equal(m.pins.length, 3, 'не все закреплённые команды доступны');
      assert.ok(m.pins.every(pin => pin.endsWith(':true')), `закреплённые команды скрыты: ${m.pins}`);
      if (saved) {
        assert.equal(m.stored.leftWidth, 470, 'сохранённая ширина каталога потеряна');
        assert.equal(m.stored.rightWidth, 470, 'сохранённая ширина свойств потеряна');
        assert.ok(m.library < 470 && m.inspector < 470, 'сохранённая ширина лишает холст места');
        // Оба разделителя в обычной раскладке, затем оба в переставленной.
        await dragPane(page, '.left-grip', '.library', false, viewport);
        await dragPane(page, '.right-grip', '.inspector', false, viewport);
        await page.getByRole('button', { name: 'Поменять панели местами' }).click();
        await dragPane(page, '.left-grip', '.library', true, viewport);
        await dragPane(page, '.right-grip', '.inspector', true, viewport);
        await page.getByRole('button', { name: 'Поменять панели местами' }).click();
      } else {
        const props = page.getByRole('button', { name: 'Показать или скрыть свойства' });
        await props.click();
        await page.locator('.inspector').waitFor({ state: 'hidden' });
        await props.click();
        await page.locator('.inspector').waitFor({ state: 'visible' });
        const swap = page.getByRole('button', { name: 'Поменять панели местами' });
        await swap.click();
        assert.ok(await page.locator('.library').evaluate(el => el.getBoundingClientRect().x) > await page.locator('.drawing-area').evaluate(el => el.getBoundingClientRect().x), 'панели не поменялись местами');
        await swap.click();

        // Группа выделена: Enter открывает «Ещё», Tab входит в меню, Escape
        // закрывает только меню, сохраняя выделение и возвращая фокус кнопке.
        await page.keyboard.press('Control+a');
        const group = page.locator('.inspector .object-title h3');
        await group.waitFor();
        assert.match(await group.textContent(), /Выбрано: \d+/, 'группа не выделена');
        const more = page.getByRole('button', { name: 'Другие действия с файлом' });
        const menu = page.locator('.file-more-wrap .menu');
        await more.focus();
        await page.keyboard.press('Enter');
        await menu.waitFor({ state: 'visible' });
        await page.keyboard.press('Tab');
        assert.ok(await page.evaluate(() => !!document.activeElement?.closest('.file-more-wrap .menu')), 'Tab не переводит фокус в меню');
        await page.keyboard.press('Escape');
        assert.equal(await menu.count(), 0, 'меню файлов не закрывается с клавиатуры');
        assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Другие действия с файлом', 'Escape не вернул фокус кнопке «Ещё»');
        assert.match(await group.textContent(), /Выбрано: \d+/, 'Escape снял выделение группы');
        await more.focus();
        await page.keyboard.press('Enter');
        await menu.waitFor({ state: 'visible' });
        for (let i = 0; i < 4; i += 1) await page.keyboard.press('Tab');
        assert.equal(await menu.count(), 0, 'меню не закрылось при уходе фокуса');
        assert.match(await group.textContent(), /Выбрано: \d+/, 'уход фокуса снял выделение');

        const contacts = page.getByRole('button', { name: 'Контакты', exact: true });
        await contacts.focus();
        assert.equal(await contacts.evaluate(el => el.getAttribute('aria-pressed')), 'false');
        await page.keyboard.press('Enter');
        assert.equal(await contacts.evaluate(el => el.getAttribute('aria-pressed')), 'true', 'редкие команды недоступны с клавиатуры');

        if (viewport.width === 900) {
          const title = page.locator('#project-title');
          await title.fill('Очень длинное название проекта для проверки переполнения '.repeat(3));
          await title.press('Enter');
          await page.evaluate(() => {
            const status = document.querySelector('.local-status');
            status.append(document.createTextNode(' C:\\Users\\Public\\Projects\\Очень длинный путь\\din-studio-project-with-long-name.json'));
          });
          const overflow = await page.evaluate(() => ({
            doc: document.documentElement.scrollWidth,
            title: Math.round(document.querySelector('#project-title').getBoundingClientRect().right),
            print: Math.round(document.querySelector('.project-actions button').getBoundingClientRect().right),
            status: Math.round(document.querySelector('.local-status').getBoundingClientRect().right)
          }));
          assert.ok(overflow.doc <= viewport.width, `переполнение при длинном имени: ${overflow.doc}`);
          assert.ok(overflow.title <= overflow.print, 'длинное имя перекрывает печать');
          assert.ok(overflow.status <= viewport.width, `длинный путь выходит за экран: ${overflow.status}`);
        }
      }
      console.log(`DIN-0022 ${viewport.width}x${viewport.height} ${saved ? 'saved 470/470' : 'default'}: canvas=${m.canvas}, files<=${m.actionsRight}, pins=${m.pins.length}`);
      await page.close();
    }
  }
  assert.deepEqual(errors, [], `ошибки страницы: ${errors.join('; ')}`);
  console.log('DIN-0022 workspace layout OK');
} finally {
  await browser.close();
}
