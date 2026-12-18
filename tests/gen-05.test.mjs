import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createMeanWellNdrResearchGenerator, meanWellNdrSpec } from '../src/library/research/mean-well-ndr.ts';
import { createPowerSupplyResearchGenerator } from '../src/library/research/power-supply.ts';
import { LIBRARY_VERSION, REPRESENTATION_KINDS } from '../src/library/types.ts';
import { contentRevision } from '../src/shared/canonical.ts';
import { renderReviewFiles } from '../tools/gen-05-preview.mjs';
import { loadAppV3 } from './load-app-v3.mjs';

const gen = createMeanWellNdrResearchGenerator();
const all = gen.generateAll();
const fixtureInputs = [
  ['NDR-240-24', '979C', 63, 113.5, 24, 10, 240],
  ['NDR-240-48', '979C', 63, 113.5, 48, 5, 240],
  ['NDR-480-24', '984D', 85.5, 128.5, 24, 20, 480],
  ['NDR-480-48', '984D', 85.5, 128.5, 48, 10, 480],
];
const mutate = (fn) => {
  const data = structuredClone(meanWellNdrSpec);
  fn(data);
  return data;
};

test('GEN-05: four exact SPEC articles share two case profiles; output data are independent', () => {
  assert.deepEqual(all.map(f => f.article), fixtureInputs.map(f => f[0]));
  for (const [article, caseId, width, depth, vdc, amperes, watts] of fixtureInputs) {
    const f = gen.generate(article);
    assert.equal(f.caseId, caseId);
    assert.deepEqual(f.bodyMm, { width, height: 125.2, depth });
    assert.equal(f.coordinateFrame, 'front-envelope-top-left-mm');
    assert.equal(f.dimensionalToleranceMm, 1);
    assert.deepEqual(f.ratedOutput, { vdc, amperes, watts });
    assert.equal(f.spec.edition, '2026-11-30');
  }
  assert.equal(new Set(all.map(f => f.envelopeSvg)).size, 2);
});

test('GEN-05: exact TB1 pin numbers, opposite TB2 per case, no placement coordinates', () => {
  for (const f of all) {
    const [tb1, tb2] = f.terminalBlocks;
    assert.equal(tb1.id, 'TB1');
    assert.deepEqual(tb1.pins.map(p => [p.number, p.role]), [[1, 'fg'], [2, 'input-n-or-minus'], [3, 'input-l-or-plus']]);
    assert.equal(tb2.id, 'TB2');
    assert.deepEqual(tb2.pins.map(p => p.number), [1, 2, 3, 4]);
    assert.deepEqual(tb2.pins.map(p => p.label), f.caseId === '979C'
      ? ['−V', '−V', '+V', '+V'] : ['+V', '+V', '−V', '−V']);
    for (const p of [...tb1.pins, ...tb2.pins]) assert.equal(p.anchorMm, null);
  }
});

test('GEN-05: manufacturer rail support is retained without claiming installed geometry', () => {
  for (const f of all) {
    assert.deepEqual(f.mount, { railProfiles: ['TS35/7.5', 'TS35/15'], datumMm: null, installedDepthMm: null });
    assert.equal(f.hardwareRevision, null);
    assert.equal(f.admission, 'NOT_ADMITTED');
    assert.ok(f.blockers.includes('RELEASE_RIGHTS_NOT_CLEARED'));
  }
});

test('GEN-05: fail closed on missing variants, case-folding and unconfirmed revisions', () => {
  for (const article of ['NDR-240-12', 'HDR-60-24', 'ndr-240-24', ' NDR-480-24']) {
    assert.throws(() => gen.generate(article), /UNKNOWN_SKU/);
  }
  assert.throws(() => gen.generate('NDR-480-24', '984D'), /REVISION_NOT_CONFIRMED/);
});

test('GEN-05: rejects NaN, infinity, zero, negative and string dimensions', () => {
  for (const invalid of [NaN, Infinity, 0, -1, '63']) {
    assert.throws(() => createPowerSupplyResearchGenerator(mutate(d => { d.profiles[0].bodyMm.width = invalid; })), /INVALID_DIMENSION/);
  }
});

test('GEN-05: rejects malformed rails, duplicates and fabricated datums or installed depth', () => {
  for (const invalid of [[], ['TH40'], ['TS35/15', 'TS35/15']]) {
    assert.throws(() => createPowerSupplyResearchGenerator(mutate(d => { d.profiles[0].mount.railProfiles = invalid; })), /INVALID_MOUNT/);
  }
  for (const [key, value] of [['datumMm', { x: 0, y: 0, z: 0 }], ['installedDepthMm', 113.5]]) {
    assert.throws(() => createPowerSupplyResearchGenerator(mutate(d => { d.profiles[0].mount[key] = value; })), /UNSUPPORTED_MOUNT_GEOMETRY/);
  }
});

test('GEN-05: rejects duplicates within a terminal block and invented terminal positions', () => {
  assert.throws(() => createPowerSupplyResearchGenerator(mutate(d => { d.profiles[0].blocks[1].pins[1].number = 1; })), /DUPLICATE_ID/);
  assert.throws(() => createPowerSupplyResearchGenerator(mutate(d => { d.profiles[0].blocks[1].pins[0].number = 5; })), /INVALID_CONTACT/);
  assert.throws(() => createPowerSupplyResearchGenerator(mutate(d => { d.profiles[0].blocks[1].pins[1].anchorMm = { x: 0, y: 0 }; })), /UNSUPPORTED_CONTACT_GEOMETRY/);
});

test('GEN-05: rejects duplicate IDs, collisions against aliases, undefined cases or bad source hashes', () => {
  assert.throws(() => createMeanWellNdrResearchGenerator([all[0].fixtureId.toUpperCase()]), /DUPLICATE_ID/);
  assert.throws(() => createPowerSupplyResearchGenerator(mutate(d => { d.variants.push(d.variants[0]); })), /DUPLICATE_ID/);
  assert.throws(() => createPowerSupplyResearchGenerator(mutate(d => { d.profiles.push(d.profiles[0]); })), /DUPLICATE_ID/);
  assert.throws(() => createPowerSupplyResearchGenerator(mutate(d => { d.variants[0].caseId = 'MISSING'; })), /UNKNOWN_CASE/);
  assert.throws(() => createPowerSupplyResearchGenerator(mutate(d => { d.profiles[0].spec.sha256 = 'bogus'; })), /INVALID_SOURCE/);
});

test('GEN-05: output deterministic and returned nested data cannot poison later fixtures', () => {
  assert.equal(JSON.stringify(all), JSON.stringify(createMeanWellNdrResearchGenerator().generateAll()));
  const f = gen.generate('NDR-240-24');
  f.bodyMm.width = 3;
  f.terminalBlocks[1].pins[0].label = 'corrupt';
  f.libraryPreview.manufacturer.name = 'corrupt';
  assert.deepEqual(gen.generate('NDR-240-24'), all[0]);
  const { contentRevision: hash, ...record } = all[0].libraryPreview;
  assert.equal(hash, contentRevision(record));
  assert.equal(new Set(all.map(f => f.fixtureId)).size, all.length);
  assert.equal(new Set(all.map(f => f.libraryPreview.contentRevision)).size, all.length);
  const correction = createPowerSupplyResearchGenerator(mutate(d => { d.profiles[0].blocks[1].pins[0].label = 'verification sentinel'; }));
  assert.notEqual(correction.generate(all[0].article).libraryPreview.contentRevision, hash);
  assert.equal(correction.generate(all[2].article).libraryPreview.contentRevision, all[2].libraryPreview.contentRevision);
});

test('GEN-05: extension uses new explicit definition without changing generator', () => {
  const synthetic = mutate(d => {
    d.manufacturer = { id: 'test-manufacturer', name: 'Synthetic unit test' };
    d.series = { id: 'test-family', name: 'Test fixture' };
    d.variants = [{ ...d.variants[0], article: 'TEST-1' }];
  });
  const result = createPowerSupplyResearchGenerator(synthetic).generate('TEST-1');
  assert.match(result.fixtureId, /^research-gen05-test-manufacturer-/);
  assert.equal(result.libraryPreview.manufacturer.id, 'test-manufacturer');
  assert.throws(() => gen.generate('TEST-1'), /UNKNOWN_SKU/);
});

test('GEN-05: passes the real v3 lookup/representation contract without changing the catalog', async () => {
  const { library, editor } = await loadAppV3();
  const live = library.getLibraryIndex();
  assert.equal(live.version, LIBRARY_VERSION);
  const reserved = live.records.flatMap(r => [r.id, ...r.legacyIds]);
  const fixtures = createMeanWellNdrResearchGenerator(reserved).generateAll();
  const isolated = { ...live, records: fixtures.map(f => f.libraryPreview) };
  for (const f of fixtures) {
    const p = f.libraryPreview;
    assert.equal(library.getLibraryRecord(f.fixtureId, isolated), p);
    assert.equal(library.getLibraryRecord(f.fixtureId, live), undefined);
    assert.equal(editor.getModel(f.fixtureId), undefined);
    assert.deepEqual(p.contacts, []);
    assert.equal(p.mounting.din, false);
    assert.equal(p.mounting.artwork, undefined);
    assert.deepEqual(p.representations.map(r => r.kind), REPRESENTATION_KINDS);
    for (const kind of REPRESENTATION_KINDS) assert.equal(library.getRepresentation(p.id, kind, isolated)?.available, false);
    assert.equal(p.bom.sku, f.article);
    assert.ok(p.sources.every(s => s.kind === 'manufacturer'));
  }
  assert.equal(library.getLibraryIndex(), live);
});

test('GEN-05: original research SVG passes SVG validator; exact front axes; zero logos/assets/pins', async () => {
  const { editor } = await loadAppV3();
  for (const f of all) {
    assert.equal(editor.validateSvg(f.envelopeSvg), f.envelopeSvg);
    assert.ok(f.envelopeSvg.includes(`viewBox="0 0 ${f.bodyMm.width} ${f.bodyMm.height}"`));
    assert.doesNotMatch(f.envelopeSvg, /image|path|circle|href|TB[12]|logo|Mean Well/i);
  }
});

test('GEN-05: committed fixture JSON and offline visual preview match generator', () => {
  for (const [file, value] of Object.entries(renderReviewFiles(all))) {
    assert.equal(readFileSync(new URL('../docs/fixtures/gen-05/' + file, import.meta.url), 'utf8'), value);
  }
});
