import assert from 'node:assert/strict';
import { test } from 'node:test';
import JSZip from 'jszip';
import { loadModel } from '../poc/dinproj-format/load-model.mjs';
import {
  DINPROJ_FORMAT,
  DINPROJ_VERSION,
  DINPROJ_DIRECTORIES,
  defaultLimits,
  packDinproj,
  unpackDinproj,
  inspectDinproj,
  validateEntryPath,
} from '../poc/dinproj-format/src/dinproj.ts';

const m = await loadModel();
const parseProject = (text) => m.parseProject(text);
const canonical = (project) => m.parseProject(JSON.stringify(project));

async function craftZip(files, manifest = { format: DINPROJ_FORMAT, version: DINPROJ_VERSION, projectVersion: 4 }) {
  const zip = new JSZip();
  if (manifest !== null) zip.file('manifest.json', JSON.stringify(manifest));
  for (const [name, content] of Object.entries(files)) zip.file(name, content);
  return zip.generateAsync({ type: 'uint8array' });
}

test('roundtrip preserves the project exactly and records a manifest', async () => {
  const project = m.exampleProject();
  const { bytes, manifest } = await packDinproj(project, { parseProject, createdAt: '2026-12-08T00:00:00.000Z', generator: 'test' });
  assert.equal(bytes[0], 0x50);
  assert.equal(bytes[1], 0x4b); // ZIP "PK" signature
  assert.equal(manifest.format, DINPROJ_FORMAT);
  assert.equal(manifest.version, DINPROJ_VERSION);
  assert.equal(manifest.projectVersion, 4);
  assert.equal(manifest.createdAt, '2026-12-08T00:00:00.000Z');
  assert.equal(manifest.generator, 'test');

  const { project: restored, manifest: readManifest, entries } = await unpackDinproj(bytes, { parseProject });
  assert.deepEqual(restored, canonical(project));
  assert.deepEqual(readManifest, manifest);
  assert.ok(entries.includes('project.json'));
  assert.ok(entries.includes('manifest.json'));
  for (const dir of DINPROJ_DIRECTORIES) assert.ok(entries.includes(dir + '/'), 'missing dir ' + dir);
});

test('inspect reads the envelope without validating the project body', async () => {
  const { bytes } = await packDinproj(m.blankProject('preview', 'free'), { parseProject });
  const info = await inspectDinproj(bytes);
  assert.equal(info.manifest.projectVersion, 4);
  assert.ok(info.projectBytes > 0);
  assert.ok(info.entries.includes('project.json'));
});

test('unpack migrates an embedded legacy (v1) project.json', async () => {
  const legacy = m.blankProject('legacy', 'free');
  legacy.version = 1;
  delete legacy.layers;
  delete legacy.guides;
  const bytes = await craftZip(
    { 'project.json': JSON.stringify(legacy) },
    { format: DINPROJ_FORMAT, version: DINPROJ_VERSION, projectVersion: 1 },
  );
  const { project, manifest } = await unpackDinproj(bytes, { parseProject });
  assert.equal(project.version, 4);
  assert.equal(manifest.projectVersion, 1);
  assert.deepEqual(project.layers.map((l) => l.id), ['base']);
});

test('rejects a non-ZIP payload', async () => {
  await assert.rejects(unpackDinproj(new Uint8Array([1, 2, 3, 4, 5])), /повреждён|ZIP/);
  await assert.rejects(unpackDinproj(new Uint8Array(0)), /Пустой архив/);
});

test('rejects unsupported container versions and missing files', async () => {
  const proj = { 'project.json': '{}' };
  await assert.rejects(
    craftZip(proj, { format: DINPROJ_FORMAT, version: 2, projectVersion: 4 }).then((b) => unpackDinproj(b, { parseProject })),
    /версия контейнера/,
  );
  await assert.rejects(
    craftZip(proj, { format: 'something-else', version: 1, projectVersion: 4 }).then((b) => unpackDinproj(b, { parseProject })),
    /не архив DINPROJ/,
  );
  await assert.rejects(craftZip(proj, null).then((b) => unpackDinproj(b, { parseProject })), /manifest\.json/);
  await assert.rejects(craftZip({}, undefined).then((b) => unpackDinproj(b, { parseProject })), /project\.json/);
});

test('rejects entries outside the fixed DINPROJ layout (ZIP-slip guard)', async () => {
  const bytes = await craftZip({ 'project.json': '{}', 'secrets/key.txt': 'x' });
  await assert.rejects(unpackDinproj(bytes, { parseProject }), /Недопустимый каталог/);
});

test('validateEntryPath accepts the layout and blocks traversal and absolutes', () => {
  assert.deepEqual(validateEntryPath('project.json'), { name: 'project.json', directory: false });
  assert.deepEqual(validateEntryPath('architecture/plan.svg'), { name: 'architecture/plan.svg', directory: false });
  assert.deepEqual(validateEntryPath('assets/'), { name: 'assets', directory: true });
  for (const bad of ['../evil.txt', 'a/../../evil.txt', '/abs.txt', 'C:\\x.txt', 'assets\\x.txt', '', 'design/x.svg', 'project.json/sub', 'a//b.svg']) {
    assert.throws(() => validateEntryPath(bad), undefined, 'should reject: ' + JSON.stringify(bad));
  }
});

test('extra payload files are allowed only under the fixed directories', async () => {
  const project = m.blankProject('extras', 'free');
  const { bytes } = await packDinproj(project, {
    parseProject,
    extraFiles: { 'assets/logo.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>', 'documents/readme.txt': 'hello' },
  });
  const info = await inspectDinproj(bytes);
  assert.ok(info.entries.includes('assets/logo.svg'));
  assert.ok(info.entries.includes('documents/readme.txt'));

  await assert.rejects(packDinproj(project, { parseProject, extraFiles: { '../x': 'x' } }), /Недопустимый сегмент|Недопустимый каталог|разделитель|запрещён/);
  await assert.rejects(packDinproj(project, { parseProject, extraFiles: { 'secrets/x': 'x' } }), /Недопустимый каталог/);
  await assert.rejects(packDinproj(project, { parseProject, extraFiles: { 'project.json': 'x' } }), /Служебные файлы/);
});

test('enforces archive and project size limits', async () => {
  const { bytes } = await packDinproj(m.blankProject('limits', 'free'), { parseProject });
  await assert.rejects(unpackDinproj(bytes, { parseProject, limits: { maxArchiveBytes: 10 } }), /размер/);
  await assert.rejects(unpackDinproj(bytes, { parseProject, limits: { maxProjectBytes: 10 } }), /размер/);
  await assert.rejects(packDinproj(m.blankProject('limits', 'free'), { parseProject, limits: { maxArchiveBytes: 10 } }), /размер/);
});

test('a corrupted archive is rejected', async () => {
  const { bytes } = await packDinproj(m.exampleProject(), { parseProject });
  const corrupted = Uint8Array.from(bytes);
  // Flip a byte in the compressed payload area, keeping the ZIP signature intact.
  const index = Math.floor(corrupted.length / 2);
  corrupted[index] ^= 0xff;
  await assert.rejects(unpackDinproj(corrupted, { parseProject }));
});

test('default limits are sane and configurable values are positive', () => {
  assert.equal(defaultLimits.maxProjectBytes, 150 * 1024 * 1024);
  assert.ok(defaultLimits.maxArchiveBytes >= defaultLimits.maxProjectBytes);
  assert.ok(defaultLimits.maxEntries >= 100);
});
