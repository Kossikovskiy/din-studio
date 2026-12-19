// INFRA-ALPHA8-J2-A (REV-J2A-006) · проверка рабочего worktree перед тестами.
//
// Проблема: при запуске `npm test` из другой ветки/каталога guard-тест может
// отсутствовать, и ложный PASS принимается за проверку задачи. Эта процедура
// завершается с ошибкой ДО запуска тестов, если рабочее состояние не совпадает
// с ожидаемым. Обычный `npm test` не привязан к конкретной feature-ветке:
// ветка и контрольный ref передаются явно аргументами.
//
// Примеры:
//   node tools/verify-worktree.mjs
//   node tools/verify-worktree.mjs --expect-branch alpha8/unified-equipment-library-j
//   node tools/verify-worktree.mjs --expect-branch <branch> --expect-ref <sha>
//   node tools/verify-worktree.mjs --require tests/unified-library-integration.test.mjs
//
// Проверяются: текущая директория = корень Git; корень читается из git;
// каталог принадлежит worktree; активная ветка; ожидаемый ref/SHA; обязательные
// файлы и непустой набор tests/**/*.test.mjs.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

function fail(message) {
  console.error('FAIL ' + message);
  process.exit(1);
}
function pass(message) {
  console.log('PASS ' + message);
}
function git(args) {
  return execFileSync('git', args, { encoding: 'utf8' }).trim();
}
function samePath(a, b) {
  const norm = (value) => {
    const real = fs.realpathSync.native(value);
    return process.platform === 'win32' ? real.toLowerCase() : real;
  };
  return norm(a) === norm(b);
}
function parseArgs(argv) {
  const result = { branch: '', ref: '', require: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === '--expect-branch' && next) { result.branch = next; i += 1; continue; }
    if (arg === '--expect-ref' && next) { result.ref = next; i += 1; continue; }
    if (arg === '--require' && next) { result.require.push(next); i += 1; continue; }
    fail('Неизвестный аргумент: ' + arg);
  }
  return result;
}

const options = parseArgs(process.argv.slice(2));

// 1. Текущая директория и корень Git.
const cwd = fs.realpathSync.native(process.cwd());
let root;
try {
  root = git(['rev-parse', '--show-toplevel']);
} catch {
  fail('Текущая директория не является Git-репозиторием: ' + cwd);
}
if (!samePath(cwd, root)) {
  fail('Запускайте проверку из корня репозитория. cwd=' + cwd + '; git root=' + root);
}
pass('текущая директория совпадает с корнем Git: ' + root);

// 2. Принадлежность к worktree.
let worktrees;
try {
  worktrees = git(['worktree', 'list', '--porcelain']);
} catch (error) {
  fail('Не удалось прочитать список worktree: ' + (error instanceof Error ? error.message : String(error)));
}
const blocks = worktrees.split(/\r?\n\r?\n/).map((block) => {
  const entry = { path: '', head: '', branch: '', detached: false };
  for (const line of block.split(/\r?\n/)) {
    if (line.startsWith('worktree ')) entry.path = line.slice('worktree '.length);
    else if (line.startsWith('HEAD ')) entry.head = line.slice('HEAD '.length);
    else if (line.startsWith('branch ')) entry.branch = line.slice('branch '.length);
    else if (line === 'detached') entry.detached = true;
  }
  return entry;
}).filter((entry) => entry.path);
const current = worktrees && blocks.find((entry) => path.resolve(entry.path) === path.resolve(root));
if (!current) fail('Каталог не найден в `git worktree list`: ' + root);
const linked = blocks[0] !== current;
pass((linked ? 'связанный worktree' : 'основной worktree') + ': ' + current.path);

// 3. Активная ветка.
let branch;
try {
  branch = git(['rev-parse', '--abbrev-ref', 'HEAD']);
} catch {
  fail('Не удалось определить активную ветку');
}
if (branch === 'HEAD') {
  fail('HEAD не указывает на ветку (detached). Укажите ветку перед запуском тестов.');
}
pass('активная ветка: ' + branch);
if (options.branch) {
  const expected = options.branch.replace(/^refs\/heads\//, '');
  if (branch !== expected) fail('Ожидалась ветка ' + expected + ', активна ' + branch);
  pass('ветка совпадает с ожидаемой: ' + expected);
}

// 4. Контрольный ref/SHA.
const head = git(['rev-parse', 'HEAD']);
pass('HEAD: ' + head);
if (options.ref) {
  let expected;
  try {
    expected = git(['rev-parse', '--verify', options.ref + '^{commit}']);
  } catch {
    fail('Контрольный ref не найден: ' + options.ref);
  }
  if (expected !== head) {
    fail('HEAD не совпадает с контрольным ref. HEAD=' + head + '; ' + options.ref + '=' + expected);
  }
  pass('HEAD совпадает с контрольным ref: ' + options.ref);
}

// 5. Обязательные файлы и набор тестов.
for (const required of options.require) {
  const target = path.resolve(root, required);
  if (!fs.existsSync(target)) fail('Отсутствует обязательный файл: ' + required);
  pass('обязательный файл на месте: ' + required);
}
if (!fs.existsSync(path.resolve(root, 'package.json'))) fail('Отсутствует package.json');
const tests = fs.globSync('tests/**/*.test.mjs', { cwd: root });
if (!tests.length) fail('Не найдено ни одного tests/**/*.test.mjs — запуск тестов бессмыслен.');
pass('найдено тестовых файлов: ' + tests.length);

pass('предварительная проверка worktree пройдена');
