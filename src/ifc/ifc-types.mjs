// Числовые коды типов IFC4 (совпадают с web-ifc) и категоризация элементов.
// Значения сверяются с константами web-ifc в tests/ifc-categories.test.mjs —
// при обновлении web-ifc расхождение уронит тест, а не тихо сломает фильтры.
// Чистый модуль без зависимостей — тестируется в Node.

export const TYPE = {
  IFCWALL: 2391406946,
  IFCSLAB: 1529196076,
  IFCWINDOW: 3304561284,
  IFCDOOR: 395920057,
  IFCSPACE: 3856911033,
  IFCBUILDINGSTOREY: 3124254112,
  IFCBUILDING: 4031249490,
  IFCPROJECT: 103090709,
  IFCSITE: 4097777520,
  IFCROOF: 2016517767,
  IFCBEAM: 753842376,
  IFCCOLUMN: 843113511,
  IFCMEMBER: 1073191201,
  IFCPLATE: 3171933400,
  IFCSTAIR: 331165859,
  IFCRAILING: 2262370178,
  IFCCOVERING: 1973544240,
  IFCFURNISHINGELEMENT: 263784265,
  IFCOPENINGELEMENT: 3588315303,
  IFCBUILDINGELEMENTPROXY: 1095909175,
  IFCSTAIRFLIGHT: 4252922144,
  IFCCURTAINWALL: 3495092785,
  IFCSHADINGDEVICE: 1329646415,
  IFCFOOTING: 900683007,
  IFCRAMP: 3024970846,
  IFCELEMENTASSEMBLY: 4123344466,
};

// Категории архитектурной модели, которые распознаёт прототип.
// baseType — для поиска с учётом наследования (includeInherited).
// Порядок важен для компактного дерева категорий: сначала конструкции,
// затем проёмы, инженерия и прочие элементы.
export const CATEGORIES = [
  { key: 'wall', label: 'Стены', baseType: TYPE.IFCWALL, color: 0xcfd4dc },
  { key: 'slab', label: 'Перекрытия', baseType: TYPE.IFCSLAB, color: 0xb9c0ad },
  { key: 'roof', label: 'Крыша', baseType: TYPE.IFCROOF, color: 0x9c8f7c },
  { key: 'covering', label: 'Обшивка и кровля', baseType: TYPE.IFCCOVERING, color: 0xc49a6c },
  { key: 'member', label: 'Элементы каркаса', baseType: TYPE.IFCMEMBER, color: 0x9d8c72 },
  { key: 'plate', label: 'Панели', baseType: TYPE.IFCPLATE, color: 0x9aa9b8 },
  { key: 'window', label: 'Окна', baseType: TYPE.IFCWINDOW, color: 0x6fb7e6 },
  { key: 'door', label: 'Двери', baseType: TYPE.IFCDOOR, color: 0xc79a5c },
  { key: 'curtainwall', label: 'Витражи', baseType: TYPE.IFCCURTAINWALL, color: 0x7fb4d9 },
  { key: 'column', label: 'Колонны', baseType: TYPE.IFCCOLUMN, color: 0xbfb39a },
  { key: 'beam', label: 'Балки', baseType: TYPE.IFCBEAM, color: 0xbfb39a },
  { key: 'railing', label: 'Ограждения', baseType: TYPE.IFCRAILING, color: 0x94a3b8 },
  { key: 'stair', label: 'Лестницы', baseType: TYPE.IFCSTAIR, color: 0xa9a29b },
  { key: 'footing', label: 'Фундамент', baseType: TYPE.IFCFOOTING, color: 0x9b968c },
  { key: 'ramp', label: 'Пандусы', baseType: TYPE.IFCRAMP, color: 0xa8b0b8 },
  { key: 'shading', label: 'Солнцезащита', baseType: TYPE.IFCSHADINGDEVICE, color: 0x8297a8 },
  { key: 'furniture', label: 'Мебель', baseType: TYPE.IFCFURNISHINGELEMENT, color: 0xb08d74 },
  { key: 'assembly', label: 'Сборки', baseType: TYPE.IFCELEMENTASSEMBLY, color: 0xb5aa98 },
  { key: 'proxy', label: 'Прочие элементы', baseType: TYPE.IFCBUILDINGELEMENTPROXY, color: 0xa7abb0 },
  { key: 'space', label: 'Помещения', baseType: TYPE.IFCSPACE, color: 0x8fd6a0 },
];

// Категории, которые несут «объёмные» поверхности — их удобно использовать
// как поверхность привязки электроточек. Каркасные модели часто состоят из
// обшивки/панелей/элементов каркаса вместо объёмных IfcWall.
export const SURFACE_CATEGORIES = new Set([
  'wall', 'slab', 'roof', 'covering', 'member', 'plate', 'curtainwall', 'proxy',
]);

// По строковому имени типа из web-ifc (напр. 'IFCWALLSTANDARDCASE') вернуть
// категорию по префиксу. Возвращает ключ категории или null.
export function categoryFromTypeName(name) {
  if (!name) return null;
  const n = String(name).toUpperCase();
  if (n.startsWith('IFCWALL')) return 'wall';
  if (n.startsWith('IFCSLAB')) return 'slab';
  if (n.startsWith('IFCWINDOW')) return 'window';
  if (n.startsWith('IFCDOOR')) return 'door';
  if (n === 'IFCSPACE') return 'space';
  if (n.startsWith('IFCROOF')) return 'roof';
  if (n.startsWith('IFCCOLUMN')) return 'column';
  if (n.startsWith('IFCBEAM')) return 'beam';
  if (n.startsWith('IFCSTAIR')) return 'stair';
  if (n.startsWith('IFCCOVERING')) return 'covering';
  if (n.startsWith('IFCMEMBER')) return 'member';
  if (n.startsWith('IFCPLATE')) return 'plate';
  if (n.startsWith('IFCCURTAINWALL')) return 'curtainwall';
  if (n.startsWith('IFCRAILING')) return 'railing';
  if (n.startsWith('IFCFOOTING')) return 'footing';
  if (n.startsWith('IFCRAMP')) return 'ramp';
  if (n.startsWith('IFCSHADINGDEVICE')) return 'shading';
  if (n.startsWith('IFCFURNISHINGELEMENT')) return 'furniture';
  if (n.startsWith('IFCELEMENTASSEMBLY')) return 'assembly';
  if (n.startsWith('IFCBUILDINGELEMENTPROXY')) return 'proxy';
  return null;
}

export function categoryMeta(key) {
  return CATEGORIES.find((c) => c.key === key) || null;
}

// Человекочитаемый список категорий, пригодных для электроточек. Строится из
// SURFACE_CATEGORIES, чтобы подсказки в UI не отставали от набора категорий.
export function surfaceCategoryLabels() {
  return [...SURFACE_CATEGORIES].map((key) => categoryMeta(key)?.label).filter(Boolean);
}

