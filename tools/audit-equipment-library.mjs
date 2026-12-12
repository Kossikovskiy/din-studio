/*
 * AUD-0001 - детерминированный read-only аудит библиотеки электрооборудования DIN Studio.
 * Читает src/equipment-library.json и src/terminal-catalog.json, воспроизводит рантайм-логику
 * src/model.ts (mapImported, terminalModelId, terminalDrawableRecord, catalogBrand, catalogType,
 * railMounted), проверяет схему, ID, бренд+артикул, контакты, геометрию, встроенный SVG,
 * каталог клемм, наследуемые модели и покрытие. Не заменяет электрическую проверку.
 * Использование: node tools/audit-equipment-library.mjs [--src DIR] [--out FILE] [--csv FILE] [--md FILE] [--self-test] [--quiet]
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..');
const argv = process.argv.slice(2);
const hasFlag = (name) => argv.includes(name);
const opt = (name, fallback) => { const i = argv.indexOf(name); return i >= 0 && i + 1 < argv.length ? argv[i + 1] : fallback; };

const SEVERITY_ORDER = ['critical', 'high', 'medium', 'low', 'info'];
const SEVERITY_RANK = new Map(SEVERITY_ORDER.map((s, i) => [s, i]));
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isText = (v) => typeof v === 'string' && v.trim().length > 0;
const sha256 = (text) => crypto.createHash('sha256').update(text, 'utf8').digest('hex');
const readText = (p) => fs.readFileSync(p, 'utf8').replace(/^\\uFEFF/, '');
const round = (n, d = 3) => Math.round(n * 10 ** d) / 10 ** d;
const sortKeys = (obj) => Object.fromEntries(Object.keys(obj).sort().map((k) => [k, obj[k]]));
const bump = (obj, key) => { obj[key] = (obj[key] || 0) + 1; };

const BRAND_ALIASES = [
  ['Systeme Electric', ['systeme electric', 'systeme9', 'city9']],
  ['Schneider Electric', ['schneider electric', 'schneider']],
  ['Wiren Board', ['wirenboard', 'wiren board']],
  ['Mean Well', ['mean well', 'meanwell']],
  ['EKF', ['ekf']],
  ['IEK', ['iek']],
  ['ABB', ['abb']],
  ['DKC', ['dkc']],
  ['WAGO', ['wago']],
  ['Legrand', ['legrand']],
  ['Chint', ['chint']],
  ['Welrok', ['welrok']],
  ['Innel', ['innel']],
  ['Стример', ['стример']],
];

/** Канонический бренд - точная копия catalogBrand() из src/model.ts. */
function brandOf(model) {
  const text = ((model.brand ?? '') + ' ' + model.name + ' ' + (model.series ?? '')).toLowerCase();
  for (const [canonical, aliases] of BRAND_ALIASES) if (aliases.some((a) => text.includes(a))) return canonical;
  return model.brand || 'Без производителя';
}

/** Тип оборудования - точная копия catalogType() из src/model.ts. */
function typeOf(model) {
  const t = (model.name + ' ' + (model.series ?? '') + ' ' + model.category + ' ' + (model.source ?? '')).toLowerCase();
  if (t.includes('авдт') || t.includes('дифференциального тока') && t.includes('автомат') || t.includes('дифференциальный автомат')) return 'АВДТ';
  if (t.includes('узо') || t.includes('вдт') || t.includes('выключатель дифференциального тока') || t.includes('выключатели дифференциального тока')) return 'УЗО / ВДТ';
  if (t.includes('узип') || t.includes('импульсных перенапряжений')) return 'УЗИП';
  if (t.includes('уздп') || t.includes('дугового пробоя')) return 'УЗДП';
  if (t.includes('выключатель нагрузки') || t.includes('выключатели нагрузки') || t.includes('рубильник')) return 'Выключатели нагрузки';
  if (t.includes('автоматическ') || t.includes('автомат ') || t.includes('автомат 1p') || t.includes('ва 47-')) return 'Автоматические выключатели';
  if (t.includes('контактор')) return 'Контакторы';
  if (t.includes('блок питания') || t.includes('блоки питания') || t.includes('питание')) return 'Блоки питания';
  if (t.includes('клемм') || t.includes('колодк')) return 'Клеммы';
  if (t.includes('кросс-модул') || t.includes('распределительный блок')) return 'Распределительные блоки';
  if (t.includes('шин') || t.includes('гребёнк')) return 'Шины и гребёнки';
  if (t.includes('диммер') || t.includes('светорегулятор')) return 'Диммеры';
  if (t.includes('контроллер')) return 'Контроллеры';
  if (t.includes('счётчик') || t.includes('счетчик')) return 'Счётчики';
  if (t.includes('реле')) return 'Реле';
  if (t.includes('щит') || t.includes('шкаф') || t.includes('рама') || t.includes('din-рейк')) return 'Корпуса и монтаж';
  return model.category || 'Прочее';
}

/** ID параметрической модели клеммы - точная копия terminalModelId() из src/model.ts. */
function terminalModelId(r) {
  return (r.brand === 'DKC' ? 'dkc-' : 'ekf-terminal-') + (r.brand === 'DKC'
    ? String(r.code).toLowerCase().replace(/[^a-z0-9]+/g, '-')
    : String(r.code).toLowerCase().replace(/[^a-z0-9-]/g, (c) => '_' + c.charCodeAt(0).toString(16) + '_'));
}

const terminalKey = (brand, code) => brand + '::' + String(code).toLowerCase();
const SIDE_PARTS = new Set(['stop', 'plate', 'divider', 'cover']);

function buildTerminalIndex(records) {
  const index = new Map();
  for (const r of records) index.set(terminalKey(r.brand, r.code), r);
  return index;
}

/** Копия terminalPlaceable()/terminalDrawableRecord() из src/model.ts. */
function terminalDrawableRecord(r, index) {
  const placeable = (r.kind === 'terminal' || SIDE_PARTS.has(r.kind)) && isNum(r.width) && r.width > 0 && isNum(r.length) && r.length > 0;
  if (placeable) return r;
  if (r.kind !== 'plate' || !r.width || !Array.isArray(r.compatible) || !r.compatible.length) return undefined;
  const hosts = r.compatible.map((c) => index.get(terminalKey(r.brand, c)));
  if (hosts.some((h) => !h || h.kind !== 'terminal' || !h.length)) return undefined;
  const lengths = new Set(hosts.map((h) => h.length));
  if (lengths.size !== 1) return undefined;
  return { ...r, length: [...lengths][0], envelope: true };
}

/** Копия railMounted() из src/model.ts. */
function railMounted(model) {
  if (typeof model.din === 'boolean') return model.din;
  return !model.graphic;
}

/** Безопасное подмножество SVG - точная копия validateSvg() из src/model.ts (null = ошибок нет). */
const ALLOWED_TAGS = new Set('svg g path rect circle ellipse line polyline polygon text tspan defs linearGradient radialGradient stop clipPath mask title desc use'.split(' '));
const ALLOWED_ATTRS = new Set('xmlns viewBox width height x y x1 y1 x2 y2 cx cy r rx ry d points fill stroke stroke-width stroke-linecap stroke-linejoin stroke-dasharray stroke-miterlimit stroke-dashoffset fill-opacity fill-rule stroke-opacity opacity transform id font-family font-size font-weight text-anchor dominant-baseline dx dy offset stop-color stop-opacity gradientUnits gradientTransform clip-path clip-rule mask maskUnits preserveAspectRatio href stroke-miterlimit font-stretch overflow'.split(' '));
function svgError(raw) {
  if (typeof raw !== 'string' || raw.length > 2000000) return 'SVG отсутствует или превышает 2 МБ.';
  const svg = raw.trim().replace(/^<\?xml[^?]*\?>\s*/i, '').replace(/<!--[\s\S]*?-->/g, '');
  if (!/^<svg(?:\s|>)/.test(svg) || !/<\/svg>\s*$/.test(svg) || /<!|<\?|javascript:|data:|https?:\/\/(?!www\.w3\.org\/2000\/svg)|\bon\w+\s*=|&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);)/i.test(svg)) return 'SVG содержит неподдерживаемое или активное содержимое.';
  const stack = []; let count = 0; let last = 0; let roots = 0;
  for (const m of svg.matchAll(/<([^<>]+)>/g)) {
    if (svg.slice(last, m.index).includes('<') || svg.slice(last, m.index).includes('>')) return 'Некорректный SVG.';
    last = m.index + m[0].length;
    const match = m[1].match(/^(\/?)([a-zA-Z]+)([\s\S]*)$/);
    if (!match || !ALLOWED_TAGS.has(match[2]) || ++count > 30000) return 'Неподдерживаемый тег SVG.';
    const close = match[1], tag = match[2], tail = match[3];
    if (close) { if (tail.trim() || stack.pop() !== tag) return 'Некорректная вложенность SVG.'; continue; }
    if (!stack.length && ++roots > 1) return 'SVG должен иметь один корневой элемент.';
    const self = tail.trimEnd().endsWith('/');
    let attrs = self ? tail.trimEnd().slice(0, -1) : tail;
    while (attrs.trim()) {
      const a = attrs.match(/^\s+([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/);
      if (!a || !ALLOWED_ATTRS.has(a[1])) return 'Неподдерживаемый атрибут SVG.';
      const v = a[2] ?? a[3];
      if (a[1] === 'href' && (tag !== 'use' || !/^#[\w.-]+$/.test(v))) return 'SVG допускает только локальные ссылки use.';
      if (/url\s*\(/i.test(v) && !/^url\(#[\w.-]+\)$/.test(v.trim())) return 'SVG с внешними ресурсами запрещён.';
      attrs = attrs.slice(a[0].length);
    }
    if (!self) stack.push(tag);
  }
  if (stack.length || last !== svg.length) return 'Некорректный SVG.';
  return null;
}

function svgSubsetIssues(svg) {
  const issues = {};
  const text = svg.trim().replace(/^<\?xml[^?]*\?>\s*/i, '').replace(/<!--[\s\S]*?-->/g, '');
  for (const m of text.matchAll(/<\s*\/?\s*([a-zA-Z][\w:-]*)/g)) if (!ALLOWED_TAGS.has(m[1])) bump(issues, 'tag:' + m[1]);
  for (const m of text.matchAll(/\s([a-zA-Z][\w:-]*)\s*=\s*["']/g)) if (!ALLOWED_ATTRS.has(m[1])) bump(issues, 'attr:' + m[1]);
  return issues;
}

/** Разбор data-URI artwork. */
function decodeArtwork(image) {
  if (typeof image !== 'string' || !image) return { ok: false, error: 'artwork.image отсутствует' };
  const m = image.match(/^data:image\/svg\+xml([^,]*),(.*)$/s);
  if (!m) return { ok: false, error: 'artwork.image не является data:image/svg+xml' };
  const params = m[1] || '';
  try {
    if (/;base64/i.test(params)) return { ok: true, encoding: 'base64', svg: Buffer.from(m[2], 'base64').toString('utf8') };
    return { ok: true, encoding: 'uri', svg: decodeURIComponent(m[2]) };
  } catch (e) {
    return { ok: false, error: 'ошибка декодирования: ' + e.message };
  }
}

const KNOWN_COLORS = new Set(['gray','blue','PE','orange','red','yellow','green','black','white','beige']);
const KINDS = new Set(['terminal','plate','bridge','marker','stop','divider','cover','plug','adapter','other']);
const MODULE_TYPES = new Set(['Автоматические выключатели','УЗО / ВДТ','АВДТ','УЗИП','УЗДП','Выключатели нагрузки','Контакторы','Реле','Контроллеры','Блоки питания','Счётчики','Диммеры']);

function withContactIds(item) {
  const contacts = Array.isArray(item.contacts) ? item.contacts : [];
  return { ...item, contacts: contacts.map((c) => ({ ...c, id: `${c.side}:${contacts.filter((x) => x.side === c.side).indexOf(c)}`, side: c.side === 'top' ? 'top' : 'bottom' })) };
}

function auditLibrary(equipment, terminals) {
  const findings = [];
  const add = (severity, code, subject, message, evidence) => findings.push(evidence === undefined ? { severity, code, subject, message } : { severity, code, subject, message, evidence });
  const stats = {};

  if (!equipment || typeof equipment !== 'object' || !Array.isArray(equipment.models)) add('critical', 'STRUCT-MODELS', 'equipment-library.json', 'Отсутствует массив models.');
  if (!Array.isArray(terminals)) add('critical', 'STRUCT-TERMINALS', 'terminal-catalog.json', 'Ожидался массив записей каталога клемм.');

  const models = Array.isArray(equipment?.models) ? equipment.models : [];
  const legacy = Array.isArray(equipment?.legacyModels) ? equipment.legacyModels : [];
  const records = Array.isArray(terminals) ? terminals : [];
  const page = equipment?.page ?? {};

  if (!isNum(page.width) || !isNum(page.height) || page.width <= 0 || page.height <= 0) add('high', 'STRUCT-PAGE', 'equipment-library.json#page', 'Габариты страницы отсутствуют или некорректны.');

  const tIndex = buildTerminalIndex(records);
  const generated = [];
  for (const r of records) {
    const drawable = terminalDrawableRecord(r, tIndex);
    if (!drawable) continue;
    generated.push({
      id: terminalModelId(drawable),
      record: drawable,
      raw: r,
      width: drawable.width,
      height: drawable.length,
      ports: drawable.kind === 'terminal' && Number.isInteger(drawable.ports) ? drawable.ports : 0,
      kind: drawable.kind,
    });
  }
  const imported = models.map(withContactIds);

  stats.records = records.length;
  stats.generated = generated.length;
  stats.imported = imported.length;
  stats.legacy = legacy.length;

  // Дубли ID в рантайм-каталоге и совместимых моделях.
  const byId = new Map();
  const remember = (kind, id) => {
    if (!isText(id)) return;
    if (!byId.has(id)) byId.set(id, []);
    byId.get(id).push(kind);
  };
  for (const g of generated) remember('generated', g.id);
  for (const m of imported) remember('imported', m.id);
  for (const m of legacy) remember('legacy', m.id);
  for (const [id, kinds] of byId) if (kinds.length > 1) add('critical', 'MODEL-ID-DUP', id, 'Идентификатор модели повторяется.', kinds);

  for (const m of imported) {
    if (isText(m.id) && m.id.startsWith('glaydino-') && byId.has('visio-' + m.id.slice('glaydino-'.length))) {
      add('medium', 'MODEL-ID-SHADOW', m.id, 'Импортированный ID в старом префиксе перекрывается visio-моделью при поиске.');
    }
  }
  for (const m of legacy) {
    if (isText(m.id) && m.id.startsWith('glaydino-') && byId.has('visio-' + m.id.slice('glaydino-'.length))) {
      add('medium', 'MODEL-ID-SHADOW', m.id, 'Наследуемый ID перекрывается visio-моделью при поиске getModel().');
    }
  }

  // Каталог клемм: уникальность бренд+артикул.
  const productKeys = new Map();
  records.forEach((r, i) => {
    if (!isText(r?.code) || !isText(r?.brand)) return;
    const key = terminalKey(r.brand, r.code);
    if (!productKeys.has(key)) productKeys.set(key, []);
    productKeys.get(key).push(i);
  });
  for (const [key, indexes] of productKeys) if (indexes.length > 1) add('high', 'TC-CODE-DUP', key, 'Повтор бренд+артикул в каталоге клемм.', indexes);

  // Каталог клемм: обязательные поля и ссылки.
  const compatibleBroken = [];
  const noDimensionSource = [];
  const compatibleNonTerminal = [];
  const terminalsBelowTwoPorts = [];
  records.forEach((r, i) => {
    const subject = `terminal-catalog[${i}] ${r?.brand ?? '?'} ${r?.code ?? '?'}`;
    if (!isText(r?.brand) || !['DKC', 'EKF'].includes(r.brand)) add('high', 'TC-BRAND', subject, 'Неизвестный или пустой бренд.');
    if (!isText(r?.code)) add('high', 'TC-FIELD', subject, 'Пустой артикул.');
    if (!isText(r?.series)) add('medium', 'TC-FIELD', subject, 'Пустой series.');
    if (!isText(r?.label)) add('medium', 'TC-FIELD', subject, 'Пустой label.');
    if (!isText(r?.source)) add('medium', 'TC-SOURCE', subject, 'Не указан источник.');
    if (!KINDS.has(r?.kind)) add('high', 'TC-KIND', subject, 'Неизвестный kind.', r?.kind);
    if (!KNOWN_COLORS.has(r?.color)) add('low', 'TC-COLOR', subject, 'Цвет вне известной палитры.', r?.color);
    for (const field of ['width', 'length']) {
      if (r?.[field] !== undefined && (!isNum(r[field]) || r[field] <= 0)) add('high', 'TC-DIM', subject, `Некорректное поле ${field}.`, r[field]);
    }
    if (r?.kind === 'terminal') {
      if (!isNum(r.width) || r.width <= 0) add('high', 'TC-DIM-TERMINAL', subject, 'У клеммы нет положительной ширины.');
      if (!isNum(r.length) || r.length <= 0) add('high', 'TC-DIM-TERMINAL', subject, 'У клеммы нет положительной длины.');
      if (!Number.isInteger(r.ports) || r.ports < 1) add('high', 'TC-PORTS', subject, 'У клеммы не задано целое число ports.', r.ports);
      else if (r.ports < 2) terminalsBelowTwoPorts.push([r.brand + ' ' + r.code, r.ports]);
    }
    if (r?.levels !== undefined && (!Number.isInteger(r.levels) || r.levels < 1)) add('medium', 'TC-LEVELS', subject, 'Некорректное число уровней.', r.levels);
    if (r?.pins !== undefined && (!Number.isInteger(r.pins) || r.pins < 0)) add('medium', 'TC-PINS', subject, 'Некорректное число выводов.', r.pins);
    if (r?.dimensionSource === undefined && (r?.kind === 'terminal' || isNum(r?.width) || isNum(r?.length))) noDimensionSource.push(String(r?.brand) + ' ' + String(r?.code));
    if (Array.isArray(r?.compatible)) {
      for (const code of r.compatible) {
        const host = tIndex.get(terminalKey(r.brand, code));
        if (!host) compatibleBroken.push([r.brand + ' ' + r.code, code]);
        else if (host.kind !== 'terminal') compatibleNonTerminal.push([r.brand + ' ' + r.code, code, host.kind]);
      }
    } else if (r?.compatible !== undefined) add('medium', 'TC-COMPAT', subject, 'Поле compatible не массив.');
  });
  if (noDimensionSource.length) {
    const termTotal = records.filter((r) => r.kind === 'terminal').length;
    const termNoSource = records.filter((r) => r.kind === 'terminal' && r.dimensionSource === undefined).length;
    add('low', 'TC-DIMSOURCE', 'terminal-catalog', 'dimensionSource не указан у ' + noDimensionSource.length + ' записей с размерами, в том числе у ' + termNoSource + ' из ' + termTotal + ' клемм: происхождение габаритов прослеживается не полностью.', noDimensionSource.slice(0, 10));
  }
  if (compatibleBroken.length) add('high', 'TC-COMPAT-BROKEN', 'terminal-catalog', 'compatible ссылается на отсутствующий артикул.', compatibleBroken);
  if (compatibleNonTerminal.length) add('low', 'TC-COMPAT-KIND', 'terminal-catalog', 'compatible ссылается не на клемму.', compatibleNonTerminal);
  if (terminalsBelowTwoPorts.length) add('info', 'TC-PORTS-ONE', 'terminal-catalog', 'Клемма с одним портом; проверить, является ли порт сквозным.', terminalsBelowTwoPorts);

  // Коллизии ID, порожденные нормализацией артикула.
  const generatedIds = new Map();
  for (const g of generated) {
    if (!generatedIds.has(g.id)) generatedIds.set(g.id, []);
    generatedIds.get(g.id).push(g.raw?.brand + ' ' + g.raw?.code);
  }
  for (const [id, codes] of generatedIds) if (codes.length > 1) add('high', 'TC-ID-DUP', id, 'Разные артикулы дают одинаковый ID модели.', codes);
  for (const [id] of generatedIds) {
    if (!/^[a-z0-9][a-z0-9_-]*$/.test(id) || id.includes('--') || id.endsWith('-')) add('low', 'TC-ID-SLUG', id, 'ID модели содержит артефакты нормализации артикула.');
  }

  const svgGroups = new Map();
  const svgSubsetTotals = {};
  const svgSubsetModels = [];
  const artworkScale = [];
  const embeddedRefs = [];
  const duplicateSvgSamples = [];
  const implicitDin = [];

  function checkModel(raw, kind, index) {
    const subject = `${kind}[${index}] ${isText(raw?.id) ? raw.id : '?'}`;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { add('critical', 'MODEL-FIELD', subject, 'Модель не является объектом.'); return; }
    if (!isText(raw.id) || !/^[a-zA-Z0-9_-]{1,100}$/.test(raw.id)) add('high', 'MODEL-ID', subject, 'Некорректный или пустой id.', raw.id);
    if (!isText(raw.name)) add('high', 'MODEL-FIELD', subject, 'Пустое name.');
    if (!isText(raw.category)) add('medium', 'MODEL-FIELD', subject, 'Пустая category.');
    if (raw.code !== undefined && typeof raw.code !== 'string') add('high', 'MODEL-FIELD', subject, 'code не строка.');
    if (!isText(raw.prefix)) add('low', 'MODEL-FIELD', subject, 'Пустой prefix.');
    if (!isNum(raw.width) || raw.width <= 0) add('critical', 'MODEL-DIM', subject, 'Некорректная ширина.', raw.width);
    if (!isNum(raw.height) || raw.height <= 0) add('critical', 'MODEL-DIM', subject, 'Некорректная высота.', raw.height);
    if ((isNum(raw.width) && raw.width > 10000) || (isNum(raw.height) && raw.height > 10000)) add('high', 'MODEL-DIM', subject, 'Габарит вне допустимого диапазона validateFigure (1..10000).');
    if (raw.din !== undefined && typeof raw.din !== 'boolean') add('medium', 'MODEL-DIN', subject, 'din должен быть boolean.', raw.din);
    if (isNum(page.width) && isNum(raw.width) && raw.width > page.width * 1.001) add('medium', 'MODEL-PAGE', subject, 'Ширина модели больше страницы.', [raw.width, page.width]);
    if (isNum(page.height) && isNum(raw.height) && raw.height > page.height * 1.001) add('medium', 'MODEL-PAGE', subject, 'Высота модели больше страницы.', [raw.height, page.height]);
    if (raw.graphic === true && raw.din === undefined) implicitDin.push(String(raw.id));

    const rawContacts = Array.isArray(raw.contacts) ? raw.contacts : null;
    if (!rawContacts) add('high', 'MODEL-CONTACTS', subject, 'contacts не массив.');
    else {
      const mapped = withContactIds(raw).contacts;
      const ids = new Set();
      mapped.forEach((c, j) => {
        const cs = `${subject} contact[${j}]`;
        if (!isNum(c.x) || !isNum(c.y)) add('high', 'MODEL-CONTACT-FIELD', cs, 'Координаты контакта не числа.', [c.x, c.y]);
        else if (isNum(raw.width) && isNum(raw.height) && (c.x < -1e-6 || c.x > raw.width + 1e-6 || c.y < -1e-6 || c.y > raw.height + 1e-6)) add('high', 'MODEL-CONTACT-OOB', cs, 'Контакт вне габаритов модели.', [c.x, c.y, raw.width, raw.height]);
        const side = rawContacts[j]?.side;
        if (side !== 'top' && side !== 'bottom') add('high', 'MODEL-CONTACT-SIDE', cs, 'Сторона контакта не top/bottom.', side);
        if (!isText(c.name)) add('low', 'MODEL-CONTACT-NAME', cs, 'Пустое имя контакта.');
        if (!isText(c.id)) add('medium', 'MODEL-CONTACT-ID', cs, 'Нет ID контакта.');
        else if (ids.has(c.id)) add('high', 'MODEL-CONTACT-ID-DUP', cs, 'Повтор ID контакта.', c.id);
        ids.add(c.id);
        if (c.role !== undefined && !['input', 'output', 'bidirectional'].includes(c.role)) add('medium', 'MODEL-CONTACT-ROLE', cs, 'Неизвестная роль контакта.', c.role);
        if (c.maxSection !== undefined && (!isNum(c.maxSection) || c.maxSection <= 0)) add('medium', 'MODEL-CONTACT-SECTION', cs, 'Некорректное maxSection.', c.maxSection);
      });
    }

    const art = raw.artwork;
    if (!art || typeof art !== 'object') { add('high', 'MODEL-ARTWORK', subject, 'Нет artwork.'); return; }
    if (!isNum(art.x) || !isNum(art.y)) add('medium', 'MODEL-ARTWORK', subject, 'Некорректное смещение artwork.', [art.x, art.y]);
    if (!isNum(art.width) || art.width <= 0 || !isNum(art.height) || art.height <= 0) add('high', 'MODEL-ARTWORK', subject, 'Некорректные размеры artwork.', [art.width, art.height]);
    else if (isNum(raw.width) && isNum(raw.height) && (Math.abs(art.width - raw.width) > 0.01 || Math.abs(art.height - raw.height) > 0.01)) artworkScale.push({ id: String(raw.id), dw: round(art.width - raw.width, 3), dh: round(art.height - raw.height, 3), rel: round(Math.max(Math.abs(art.width - raw.width) / raw.width, Math.abs(art.height - raw.height) / raw.height) * 100, 1) });
    const dec = decodeArtwork(art.image);
    if (!dec.ok) { add('high', 'MODEL-ARTWORK', subject, dec.error); return; }
    const hash = sha256(dec.svg);
    if (!svgGroups.has(hash)) svgGroups.set(hash, []);
    svgGroups.get(hash).push({ id: raw.id, kind, width: raw.width, height: raw.height, bytes: dec.svg.length });
    const external = [];
    const embedded = [];
    for (const m of dec.svg.matchAll(/\b(?:xlink:)?href\s*=\s*["']([^"']*)["']/gi)) {
      if (m[1].startsWith('#')) continue;
      if (/^data:/i.test(m[1])) embedded.push(m[1].slice(0, 24)); else external.push(m[1]);
    }
    for (const m of dec.svg.matchAll(/url\(\s*["']?([^"')]*)["']?\s*\)/gi)) if (!m[1].startsWith('#')) external.push(m[1]);
    if (embedded.length) embeddedRefs.push({ id: String(raw.id), count: embedded.length, kind: embedded[0] });
    const dangerous = /<\s*script\b|<\s*foreignObject\b|<\s*iframe\b|<\s*object\b|<\s*embed\b|\bon[a-z]+\s*=|javascript:/i.test(dec.svg) || external.length > 0;
    if (dangerous) add('high', 'SVG-UNSAFE', subject, 'В SVG обнаружено активное или внешнее содержимое.');
    else {
      const subset = svgSubsetIssues(dec.svg);
      if (Object.keys(subset).length) {
        for (const [what, n] of Object.entries(subset)) bump(svgSubsetTotals, what);
        if (!svgSubsetModels.includes(String(raw.id))) svgSubsetModels.push(String(raw.id));
      }
    }
    const vb = dec.svg.match(/viewBox\s*=\s*["']([^"']+)["']/i);
    if (!vb) add('high', 'SVG-VIEWBOX', subject, 'В SVG нет viewBox.');
    else {
      const parts = vb[1].trim().split(/[\s,]+/).map(Number);
      if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n)) || parts[2] <= 0 || parts[3] <= 0) add('high', 'SVG-VIEWBOX', subject, 'Некорректный viewBox.', vb[1]);
      else if (isNum(raw.width) && isNum(raw.height)) {
        const ratio = parts[2] / parts[3];
        const modelRatio = raw.width / raw.height;
        const delta = Math.abs(ratio - modelRatio) / modelRatio;
        if (delta > 0.02) add(delta > 0.1 ? 'medium' : 'low', 'SVG-ASPECT', subject, `Пропорции viewBox ${round(ratio)} и модели ${round(modelRatio)} расходятся на ${round(delta * 100, 1)}%; Board рендерит с preserveAspectRatio=none.`, [parts[2], parts[3], raw.width, raw.height]);
      }
    }
  }

  imported.forEach((m, i) => checkModel(m, 'imported', i));
  legacy.forEach((m, i) => checkModel(m, 'legacy', i));

  if (Object.keys(svgSubsetTotals).length) add('medium', 'SVG-SUBSET', 'equipment-library.json', 'Встроенные SVG (' + svgSubsetModels.length + ' моделей) используют конструкции вне безопасного подмножества validateSvg: библиотека загружается в обход валидатора импорта. Активного содержимого не обнаружено.', sortKeys(svgSubsetTotals));
  if (embeddedRefs.length) add('low', 'SVG-EMBEDDED-RASTER', 'equipment-library.json', 'В SVG встроены растровые data-URI (' + embeddedRefs.length + ' моделей): происхождение и права на изображение требуют проверки.', embeddedRefs);
  if (artworkScale.length) {
    const worst = artworkScale.slice().sort((a, b) => b.rel - a.rel);
    const over = worst.filter((x) => x.rel > 2);
    add(over.length ? 'medium' : 'low', 'MODEL-ARTWORK-SIZE', 'equipment-library.json', 'artwork не совпадает с габаритами модели у ' + artworkScale.length + ' моделей (расхождение до ' + worst[0].rel + '%); Board рендерит по artwork.width/height, возможен видимый выход за габарит.', worst.slice(0, 12));
  }
  const noCode = [...imported, ...legacy].filter((m) => !isText(m.code)).map((m) => String(m.id));
  if (noCode.length) add('info', 'MODEL-NO-CODE', 'equipment-library.json', noCode.length + ' моделей без артикула (рамы, рейки, шины и наследуемые позиции).', noCode.slice(0, 15));

  for (const [hash, group] of svgGroups) {
    if (group.length < 2) continue;
    const dims = new Set(group.map((g) => `${round(g.width, 2)}x${round(g.height, 2)}`));
    if (dims.size > 1) {
      duplicateSvgSamples.push({ hash: hash.slice(0, 12), models: group.map((g) => `${g.id} ${round(g.width, 2)}x${round(g.height, 2)}`) });
    }
  }
  stats.svgGroups = svgGroups.size;
  stats.svgReuseDifferentDims = duplicateSvgSamples.length;
  if (duplicateSvgSamples.length) add('low', 'SVG-REUSE', 'equipment-library.json', 'Одна и та же графика используется для разных габаритов (растягивается при рендере).', duplicateSvgSamples);

  if (implicitDin.length) add('info', 'MODEL-DIN-IMPLICIT', 'equipment-library.json', `${implicitDin.length} моделей с graphic:true и без din не считаются рейковыми (railMounted=false).`, implicitDin.slice(0, 30));

  // Дубли бренд+артикул в итоговом каталоге и наследуемых моделях.
  const brandCodes = new Map();
  const rememberBC = (source, id, brand, code, width, height) => {
    if (!isText(code) || !isText(brand)) return;
    const key = brand + '::' + String(code).toLowerCase();
    if (!brandCodes.has(key)) brandCodes.set(key, []);
    brandCodes.get(key).push(`${source}:${id} ${round(width, 2)}x${round(height, 2)}`);
  };
  for (const g of generated) rememberBC('generated', g.id, g.record.brand, g.record.code, g.width, g.height);
  for (const m of imported) rememberBC('imported', m.id, brandOf(m), m.code, m.width, m.height);
  for (const m of legacy) rememberBC('legacy', m.id, brandOf(m), m.code, m.width, m.height);
  for (const [key, list] of brandCodes) if (list.length > 1) {
    const dims = new Set(list.map((s) => s.replace(/^[^ ]+ /, '')));
    add(dims.size > 1 ? 'medium' : 'info', 'BRAND-CODE-DUP', key, dims.size > 1 ? 'Один бренд и артикул у позиций с разными габаритами.' : 'Импортированная и параметрическая модели дублируют один SKU.', list);
  }

  // Ширина модульных аппаратов и DIN-модули.
  const moduleOff = [];
  for (const m of [...imported, ...legacy]) {
    if (!MODULE_TYPES.has(typeOf(m))) continue;
    if (!isNum(m.width) || m.width <= 0) continue;
    const q = m.width / 18;
    if (Math.abs(q - Math.round(q)) > 0.06) moduleOff.push(`${m.id} ${round(m.width, 2)} мм (${round(q, 2)} модуля)`);
  }
  if (moduleOff.length) add('info', 'MODEL-MODULE-WIDTH', 'equipment-library.json', 'Ширина модульных аппаратов не кратна 18 мм; требует проверки по паспорту.', moduleOff);

  const svgInfo = (m) => {
    const dec = decodeArtwork(m?.artwork?.image);
    if (!dec.ok) return { bytes: '', viewBox: '', enc: '', artSize: '' };
    const vb = dec.svg.match(/viewBox\s*=\s*["']([^"']+)["']/i);
    return { bytes: dec.svg.length, viewBox: vb ? vb[1] : '', enc: dec.encoding, artSize: `${m.artwork.width}x${m.artwork.height}` };
  };

  // Инвентаризация всех моделей рантайм-каталога и наследуемых моделей.
  const inventory = [];
  for (const g of generated) {
    const info = { bytes: '', viewBox: '', enc: 'generated', artSize: '' };
    inventory.push({
      kind: 'generated', id: g.id, name: `${g.record.label} ${g.record.series} ${g.record.code}`, code: g.record.code,
      brand: g.record.brand, category: 'Клеммы и шины', type: 'Клеммы', series: g.record.series,
      width: round(g.width, 3), height: round(g.height, 3), rail: true, graphic: false, din: '',
      contacts: g.ports, ports: g.ports, source: g.record.source || '', svgBytes: info.bytes, viewBox: info.viewBox, artwork: info.enc, artworkSize: info.artSize,
    });
  }
  for (const [kind, list] of [['imported', imported], ['legacy', legacy]]) {
    for (const m of list) {
      const info = svgInfo(m);
      inventory.push({
        kind, id: m.id, name: m.name, code: m.code ?? '', brand: brandOf(m), category: m.category, type: typeOf(m), series: m.series ?? '',
        width: round(m.width, 3), height: round(m.height, 3), rail: railMounted(m), graphic: !!m.graphic,
        din: typeof m.din === 'boolean' ? String(m.din) : '', contacts: m.contacts.length, ports: '',
        source: m.source || '', svgBytes: info.bytes, viewBox: info.viewBox, artwork: info.enc, artworkSize: info.artSize,
      });
    }
  }
  inventory.sort((a, b) => a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id));

  // Покрытие.
  const brands = {}, categories = {}, types = {};
  for (const row of inventory) { bump(brands, row.brand); bump(categories, row.category); bump(types, row.type); }
  const recordKinds = {}, recordSeries = {}, recordBrands = {}, portsDist = {};
  let terminalRecordsCount = 0, terminalPortsSum = 0;
  for (const r of records) {
    bump(recordBrands, r.brand);
    bump(recordKinds, `${r.brand}/${r.kind}`);
    bump(recordSeries, `${r.brand}/${r.series}`);
    if (r.kind === 'terminal') { terminalRecordsCount += 1; terminalPortsSum += Number.isInteger(r.ports) ? r.ports : 0; bump(portsDist, String(r.ports ?? 'нет')); }
  }
  const generatedByBrand = {}, generatedByKind = {};
  for (const g of generated) { bump(generatedByBrand, g.record.brand); bump(generatedByKind, g.kind); }

  let contactsTotal = 0, graphicTrue = 0, railTrue = 0;
  for (const row of inventory) { contactsTotal += row.contacts; if (row.graphic) graphicTrue += 1; if (row.rail) railTrue += 1; }

  stats.page = { width: page.width ?? null, height: page.height ?? null };
  stats.svgSubsetModels = svgSubsetModels.length;
  stats.svgSubsetConstructs = sortKeys(svgSubsetTotals);
  stats.artworkScaleMismatch = artworkScale.length;
  stats.terminals = terminalRecordsCount;
  stats.terminalPortsSum = terminalPortsSum;
  stats.contactsTotal = contactsTotal;
  stats.graphicTrue = graphicTrue;
  stats.railMountedModels = railTrue;
  stats.terminalBrands = sortKeys(recordBrands);
  stats.generatedByBrand = sortKeys(generatedByBrand);
  stats.generatedByKind = sortKeys(generatedByKind);
  stats.portsDistribution = sortKeys(portsDist);

  // Реестр проверок: сгруппированные коды находок.
  const groups = [
    { id: 'schema', title: 'Схема JSON, обязательные поля и типы', match: (c) => c.startsWith('STRUCT-') || c === 'MODEL-FIELD' || c === 'MODEL-ID' || c === 'MODEL-DIN' },
    { id: 'ids', title: 'Уникальность ID и бренд+артикул', match: (c) => c === 'MODEL-ID-DUP' || c === 'MODEL-ID-SHADOW' || c === 'BRAND-CODE-DUP' || c === 'TC-ID-DUP' },
    { id: 'dimensions', title: 'Габариты, страница и DIN-модули', match: (c) => c === 'MODEL-DIM' || c === 'MODEL-PAGE' || c === 'MODEL-MODULE-WIDTH' || c === 'MODEL-ARTWORK-SIZE' },
    { id: 'contacts', title: 'Контакты и их координаты', match: (c) => c.startsWith('MODEL-CONTACT') },
    { id: 'artwork', title: 'Встроенный SVG: целостность и безопасность', match: (c) => c.startsWith('SVG-') || c === 'MODEL-ARTWORK' },
    { id: 'terminals', title: 'Каталог клемм: поля, размеры, порты, ссылки', match: (c) => c.startsWith('TC-') },
    { id: 'compatibility', title: 'Совместимость и режим монтажа', match: (c) => c === 'MODEL-DIN-IMPLICIT' || c === 'TC-COMPAT-BROKEN' || c === 'TC-COMPAT-KIND' },
  ];
  const checks = groups.map((g) => {
    const related = findings.filter((f) => g.match(f.code));
    const worst = related.reduce((acc, f) => (acc === null || SEVERITY_RANK.get(f.severity) < SEVERITY_RANK.get(acc) ? f.severity : acc), null) ?? 'ok';
    return { id: g.id, title: g.title, findings: related.length, worst };
  });

  findings.sort((a, b) => SEVERITY_RANK.get(a.severity) - SEVERITY_RANK.get(b.severity) || a.code.localeCompare(b.code) || String(a.subject).localeCompare(String(b.subject)));

  return {
    findings,
    inventory,
    checks,
    stats,
    coverage: { brands: sortKeys(brands), categories: sortKeys(categories), types: sortKeys(types), recordBrands: sortKeys(recordBrands), recordKinds: sortKeys(recordKinds), recordSeries: sortKeys(recordSeries) },
  };
}

const CSV_COLUMNS = ['kind', 'id', 'name', 'code', 'brand', 'category', 'type', 'series', 'width', 'height', 'rail', 'graphic', 'din', 'contacts', 'ports', 'source', 'artwork', 'artworkSize', 'svgBytes', 'viewBox'];

function csvCell(value) {
  const s = String(value ?? '');
  return /[",\r\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function severityCounts(findings) {
  const counts = {};
  for (const s of SEVERITY_ORDER) counts[s] = 0;
  for (const f of findings) counts[f.severity] += 1;
  return counts;
}

function renderMarkdown(result, source) {
  const lines = [];
  lines.push('# AUD-0001: сводка аудита библиотеки электрооборудования');
  lines.push('');
  lines.push(`Источники: \`${source.equipmentLibrary.path}\` (sha256 \`${source.equipmentLibrary.sha256.slice(0, 16)}\`), \`${source.terminalCatalog.path}\` (sha256 \`${source.terminalCatalog.sha256.slice(0, 16)}\`).`);
  lines.push('');
  lines.push(`Моделей в рантайм-каталоге: ${result.stats.generated + result.stats.imported} (параметрических клемм ${result.stats.generated}, импортированных ${result.stats.imported}), наследуемых ${result.stats.legacy}. Записей каталога клемм: ${result.stats.records}.`);
  lines.push('');
  const counts = severityCounts(result.findings);
  lines.push('## Находки по серьёзности');
  lines.push('');
  lines.push('| Серьёзность | Количество |');
  lines.push('| --- | ---: |');
  for (const s of SEVERITY_ORDER) lines.push(`| ${s} | ${counts[s]} |`);
  lines.push('');
  lines.push('## Проверки');
  lines.push('');
  lines.push('| Проверка | Находок | Худшая |');
  lines.push('| --- | ---: | --- |');
  for (const c of result.checks) lines.push(`| ${c.id}: ${c.title} | ${c.findings} | ${c.worst} |`);
  lines.push('');
  lines.push('## Покрытие по брендам');
  lines.push('');
  lines.push('| Бренд | Моделей |');
  lines.push('| --- | ---: |');
  for (const [brand, n] of Object.entries(result.coverage.brands)) lines.push(`| ${brand} | ${n} |`);
  lines.push('');
  lines.push('## Каталог клемм по видам');
  lines.push('');
  lines.push('| Бренд/вид | Записей |');
  lines.push('| --- | ---: |');
  for (const [k, n] of Object.entries(result.coverage.recordKinds)) lines.push(`| ${k} | ${n} |`);
  lines.push('');
  const top = result.findings.filter((f) => f.severity !== 'info').slice(0, 40);
  if (top.length) {
    lines.push('## Первые находки');
    lines.push('');
    for (const f of top) lines.push(`- **${f.severity}** \`${f.code}\` ${f.subject}: ${f.message}`);
    lines.push('');
  }
  return lines.join('\n');
}

function selfTest() {
  const svgFor = (body, viewBox) => '<svg xmlns="http://www.w3.org/2000/svg" viewBox="' + viewBox + '">' + body + '</svg>';
  const toImage = (svg) => 'data:image/svg+xml;base64,' + Buffer.from(svg, 'utf8').toString('base64');
  const baseEquipment = () => ({
    page: { width: 1000, height: 2000 },
    models: [{
      id: 'visio-1-1', name: 'Автоматический выключатель 1P', code: 'T-1', category: 'Защита', width: 18, height: 90, prefix: 'QF', graphic: false,
      contacts: [{ side: 'top', name: '1', x: 9, y: 20 }, { side: 'bottom', name: '2', x: 9, y: 70 }],
      artwork: { x: 0, y: 0, width: 18, height: 90, image: toImage(svgFor('<rect width="18" height="90" fill="#cccccc"/>', '0 0 18 90')) },
    }],
    legacyModels: [],
  });
  const baseTerminals = () => [{ brand: 'DKC', code: 'T-1', series: 'T', kind: 'terminal', label: 'Клемма', source: 'selftest', color: 'gray', width: 5.2, length: 50, ports: 2, dimensionSource: 'selftest' }];
  const run = (equipment, terminals) => auditLibrary(equipment, terminals);
  const codes = (equipment, terminals) => new Set(run(equipment, terminals).findings.map((f) => f.code));
  const hasHigh = (equipment, terminals) => run(equipment, terminals).findings.some((f) => f.severity === 'critical' || f.severity === 'high');

  const cases = [];
  cases.push(['корректная библиотека без critical/high', () => !hasHigh(baseEquipment(), baseTerminals())]);
  cases.push(['дубль ID модели', () => { const e = baseEquipment(); e.legacyModels.push({ ...e.models[0], name: 'Рама' }); return codes(e, baseTerminals()).has('MODEL-ID-DUP'); }]);
  cases.push(['контакт вне габаритов', () => { const e = baseEquipment(); e.models[0].contacts[0].x = 99; return codes(e, baseTerminals()).has('MODEL-CONTACT-OOB'); }]);
  cases.push(['опасный SVG', () => { const e = baseEquipment(); e.models[0].artwork.image = toImage(svgFor('<script>alert(1)</script><rect width="18" height="90"/>', '0 0 18 90')); return codes(e, baseTerminals()).has('SVG-UNSAFE'); }]);
  cases.push(['несовпадение пропорций SVG', () => { const e = baseEquipment(); e.models[0].artwork.image = toImage(svgFor('<rect width="18" height="45"/>', '0 0 18 45')); return codes(e, baseTerminals()).has('SVG-ASPECT'); }]);
  cases.push(['нулевая ширина', () => { const e = baseEquipment(); e.models[0].width = 0; return codes(e, baseTerminals()).has('MODEL-DIM'); }]);
  cases.push(['дубль бренд+артикул', () => { const e = baseEquipment(); e.models[0].name = 'EKF Автоматический выключатель'; e.legacyModels.push({ ...e.models[0], id: 'visio-1-2' }); return codes(e, baseTerminals()).has('BRAND-CODE-DUP'); }]);
  cases.push(['клемма без ports', () => { const t = baseTerminals(); delete t[0].ports; return codes(baseEquipment(), t).has('TC-PORTS'); }]);
  cases.push(['битая ссылка compatible', () => { const t = baseTerminals(); t[0].kind = 'plate'; t[0].compatible = ['MISSING']; return codes(baseEquipment(), t).has('TC-COMPAT-BROKEN'); }]);
  cases.push(['дубль артикула клемм', () => { const t = baseTerminals(); t.push({ ...t[0] }); return codes(baseEquipment(), t).has('TC-CODE-DUP'); }]);
  cases.push(['коллизия ID из артикула', () => { const t = baseTerminals(); t[0].code = 'X-1'; t.push({ ...t[0], code: 'X_1' }); return codes(baseEquipment(), t).has('TC-ID-DUP'); }]);

  let failed = 0;
  for (const [title, fn] of cases) {
    let ok = false;
    try { ok = !!fn(); } catch (e) { console.log(`FAIL  ${title}: ${e.message}`); failed += 1; continue; }
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${title}`);
    if (!ok) failed += 1;
  }
  console.log(`\nСамопроверка: ${cases.length - failed}/${cases.length} успешно.`);
  return failed;
}

function main() {
  const src = path.resolve(opt('--src', path.join(REPO, 'src')));
  const outFile = path.resolve(opt('--out', path.join(REPO, 'docs', 'audits', 'EQUIPMENT-AUDIT-RESULTS.json')));
  const csvFile = path.resolve(opt('--csv', path.join(REPO, 'docs', 'audits', 'EQUIPMENT-INVENTORY.csv')));
  const mdArg = opt('--md', null);
  const equipmentPath = path.join(src, 'equipment-library.json');
  const terminalsPath = path.join(src, 'terminal-catalog.json');
  const equipmentRaw = readText(equipmentPath);
  const terminalsRaw = readText(terminalsPath);
  const result = auditLibrary(JSON.parse(equipmentRaw), JSON.parse(terminalsRaw));
  const counts = severityCounts(result.findings);
  const source = {
    equipmentLibrary: { path: path.relative(REPO, equipmentPath).replace(/\\/g, '/'), sha256: sha256(equipmentRaw), bytes: Buffer.byteLength(equipmentRaw) },
    terminalCatalog: { path: path.relative(REPO, terminalsPath).replace(/\\/g, '/'), sha256: sha256(terminalsRaw), bytes: Buffer.byteLength(terminalsRaw) },
  };
  const payload = { audit: 'AUD-0001', generator: 'tools/audit-equipment-library.mjs', node: process.version, source, stats: result.stats, summary: counts, checks: result.checks, coverage: result.coverage, findings: result.findings };
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  const csv = [CSV_COLUMNS.join(',')].concat(result.inventory.map((row) => CSV_COLUMNS.map((c) => csvCell(row[c])).join(','))).join('\r\n') + '\r\n';
  fs.mkdirSync(path.dirname(csvFile), { recursive: true });
  fs.writeFileSync(csvFile, csv, 'utf8');
  if (mdArg) {
    const mdFile = path.resolve(mdArg);
    fs.mkdirSync(path.dirname(mdFile), { recursive: true });
    fs.writeFileSync(mdFile, renderMarkdown(result, source) + '\n', 'utf8');
  }
  if (!hasFlag('--quiet')) {
    console.log(`AUD-0001: моделей ${result.stats.generated + result.stats.imported}, наследуемых ${result.stats.legacy}, записей клемм ${result.stats.records}`);
    console.log(`Находки: critical ${counts.critical}, high ${counts.high}, medium ${counts.medium}, low ${counts.low}, info ${counts.info}`);
    for (const c of result.checks) console.log(`  ${c.id}: ${c.findings} (${c.worst})`);
    console.log(`Результат: ${path.relative(REPO, outFile)}`);
    console.log(`Инвентаризация: ${path.relative(REPO, csvFile)}`);
  }
  return result;
}

try {
  if (hasFlag('--self-test')) process.exit(selfTest() ? 1 : 0);
  const result = main();
  process.exit(hasFlag('--fail-on-high') && result.findings.some((f) => f.severity === 'critical' || f.severity === 'high') ? 1 : 0);
} catch (error) {
  console.error('AUD-0001 audit failed: ' + (error && error.stack ? error.stack : error));
  process.exit(2);
}
