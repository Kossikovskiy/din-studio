// DINPROJ portability container — isolated proof of concept.
//
// Packs/unpacks the portable `.dinproj` archive described in
// docs/desktop-foundation.md (ZIP with project.json, architecture/, electrical/,
// panels/, catalog/, assets/, documents/). The format is NOT approved yet and
// nothing here is wired into the editor save/open flow.
//
// Why a built-in ZIP reader instead of JSZip:
//   * JSZip's `checkCRC32: true` decompresses *every* entry before any caller
//     limit can apply (lib/load.js -> checkEntryCRC32).
//   * JSZip normalizes entry names (`utils.resolve`) before the caller can see
//     the raw name, so "../" is silently collapsed instead of rejected.
//   * JSZip stores entries in an object keyed by name, so duplicate names are
//     silently merged (last one wins).
//   * JSZip has no bounded-inflate API; declared uncompressed size is only
//     compared after full decompression ("data size mismatch").
// The reader below parses the central directory itself, rejects anything
// outside a small, strict ZIP subset, and inflates with a hard byte budget, so
// a ZIP bomb is stopped by the number of bytes actually produced.
//
// Host responsibilities (not implemented here): atomic replace, fsync, backups,
// file permissions, signing/encryption. See host-write.mjs for a reference.

import type { Project } from '../../../src/model';

export const DINPROJ_FORMAT = 'din-studio-dinproj';
export const DINPROJ_VERSION = 1;

export const DINPROJ_DIRECTORIES = [
  'architecture',
  'buildings',
  'electrical',
  'panels',
  'catalog',
  'assets',
  'documents',
] as const;

export type DinprojDirectory = (typeof DINPROJ_DIRECTORIES)[number];

const MANIFEST_NAME = 'manifest.json';
const PROJECT_NAME = 'project.json';
// ALPHA8-J2-B: v3 stores the project-level file at the same root path and the
// document relations next to the manifest. The v1 helpers below never write
// `relations.json`; accepting it as a reserved root file only broadens reading
// of containers that were written by another schema version.
const RELATIONS_NAME = 'relations.json';
const RESERVED_ROOT_FILES: ReadonlySet<string> = new Set([MANIFEST_NAME, PROJECT_NAME, RELATIONS_NAME]);

export interface DinprojManifest {
  format: typeof DINPROJ_FORMAT;
  version: number;
  projectVersion: number;
  createdAt: string;
  generator: string;
}

export interface DinprojLimits {
  /** Compressed archive size accepted from disk. */
  maxArchiveBytes: number;
  /** Uncompressed size of project.json. */
  maxProjectBytes: number;
  /** Uncompressed size of manifest.json. */
  maxManifestBytes: number;
  /** Hard budget for all bytes actually inflated during one unpack. */
  maxTotalBytes: number;
  /** Number of central-directory records (files + directory entries). */
  maxEntries: number;
  /** Maximum length of a single entry name. */
  maxNameBytes: number;
}

export const defaultLimits: DinprojLimits = {
  maxArchiveBytes: 200 * 1024 * 1024,
  maxProjectBytes: 150 * 1024 * 1024,
  maxManifestBytes: 1024 * 1024,
  maxTotalBytes: 256 * 1024 * 1024,
  maxEntries: 2000,
  maxNameBytes: 512,
};

export type ParseProject = (text: string) => Project;

/** An entry we do not interpret: kept as its raw compressed payload. */
export interface PreservedEntry {
  name: string;
  method: 0 | 8;
  crc32: number;
  uncompressedSize: number;
  /** Raw compressed bytes, copied verbatim (never inflated on read). */
  compressed: Uint8Array;
}

export interface PackOptions {
  /** Validates/normalizes the project (e.g. src/model.ts parseProject). */
  parseProject?: ParseProject;
  /** Extra payload files; keys must live under an allowed directory. */
  extraFiles?: Record<string, Uint8Array | string>;
  /** Opaque entries produced by a previous unpack (unknown-but-allowed data). */
  preserve?: PreservedEntry[];
  createdAt?: string;
  generator?: string;
  limits?: Partial<DinprojLimits>;
}

export interface PackedDinproj {
  bytes: Uint8Array;
  manifest: DinprojManifest;
}

export interface UnpackOptions {
  /** Validates/migrates the embedded project JSON. */
  parseProject?: ParseProject;
  limits?: Partial<DinprojLimits>;
}

export interface UnpackedDinproj {
  project: Project;
  manifest: DinprojManifest;
  /** Every entry name in the archive, in central-directory order. */
  entries: string[];
  /** Unknown-but-allowed entries, available for lossless re-packing. */
  preserved: PreservedEntry[];
}

export interface InspectedDinproj {
  manifest: DinprojManifest;
  entries: string[];
  /** Declared (untrusted) project.json size; nothing is inflated here. */
  projectBytes: number;
  totalUncompressedBytes: number;
}

export class DinprojError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DinprojError';
  }
}

class LimitError extends DinprojError {}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function resolveLimits(overrides?: Partial<DinprojLimits>): DinprojLimits {
  const limits = { ...defaultLimits, ...(overrides ?? {}) };
  for (const [key, value] of Object.entries(limits)) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
      throw new DinprojError('Некорректный лимит DINPROJ: ' + key);
    }
  }
  return limits;
}

function utf8(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

function decodeText(bytes: Uint8Array, label: string): string {
  try {
    return decodeUtf8(bytes);
  } catch {
    throw new DinprojError(label + ' не является корректным UTF-8.');
  }
}

// ---------------------------------------------------------------- entry names

// Validates a raw entry name exactly as stored in the archive (no normalization
// is ever applied before these checks). Returns the accepted name.
export function validateEntryPath(raw: string, limits: Partial<DinprojLimits> = {}): { name: string; directory: boolean } {
  const maxNameBytes = limits.maxNameBytes ?? defaultLimits.maxNameBytes;
  if (typeof raw !== 'string' || raw.length === 0) throw new DinprojError('Некорректное имя записи архива.');
  if (raw.length > maxNameBytes) throw new DinprojError('Слишком длинное имя записи архива.');
  // Control characters, NUL and backslashes: rejected before any decoding or
  // normalization, so a Windows-only path separator cannot slip through.
  if (/[\u0000-\u001f\u007f]/.test(raw)) throw new DinprojError('Имя записи содержит управляющие символы.');
  if (raw.includes('\\')) throw new DinprojError('Имя записи содержит недопустимый разделитель.');
  if (raw.startsWith('/') || /^[a-zA-Z]:/.test(raw)) throw new DinprojError('Абсолютный путь в архиве запрещён.');

  const directory = raw.endsWith('/');
  const name = directory ? raw.slice(0, -1) : raw;
  if (name.length === 0) throw new DinprojError('Пустое имя записи архива.');
  const segments = name.split('/');
  for (const segment of segments) {
    if (segment === '' || segment === '.' || segment === '..') {
      throw new DinprojError('Недопустимый сегмент пути в архиве.');
    }
    // Windows silently strips trailing dots/spaces, which would turn distinct
    // names into the same file on disk.
    if (segment.endsWith('.') || segment.endsWith(' ')) {
      throw new DinprojError('Имя записи оканчивается точкой или пробелом.');
    }
  }
  const top = segments[0];
  if (RESERVED_ROOT_FILES.has(top)) {
    if (segments.length !== 1) throw new DinprojError('Служебный файл должен находиться в корне архива.');
    return { name, directory };
  }
  if (!(DINPROJ_DIRECTORIES as readonly string[]).includes(top)) {
    throw new DinprojError('Недопустимый каталог в архиве: ' + top);
  }
  return { name, directory };
}

// --------------------------------------------------------------- raw ZIP I/O

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const MAX_COMMENT = 0xffff;

function readU16(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function readU32(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0;
}

function writeU16(bytes: Uint8Array, offset: number, value: number): void {
  bytes[offset] = value & 0xff;
  bytes[offset + 1] = (value >>> 8) & 0xff;
}

function writeU32(bytes: Uint8Array, offset: number, value: number): void {
  bytes[offset] = value & 0xff;
  bytes[offset + 1] = (value >>> 8) & 0xff;
  bytes[offset + 2] = (value >>> 16) & 0xff;
  bytes[offset + 3] = (value >>> 24) & 0xff;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let value = i;
    for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    table[i] = value >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

interface StreamCtor {
  new (format: string): { readable: ReadableStream<Uint8Array>; writable: WritableStream<Uint8Array> };
}

function streamCtor(name: 'CompressionStream' | 'DecompressionStream'): StreamCtor | undefined {
  const ctor = (globalThis as unknown as Record<string, unknown>)[name];
  return typeof ctor === 'function' ? (ctor as StreamCtor) : undefined;
}

// Inflates raw DEFLATE data while counting produced bytes. The stream is
// cancelled as soon as the budget is exceeded, so peak memory stays bounded by
// the limit (plus one chunk) regardless of what the ZIP headers claim.
async function inflateRaw(data: Uint8Array, limit: number): Promise<Uint8Array> {
  const Ctor = streamCtor('DecompressionStream');
  if (!Ctor) throw new DinprojError('Среда не поддерживает распаковку deflate.');
  const stream = new Ctor('deflate-raw');
  const writer = stream.writable.getWriter();
  let writeError: unknown;
  let cancelled = false;
  const pump = (async () => {
    try {
      await writer.write(data);
      await writer.close();
    } catch (error) {
      // Usually a consequence of cancellation; surfaced below when unexpected.
      writeError = error;
      try {
        await writer.abort();
      } catch {
        /* already closed */
      }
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
        throw new LimitError('Распакованные данные превышают допустимый размер.');
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof DinprojError) throw error;
    throw new DinprojError('Архив повреждён: ошибка распаковки данных.');
  } finally {
    await pump;
  }
  // A truncated deflate stream can end without an explicit read error.
  if (!cancelled && writeError) throw new DinprojError('Архив повреждён: обрезанные данные записи.');
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

async function deflateRaw(data: Uint8Array): Promise<Uint8Array | undefined> {
  const Ctor = streamCtor('CompressionStream');
  if (!Ctor) return undefined;
  const stream = new Ctor('deflate-raw');
  const writer = stream.writable.getWriter();
  const pump = (async () => {
    try {
      await writer.write(data);
      await writer.close();
    } catch {
      /* surfaced below */
    }
  })();
  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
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

interface CentralEntry {
  name: string;
  directory: boolean;
  flags: number;
  method: number;
  crc32: number;
  compressedSize: number;
  uncompressedSize: number;
  localOffset: number;
  /** Offset of the first compressed byte (resolved from the local header). */
  dataStart: number;
}

interface ArchiveIndex {
  entries: CentralEntry[];
}

function locateEocd(bytes: Uint8Array): number {
  const size = 22;
  if (bytes.length < size) throw new DinprojError('Архив повреждён или не является ZIP.');
  const start = Math.max(0, bytes.length - size - MAX_COMMENT);
  for (let offset = bytes.length - size; offset >= start; offset -= 1) {
    if (readU32(bytes, offset) !== EOCD_SIGNATURE) continue;
    // The comment length must place EOCD exactly at the end of the file.
    if (offset + size + readU16(bytes, offset + 20) === bytes.length) return offset;
  }
  throw new DinprojError('Архив повреждён: не найден конец центрального каталога (EOCD).');
}

// Parses the central directory and validates every record. Nothing is
// decompressed here: this is the cheap preflight used by both unpack and inspect.
function readIndex(input: Uint8Array, limits: DinprojLimits, strictHeaders = false): ArchiveIndex {
  const bytes = input;
  if (bytes.length === 0) throw new DinprojError('Пустой архив.');
  if (bytes.length > limits.maxArchiveBytes) throw new DinprojError('Архив превышает допустимый размер.');

  const eocd = locateEocd(bytes);
  const disk = readU16(bytes, eocd + 4);
  const cdDisk = readU16(bytes, eocd + 6);
  const onDisk = readU16(bytes, eocd + 8);
  const declaredCount = readU16(bytes, eocd + 10);
  const cdSize = readU32(bytes, eocd + 12);
  const cdOffset = readU32(bytes, eocd + 16);

  if (disk !== 0 || cdDisk !== 0) throw new DinprojError('Многотомные архивы не поддерживаются.');
  if (onDisk !== declaredCount) throw new DinprojError('Несогласованный центральный каталог архива.');
  if (declaredCount === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    throw new DinprojError('ZIP64 не поддерживается этим прототипом.');
  }
  if (cdOffset + cdSize !== eocd) throw new DinprojError('Границы центрального каталога не согласованы.');
  if (declaredCount > limits.maxEntries) throw new DinprojError('Слишком много файлов в архиве.');

  const entries: CentralEntry[] = [];
  const seen = new Map<string, string>();
  let offset = cdOffset;
  for (let index = 0; index < declaredCount; index += 1) {
    if (offset + 46 > eocd || readU32(bytes, offset) !== CENTRAL_SIGNATURE) {
      throw new DinprojError('Центральный каталог повреждён.');
    }
    const flags = readU16(bytes, offset + 8);
    const method = readU16(bytes, offset + 10);
    const crc = readU32(bytes, offset + 16);
    const compressedSize = readU32(bytes, offset + 20);
    const uncompressedSize = readU32(bytes, offset + 24);
    const nameLength = readU16(bytes, offset + 28);
    const extraLength = readU16(bytes, offset + 30);
    const commentLength = readU16(bytes, offset + 32);
    const startDisk = readU16(bytes, offset + 34);
    const localOffset = readU32(bytes, offset + 42);

    if (flags & 0x0001) throw new DinprojError('Зашифрованные записи не поддерживаются.');
    if (flags & (0x0040 | 0x2000)) throw new DinprojError('Неподдерживаемый режим шифрования архива.');
    if (startDisk !== 0) throw new DinprojError('Многотомные архивы не поддерживаются.');
    if (compressedSize === 0xffffffff || uncompressedSize === 0xffffffff || localOffset === 0xffffffff) {
      throw new DinprojError('ZIP64 не поддерживается этим прототипом.');
    }
    if (method !== 0 && method !== 8) throw new DinprojError('Неподдерживаемый метод сжатия записи.');
    const allowedFlags = method === 8 ? 0x080e : 0x0808;
    if (strictHeaders && ((flags & ~allowedFlags) !== 0 || (flags & 0x0800) === 0)) {
      throw new DinprojError('Неподдерживаемые флаги записи архива.');
    }
    if (nameLength === 0 || nameLength > limits.maxNameBytes) throw new DinprojError('Некорректная длина имени записи.');

    const nameStart = offset + 46;
    if (nameStart + nameLength + extraLength + commentLength > eocd) {
      throw new DinprojError('Запись центрального каталога выходит за пределы файла.');
    }
    const nameBytes = bytes.subarray(nameStart, nameStart + nameLength);
    if (flags & 0x0800) {
      let decoded: string;
      try {
        decoded = decodeUtf8(nameBytes);
      } catch {
        throw new DinprojError('Имя записи не является корректным UTF-8.');
      }
      const { name, directory } = validateEntryPath(decoded, limits);
      const key = name.toLowerCase();
      const existing = seen.get(key);
      if (existing !== undefined) {
        throw new DinprojError('Повторяющееся имя записи в архиве: ' + name);
      }
      seen.set(key, name);
      entries.push({
        name,
        directory,
        flags,
        method,
        crc32: crc,
        compressedSize,
        uncompressedSize,
        localOffset,
        dataStart: resolveDataStart(bytes, localOffset, nameBytes, name, compressedSize),
      });
    } else {
      // Non-UTF-8 names are limited to ASCII: avoids CP437/UTF-8 ambiguity.
      for (const byte of nameBytes) {
        if (byte >= 0x80) throw new DinprojError('Имя записи без флага UTF-8 содержит не-ASCII байты.');
      }
      if (nameLength === 0) throw new DinprojError('Пустое имя записи архива.');
      let decoded = '';
      for (const byte of nameBytes) decoded += String.fromCharCode(byte);
      const { name, directory } = validateEntryPath(decoded, limits);
      const key = name.toLowerCase();
      if (seen.has(key)) throw new DinprojError('Повторяющееся имя записи в архиве: ' + name);
      seen.set(key, name);
      entries.push({
        name,
        directory,
        flags,
        method,
        crc32: crc,
        compressedSize,
        uncompressedSize,
        localOffset,
        dataStart: resolveDataStart(bytes, localOffset, nameBytes, name, compressedSize),
      });
    }

    offset = nameStart + nameLength + extraLength + commentLength;
  }
  const ordered = [...entries].sort((a, b) => a.localOffset - b.localOffset);
  let previousEnd = 0;
  for (const entry of ordered) {
    const end = entry.dataStart + entry.compressedSize;
    if (entry.localOffset < previousEnd || end > cdOffset) {
      throw new DinprojError('Диапазоны записей архива пересекаются: ' + entry.name);
    }
    if (strictHeaders && (readU16(bytes, entry.localOffset + 6) !== entry.flags
      || readU16(bytes, entry.localOffset + 8) !== entry.method
      || ((entry.flags & 8) === 0 && (readU32(bytes, entry.localOffset + 14) !== entry.crc32
        || readU32(bytes, entry.localOffset + 18) !== entry.compressedSize
        || readU32(bytes, entry.localOffset + 22) !== entry.uncompressedSize)))) {
      throw new DinprojError('Заголовки записи не согласованы: ' + entry.name);
    }
    previousEnd = end;
  }
  return { entries };
}

// The local header must agree with the central directory: a mismatched name is
// a known smuggling technique (different name shown to different readers).
function resolveDataStart(
  bytes: Uint8Array,
  localOffset: number,
  nameBytes: Uint8Array,
  name: string,
  compressedSize: number,
): number {
  if (localOffset + 30 > bytes.length || readU32(bytes, localOffset) !== LOCAL_SIGNATURE) {
    throw new DinprojError('Локальный заголовок записи повреждён: ' + name);
  }
  const localNameLength = readU16(bytes, localOffset + 26);
  const localExtraLength = readU16(bytes, localOffset + 28);
  const localNameStart = localOffset + 30;
  if (localNameLength !== nameBytes.length) throw new DinprojError('Имя записи в локальном заголовке не совпадает: ' + name);
  for (let i = 0; i < localNameLength; i += 1) {
    if (bytes[localNameStart + i] !== nameBytes[i]) {
      throw new DinprojError('Имя записи в локальном заголовке не совпадает: ' + name);
    }
  }
  const dataStart = localNameStart + localNameLength + localExtraLength;
  if (dataStart + compressedSize > bytes.length) throw new DinprojError('Данные записи выходят за пределы файла: ' + name);
  return dataStart;
}

async function extractEntry(bytes: Uint8Array, entry: CentralEntry, limit: number): Promise<Uint8Array> {
  const compressed = bytes.subarray(entry.dataStart, entry.dataStart + entry.compressedSize);
  let out: Uint8Array;
  if (entry.method === 0) {
    if (entry.compressedSize !== entry.uncompressedSize) {
      throw new DinprojError('Размеры записи не согласованы: ' + entry.name);
    }
    if (compressed.length > limit) throw new LimitError('Распакованные данные превышают допустимый размер.');
    out = compressed.slice();
  } else {
    // Declared size is only a cheap early reject; the hard guarantee comes from
    // the byte budget enforced inside inflateRaw.
    if (entry.uncompressedSize > limit) throw new LimitError('Распакованные данные превышают допустимый размер.');
    out = await inflateRaw(compressed, Math.min(limit, entry.uncompressedSize));
  }
  if (out.length > limit) throw new LimitError('Распакованные данные превышают допустимый размер.');
  if (out.length !== entry.uncompressedSize) throw new DinprojError('Размеры записи не согласованы: ' + entry.name);
  if (crc32(out) !== entry.crc32) throw new DinprojError('CRC32 не совпадает: ' + entry.name);
  return out;
}

// ------------------------------------------------------------------- packing

interface OutEntry {
  name: string;
  directory: boolean;
  method: 0 | 8;
  crc32: number;
  uncompressedSize: number;
  payload: Uint8Array;
}

function dosDateTime(createdAt: string): { time: number; date: number } {
  const parsed = new Date(createdAt);
  const valid = !Number.isNaN(parsed.getTime());
  const date = valid ? parsed : new Date(Date.UTC(1980, 0, 1));
  const year = Math.max(1980, Math.min(2107, date.getUTCFullYear()));
  return {
    time: (date.getUTCHours() << 11) | (date.getUTCMinutes() << 5) | (date.getUTCSeconds() >> 1),
    date: ((year - 1980) << 9) | ((date.getUTCMonth() + 1) << 5) | date.getUTCDate(),
  };
}

function buildArchive(entries: OutEntry[], createdAt: string): Uint8Array {
  const { time, date } = dosDateTime(createdAt);
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = utf8(entry.name + (entry.directory ? '/' : ''));
    // Флаг UTF-8 (0x0800) ставится всегда: имена записей пишутся в UTF-8,
    // а строгие читатели (din-storage) требуют явного флага даже для ASCII.
    const flags = 0x0800;
    const local = new Uint8Array(30 + nameBytes.length);
    writeU32(local, 0, LOCAL_SIGNATURE);
    writeU16(local, 4, 20);
    writeU16(local, 6, flags);
    writeU16(local, 8, entry.method);
    writeU16(local, 10, time);
    writeU16(local, 12, date);
    writeU32(local, 14, entry.crc32);
    writeU32(local, 18, entry.payload.length);
    writeU32(local, 22, entry.uncompressedSize);
    writeU16(local, 26, nameBytes.length);
    writeU16(local, 28, 0);
    local.set(nameBytes, 30);
    locals.push(local, entry.payload);

    const central = new Uint8Array(46 + nameBytes.length);
    writeU32(central, 0, CENTRAL_SIGNATURE);
    writeU16(central, 4, 20);
    writeU16(central, 6, 20);
    writeU16(central, 8, flags);
    writeU16(central, 10, entry.method);
    writeU16(central, 12, time);
    writeU16(central, 14, date);
    writeU32(central, 16, entry.crc32);
    writeU32(central, 20, entry.payload.length);
    writeU32(central, 24, entry.uncompressedSize);
    writeU16(central, 28, nameBytes.length);
    writeU16(central, 30, 0);
    writeU16(central, 32, 0);
    writeU16(central, 34, 0);
    writeU16(central, 36, 0);
    writeU32(central, 38, entry.directory ? 0x10 : 0);
    writeU32(central, 42, offset);
    central.set(nameBytes, 46);
    centrals.push(central);

    offset += local.length + entry.payload.length;
  }

  const cdSize = centrals.reduce((sum, chunk) => sum + chunk.length, 0);
  const eocd = new Uint8Array(22);
  writeU32(eocd, 0, EOCD_SIGNATURE);
  writeU16(eocd, 8, entries.length);
  writeU16(eocd, 10, entries.length);
  writeU32(eocd, 12, cdSize);
  writeU32(eocd, 16, offset);

  const total = offset + cdSize + eocd.length;
  const out = new Uint8Array(total);
  let cursor = 0;
  for (const chunk of locals) {
    out.set(chunk, cursor);
    cursor += chunk.length;
  }
  for (const chunk of centrals) {
    out.set(chunk, cursor);
    cursor += chunk.length;
  }
  out.set(eocd, cursor);
  return out;
}

async function encodePayload(data: Uint8Array): Promise<{ method: 0 | 8; payload: Uint8Array }> {
  const deflated = await deflateRaw(data);
  if (deflated && deflated.length < data.length) return { method: 8, payload: deflated };
  return { method: 0, payload: data };
}

export async function packDinproj(project: unknown, options: PackOptions = {}): Promise<PackedDinproj> {
  const limits = resolveLimits(options.limits);
  if (!isRecord(project)) throw new DinprojError('Проект должен быть объектом.');

  let canonical: unknown = project;
  if (options.parseProject) {
    canonical = options.parseProject(JSON.stringify(project));
  } else if (project.format !== 'panel-workbench') {
    throw new DinprojError('Это не проект «Щитовой».');
  }
  const projectText = JSON.stringify(canonical, null, 2);
  if (utf8(projectText).length > limits.maxProjectBytes) throw new DinprojError('project.json превышает допустимый размер.');

  const projectVersion = isRecord(canonical) && typeof canonical.version === 'number' ? canonical.version : 4;
  const createdAt = options.createdAt ?? new Date().toISOString();
  const manifest: DinprojManifest = {
    format: DINPROJ_FORMAT,
    version: DINPROJ_VERSION,
    projectVersion,
    createdAt,
    generator: options.generator ?? 'panel-workbench/dinproj-poc',
  };

  const entries: OutEntry[] = [];
  const names = new Set<string>();
  const addName = (name: string) => {
    const key = name.toLowerCase();
    if (names.has(key)) throw new DinprojError('Повторяющееся имя записи: ' + name);
    names.add(key);
  };

  const manifestText = JSON.stringify(manifest, null, 2);
  const manifestData = utf8(manifestText);
  const projectData = utf8(projectText);
  const manifestPayload = await encodePayload(manifestData);
  const projectPayload = await encodePayload(projectData);

  addName(MANIFEST_NAME);
  entries.push({
    name: MANIFEST_NAME,
    directory: false,
    method: manifestPayload.method,
    crc32: crc32(manifestData),
    uncompressedSize: manifestData.length,
    payload: manifestPayload.payload,
  });
  addName(PROJECT_NAME);
  entries.push({
    name: PROJECT_NAME,
    directory: false,
    method: projectPayload.method,
    crc32: crc32(projectData),
    uncompressedSize: projectData.length,
    payload: projectPayload.payload,
  });

  for (const directory of DINPROJ_DIRECTORIES) {
    addName(directory);
    entries.push({ name: directory, directory: true, method: 0, crc32: 0, uncompressedSize: 0, payload: new Uint8Array(0) });
  }

  const extras: Array<{ name: string; data: Uint8Array }> = [];
  for (const [rawName, content] of Object.entries(options.extraFiles ?? {})) {
    const { name, directory } = validateEntryPath(rawName, limits);
    if (RESERVED_ROOT_FILES.has(name)) throw new DinprojError('Служебные файлы нельзя переопределять: ' + name);
    if (directory) throw new DinprojError('Дополнительный файл не может быть каталогом: ' + name);
    extras.push({ name, data: typeof content === 'string' ? utf8(content) : content });
  }
  for (const preserved of options.preserve ?? []) {
    const { name, directory } = validateEntryPath(preserved.name, limits);
    if (RESERVED_ROOT_FILES.has(name)) throw new DinprojError('Служебные файлы нельзя переопределять: ' + name);
    if (directory) throw new DinprojError('Сохранённая запись не может быть каталогом: ' + name);
    if (preserved.method !== 0 && preserved.method !== 8) throw new DinprojError('Неподдерживаемый метод сохранённой записи.');
    addName(name);
    entries.push({
      name,
      directory: false,
      method: preserved.method,
      crc32: preserved.crc32,
      uncompressedSize: preserved.uncompressedSize,
      payload: preserved.compressed,
    });
  }

  extras.sort((a, b) => a.name.localeCompare(b.name));
  for (const extra of extras) {
    addName(extra.name);
    const encoded = await encodePayload(extra.data);
    entries.push({
      name: extra.name,
      directory: false,
      method: encoded.method,
      crc32: crc32(extra.data),
      uncompressedSize: extra.data.length,
      payload: encoded.payload,
    });
  }

  const bytes = buildArchive(entries, createdAt);
  if (bytes.length > limits.maxArchiveBytes) throw new DinprojError('Архив превышает допустимый размер.');
  return { bytes, manifest };
}

// ----------------------------------------------------------------- unpacking

function parseManifest(text: string): DinprojManifest {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new DinprojError('manifest.json повреждён.');
  }
  if (!isRecord(raw) || raw.format !== DINPROJ_FORMAT) throw new DinprojError('Это не архив DINPROJ.');
  if (raw.version !== DINPROJ_VERSION) {
    throw new DinprojError('Неподдерживаемая версия контейнера DINPROJ: ' + String(raw.version));
  }
  if (typeof raw.projectVersion !== 'number' || !Number.isInteger(raw.projectVersion)) {
    throw new DinprojError('manifest.json: некорректная версия проекта.');
  }
  return {
    format: DINPROJ_FORMAT,
    version: raw.version,
    projectVersion: raw.projectVersion,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : '',
    generator: typeof raw.generator === 'string' ? raw.generator : '',
  };
}

function findEntry(entries: CentralEntry[], name: string): CentralEntry | undefined {
  return entries.find((entry) => entry.name === name);
}

export async function unpackDinproj(
  input: Uint8Array | ArrayBuffer,
  options: UnpackOptions = {},
): Promise<UnpackedDinproj> {
  const limits = resolveLimits(options.limits);
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const { entries } = readIndex(bytes, limits);

  // One shared budget for everything we actually inflate.
  let budget = limits.maxTotalBytes;

  const manifestEntry = findEntry(entries, MANIFEST_NAME);
  if (!manifestEntry || manifestEntry.directory) throw new DinprojError('В архиве нет manifest.json.');
  const manifestLimit = Math.min(limits.maxManifestBytes, budget);
  const manifestBytes = await extractEntry(bytes, manifestEntry, manifestLimit);
  budget -= manifestBytes.length;
  const manifest = parseManifest(decodeText(manifestBytes, 'manifest.json'));

  const projectEntry = findEntry(entries, PROJECT_NAME);
  if (!projectEntry || projectEntry.directory) throw new DinprojError('В архиве нет project.json.');
  const projectText = decodeText(await extractEntry(bytes, projectEntry, Math.min(limits.maxProjectBytes, budget)), 'project.json');

  let project: Project;
  if (options.parseProject) {
    project = options.parseProject(projectText);
  } else {
    let parsed: unknown;
    try {
      parsed = JSON.parse(projectText);
    } catch {
      throw new DinprojError('project.json повреждён.');
    }
    if (!isRecord(parsed) || parsed.format !== 'panel-workbench') throw new DinprojError('Это не проект «Щитовой».');
    project = parsed as unknown as Project;
  }

  // Unknown-but-allowed payload is kept opaque: copied as raw compressed bytes,
  // never inflated, so it cannot be used as a bomb and survives a re-pack.
  const preserved: PreservedEntry[] = [];
  for (const entry of entries) {
    if (entry.directory) continue;
    if (entry.name === MANIFEST_NAME || entry.name === PROJECT_NAME) continue;
    preserved.push({
      name: entry.name,
      method: entry.method as 0 | 8,
      crc32: entry.crc32,
      uncompressedSize: entry.uncompressedSize,
      compressed: bytes.slice(entry.dataStart, entry.dataStart + entry.compressedSize),
    });
  }

  return { project, manifest, entries: entries.map((entry) => entry.name + (entry.directory ? '/' : '')), preserved };
}

// Reads the envelope and the file list without inflating the project body.
// Safe on hostile archives: only the central directory and manifest.json (small,
// bounded) are read.
export async function inspectDinproj(
  input: Uint8Array | ArrayBuffer,
  options: { limits?: Partial<DinprojLimits> } = {},
): Promise<InspectedDinproj> {
  const limits = resolveLimits(options.limits);
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const { entries } = readIndex(bytes, limits);

  const manifestEntry = findEntry(entries, MANIFEST_NAME);
  if (!manifestEntry) throw new DinprojError('В архиве нет manifest.json.');
  const manifest = parseManifest(decodeText(await extractEntry(bytes, manifestEntry, limits.maxManifestBytes), 'manifest.json'));

  const projectEntry = findEntry(entries, PROJECT_NAME);
  if (!projectEntry) throw new DinprojError('В архиве нет project.json.');

  return {
    manifest,
    entries: entries.map((entry) => entry.name + (entry.directory ? '/' : '')),
    projectBytes: projectEntry.uncompressedSize,
    totalUncompressedBytes: entries.reduce((sum, entry) => sum + entry.uncompressedSize, 0),
  };
}

// ------------------------------------------------------- generic archive API
//
// ALPHA8-J2-B. Another project schema (v3) needs the same validated ZIP layer
// but a different manifest. These helpers expose the primitives used by the v1
// functions above without changing their behaviour: names are validated by
// `validateEntryPath`, duplicate names are rejected case-insensitively, and a
// read is bounded by an explicit per-entry limit plus the caller's own budget.

export interface ArchiveFileInput {
  readonly name: string;
  readonly data: Uint8Array | string;
}

export interface ArchiveEntryInfo {
  readonly name: string;
  readonly directory: boolean;
  readonly method: 0 | 8;
  readonly crc32: number;
  readonly uncompressedSize: number;
}

export interface PackArchiveOptions {
  readonly createdAt?: string;
  readonly limits?: Partial<DinprojLimits>;
}

export async function packArchiveFiles(
  files: readonly ArchiveFileInput[],
  options: PackArchiveOptions = {},
): Promise<Uint8Array> {
  const limits = resolveLimits(options.limits);
  const entries: OutEntry[] = [];
  const names = new Set<string>();
  let total = 0;
  for (const file of files) {
    const { name, directory } = validateEntryPath(file.name, limits);
    if (directory) throw new DinprojError('Файл архива не может быть каталогом: ' + name);
    const key = name.toLowerCase();
    if (names.has(key)) throw new DinprojError('Повторяющееся имя записи: ' + name);
    names.add(key);
    const data = typeof file.data === 'string' ? utf8(file.data) : file.data;
    total += data.length;
    if (total > limits.maxTotalBytes) throw new DinprojError('Распакованные данные превышают допустимый размер.');
    const encoded = await encodePayload(data);
    entries.push({
      name,
      directory: false,
      method: encoded.method,
      crc32: crc32(data),
      uncompressedSize: data.length,
      payload: encoded.payload,
    });
  }
  const bytes = buildArchive(entries, options.createdAt ?? new Date().toISOString());
  if (bytes.length > limits.maxArchiveBytes) throw new DinprojError('Архив превышает допустимый размер.');
  return bytes;
}

/** Read-only view of an archive: no entry is inflated until `read` is called. */
export class DinprojArchive {
  // Explicit fields instead of constructor parameter properties: the project
  // tests load sources with `stripTypeScriptTypes`, which rejects that syntax.
  private readonly bytes: Uint8Array;
  private readonly entries: CentralEntry[];
  readonly names: readonly string[];

  private constructor(bytes: Uint8Array, entries: CentralEntry[], names: readonly string[]) {
    this.bytes = bytes;
    this.entries = entries;
    this.names = names;
  }

  static open(
    input: Uint8Array | ArrayBuffer, limits: Partial<DinprojLimits> = {}, strictHeaders = false,
  ): DinprojArchive {
    const resolved = resolveLimits(limits);
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
    const { entries } = readIndex(bytes, resolved, strictHeaders);
    return new DinprojArchive(bytes, entries, entries.map(entry => entry.name));
  }

  has(name: string): boolean {
    return this.entries.some(entry => entry.name === name && !entry.directory);
  }

  info(name: string): ArchiveEntryInfo | undefined {
    const entry = this.entries.find(item => item.name === name && !item.directory);
    if (!entry) return undefined;
    return {
      name: entry.name,
      directory: entry.directory,
      method: entry.method as 0 | 8,
      crc32: entry.crc32,
      uncompressedSize: entry.uncompressedSize,
    };
  }

  /** Inflates one declared entry with a hard limit and CRC check. */
  async read(name: string, limit: number): Promise<Uint8Array | null> {
    const entry = this.entries.find(item => item.name === name && !item.directory);
    if (!entry) return null;
    if (!Number.isFinite(limit) || limit < 0) throw new DinprojError('Некорректный лимит записи.');
    return extractEntry(this.bytes, entry, limit);
  }
}
