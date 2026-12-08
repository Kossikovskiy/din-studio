// Безопасная работа с недоверенными входными данными (IFC и JSON).
// Всё, что приходит из импортируемых файлов, считается недоверенным:
// строки не вставляются как HTML и не исполняются, числа проверяются на
// конечность и диапазон, идентификаторы — на формат и длину.
// Чистый модуль без зависимостей — тестируется в Node.

// ---------------------------------------------------------------------------
// Лимиты импорта (обоснование в docs/research/ifc-viewer.md)
// ---------------------------------------------------------------------------
export const LIMITS = {
  // IFC: жилой дом — единицы МБ. 64 МБ с запасом покрывает реальные модели
  // частных домов и защищает от «файла-бомбы» и исчерпания памяти WASM.
  maxIfcBytes: 64 * 1024 * 1024,
  // Электротехнический JSON — компактные данные; 8 МБ более чем достаточно.
  maxJsonBytes: 8 * 1024 * 1024,
  // Сложность модели: ограничиваем число элементов и треугольников, чтобы
  // предсказуемо отказывать на «слишком сложных» моделях, а не падать.
  maxElements: 20000,
  maxTriangles: 5_000_000,
  // Электроточки / кабели / точки трассы.
  maxPoints: 20000,
  maxCables: 50000,
  maxWaypoints: 10000,
  // Строки.
  maxIdLength: 64,
  maxLabelLength: 200,
  maxNameLength: 1000,
  // Координаты: |мм| ≤ 10 000 000 (10 км) — разумный предел для дома.
  maxCoordMm: 10_000_000,
  maxHeightMm: 100_000,
};

// ---------------------------------------------------------------------------
// Экранирование для HTML (если значение всё же попадает в разметку).
// ---------------------------------------------------------------------------
const HTML_ESCAPES = {
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  '`': '&#96;', '=': '&#61;', '/': '&#47;',
};

export function escapeHtml(value) {
  if (value == null) return '';
  return String(value).replace(/[&<>"'`=/]/g, (c) => HTML_ESCAPES[c]);
}

// Безопасный текст: обрезаем, убираем управляющие символы, не даём HTML.
export function safeText(value, maxLength = LIMITS.maxNameLength) {
  if (value == null) return '';
  const s = String(value)
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .trim();
  return s.length > maxLength ? s.slice(0, maxLength) : s;
}

// ---------------------------------------------------------------------------
// Проверки чисел и идентификаторов
// ---------------------------------------------------------------------------
export function isFiniteNumber(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

export function isCoordMm(v) {
  return isFiniteNumber(v) && Math.abs(v) <= LIMITS.maxCoordMm;
}

export function isHeightMm(v) {
  return isFiniteNumber(v) && Math.abs(v) <= LIMITS.maxHeightMm;
}

// Разрешённый формат ID электроточки/кабеля: PREFIX-0001 (префикс — заглавные).
export const ID_PATTERN = /^[A-Z][A-Z0-9]{1,11}-\d{1,6}$/;

export function isValidId(id) {
  return typeof id === 'string' && id.length <= LIMITS.maxIdLength && ID_PATTERN.test(id);
}

// IFC GlobalId (IfcGloballyUniqueId) — 22 символа из base64-подобного алфавита.
export const IFC_GUID_PATTERN = /^[0-9A-Za-z_$]{22}$/;

export function isValidIfcGuid(id) {
  return typeof id === 'string' && IFC_GUID_PATTERN.test(id);
}

export function isValidElementRef(id) {
  return id == null || (Number.isInteger(id) && id > 0);
}

// ---------------------------------------------------------------------------
// Ошибка импорта с понятным пользователю текстом и машинным кодом.
// ---------------------------------------------------------------------------
export class ImportError extends Error {
  constructor(code, message, details = null) {
    super(message);
    this.name = 'ImportError';
    this.code = code;
    this.details = details;
  }
}

export function isImportError(e) {
  return e instanceof ImportError;
}

// Сформировать понятное сообщение об импорте (без внутренних деталей).
export function describeImportError(e) {
  if (isImportError(e)) return e.message;
  if (e && typeof e.message === 'string') return 'Не удалось прочитать файл: ' + safeText(e.message, 200);
  return 'Не удалось прочитать файл';
}

// Человекочитаемый размер (КБ для малых лимитов — удобнее в тестах и UI).
export function formatBytes(n) {
  if (!Number.isFinite(n) || n < 0) return '—';
  if (n < 1024) return `${n} Б`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} КБ`;
  return `${(n / (1024 * 1024)).toFixed(1)} МБ`;
}

// Проверка размера байтового входа.
export function assertByteLimit(bytes, maxBytes, what) {
  const size = bytes?.byteLength ?? bytes?.length ?? 0;
  if (size === 0) throw new ImportError('EMPTY_FILE', `${what}: файл пуст`);
  if (size > maxBytes) {
    throw new ImportError(
      'TOO_LARGE',
      `${what}: файл больше допустимых ${formatBytes(maxBytes)} (${formatBytes(size)})`,
      { size, maxBytes },
    );
  }
  return size;
}
