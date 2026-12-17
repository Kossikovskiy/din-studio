// ALPHA8-J2-B · детерминированная ревизия содержимого.
//
// Хеш не является криптографической подписью: он нужен только для того, чтобы
// одинаковое содержимое давало одинаковую ревизию при каждом запуске, а
// изменение любой записи меняло ревизию только этой записи. Реализация не
// использует внешних зависимостей и работает одинаково в Node и браузере.
//
// Значения ревизий совпадают с исходной реализацией: оптимизация меняет только
// способ обхода (одна сериализация в общий буфер и один проход по тексту для
// двух FNV-1a), а не формат и не алгоритм.

const FNV_PRIME = 0x01000193;

function hex8(value: number): string {
  return (value >>> 0).toString(16).padStart(8, '0');
}

/** Дописывает каноническую JSON-форму в общий буфер кусков. */
function pushCanonical(value: unknown, out: string[]): void {
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'number' && !Number.isFinite(value)) {
      out.push('null');
      return;
    }
    out.push(JSON.stringify(value) ?? 'null');
    return;
  }
  if (Array.isArray(value)) {
    out.push('[');
    for (let index = 0; index < value.length; index += 1) {
      if (index > 0) out.push(',');
      pushCanonical(value[index], out);
    }
    out.push(']');
    return;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).filter(key => record[key] !== undefined).sort();
  out.push('{');
  for (let index = 0; index < keys.length; index += 1) {
    if (index > 0) out.push(',');
    out.push(JSON.stringify(keys[index]), ':');
    pushCanonical(record[keys[index]], out);
  }
  out.push('}');
}

/**
 * Каноническая JSON-форма: ключи объектов сортируются, `undefined` в объектах
 * опускается, массивы сохраняют порядок. Так один и тот же набор данных даёт
 * один и тот же текст независимо от порядка создания полей.
 */
export function stableStringify(value: unknown): string {
  const out: string[] = [];
  pushCanonical(value, out);
  return out.join('');
}

/** Стабильный идентификатор содержимого: 16 hex-символов (два независимых FNV-1a). */
export function contentRevision(value: unknown): string {
  const text = stableStringify(value);
  // Один проход по тексту вычисляет обе ревизии (результат тот же, что у двух
  // независимых проходов `fnv32`).
  let first = 0x811c9dc5;
  let second = 0x9e3779b9;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    first = Math.imul(first ^ code, FNV_PRIME) >>> 0;
    second = Math.imul(second ^ code, FNV_PRIME) >>> 0;
  }
  return hex8(first) + hex8(second);
}

/** Равенство по содержимому без учёта порядка ключей. */
export function sameContent(left: unknown, right: unknown): boolean {
  return stableStringify(left) === stableStringify(right);
}
