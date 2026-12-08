// Числовые коды типов IFC4 (совпадают с web-ifc) и категоризация элементов.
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
};

// Категории архитектурной модели, которые распознаёт прототип.
// baseType — для поиска с учётом наследования (includeInherited).
export const CATEGORIES = [
  { key: 'wall', label: 'Стены', baseType: TYPE.IFCWALL, color: 0xcfd4dc },
  { key: 'slab', label: 'Перекрытия', baseType: TYPE.IFCSLAB, color: 0xb9c0ad },
  { key: 'window', label: 'Окна', baseType: TYPE.IFCWINDOW, color: 0x6fb7e6 },
  { key: 'door', label: 'Двери', baseType: TYPE.IFCDOOR, color: 0xc79a5c },
  { key: 'space', label: 'Помещения', baseType: TYPE.IFCSPACE, color: 0x8fd6a0 },
  { key: 'roof', label: 'Крыша', baseType: TYPE.IFCROOF, color: 0x9c8f7c },
  { key: 'column', label: 'Колонны', baseType: TYPE.IFCCOLUMN, color: 0xbfb39a },
  { key: 'beam', label: 'Балки', baseType: TYPE.IFCBEAM, color: 0xbfb39a },
  { key: 'stair', label: 'Лестницы', baseType: TYPE.IFCSTAIR, color: 0xa9a29b },
];

// Категории, которые несут «объёмные» проёмы — их удобно использовать как
// поверхность привязки электроточек (стены, перекрытия).
export const SURFACE_CATEGORIES = new Set(['wall', 'slab']);

const NAME_TO_KEY = new Map(
  CATEGORIES.map((c) => [c.key, c.key]),
);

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
  if (n.startsWith('IFCSTAIR') || n.startsWith('IFCSTAIRFLIGHT')) return 'stair';
  return null;
}

export function categoryMeta(key) {
  return CATEGORIES.find((c) => c.key === key) || null;
}
