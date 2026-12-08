// Валидация входных байтов IFC (до разбора web-ifc).
// Чистый модуль без зависимостей — тестируется в Node без WASM.
//
// Зачем: web-ifc на мусоре ведёт себя по-разному — на одних данных бросает
// внутренний TypeError, на других возвращает modelID = -1, на обрезанном файле
// молча строит неполную модель. Поэтому вход проверяется заранее и пользователь
// получает понятное сообщение с кодом ошибки.

import { LIMITS, ImportError, assertByteLimit } from './sanitize.mjs';

const IFC_START = 'ISO-10303-21';
const IFC_END = 'END-ISO-10303-21';

function decodeSlice(bytes, from, to) {
  try {
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(from, to));
  } catch {
    return '';
  }
}

// Проверить, что это текстовый STEP/IFC, не сжатый и не обрезанный.
// Возвращает true либо бросает ImportError с кодом:
//   EMPTY_FILE | TOO_LARGE | NOT_IFC | TRUNCATED_IFC
export function validateIfcBytes(bytes, { maxBytes = LIMITS.maxIfcBytes } = {}) {
  assertByteLimit(bytes, maxBytes, 'IFC');
  const head = decodeSlice(bytes, 0, Math.min(bytes.length, 4096)).replace(/^\uFEFF/, '').trimStart();

  if (!head.startsWith(IFC_START)) {
    const gzip = bytes.length > 1 && bytes[0] === 0x1f && bytes[1] === 0x8b;
    const zip = bytes.length > 1 && bytes[0] === 0x50 && bytes[1] === 0x4b;
    if (gzip) throw new ImportError('NOT_IFC', 'Файл сжат (gzip) — распакуйте его перед импортом');
    if (zip) throw new ImportError('NOT_IFC', 'Это ZIP-архив, а не IFC-файл — распакуйте его');
    throw new ImportError('NOT_IFC', 'Это не текстовый IFC-файл (ожидается начало «ISO-10303-21»)');
  }

  const dataIdx = head.indexOf('DATA;');
  if (dataIdx < 0) {
    throw new ImportError('TRUNCATED_IFC', 'IFC-файл обрезан: нет секции DATA');
  }
  const tail = decodeSlice(bytes, Math.max(0, bytes.length - 4096), bytes.length);
  if (!tail.includes(IFC_END)) {
    throw new ImportError('TRUNCATED_IFC', 'IFC-файл обрезан: не найдено завершение END-ISO-10303-21');
  }
  return true;
}
