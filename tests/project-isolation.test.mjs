// INT-0002: изоляция данных независимых проектов в Alpha 5.
// Поведенческие проверки используют реальные модули сессии и контейнера
// DINPROJ: чужую IFC-модель нельзя сохранить в новый проект, а результат
// устаревшей асинхронной загрузки не должен попасть в активный проект.

import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { loadModel } from '../poc/dinproj-format/load-model.mjs';
import {
  adoptProject,
  beginProjectSwitch,
  getSession,
  isCurrentGeneration,
  setElectrical,
} from '../src/session.ts';
import {
  packUnifiedDinproj,
  unpackUnifiedDinproj,
  DINPROJ_IFC_PATH,
  DEFAULT_IFC_NAME,
} from '../src/dinproj-integration.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(resolve(root, rel), 'utf8').replace(/\r\n?/g, '\n');
const m = await loadModel();
const parseProject = (text) => m.parseProject(text);
const panel = (title) => m.parseProject(JSON.stringify(m.blankProject(title, 'free')));
const ifcBytes = () => new Uint8Array([0x49, 0x53, 0x4f, 0x2d, 0x31, 0x30, 0x33, 0x30, 0x33, 0x2d, 0x32, 0x31]);
const electrical = () => ({ format: 'din-studio-electrical', version: 1, points: [{ id: 'SOCK-0001' }], cables: [] });

// Зеркало ifcSnapshot() из main.tsx: сохранение читает именно сессию.
const sessionSnapshot = () => {
  const s = getSession();
  return { electrical: s.electrical, ifcBytes: s.ifcBytes, ifcName: s.ifcName };
};

// Имитация асинхронного finishes-колбэка: пишет в сессию только если проект
// всё ещё тот, для которого начиналась загрузка.
const applyAsyncResult = (token, data) => {
  if (!isCurrentGeneration(token)) return false;
  setElectrical(data.electrical, data.ifcBytes, data.ifcName);
  return true;
};

test('INT-0002-01: смена проекта очищает IFC/electrical и инвалидирует устаревший результат', () => {
  const oldToken = adoptProject({
    panel: panel('Старый проект'),
    electrical: electrical(),
    ifcBytes: ifcBytes(),
    ifcName: 'старый.ifc',
  });
  assert.ok(isCurrentGeneration(oldToken));
  assert.equal(getSession().ifcName, 'старый.ifc');

  const nextToken = adoptProject({ panel: panel('Новый проект') });
  assert.ok(nextToken > oldToken);
  assert.equal(getSession().panel.title, 'Новый проект');
  assert.equal(getSession().electrical, null);
  assert.equal(getSession().ifcBytes, null);
  assert.equal(getSession().ifcName, null);

  // Старая загрузка завершилась уже после открытия нового проекта.
  assert.equal(applyAsyncResult(oldToken, { electrical: electrical(), ifcBytes: ifcBytes(), ifcName: 'старый.ifc' }), false);
  assert.deepEqual(sessionSnapshot(), { electrical: null, ifcBytes: null, ifcName: null });
});

test('INT-0002-02: сохранение нового DINPROJ не переносит чужую IFC-модель', async () => {
  adoptProject({
    panel: panel('Проект с IFC'),
    electrical: electrical(),
    ifcBytes: ifcBytes(),
    ifcName: 'чужой.ifc',
  });

  // Обычный JSON-проект не несёт IFC-нагрузки: installProject вызывает
  // adoptProject без ifc-полей, и снимок для сохранения пуст.
  const fresh = panel('Новый щит без IFC');
  adoptProject({ panel: fresh });
  const snap = sessionSnapshot();
  assert.equal(snap.ifcBytes, null);

  const { bytes } = await packUnifiedDinproj(fresh, snap, { parseProject });
  const opened = await unpackUnifiedDinproj(bytes, { parseProject });
  assert.equal(opened.project.title, 'Новый щит без IFC');
  assert.equal(opened.ifcBytes, null);
  assert.equal(opened.electrical, null);
  assert.equal(opened.ifcName, DEFAULT_IFC_NAME);

  const { unpackDinproj } = await import('../poc/dinproj-format/src/dinproj.ts');
  const { preserved } = await unpackDinproj(bytes, { parseProject });
  assert.ok(!preserved.some((entry) => entry.name === DINPROJ_IFC_PATH));
});

test('INT-0002-03: корректное открытие DINPROJ сохраняет IFC, electrical и имя файла', async () => {
  const source = panel('Проект с моделью');
  const model = ifcBytes();
  const points = electrical();
  const { bytes } = await packUnifiedDinproj(source, { electrical: points, ifcBytes: model, ifcName: 'План.ifc' }, { parseProject });
  const unpacked = await unpackUnifiedDinproj(bytes, { parseProject });

  // ad-hoc открытие контейнера: вся нагрузка из одного проекта adopts atomically.
  const token = adoptProject({
    panel: unpacked.project,
    electrical: unpacked.electrical,
    ifcBytes: unpacked.ifcBytes,
    ifcName: unpacked.ifcName,
  });
  assert.ok(isCurrentGeneration(token));
  assert.equal(getSession().ifcName, 'План.ifc');
  assert.deepEqual(Array.from(getSession().ifcBytes), Array.from(model));

  const { bytes: saved } = await packUnifiedDinproj(getSession().panel, sessionSnapshot(), { parseProject });
  const reopened = await unpackUnifiedDinproj(saved, { parseProject });
  assert.equal(reopened.ifcName, 'План.ifc');
  assert.deepEqual(reopened.electrical, points);
  assert.deepEqual(Array.from(reopened.ifcBytes), Array.from(model));
});

test('INT-0002-04: уход на стартовый экран отсоединяет IFC, не заменяя панельный проект', () => {
  const token = adoptProject({ panel: panel('Рабочий'), electrical: electrical(), ifcBytes: ifcBytes(), ifcName: 'model.ifc' });
  const panelBefore = getSession().panel;
  beginProjectSwitch();
  assert.equal(getSession().panel, panelBefore);
  assert.equal(getSession().ifcBytes, null);
  assert.equal(getSession().ifcName, null);
  assert.equal(applyAsyncResult(token, { electrical: electrical(), ifcBytes: ifcBytes(), ifcName: 'model.ifc' }), false);
});

test('INT-0002-06: отмена или ошибка открытия не меняет активный проект', () => {
  const main = read('src/main.tsx');
  const bodyOf = (signature) => {
    const start = main.indexOf(signature);
    assert.ok(start >= 0, `нет функции ${signature}`);
    return main.slice(start, main.indexOf('\n  function ', start + signature.length));
  };

  const openFile = bodyOf('async function openFile(');
  assert.match(openFile, /if\(!file\|\|!mayReplace\(\)\)return;/);
  assert.ok(openFile.indexOf('installProject(') > openFile.indexOf('unpackUnifiedDinproj('));
  assert.ok(openFile.lastIndexOf('installProject(') > openFile.indexOf('parseProject('));

  // Единое открытие: v2 идёт через core_open, JSON и v1 подтверждаются accept
  // только после успешного разбора и до установки проекта.
  const choose = bodyOf('function chooseOpen(');
  assert.match(choose, /if\(!mayReplace\(\)\)return;/);
  assert.match(choose, /if\(!result\)return;/);
  assert.match(choose, /if\(result\.format==='v2'\)/);
  assert.match(choose, /const opened=await nativeFiles!\.coreOpen\(\)/);
  assert.ok(choose.indexOf('installProject(') > choose.indexOf('await nativeFiles!.accept()'));
  assert.ok(!/chooseOpenDinproj|openDinprojFile/.test(main), 'дублирующие команды открытия удалены');

  // fileOperation ловит исключение парсера/контейнера до вызова installProject.
  assert.match(main, /try\{await action\(\);\}catch\(reason\)\{setError\(/);
});

test('INT-0002-05: все точки смены проекта проходят через центр сессии, а смена рабочего пространства — нет', () => {
  const main = read('src/main.tsx');
  const ifc = read('src/IfcWorkspace.tsx');

  assert.match(main, /adoptProject\(\{panel:next,electrical:ifc\?\.electrical\?\?null,ifcBytes:ifc\?\.ifcBytes\?\?null,ifcName:ifc\?\.ifcName\?\?null\}\)/);
  assert.match(main, /function installProject\(next:Project,file:string\|null=null,changed=false,ifc\?:IfcSnapshot,format:ProjectFormat\|null=null\)/);
  // Создание, открытие и восстановление проекта проходят через installProject;
  // JSON и DINPROJ открываются единым chooseOpen/openFile, goHome отсоединяет IFC.
  for (const name of ['chooseOpen(', 'openFile(', 'newProject(', 'recoverProject(', 'createPanel(', 'goHome(']) {
    assert.ok(main.includes(`function ${name}`) || main.includes(`async function ${name}`), `нет функции ${name}`);
  }
  assert.match(main, /<IfcWorkspace key=\{projectKey\} ref=\{ifcRef\} \/>/);
  assert.match(main, /setWorkspace\('ifc'\)/);
  assert.match(main, /setWorkspace\('panel'\)/);
  assert.ok(!/setElectrical\(/.test(main), 'main.tsx не должен менять сессию напрямую');
  assert.match(ifc, /!isCurrentGeneration\(generation\)/);
  assert.match(ifc, /if \(isCurrentGeneration\(generation\)\) \{/);
});
