// DINPROJ portability container — isolated proof of concept.
//
// This module packs/unpacks the portable `.dinproj` archive described in
// docs/desktop-foundation.md (ZIP with project.json, architecture/, electrical/,
// panels/, catalog/, assets/, documents/). The format is NOT approved yet, so
// nothing here is wired into the editor save/open flow; it is exercised only by
// the PoC tests and the demo script.
//
// Design notes:
// * The project validator is injected (`parseProject`) so the container stays
//   free of editor/model imports and is easy to test. The real application
//   passes the existing `parseProject` from src/model.ts, which also performs
//   legacy JSON migration (v1..v4).
// * Only the archive envelope is validated here: manifest format/version,
//   entry names (ZIP-slip protection), entry count and size limits, CRC check.
//   Semantic project validation/migration is delegated to parseProject.
// * Atomic write and recovery are host responsibilities (the Tauri host already
//   writes to a temp file in the same directory, fsyncs and renames). This
//   module only produces/consumes the archive bytes.

import JSZip from 'jszip';
import type { Project } from '../../../src/model';

export const DINPROJ_FORMAT = 'din-studio-dinproj';
export const DINPROJ_VERSION = 1;

export const DINPROJ_DIRECTORIES = [
  'architecture',
  'electrical',
  'panels',
  'catalog',
  'assets',
  'documents',
] as const;

export type DinprojDirectory = (typeof DINPROJ_DIRECTORIES)[number];

const RESERVED_ROOT_FILES = new Set(['manifest.json', 'project.json']);

export interface DinprojManifest {
  format: typeof DINPROJ_FORMAT;
  version: number;
  projectVersion: number;
  createdAt: string;
  generator: string;
}

export interface DinprojLimits {
  maxArchiveBytes: number;
  maxProjectBytes: number;
  maxEntries: number;
}

export const defaultLimits: DinprojLimits = {
  maxArchiveBytes: 200 * 1024 * 1024,
  maxProjectBytes: 150 * 1024 * 1024,
  maxEntries: 2000,
};

export type ParseProject = (text: string) => Project;

export interface PackOptions {
  /** Validates/normalizes the project (e.g. src/model.ts parseProject). */
  parseProject?: ParseProject;
  /** Extra payload files; keys must live under an allowed directory. */
  extraFiles?: Record<string, Uint8Array | string>;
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
  entries: string[];
}

export interface InspectedDinproj {
  manifest: DinprojManifest;
  entries: string[];
  projectBytes: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

function resolveLimits(overrides?: Partial<DinprojLimits>): DinprojLimits {
  return { ...defaultLimits, ...(overrides ?? {}) };
}

// Validates a raw ZIP entry name and returns its normalized form. Rejects
// absolute paths, drive letters, backslashes, parent traversal and any location
// outside the fixed DINPROJ layout. This is the ZIP-slip / smuggling guard.
export function validateEntryPath(raw: string): { name: string; directory: boolean } {
  if (typeof raw !== 'string' || raw.length === 0) throw new Error('Некорректное имя записи архива.');
  if (raw.length > 512) throw new Error('Слишком длинное имя записи архива.');
  if (raw.includes('\\')) throw new Error('Имя записи содержит недопустимый разделитель.');
  if (raw.startsWith('/') || /^[a-zA-Z]:/.test(raw)) throw new Error('Абсолютный путь в архиве запрещён.');
  const directory = raw.endsWith('/');
  const name = directory ? raw.slice(0, -1) : raw;
  const segments = name.split('/');
  for (const segment of segments) {
    if (segment === '' || segment === '.' || segment === '..') throw new Error('Недопустимый сегмент пути в архиве.');
  }
  const top = segments[0];
  if (RESERVED_ROOT_FILES.has(top)) {
    if (segments.length !== 1) throw new Error('Служебный файл должен находиться в корне архива.');
    return { name, directory };
  }
  if (!(DINPROJ_DIRECTORIES as readonly string[]).includes(top)) {
    throw new Error('Недопустимый каталог в архиве: ' + top);
  }
  return { name, directory };
}

function parseManifest(text: string): DinprojManifest {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('manifest.json повреждён.');
  }
  if (!isRecord(raw) || raw.format !== DINPROJ_FORMAT) throw new Error('Это не архив DINPROJ.');
  if (raw.version !== DINPROJ_VERSION) {
    throw new Error('Неподдерживаемая версия контейнера DINPROJ: ' + String(raw.version));
  }
  if (typeof raw.projectVersion !== 'number' || !Number.isInteger(raw.projectVersion)) {
    throw new Error('manifest.json: некорректная версия проекта.');
  }
  return {
    format: DINPROJ_FORMAT,
    version: raw.version,
    projectVersion: raw.projectVersion,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : '',
    generator: typeof raw.generator === 'string' ? raw.generator : '',
  };
}

interface OpenedArchive {
  zip: JSZip;
  entries: string[];
}

async function openArchive(data: Uint8Array, limits: DinprojLimits): Promise<OpenedArchive> {
  if (data.length === 0) throw new Error('Пустой архив.');
  if (data.length > limits.maxArchiveBytes) throw new Error('Архив превышает допустимый размер.');
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(data, { checkCRC32: true });
  } catch {
    throw new Error('Архив повреждён или не является ZIP.');
  }
  const entries = Object.keys(zip.files);
  if (entries.length > limits.maxEntries) throw new Error('Слишком много файлов в архиве.');
  const seen = new Set<string>();
  for (const raw of entries) {
    const { name } = validateEntryPath(raw);
    if (seen.has(name)) throw new Error('Повторяющаяся запись в архиве: ' + name);
    seen.add(name);
  }
  return { zip, entries };
}

// Reads the uncompressed size recorded in the ZIP central directory (when
// exposed by JSZip) so a decompression bomb cannot be inflated blindly.
function declaredUncompressedSize(file: JSZip.JSZipObject): number | undefined {
  const data = (file as unknown as { _data?: { uncompressedSize?: unknown } })._data;
  const size = data?.uncompressedSize;
  return typeof size === 'number' && Number.isFinite(size) ? size : undefined;
}

export async function packDinproj(project: unknown, options: PackOptions = {}): Promise<PackedDinproj> {
  if (!isRecord(project)) throw new Error('Проект должен быть объектом.');
  const limits = resolveLimits(options.limits);

  let canonical: unknown = project;
  if (options.parseProject) {
    canonical = options.parseProject(JSON.stringify(project));
  } else if (project.format !== 'panel-workbench') {
    throw new Error('Это не проект «Щитовой».');
  }
  const projectText = JSON.stringify(canonical, null, 2);
  if (byteLength(projectText) > limits.maxProjectBytes) throw new Error('project.json превышает допустимый размер.');

  const version = isRecord(canonical) && typeof canonical.version === 'number' ? canonical.version : 4;
  const manifest: DinprojManifest = {
    format: DINPROJ_FORMAT,
    version: DINPROJ_VERSION,
    projectVersion: version,
    createdAt: options.createdAt ?? new Date().toISOString(),
    generator: options.generator ?? 'panel-workbench/dinproj-poc',
  };

  const zip = new JSZip();
  zip.file('manifest.json', JSON.stringify(manifest, null, 2));
  zip.file('project.json', projectText);
  for (const directory of DINPROJ_DIRECTORIES) zip.folder(directory);

  if (options.extraFiles) {
    for (const [rawName, content] of Object.entries(options.extraFiles)) {
      const { name, directory } = validateEntryPath(rawName);
      if (RESERVED_ROOT_FILES.has(name)) throw new Error('Служебные файлы нельзя переопределять: ' + name);
      if (directory) throw new Error('Дополнительный файл не может быть каталогом: ' + name);
      zip.file(name, content);
    }
  }

  const bytes = await zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
  if (bytes.length > limits.maxArchiveBytes) throw new Error('Архив превышает допустимый размер.');
  return { bytes, manifest };
}

export async function unpackDinproj(
  input: Uint8Array | ArrayBuffer,
  options: UnpackOptions = {},
): Promise<UnpackedDinproj> {
  const limits = resolveLimits(options.limits);
  const data = input instanceof Uint8Array ? input : new Uint8Array(input);
  const { zip, entries } = await openArchive(data, limits);

  const manifestFile = zip.file('manifest.json');
  if (!manifestFile) throw new Error('В архиве нет manifest.json.');
  const manifest = parseManifest(await manifestFile.async('string'));

  const projectFile = zip.file('project.json');
  if (!projectFile) throw new Error('В архиве нет project.json.');
  const declared = declaredUncompressedSize(projectFile);
  if (typeof declared === 'number' && declared > limits.maxProjectBytes) {
    throw new Error('project.json превышает допустимый размер.');
  }
  const projectText = await projectFile.async('string');
  if (byteLength(projectText) > limits.maxProjectBytes) throw new Error('project.json превышает допустимый размер.');

  let project: Project;
  if (options.parseProject) {
    project = options.parseProject(projectText);
  } else {
    let parsed: unknown;
    try {
      parsed = JSON.parse(projectText);
    } catch {
      throw new Error('project.json повреждён.');
    }
    if (!isRecord(parsed) || parsed.format !== 'panel-workbench') throw new Error('Это не проект «Щитовой».');
    project = parsed as unknown as Project;
  }
  return { project, manifest, entries };
}

// Reads the envelope without validating the project body. Intended for UI
// previews (show name/version/file list) before committing to a full open.
export async function inspectDinproj(
  input: Uint8Array | ArrayBuffer,
  options: { limits?: Partial<DinprojLimits> } = {},
): Promise<InspectedDinproj> {
  const limits = resolveLimits(options.limits);
  const data = input instanceof Uint8Array ? input : new Uint8Array(input);
  const { zip, entries } = await openArchive(data, limits);

  const manifestFile = zip.file('manifest.json');
  if (!manifestFile) throw new Error('В архиве нет manifest.json.');
  const manifest = parseManifest(await manifestFile.async('string'));

  const projectFile = zip.file('project.json');
  if (!projectFile) throw new Error('В архиве нет project.json.');
  const declared = declaredUncompressedSize(projectFile);
  const projectBytes = typeof declared === 'number' ? declared : byteLength(await projectFile.async('string'));
  return { manifest, entries, projectBytes };
}
