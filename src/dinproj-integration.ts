// Unified DINPROJ project container for Alpha 5.
//
// Wraps the reviewed `poc/dinproj-format` container (packDinproj/unpackDinproj)
// with the Alpha 5 unified payload: the panel project lives in `project.json`,
// the IFC workspace's electrical data in `electrical/electrical.json`, and the
// imported IFC file in `architecture/model.ifc`. Old `.json` panel projects are
// unchanged and remain fully supported.
//
// The container module already validates entry names, enforces byte budgets and
// never inflates unknown payload entries. Here we additionally inflate the two
// *known* payload entries (electrical + IFC) with their own explicit limits and
// CRC checks, exactly as the container README prescribes for consumers.
//
// `parseProject` is injected by the caller (src/model.ts in the app) so this
// module stays free of editor-model dependencies and can be tested in Node.

import {
  packDinproj,
  unpackDinproj,
  crc32,
  DINPROJ_FORMAT,
} from '../poc/dinproj-format/src/dinproj.ts';
import type { PreservedEntry, DinprojManifest, ParseProject } from '../poc/dinproj-format/src/dinproj.ts';
import type { Project } from './model';

export { DINPROJ_FORMAT };

export const DINPROJ_ELECTRICAL_PATH = 'electrical/electrical.json';
export const DINPROJ_IFC_PATH = 'architecture/model.ifc';
// Optional companion entry: the original file name of model.ifc. Old containers
// have no such entry and keep opening with DEFAULT_IFC_NAME.
export const DINPROJ_IFC_NAME_PATH = 'architecture/model.ifc-name';
export const DEFAULT_IFC_NAME = 'model.ifc';

// Match the IFC workspace's own limits so a container cannot smuggle more than
// the viewer would accept directly.
export const MAX_ELECTRICAL_BYTES = 8 * 1024 * 1024;
export const MAX_IFC_BYTES = 64 * 1024 * 1024;
export const MAX_IFC_NAME_BYTES = 1024;
const MAX_SAFE_NAME_BYTES = 200;

export type ElectricalData = Record<string, unknown>;

export interface UnifiedPackPayload {
  electrical?: ElectricalData | null;
  ifcBytes?: Uint8Array | null;
  ifcName?: string | null;
}

export interface PackedUnified {
  bytes: Uint8Array;
  manifest: DinprojManifest;
}

export interface UnpackedUnified {
  project: Project;
  manifest: DinprojManifest;
  electrical: ElectricalData | null;
  ifcBytes: Uint8Array | null;
  /** Original IFC file name, or `model.ifc` for containers written without it. */
  ifcName: string;
}

export interface UnifiedOptions {
  parseProject: ParseProject;
}

function streamCtor(name: 'CompressionStream' | 'DecompressionStream'): (new (format: string) => { readable: ReadableStream<Uint8Array>; writable: WritableStream<Uint8Array> }) | undefined {
  const ctor = (globalThis as unknown as Record<string, unknown>)[name];
  return typeof ctor === 'function' ? ctor as never : undefined;
}

async function inflateRaw(data: Uint8Array, limit: number): Promise<Uint8Array> {
  const Ctor = streamCtor('DecompressionStream');
  if (!Ctor) throw new Error('Среда не поддерживает распаковку deflate.');
  const stream = new Ctor('deflate-raw');
  const writer = stream.writable.getWriter();
  let writeError: unknown;
  let cancelled = false;
  const pump = (async () => {
    try {
      await writer.write(data);
      await writer.close();
    } catch (error) {
      writeError = error;
      try { await writer.abort(); } catch { /* already closed */ }
    }
  })();
  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > limit) {
        cancelled = true;
        await reader.cancel();
        throw new Error('Распакованные данные превышают допустимый размер.');
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Распакованные')) throw error;
    throw new Error('Архив повреждён: ошибка распаковки данных.');
  } finally {
    await pump;
  }
  if (!cancelled && writeError) throw new Error('Архив повреждён: обрезанные данные записи.');
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

/** Inflate a single known payload entry with an explicit limit and CRC check. */
export async function readPreservedEntry(
  preserved: PreservedEntry[],
  name: string,
  limit: number,
): Promise<Uint8Array | null> {
  const entry = preserved.find((e) => e.name === name);
  if (!entry) return null;
  if (entry.uncompressedSize > limit) throw new Error(`Запись ${name} превышает допустимый размер.`);
  let out: Uint8Array;
  if (entry.method === 0) {
    if (entry.compressed.length !== entry.uncompressedSize) {
      throw new Error(`Размеры записи ${name} не согласованы.`);
    }
    out = entry.compressed.slice();
  } else {
    out = await inflateRaw(entry.compressed, limit);
  }
  if (out.length > limit) throw new Error(`Запись ${name} превышает допустимый размер.`);
  if (crc32(out) !== entry.crc32) throw new Error(`CRC32 не совпадает: ${name}`);
  return out;
}

/** Basename safe to store as the IFC entry's companion text file. */
export function normalizeIfcName(name: string | null | undefined): string {
  if (typeof name !== 'string') return DEFAULT_IFC_NAME;
  const base = name.split(/[\\/]/).filter(Boolean).pop() ?? '';
  let safe = base.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '_').trim().replace(/[. ]+$/, '');
  if (!safe) return DEFAULT_IFC_NAME;
  while (new TextEncoder().encode(safe).length > MAX_SAFE_NAME_BYTES) safe = safe.slice(0, -1);
  safe = safe.replace(/[. ]+$/, '');
  return safe || DEFAULT_IFC_NAME;
}

async function readIfcName(preserved: PreservedEntry[]): Promise<string> {
  const bytes = await readPreservedEntry(preserved, DINPROJ_IFC_NAME_PATH, MAX_IFC_NAME_BYTES);
  if (!bytes || bytes.length === 0) return DEFAULT_IFC_NAME;
  try {
    const name = new TextDecoder('utf-8', { fatal: true }).decode(bytes).trim();
    return name ? normalizeIfcName(name) : DEFAULT_IFC_NAME;
  } catch {
    return DEFAULT_IFC_NAME;
  }
}

export async function packUnifiedDinproj(
  panel: unknown,
  payload: UnifiedPackPayload,
  options: UnifiedOptions,
): Promise<PackedUnified> {
  const extraFiles: Record<string, Uint8Array | string> = {};
  if (payload.electrical) {
    extraFiles[DINPROJ_ELECTRICAL_PATH] = JSON.stringify(payload.electrical, null, 2);
  }
  if (payload.ifcBytes) {
    extraFiles[DINPROJ_IFC_PATH] = payload.ifcBytes;
    extraFiles[DINPROJ_IFC_NAME_PATH] = normalizeIfcName(payload.ifcName);
  }
  const { bytes, manifest } = await packDinproj(panel, {
    parseProject: options.parseProject,
    extraFiles,
    generator: 'din-studio/alpha-5',
  });
  return { bytes, manifest };
}

export async function unpackUnifiedDinproj(
  bytes: Uint8Array,
  options: UnifiedOptions,
): Promise<UnpackedUnified> {
  const { project, manifest, preserved } = await unpackDinproj(bytes, { parseProject: options.parseProject });

  let electrical: ElectricalData | null = null;
  const electricalBytes = await readPreservedEntry(preserved, DINPROJ_ELECTRICAL_PATH, MAX_ELECTRICAL_BYTES);
  if (electricalBytes) {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(electricalBytes);
    try {
      electrical = JSON.parse(text) as ElectricalData;
    } catch {
      throw new Error('electrical/electrical.json повреждён.');
    }
  }

  const ifcBytes = await readPreservedEntry(preserved, DINPROJ_IFC_PATH, MAX_IFC_BYTES);
  const ifcName = await readIfcName(preserved);

  return { project, manifest, electrical, ifcBytes, ifcName };
}
