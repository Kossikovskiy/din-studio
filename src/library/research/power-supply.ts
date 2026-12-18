// GEN-05: offline research fixtures. Deliberately not exported by library/index.ts.
import { LIBRARY_VERSION, REPRESENTATION_KINDS } from '../types.ts';
import type { EntityRef, LibraryRecord, SourceRef } from '../types.ts';
import { contentRevision } from '../../shared/canonical.ts';

type Size = Readonly<{ width: number; height: number; depth: number }>;
type TerminalPin = Readonly<{ number: number; role: string; label: string; anchorMm: null }>;
type TerminalBlock = Readonly<{ id: string; pins: readonly TerminalPin[] }>;
type MountEvidence = Readonly<{
  railProfiles: readonly string[];
  datumMm: null;
  installedDepthMm: null;
}>;
type Spec = Readonly<{ url: string; edition: string; sha256: string }>;
type CaseProfile = Readonly<{
  id: string;
  bodyMm: Size;
  dimensionalToleranceMm: number;
  mount: MountEvidence;
  blocks: readonly TerminalBlock[];
  spec: Spec;
}>;
type Output = Readonly<{ vdc: number; amperes: number; watts: number }>;
export type PowerSupplyDefinition = Readonly<{
  manufacturer: EntityRef;
  series: EntityRef;
  profiles: readonly CaseProfile[];
  variants: readonly Readonly<{ article: string; caseId: string; ratedOutput: Output }>[];
}>;

const blockers = ['HARDWARE_REVISION_UNKNOWN', 'MOUNT_DATUM_UNKNOWN',
  'CONTACT_XYZ_UNKNOWN', 'RELEASE_RIGHTS_NOT_CLEARED'] as const;

export interface PowerSupplyFixture {
  readonly schema: 'din-power-supply-research-1';
  readonly fixtureId: string;
  readonly article: string;
  readonly caseId: string;
  readonly hardwareRevision: null;
  readonly bodyMm: Size;
  readonly coordinateFrame: 'front-envelope-top-left-mm';
  readonly dimensionalToleranceMm: number;
  readonly mount: MountEvidence;
  readonly terminalBlocks: readonly TerminalBlock[];
  readonly ratedOutput: Output;
  readonly spec: Spec;
  readonly admission: 'NOT_ADMITTED';
  readonly blockers: typeof blockers;
  readonly envelopeSvg: string;
  /** A structural projection for contract tests, not a catalog registration API. */
  readonly libraryPreview: LibraryRecord;
}

function check(condition: unknown, code: string, field: string): asserts condition {
  if (!condition) throw new Error(code + ': ' + field);
}

const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const orderCode = /^[A-Z0-9]+(?:-[A-Z0-9]+)*$/;
const matches = (pattern: RegExp, value: unknown) => typeof value === 'string' && pattern.test(value);
const text = (value: string) => typeof value === 'string' && value.trim().length > 0 && value.length <= 160;
const positive = (value: number, max = 10_000) => Number.isFinite(value) && value > 0 && value <= max;

function take(set: Set<string>, key: string, field: string): void {
  check(!set.has(key), 'DUPLICATE_ID', field + ': ' + key);
  set.add(key);
}

function fixtureId(manufacturer: string, article: string): string {
  return `research-gen05-${manufacturer}-${article.toLowerCase()}`;
}

function validateProfile(profile: CaseProfile): void {
  const { id, bodyMm, mount, blocks, spec } = profile;
  check(matches(orderCode, id), 'INVALID_ID', 'case.id');
  check(positive(bodyMm?.width) && positive(bodyMm?.height) && positive(bodyMm?.depth),
    'INVALID_DIMENSION', id + '.bodyMm');
  check(positive(profile.dimensionalToleranceMm, Math.min(bodyMm.width, bodyMm.depth, bodyMm.height)),
    'INVALID_DIMENSION', id + '.dimensionalToleranceMm');
  check(Array.isArray(mount?.railProfiles) && mount.railProfiles.length > 0 &&
    mount.railProfiles.every(v => /^TS\d+\/\d+(?:\.\d+)?$/.test(v)) &&
    new Set(mount.railProfiles).size === mount.railProfiles.length,
    'INVALID_MOUNT', id + '.mount.railProfiles');
  // This prototype has no verified mounting datum or installed envelope. Reject values,
  // rather than accepting approximations or silently dropping unsupported geometry.
  check(mount.datumMm === null && mount.installedDepthMm === null,
    'UNSUPPORTED_MOUNT_GEOMETRY', id + '.mount');
  check(Array.isArray(blocks) && blocks.length > 0, 'INVALID_CONTACT', id + '.blocks');
  const blockIds = new Set<string>();
  for (const block of blocks as readonly TerminalBlock[]) {
    check(matches(orderCode, block.id), 'INVALID_CONTACT', id + '.block.id');
    take(blockIds, block.id, id + '.blocks');
    check(Array.isArray(block.pins) && block.pins.length > 0, 'INVALID_CONTACT', block.id + '.pins');
    const numbers = new Set<string>();
    for (const pin of block.pins as readonly TerminalPin[]) {
      check(Number.isSafeInteger(pin.number) && pin.number >= 1 && pin.number <= block.pins.length &&
        matches(slug, pin.role) && text(pin.label), 'INVALID_CONTACT', block.id + '.pins');
      take(numbers, String(pin.number), id + '.' + block.id + '.pins');
      check(pin.anchorMm === null, 'UNSUPPORTED_CONTACT_GEOMETRY', id + '.' + block.id + '.' + pin.number);
    }
  }
  check(/^https:\/\/[^/\s]+\/[^\s#]+$/.test(spec.url) &&
    /^\d{4}-\d{2}-\d{2}$/.test(spec.edition) && /^[a-f0-9]{64}$/.test(spec.sha256),
    'INVALID_SOURCE', id + '.spec');
}

function envelopeSvg({ width, height }: Size): string {
  // Neutral 1:1 silhouette. No visually implied connectors, vents or rail orientation.
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}mm" height="${height}mm" viewBox="0 0 ${width} ${height}">`
    + '<title>Neutral research envelope; not an installation drawing</title>'
    + `<rect x="0" y="0" width="${width}" height="${height}" fill="#243546"/>`
    + `<rect x="${width * 0.06}" y="${height * 0.06}" width="${width * 0.88}" height="${height * 0.88}" fill="none" stroke="#90a8bd" stroke-width="0.35" stroke-dasharray="2 2"/>`
    + '</svg>';
}

export function createPowerSupplyResearchGenerator(definition: PowerSupplyDefinition, reservedIds: Iterable<string> = []) {
  // The caller cannot invalidate validation by mutating its input later.
  const data = structuredClone(definition);
  check(matches(slug, data.manufacturer.id) && matches(slug, data.series.id) &&
    text(data.manufacturer.name) && text(data.series.name), 'INVALID_ID', 'manufacturer/series');
  const profiles = new Map<string, CaseProfile>();
  for (const profile of data.profiles) {
    validateProfile(profile);
    check(!profiles.has(profile.id), 'DUPLICATE_ID', 'case.id: ' + profile.id);
    profiles.set(profile.id, profile);
  }
  const ids = new Set([...reservedIds].map(id => id.toLowerCase()));
  const articles = new Map<string, PowerSupplyDefinition['variants'][number]>();
  for (const variant of data.variants) {
    check(matches(orderCode, variant.article) && variant.article.length <= 60, 'INVALID_ID', 'article');
    const id = fixtureId(data.manufacturer.id, variant.article);
    check(id.length <= 100, 'INVALID_ID', 'fixtureId');
    take(ids, id, 'fixtureId');
    check(profiles.has(variant.caseId), 'UNKNOWN_CASE', variant.article);
    const { vdc, amperes, watts } = variant.ratedOutput;
    check(positive(vdc) && positive(amperes) && positive(watts),
      'INVALID_RATED_OUTPUT', variant.article);
    articles.set(variant.article, variant);
  }
  check(articles.size > 0, 'EMPTY_WHITELIST', 'variants');

  function generate(article: string, hardwareRevision: string | null = null): PowerSupplyFixture {
    const variant = articles.get(article);
    check(variant, 'UNKNOWN_SKU', article);
    check(hardwareRevision === null, 'REVISION_NOT_CONFIRMED', article);
    // Copy nested data on output; neither input data nor the next fixture can be modified.
    const profile = structuredClone(profiles.get(variant.caseId)!);
    const ratedOutput = structuredClone(variant.ratedOutput);
    const { id: caseId, bodyMm, dimensionalToleranceMm, mount, blocks, spec } = profile;
    const id = fixtureId(data.manufacturer.id, article);
    const name = `${data.manufacturer.name} ${article}`;
    const category = { id: 'power-supply', name: 'Блоки питания' };
    const source = (page: number, section: string): SourceRef => ({
      kind: 'manufacturer', url: `${spec.url}#page=${page}`,
      title: `${data.manufacturer.name}, ${caseId}, ${spec.edition}: ${section}`,
    });
    const manufacturer = { ...data.manufacturer };
    const series = { ...data.series };
    const reasons: Partial<Record<typeof REPRESENTATION_KINDS[number], string>> = {
      'panel-mount': 'Research silhouette only; mounting datum and release approval unavailable.',
      contact: 'Manufacturer labels are not connectable contacts: XYZ unavailable.',
      bom: 'Research fixture; not approved for the working catalog.',
    };
    const terminalBlocks = blocks.map(block => ({
      ...block, pins: [...block.pins].sort((a, b) => a.number - b.number),
    }));
    const record = {
      id, legacyIds: [], version: LIBRARY_VERSION, revision: 1, status: 'generated',
      manufacturer, series, category, type: { ...category }, name, code: article,
      technical: { attributes: {}, extra: {
        scope: 'RESEARCH_ONLY', admission: 'NOT_ADMITTED', depthMm: bodyMm.depth,
        hardwareRevision: null, mountDatumMm: null, contactAnchorsMm: null,
        terminalAssignments: structuredClone(terminalBlocks),
        specEdition: spec.edition, specSha256: spec.sha256, ratedOutput: { ...ratedOutput },
      } },
      // These false flags disable placement / embedded graphics in the projection;
      // manufacturer rail compatibility is retained separately in the fixture.
      mounting: { width: bodyMm.width, height: bodyMm.height, prefix: 'X', graphic: false, din: false },
      contacts: [],
      representations: REPRESENTATION_KINDS.map(kind => ({
        kind, available: false, reason: reasons[kind] ?? 'Not provided by GEN-05 research.',
      })),
      bom: { sku: article, label: name, category: category.name, manufacturerId: manufacturer.id,
        seriesId: series.id, unit: 'шт', compatibleSku: [] },
      sources: [source(2, 'exact article / output ratings'), source(4, 'dimensions / labels / TS35 fit')],
      variants: [],
    } satisfies Omit<LibraryRecord, 'contentRevision'>;
    return {
      schema: 'din-power-supply-research-1', fixtureId: id, article, caseId, hardwareRevision: null,
      bodyMm, coordinateFrame: 'front-envelope-top-left-mm', dimensionalToleranceMm, mount, terminalBlocks,
      ratedOutput, spec, admission: 'NOT_ADMITTED', blockers: [...blockers],
      envelopeSvg: envelopeSvg(bodyMm),
      libraryPreview: { ...record, contentRevision: contentRevision(record) },
    };
  }
  return {
    generate,
    generateAll: (): readonly PowerSupplyFixture[] => [...articles.keys()].sort().map(article => generate(article)),
  };
}
