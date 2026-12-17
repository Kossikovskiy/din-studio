// ALPHA8-J2-B · детерминированная ревизия содержимого.
//
// Хеш не является криптографической подписью: он нужен только для того, чтобы
// одинаковое содержимое давало одинаковую ревизию при каждом запуске, а
// изменение любой записи меняло ревизию только этой записи. Реализация не
// использует внешних зависимостей и работает одинаково в Node и браузере.

/** FNV-1a 32 бита по UTF-16 кодовым единицам. */
function fnv32(text: string, seed: number): number {
  let hash = seed >>> 0;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

function hex8(value: number): string {
  return (value >>> 0).toString(16).padStart(8, '0');
}

/**
 * Каноническая JSON-форма: ключи объектов сортируются, `undefined` в объектах
 * опускается, массивы сохраняют порядок. Так один и тот же набор данных даёт
 * один и тот же текст независимо от порядка создания полей.
 */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'number' && !Number.isFinite(value)) return 'null';
    return JSON.stringify(value) ?? 'null';
  }
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).filter(key => record[key] !== undefined).sort();
  return '{' + keys.map(key => JSON.stringify(key) + ':' + stableStringify(record[key])).join(',') + '}';
}

/** Стабильный идентификатор содержимого: 16 hex-символов (два независимых FNV-1a). */
export function contentRevision(value: unknown): string {
  const text = stableStringify(value);
  const first = fnv32(text, 0x811c9dc5);
  const second = fnv32(text, 0x9e3779b9);
  return hex8(first) + hex8(second);
}

/** Равенство по содержимому без учёта порядка ключей. */
export function sameContent(left: unknown, right: unknown): boolean {
  return stableStringify(left) === stableStringify(right);
}
