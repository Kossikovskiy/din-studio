import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { loadModel } from '../poc/dinproj-format/load-model.mjs';
import { writeFileAtomic } from '../poc/dinproj-format/host-write.mjs';
import {
  DINPROJ_FORMAT,
  DINPROJ_VERSION,
  DINPROJ_DIRECTORIES,
  defaultLimits,
  packDinproj,
  unpackDinproj,
  inspectDinproj,
  validateEntryPath,
  crc32,
} from '../poc/dinproj-format/src/dinproj.ts';

const m = await loadModel();
const parseProject = (text) => m.parseProject(text);
const canonical = (project) => m.parseProject(JSON.stringify(project));
const encoder = new TextEncoder();

// ------------------------------------------------------- hostile ZIP builder
//
// Deliberately independent of src/dinproj.ts so the reader is tested against
// bytes it did not produce. Supports the exact defects under review: duplicate
// names, traversal, backslashes, drive letters, ZIP64 markers, encryption flags,
// unsupported methods, wrong CRCs and lying size headers (ZIP bombs).

function u16(bytes, offset, value) {
  bytes[offset] = value & 0xff;
  bytes[offset + 1] = (value >>> 8) & 0xff;
}

function u32(bytes, offset, value) {
  bytes[offset] = value & 0xff;
  bytes[offset + 1] = (value >>> 8) & 0xff;
  bytes[offset + 2] = (value >>> 16) & 0xff;
  bytes[offset + 3] = (value >>> 24) & 0xff;
}

async function deflate(data) {
  const stream = new CompressionStream('deflate-raw');
  const writer = stream.writable.getWriter();
  const pump = (async () => {
    await writer.write(data);
    await writer.close();
  })();
  const reader = stream.readable.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.length;
  }
  await pump;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

async function craftZip(entries, options = {}) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const entry of entries) {
    const nameBytes = entry.nameBytes ?? encoder.encode(entry.name);
    const data = typeof entry.data === 'string' ? encoder.encode(entry.data) : (entry.data ?? new Uint8Array(0));
    const method = entry.method ?? 0;
    const payload = method === 8 ? await deflate(data) : data;
    const crc = entry.crc ?? crc32(data);
    const uncompressed = entry.declaredUncompressed ?? data.length;
    const compressed = entry.declaredCompressed ?? payload.length;
    const flags = entry.flags ?? (/[^\x20-\x7e]/.test(entry.name) ? 0x0800 : 0);
    const localName = entry.localName !== undefined ? encoder.encode(entry.localName) : nameBytes;

    const local = new Uint8Array(30 + localName.length + payload.length);
    u32(local, 0, 0x04034b50);
    u16(local, 4, 20);
    u16(local, 6, flags);
    u16(local, 8, method);
    u16(local, 10, 0);
    u16(local, 12, 0x21);
    u32(local, 14, crc);
    u32(local, 18, entry.localCompressed ?? compressed);
    u32(local, 22, entry.localUncompressed ?? uncompressed);
    u16(local, 26, localName.length);
    u16(local, 28, 0);
    local.set(localName, 30);
    local.set(payload, 30 + localName.length);
    locals.push(local);

    const central = new Uint8Array(46 + nameBytes.length);
    u32(central, 0, 0x02014b50);
    u16(central, 4, 20);
    u16(central, 6, 20);
    u16(central, 8, flags);
    u16(central, 10, method);
    u16(central, 12, 0);
    u16(central, 14, 0x21);
    u32(central, 16, crc);
    u32(central, 20, entry.zip64Compressed ? 0xffffffff : compressed);
    u32(central, 24, entry.zip64Uncompressed ? 0xffffffff : uncompressed);
    u16(central, 28, nameBytes.length);
    u16(central, 30, 0);
    u16(central, 32, 0);
    u16(central, 34, 0);
    u16(central, 36, 0);
    u32(central, 38, 0);
    u32(central, 42, offset);
    central.set(nameBytes, 46);
    centrals.push(central);

    offset += local.length;
  }

  const cdSize = centrals.reduce((sum, chunk) => sum + chunk.length, 0);
  const eocd = new Uint8Array(22);
  u32(eocd, 0, 0x06054b50);
  u16(eocd, 4, options.disk ?? 0);
  u16(eocd, 6, options.cdDisk ?? 0);
  u16(eocd, 8, options.onDisk ?? entries.length);
  u16(eocd, 10, entries.length);
  u32(eocd, 12, cdSize);
  u32(eocd, 16, offset);

  const out = new Uint8Array(offset + cdSize + eocd.length);
  let cursor = 0;
  for (const chunk of [...locals, ...centrals, eocd]) {
    out.set(chunk, cursor);
    cursor += chunk.length;
  }
  return out;
}

const manifestJson = (overrides = {}) =>
  JSON.stringify({ format: DINPROJ_FORMAT, version: DINPROJ_VERSION, projectVersion: 4, ...overrides });

function baseEntries(projectText = '{}', manifest = manifestJson()) {
  return [
    { name: 'manifest.json', data: manifest },
    { name: 'project.json', data: projectText },
  ];
}

// ------------------------------------------------------------------- roundtrip

test('roundtrip preserves the project exactly and records a manifest', async () => {
  const project = m.exampleProject();
  const { bytes, manifest } = await packDinproj(project, {
    parseProject,
    createdAt: '2026-12-08T00:00:00.000Z',
    generator: 'test',
  });
  assert.equal(bytes[0], 0x50);
  assert.equal(bytes[1], 0x4b);
  assert.equal(manifest.format, DINPROJ_FORMAT);
  assert.equal(manifest.version, DINPROJ_VERSION);
  assert.equal(manifest.projectVersion, 4);

  const { project: restored, manifest: readManifest, entries, preserved } = await unpackDinproj(bytes, { parseProject });
  assert.deepEqual(restored, canonical(project));
  assert.deepEqual(readManifest, manifest);
  assert.deepEqual(preserved, []);
  for (const name of ['manifest.json', 'project.json', ...DINPROJ_DIRECTORIES.map((d) => d + '/')]) {
    assert.ok(entries.includes(name), 'missing entry ' + name);
  }
});

test('inspect reads the envelope without inflating the project', async () => {
  const { bytes } = await packDinproj(m.blankProject('preview', 'free'), { parseProject });
  const info = await inspectDinproj(bytes);
  assert.equal(info.manifest.projectVersion, 4);
  assert.ok(info.projectBytes > 0);
  assert.ok(info.totalUncompressedBytes >= info.projectBytes);
  assert.ok(info.entries.includes('project.json'));
});

// ------------------------------------------------------- legacy JSON in archive

test('unpack migrates embedded JSON v1, v2 and v3 projects', async () => {
  for (const version of [1, 2, 3]) {
    const legacy = m.blankProject('legacy-' + version, 'free');
    legacy.version = version;
    if (version === 1) {
      delete legacy.layers;
      delete legacy.guides;
    }
    const bytes = await craftZip(
      baseEntries(JSON.stringify(legacy), manifestJson({ projectVersion: version })),
    );
    const { project, manifest } = await unpackDinproj(bytes, { parseProject });
    assert.equal(project.version, 4, 'migrated from v' + version);
    assert.equal(manifest.projectVersion, version);
    assert.deepEqual(project, canonical(legacy));
  }
});

test('unpack keeps v4 wireDefaults and custom figures intact', async () => {
  const project = m.exampleProject();
  project.customFigures = [m.validateFigure(figureFixture())];
  const { bytes } = await packDinproj(project, { parseProject });
  const { project: restored } = await unpackDinproj(bytes, { parseProject });
  assert.equal(restored.customFigures.length, 1);
  assert.equal(restored.wireDefaults?.style.kind, project.wireDefaults?.style.kind);
});

function figureFixture() {
  return {
    id: 'dinproj-test',
    name: 'Test',
    brand: 'Maker',
    series: 'S',
    category: 'Protection',
    code: 'T1',
    prefix: 'Q',
    width: 18,
    height: 60,
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 18 60"><rect width="18" height="60"/></svg>',
    source: 'test only',
    license: 'test',
    contacts: [{ id: 'a', name: 'A', x: 9, y: 0, side: 'top' }],
    snapPoints: [],
    snapLines: [],
    variants: [],
  };
}

// ------------------------------------------------------- P1: decompression limits

test('a lying size header cannot bypass the project byte limit (ZIP bomb)', async () => {
  // Declared 100 bytes, actually 4 MB: the early metadata check passes, so only
  // the real byte budget can stop it.
  const bomb = 'x'.repeat(4 * 1024 * 1024);
  const bytes = await craftZip([
    { name: 'manifest.json', data: manifestJson() },
    { name: 'project.json', data: bomb, method: 8, declaredUncompressed: 100, localUncompressed: 100 },
  ]);
  await assert.rejects(
    unpackDinproj(bytes, { parseProject, limits: { maxProjectBytes: 64 * 1024, maxTotalBytes: 8 * 1024 * 1024 } }),
    /превышают допустимый размер/,
  );
});

test('a lying header is also stopped for the manifest', async () => {
  const bytes = await craftZip([
    { name: 'manifest.json', data: 'x'.repeat(1024 * 1024), method: 8, declaredUncompressed: 10 },
    { name: 'project.json', data: '{}' },
  ]);
  await assert.rejects(unpackDinproj(bytes, { limits: { maxManifestBytes: 4096 } }), /превышают допустимый размер/);
});

test('the total unpacked budget is enforced across entries', async () => {
  const project = m.blankProject('budget', 'free');
  const { bytes } = await packDinproj(project, { parseProject });
  const projectBytes = Buffer.byteLength(JSON.stringify(canonical(project), null, 2));
  await assert.rejects(
    unpackDinproj(bytes, { parseProject, limits: { maxTotalBytes: Math.max(1, Math.floor(projectBytes / 2)) } }),
    /превышают допустимый размер/,
  );
});

test('inspect does not inflate the project, so a bomb can be previewed safely', async () => {
  const bomb = 'x'.repeat(4 * 1024 * 1024);
  const bytes = await craftZip([
    { name: 'manifest.json', data: manifestJson() },
    { name: 'project.json', data: bomb, method: 8, declaredUncompressed: 100 },
  ]);
  const info = await inspectDinproj(bytes, { limits: { maxTotalBytes: 4096, maxProjectBytes: 4096 } });
  assert.equal(info.projectBytes, 100);
  await assert.rejects(unpackDinproj(bytes, { limits: { maxProjectBytes: 4096, maxTotalBytes: 4096 } }));
});

test('unknown payload entries are never inflated (regression: global CRC check)', async () => {
  // JSZip's checkCRC32 used to decompress every entry; this archive would fail
  // if the 4 MB asset were inflated under a 64 KB budget.
  const asset = 'y'.repeat(4 * 1024 * 1024);
  const project = m.blankProject('opaque', 'free');
  const projectText = JSON.stringify(project, null, 2);
  const bytes = await craftZip([
    { name: 'manifest.json', data: manifestJson() },
    { name: 'project.json', data: projectText },
    { name: 'assets/huge.bin', data: asset, method: 8, declaredUncompressed: asset.length },
  ]);
  const { preserved } = await unpackDinproj(bytes, { parseProject, limits: { maxTotalBytes: 64 * 1024 } });
  assert.equal(preserved.length, 1);
  assert.equal(preserved[0].name, 'assets/huge.bin');
  assert.ok(preserved[0].compressed.length < 16 * 1024, 'asset kept compressed, not inflated');
});

test('limits must be positive numbers', async () => {
  const { bytes } = await packDinproj(m.blankProject('limits', 'free'), { parseProject });
  await assert.rejects(unpackDinproj(bytes, { parseProject, limits: { maxTotalBytes: 0 } }), /Некорректный лимит/);
  await assert.rejects(packDinproj(m.blankProject('x', 'free'), { parseProject, limits: { maxEntries: -1 } }), /Некорректный лимит/);
});

// --------------------------------------------------- P2: names and duplicates

test('duplicate entry names are rejected instead of silently merged', async () => {
  const bytes = await craftZip([
    ...baseEntries(),
    { name: 'assets/logo.svg', data: 'first' },
    { name: 'assets/logo.svg', data: 'second' },
  ]);
  await assert.rejects(unpackDinproj(bytes, { parseProject }), /Повторяющееся имя записи/);
});

test('names that collide only by case are rejected (Windows)', async () => {
  const bytes = await craftZip([
    ...baseEntries(),
    { name: 'assets/Logo.svg', data: 'a' },
    { name: 'assets/logo.svg', data: 'b' },
  ]);
  await assert.rejects(unpackDinproj(bytes, { parseProject }), /Повторяющееся имя записи/);
});

test('raw names are validated before any normalization (ZIP-slip)', async () => {
  const cases = [
    '../evil.txt',
    'assets/../../evil.txt',
    '/etc/passwd',
    'C:\\Windows\\evil.txt',
    'assets\\evil.svg',
    'design/plan.svg',
    'project.json/nested',
    'assets//double.svg',
    'assets/trailing.',
    'assets/trailing ',
  ];
  for (const name of cases) {
    const bytes = await craftZip([...baseEntries(), { name, data: 'x' }]);
    await assert.rejects(unpackDinproj(bytes, { parseProject }), undefined, 'should reject ' + JSON.stringify(name));
  }
});

test('a traversal name is rejected, not silently collapsed', async () => {
  // JSZip used to rewrite "../../evil.txt" to "evil.txt" before we saw it.
  const bytes = await craftZip([...baseEntries(), { name: '../../evil.txt', data: 'pwn' }]);
  await assert.rejects(unpackDinproj(bytes, { parseProject }), /Недопустимый сегмент пути/);
});

test('local header name must match the central directory name', async () => {
  const bytes = await craftZip([
    ...baseEntries(),
    { name: 'assets/a.svg', localName: 'assets/b.svg', data: 'x' },
  ]);
  await assert.rejects(unpackDinproj(bytes, { parseProject }), /не совпадает/);
});

test('non-ASCII names without the UTF-8 flag are rejected', async () => {
  const bytes = await craftZip([
    ...baseEntries(),
    { name: 'assets/схема.svg', nameBytes: encoder.encode('assets/схема.svg'), flags: 0, data: 'x' },
  ]);
  await assert.rejects(unpackDinproj(bytes, { parseProject }), /не-ASCII/);
});

test('validateEntryPath accepts the layout and blocks traversal and absolutes', () => {
  assert.deepEqual(validateEntryPath('project.json'), { name: 'project.json', directory: false });
  assert.deepEqual(validateEntryPath('architecture/plan.svg'), { name: 'architecture/plan.svg', directory: false });
  assert.deepEqual(validateEntryPath('assets/'), { name: 'assets', directory: true });
  for (const bad of ['../evil.txt', 'a/../../evil.txt', '/abs.txt', 'C:\\x.txt', 'assets\\x.txt', '', 'design/x.svg', 'project.json/sub', 'a//b.svg', 'assets/x.', 'a\u0000b']) {
    assert.throws(() => validateEntryPath(bad), undefined, 'should reject: ' + JSON.stringify(bad));
  }
});

test('extra payload files are allowed only under the fixed directories', async () => {
  const project = m.blankProject('extras', 'free');
  const { bytes } = await packDinproj(project, {
    parseProject,
    extraFiles: { 'assets/logo.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>', 'documents/readme.txt': 'hello' },
  });
  const { preserved } = await unpackDinproj(bytes, { parseProject });
  assert.deepEqual(preserved.map((entry) => entry.name).sort(), ['assets/logo.svg', 'documents/readme.txt']);

  await assert.rejects(packDinproj(project, { parseProject, extraFiles: { '../x': 'x' } }), /Недопустимый/);
  await assert.rejects(packDinproj(project, { parseProject, extraFiles: { 'secrets/x': 'x' } }), /Недопустимый каталог/);
  await assert.rejects(packDinproj(project, { parseProject, extraFiles: { 'project.json': 'x' } }), /Служебные файлы/);
});

test('unknown-but-allowed entries survive a re-pack unchanged', async () => {
  const project = m.blankProject('preserve', 'free');
  const first = await packDinproj(project, {
    parseProject,
    createdAt: '2026-12-08T00:00:00.000Z',
    extraFiles: { 'assets/logo.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>', 'documents/n.txt': 'hello' },
  });
  const opened = await unpackDinproj(first.bytes, { parseProject });
  const second = await packDinproj(opened.project, {
    parseProject,
    createdAt: '2026-12-08T00:00:00.000Z',
    preserve: opened.preserved,
  });
  const reopened = await unpackDinproj(second.bytes, { parseProject });
  assert.deepEqual(reopened.entries, opened.entries);
  assert.deepEqual(
    reopened.preserved.map((entry) => [entry.name, entry.crc32, entry.uncompressedSize]),
    opened.preserved.map((entry) => [entry.name, entry.crc32, entry.uncompressedSize]),
  );

  const zip = await JSZip.loadAsync(second.bytes);
  assert.equal(await zip.file('assets/logo.svg').async('string'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  assert.equal(await zip.file('documents/n.txt').async('string'), 'hello');
});

// ------------------------------------------------ container integrity / limits

test('rejects a non-ZIP payload and an empty archive', async () => {
  await assert.rejects(unpackDinproj(new Uint8Array([1, 2, 3, 4, 5])), /повреждён|ZIP/);
  await assert.rejects(unpackDinproj(new Uint8Array(0)), /Пустой архив/);
});

test('rejects a truncated archive', async () => {
  const { bytes } = await packDinproj(m.exampleProject(), { parseProject });
  await assert.rejects(unpackDinproj(bytes.slice(0, bytes.length - 12), { parseProject }), /EOCD|повреждён/);
});

test('rejects unsupported container versions and missing files', async () => {
  await assert.rejects(
    unpackDinproj(await craftZip(baseEntries('{}', manifestJson({ version: 2 }))), { parseProject }),
    /версия контейнера/,
  );
  await assert.rejects(
    unpackDinproj(await craftZip(baseEntries('{}', manifestJson({ format: 'other' }))), { parseProject }),
    /не архив DINPROJ/,
  );
  await assert.rejects(unpackDinproj(await craftZip([{ name: 'project.json', data: '{}' }])), /manifest\.json/);
  await assert.rejects(unpackDinproj(await craftZip([{ name: 'manifest.json', data: manifestJson() }])), /project\.json/);
});

test('rejects an entry count above the limit', async () => {
  const bytes = await craftZip([...baseEntries(), { name: 'assets/a', data: 'a' }, { name: 'assets/b', data: 'b' }]);
  await assert.rejects(unpackDinproj(bytes, { parseProject, limits: { maxEntries: 3 } }), /Слишком много файлов/);
});

test('rejects ZIP64 markers, encryption and unsupported compression', async () => {
  await assert.rejects(
    unpackDinproj(await craftZip([...baseEntries(), { name: 'assets/a', data: 'a', zip64Uncompressed: true }])),
    /ZIP64/,
  );
  await assert.rejects(
    unpackDinproj(await craftZip([...baseEntries(), { name: 'assets/a', data: 'a', flags: 0x0001 }])),
    /Зашифрованные/,
  );
  await assert.rejects(
    unpackDinproj(await craftZip([...baseEntries(), { name: 'assets/a', data: 'a', method: 12 }])),
    /метод сжатия/,
  );
});

test('rejects a multi-disk archive', async () => {
  const bytes = await craftZip(baseEntries(), { disk: 1, cdDisk: 1 });
  await assert.rejects(unpackDinproj(bytes, { parseProject }), /Многотомные/);
});

test('rejects a wrong CRC32', async () => {
  const projectText = JSON.stringify(m.blankProject('crc', 'free'));

  // Payload entries are opaque, so a bad CRC there is not detected on read...
  const opaque = await craftZip([
    { name: 'manifest.json', data: manifestJson() },
    { name: 'project.json', data: projectText },
    { name: 'assets/a', data: 'data', crc: 12345 },
  ]);
  assert.equal((await unpackDinproj(opaque, { parseProject })).preserved.length, 1);

  // ...but project.json is inflated and its CRC must match.
  const badProjectCrc = await craftZip([
    { name: 'manifest.json', data: manifestJson() },
    { name: 'project.json', data: projectText, crc: 1 },
  ]);
  await assert.rejects(unpackDinproj(badProjectCrc, { parseProject }), /CRC32/);
});

// ------------------------------------------------------ atomic host write

test('atomic write replaces the target and keeps a backup', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dinproj-host-'));
  try {
    const target = path.join(dir, 'demo.dinproj');
    fs.writeFileSync(target, 'old');
    writeFileAtomic(target, new Uint8Array([1, 2, 3]));
    assert.deepEqual([...fs.readFileSync(target)], [1, 2, 3]);
    assert.equal(fs.readFileSync(target + '.bak', 'utf8'), 'old');
    assert.deepEqual(fs.readdirSync(dir).sort(), ['demo.dinproj', 'demo.dinproj.bak']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('an interrupted write leaves the previous archive intact', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dinproj-host-'));
  try {
    const target = path.join(dir, 'demo.dinproj');
    fs.writeFileSync(target, 'old');
    assert.throws(
      () =>
        writeFileAtomic(target, new Uint8Array([9, 9, 9]), {
          // Simulates a crash/full disk between writing the temp file and rename.
          beforeRename: () => {
            throw new Error('interrupted');
          },
        }),
      /interrupted/,
    );
    assert.equal(fs.readFileSync(target, 'utf8'), 'old', 'target must be untouched');
    assert.deepEqual(fs.readdirSync(dir), ['demo.dinproj'], 'temp file must be cleaned up');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ------------------------------------------------------ portability checks

test('the container module stays free of Node-only imports (browser/Tauri)', () => {
  const source = fs.readFileSync(new URL('../poc/dinproj-format/src/dinproj.ts', import.meta.url), 'utf8');
  assert.equal(/from\s+['"]node:/.test(source), false);
  assert.equal(/require\(/.test(source), false);
  assert.equal(/from\s+['"]jszip['"]/.test(source), false);
});

test('archives are readable by a third-party ZIP implementation', async () => {
  const project = m.exampleProject();
  const { bytes } = await packDinproj(project, { parseProject, extraFiles: { 'assets/a.svg': '<svg/>' } });
  const zip = await JSZip.loadAsync(bytes, { checkCRC32: true });
  const text = await zip.file('project.json').async('string');
  assert.deepEqual(parseProject(text), canonical(project));
  assert.equal(await zip.file('assets/a.svg').async('string'), '<svg/>');
});

test('default limits are sane and consistent', () => {
  assert.equal(defaultLimits.maxProjectBytes, 150 * 1024 * 1024);
  assert.ok(defaultLimits.maxArchiveBytes >= defaultLimits.maxProjectBytes);
  assert.ok(defaultLimits.maxTotalBytes >= defaultLimits.maxProjectBytes);
  assert.ok(defaultLimits.maxManifestBytes <= 8 * 1024 * 1024);
  assert.ok(defaultLimits.maxEntries >= 100);
});
