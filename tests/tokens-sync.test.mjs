// ALPHA8-UX-H-FIX (L-01): сверка src/tokens.css и src/tokens.json без расхождений.
// Тест не дублирует значения, а доказывает, что CSS-переменные и JSON-токены
// описывают один и тот же набор и совпадают по значениям. Новый токен без пары
// или изменённое значение в одном файле ломает сборку тестов, а не скрывается
// в документации. План UX-G §7, требование «сверка без расхождений».

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const css = readFileSync(resolve(root, 'src/tokens.css'), 'utf8');
const json = JSON.parse(readFileSync(resolve(root, 'src/tokens.json'), 'utf8'));

/** Пары «CSS-переменная → путь в tokens.json» для :root. */
const ROOT_PAIRS = {
  '--pp-bg': 'color.neutral.bg',
  '--pp-surface': 'color.neutral.surface',
  '--pp-surface-raised': 'color.neutral.surfaceRaised',
  '--pp-surface-sunken': 'color.neutral.surfaceSunken',
  '--pp-border': 'color.neutral.border',
  '--pp-border-control': 'color.neutral.borderControl',
  '--pp-border-strong': 'color.neutral.borderStrong',
  '--pp-text': 'color.text.primary',
  '--pp-text-secondary': 'color.text.secondary',
  '--pp-text-tertiary': 'color.text.tertiary',
  '--pp-text-disabled': 'color.text.disabled',
  '--pp-text-on-accent': 'color.text.onAccent',
  '--pp-accent-50': 'color.accent.50',
  '--pp-accent-100': 'color.accent.100',
  '--pp-accent-200': 'color.accent.200',
  '--pp-accent-300': 'color.accent.300',
  '--pp-accent-400': 'color.accent.400',
  '--pp-accent-500': 'color.accent.500',
  '--pp-accent-600': 'color.accent.600',
  '--pp-accent-700': 'color.accent.700',
  '--pp-accent-800': 'color.accent.800',
  '--pp-accent-900': 'color.accent.900',
  '--pp-success': 'color.semantic.success',
  '--pp-success-bg': 'color.semantic.success.bg',
  '--pp-warning': 'color.semantic.warning',
  '--pp-warning-bg': 'color.semantic.warning.bg',
  '--pp-error': 'color.semantic.error',
  '--pp-error-bg': 'color.semantic.error.bg',
  '--pp-info': 'color.semantic.info',
  '--pp-info-bg': 'color.semantic.info.bg',
  '--pp-brand-mark': 'color.brand.mark',
  '--pp-brand-ink': 'color.brand.ink',
  '--pp-font-sans': 'typography.fontFamily.sans',
  '--pp-font-mono': 'typography.fontFamily.mono',
  '--pp-fs-2xs': 'typography.fontSize.2xs',
  '--pp-fs-xs': 'typography.fontSize.xs',
  '--pp-fs-sm': 'typography.fontSize.sm',
  '--pp-fs-md': 'typography.fontSize.md',
  '--pp-fs-lg': 'typography.fontSize.lg',
  '--pp-fs-xl': 'typography.fontSize.xl',
  '--pp-fs-2xl': 'typography.fontSize.2xl',
  '--pp-lh-tight': 'typography.lineHeight.tight',
  '--pp-lh-normal': 'typography.lineHeight.normal',
  '--pp-fw-regular': 'typography.fontWeight.regular',
  '--pp-fw-medium': 'typography.fontWeight.medium',
  '--pp-fw-bold': 'typography.fontWeight.bold',
  '--pp-tracking-caps': 'typography.letterSpacing.caps',
  '--pp-space-1': 'space.1',
  '--pp-space-2': 'space.2',
  '--pp-space-3': 'space.3',
  '--pp-space-4': 'space.4',
  '--pp-space-5': 'space.5',
  '--pp-space-6': 'space.6',
  '--pp-radius-xs': 'radius.xs',
  '--pp-radius-sm': 'radius.sm',
  '--pp-radius-md': 'radius.md',
  '--pp-radius-lg': 'radius.lg',
  '--pp-control-h': 'size.controlH',
  '--pp-control-h-sm': 'size.controlHSm',
  '--pp-row-tree': 'size.treeRow',
  '--pp-row-table': 'size.tableRow',
  '--pp-topbar-h': 'size.topbarH',
  '--pp-toolbar-h': 'size.toolbarH',
  '--pp-statusbar-h': 'size.statusbarH',
  '--pp-rail-w': 'size.railW',
  '--pp-tree-w': 'size.treeW',
  '--pp-inspector-w': 'size.inspectorW',
  '--pp-canvas-min': 'size.canvasMin',
  '--pp-module-w': 'size.moduleW',
  '--pp-icon-sm': 'size.iconSm',
  '--pp-icon-md': 'size.iconMd',
  '--pp-icon-lg': 'size.iconLg',
  '--pp-icon-stroke': 'size.iconStroke',
  '--pp-duration-fast': 'motion.durationFast',
  '--pp-duration': 'motion.duration',
  '--pp-ease': 'motion.ease',
  '--pp-shadow-1': 'elevation.shadow1',
  '--pp-shadow-2': 'elevation.shadow2',
  '--pp-focus-ring': 'focus.ring',
};

/** Пары для блока [data-density=comfortable]. */
const DENSITY_PAIRS = {
  '--pp-control-h': 'density.comfortable.controlH',
  '--pp-control-h-sm': 'density.comfortable.controlHSm',
  '--pp-row-tree': 'density.comfortable.treeRow',
  '--pp-row-table': 'density.comfortable.tableRow',
  '--pp-space-3': 'density.comfortable.space3',
  '--pp-space-4': 'density.comfortable.space4',
};

const DECLARATION = /(--pp-[a-z0-9-]+)\s*:\s*([^;]+);/g;

function block(text, selector) {
  const plain = text.replace(/\/\*[\s\S]*?\*\//g, '');
  const start = plain.indexOf(selector);
  assert.notEqual(start, -1, `в tokens.css нет блока ${selector}`);
  const open = plain.indexOf('{', start);
  const close = plain.indexOf('}', open);
  assert.ok(open !== -1 && close !== -1, `блок ${selector} не закрыт`);
  return plain.slice(open + 1, close);
}

function declarations(source) {
  const result = new Map();
  for (const match of source.matchAll(DECLARATION)) result.set(match[1], match[2].trim());
  return result;
}

/** Приведение значений: пробелы, регистр и ведущий ноль не считаются расхождением. */
function normalize(value) {
  return String(value)
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/(^|[^\d.])\.(?=\d)/g, '$10.');
}

function jsonValue(path) {
  const leaf = path.split('.').reduce((node, key) => (node == null ? undefined : node[key]), json);
  return typeof leaf === 'string' ? { value: leaf } : leaf;
}

/**
 * Справочные записи tokens.json без собственной CSS-переменной: пороги медиаправил.
 * Значения media-запросов в tokens.css заданы как max-width (1599/1279/1023),
 * то есть на единицу меньше границ, поэтому сверка выполняется вручную в отчёте,
 * а не как равенство значений токенов.
 */
const DOC_ONLY_JSON_PATHS = new Set([
  'breakpoints.full', 'breakpoints.medium', 'breakpoints.compact', 'breakpoints.drawer',
]);

function jsonLeaves(node, prefix = '', into = new Map()) {
  if (!node || typeof node !== 'object') return into;
  for (const [key, value] of Object.entries(node)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (key === 'description' || key === 'note' || key === 'title') continue;
    if (value && typeof value === 'object') {
      if (typeof value.value === 'string') {
        into.set(path, value.value);
        if (typeof value.bg === 'string') into.set(`${path}.bg`, value.bg);
      } else {
        jsonLeaves(value, path, into);
      }
    }
  }
  return into;
}

test('tokens.css и tokens.json совпадают по базовым токенам', () => {
  const cssVars = declarations(block(css, ':root {'));
  for (const [name, path] of Object.entries(ROOT_PAIRS)) {
    assert.ok(cssVars.has(name), `CSS: отсутствует переменная ${name}`);
    const token = jsonValue(path);
    assert.ok(token && typeof token.value === 'string', `JSON: отсутствует токен ${path}`);
    assert.equal(normalize(cssVars.get(name)), normalize(token.value), `расхождение ${name} ↔ ${path}`);
  }
});

test('tokens.css и tokens.json совпадают по плотности comfortable', () => {
  const density = declarations(block(css, '[data-density=comfortable] {'));
  for (const [name, path] of Object.entries(DENSITY_PAIRS)) {
    assert.ok(density.has(name), `CSS: отсутствует переменная плотности ${name}`);
    const token = jsonValue(path);
    assert.ok(token && typeof token.value === 'string', `JSON: отсутствует токен ${path}`);
    assert.equal(normalize(density.get(name)), normalize(token.value), `расхождение плотности ${name} ↔ ${path}`);
  }
});

test('нет токенов без пары ни в CSS, ни в JSON', () => {
  const cssVars = new Set(declarations(block(css, ':root {')).keys());
  const unmappedCss = [...cssVars].filter((name) => !(name in ROOT_PAIRS));
  assert.deepEqual(unmappedCss, [], `CSS-переменные без пары в JSON: ${unmappedCss.join(', ')}`);

  const density = new Set(declarations(block(css, '[data-density=comfortable] {')).keys());
  const unmappedDensity = [...density].filter((name) => !(name in DENSITY_PAIRS));
  assert.deepEqual(unmappedDensity, [], `переменные плотности без пары в JSON: ${unmappedDensity.join(', ')}`);

  const jsonPaths = new Set(jsonLeaves(json).keys());
  const mappedJson = new Set([...Object.values(ROOT_PAIRS), ...Object.values(DENSITY_PAIRS)]);
  const unmappedJson = [...jsonPaths].filter((path) => !mappedJson.has(path) && !DOC_ONLY_JSON_PATHS.has(path));
  assert.deepEqual(unmappedJson, [], `JSON-токены без пары в CSS: ${unmappedJson.join(', ')}`);
});
