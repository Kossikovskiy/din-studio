// Загрузчик IFC на web-ifc: валидирует вход, открывает модель из ArrayBuffer,
// извлекает этажи, элементы по категориям, их габариты (в IFC-мм) и геометрию
// (в метрах, Y-up, как её отдаёт web-ifc).
//
// Гарантии:
//  - недоверенный вход проверяется до разбора (размер, заголовок, секция DATA,
//    терминатор), ошибки — ImportError с понятным текстом и кодом;
//  - при любой ошибке разбора модель ЗАКРЫВАЕТСЯ (нет утечки WASM-памяти);
//  - WASM-объекты (Vector<FlatMesh>, IfcGeometry) освобождаются явно;
//  - ограничивается сложность модели (элементы/треугольники).
// Чистых зависимостей от three здесь нет.

import { IfcAPI } from 'web-ifc';
import wasmUrl from 'web-ifc/web-ifc.wasm?url';
import { CATEGORIES, TYPE, categoryFromTypeName } from './ifc-types.mjs';
import { computeBbox, wallPlanFromPoints } from './geometry-math.mjs';
import {
  LIMITS, ImportError, safeText, isValidIfcGuid,
} from './sanitize.mjs';
import { validateIfcBytes } from './ifc-validate.mjs';

const CONTAINMENT = 3242617779; // IFCRELCONTAINEDINSPATIALSTRUCTURE

let api = null;
let initPromise = null;

export function getIfcApi() {
  if (!api) api = new IfcAPI();
  return api;
}

export async function initIfc() {
  if (!initPromise) {
    const a = getIfcApi();
    // wasm инлайнится в сборку (data: URL) — офлайн, без CDN.
    initPromise = a.Init(() => wasmUrl, true).catch((e) => {
      initPromise = null;
      throw new ImportError('WASM_INIT', 'Не удалось инициализировать модуль разбора IFC', { cause: String(e) });
    });
  }
  return initPromise;
}

const val = (x) => (x && typeof x === 'object' && 'value' in x ? x.value : x);
const enumName = (x) => {
  if (x == null) return null;
  if (typeof x === 'string') return x;
  if (typeof x === 'object') return x.name || x.value || null;
  return String(x);
};

const PREFIX_TO_MM = {
  MILLI: 1, CENTI: 10, DECI: 100, KILO: 1e6, MICRO: 0.001, NANO: 1e-6, HECTO: 1e5,
};

// Числовое значение из типизированного значения web-ifc.
function numVal(x) {
  if (typeof x === 'number') return x;
  if (x && typeof x === 'object') {
    if (typeof x._representationValue === 'number') return x._representationValue;
    if (typeof x.value === 'number') return x.value;
    if (x._internalValue != null) { const n = parseFloat(x._internalValue); if (Number.isFinite(n)) return n; }
  }
  return 0;
}

// Разрешить ссылку web-ifc ({type:5, value:expressID}) в объект строки.
function resolveRef(a, modelID, x) {
  if (x && typeof x === 'object' && !Array.isArray(x)) {
    if (typeof x.expressID === 'number') return x;
    if (x.type === 5 && typeof x.value === 'number') return a.GetLine(modelID, x.value);
  }
  return x;
}

// ---------------------------------------------------------------------------
// Чтение структуры модели
// ---------------------------------------------------------------------------
function detectUnits(a, modelID) {
  const result = { lengthPrefix: null, scaleToMm: 1000, raw: [] };
  try {
    const projIds = a.GetLineIDsWithType(modelID, TYPE.IFCPROJECT);
    if (projIds.size() === 0) return result;
    const project = a.GetLine(modelID, projIds.get(0));
    const ua = resolveRef(a, modelID, project?.UnitsInContext);
    const units = ua?.Units || [];
    for (let u of units) {
      u = resolveRef(a, modelID, u);
      const ut = enumName(u.UnitType);
      result.raw.push(ut);
      if (ut && ut.includes('LENGTH')) {
        const prefix = enumName(u.Prefix);
        result.lengthPrefix = prefix;
        result.scaleToMm = prefix && PREFIX_TO_MM[prefix] != null ? PREFIX_TO_MM[prefix] : 1000;
      }
    }
  } catch (e) {
    // не критично — вернём значения по умолчанию
  }
  return result;
}

function readStoreys(a, modelID) {
  const ids = a.GetLineIDsWithType(modelID, TYPE.IFCBUILDINGSTOREY);
  const storeys = [];
  for (let i = 0; i < ids.size(); i++) {
    const id = ids.get(i);
    let line;
    try { line = a.GetLine(modelID, id); } catch { continue; }
    storeys.push({
      id,
      globalId: safeText(val(line?.GlobalId), 64) || null,
      name: safeText(val(line?.Name), LIMITS.maxLabelLength) || `Этаж ${i + 1}`,
      elevationRaw: numVal(line?.Elevation),
    });
  }
  storeys.sort((x, y) => x.elevationRaw - y.elevationRaw);
  return storeys;
}

const idOf = (x) => (x && typeof x === 'object' ? (x.expressID ?? (x.type === 5 ? x.value : undefined)) : x);

function readContainment(a, modelID) {
  const map = new Map(); // productId -> storeyId
  const ids = a.GetLineIDsWithType(modelID, CONTAINMENT);
  for (let i = 0; i < ids.size(); i++) {
    let rel;
    try { rel = a.GetLine(modelID, ids.get(i)); } catch { continue; }
    const storeyId = idOf(rel?.RelatingStructure);
    const related = rel?.RelatedElements || [];
    for (const r of related) {
      const pid = idOf(r);
      if (typeof pid === 'number' && typeof storeyId === 'number') map.set(pid, storeyId);
    }
  }
  return map;
}

// Категории, для которых мы собираем элементы (с учётом наследования подтипов).
// Список ведётся из ifc-types.mjs, чтобы UI категорий и загрузчик не расходились.
// IfcStairFlight не наследуется от IfcStair и добавляется отдельной строкой.
export const INTEREST = [
  ...CATEGORIES.map((c) => [c.key, c.baseType]),
  ['stair', TYPE.IFCSTAIRFLIGHT],
];

export function collectProductIds(a, modelID) {
  const byCategory = new Map(); // category -> Set of ids
  const allIds = new Set();
  for (const [cat, baseType] of INTEREST) {
    const ids = a.GetLineIDsWithType(modelID, baseType, true); // includeInherited
    let set = byCategory.get(cat);
    if (!set) { set = new Set(); byCategory.set(cat, set); }
    for (let i = 0; i < ids.size(); i++) {
      const id = ids.get(i);
      set.add(id);
      allIds.add(id);
    }
  }
  if (byCategory.has('space')) {
    for (const id of byCategory.get('space')) allIds.add(id);
  }
  return { byCategory, total: allIds.size };
}

// web-ifc отдаёт вершины интерлированными: 6 float на вершину
// [px,py,pz, nx,ny,nz]. Применяем flatTransformation (column-major 4x4)
// к позициям и её линейную часть — к нормалям, затем де-интерлируем.
// Геометрия освобождается ВСЕГДА (finally), даже при ошибке.
function bakeGeometry(a, modelID, pg) {
  const geo = a.GetGeometry(modelID, pg.geometryExpressID);
  try {
    const vPtr = geo.GetVertexData();
    const vSize = geo.GetVertexDataSize();
    const iPtr = geo.GetIndexData();
    const iSize = geo.GetIndexDataSize();
    const heapF = a.wasmModule.HEAPF32;
    const heapU = a.wasmModule.HEAPU32;
    const src = new Float32Array(heapF.buffer, vPtr, vSize);
    const vcount = Math.floor(vSize / 6);
    const m = pg.flatTransformation;
    const positions = new Float32Array(vcount * 3);
    const normals = new Float32Array(vcount * 3);
    for (let v = 0; v < vcount; v++) {
      const o = v * 6;
      const x = src[o], y = src[o + 1], z = src[o + 2];
      positions[v * 3] = m[0] * x + m[4] * y + m[8] * z + m[12];
      positions[v * 3 + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
      positions[v * 3 + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
      const nx = src[o + 3], ny = src[o + 4], nz = src[o + 5];
      const tx = m[0] * nx + m[4] * ny + m[8] * nz;
      const ty = m[1] * nx + m[5] * ny + m[9] * nz;
      const tz = m[2] * nx + m[6] * ny + m[10] * nz;
      const len = Math.hypot(tx, ty, tz) || 1;
      normals[v * 3] = tx / len; normals[v * 3 + 1] = ty / len; normals[v * 3 + 2] = tz / len;
    }
    const indices = new Uint32Array(iSize);
    const srcIdx = new Uint32Array(heapU.buffer, iPtr, iSize);
    indices.set(srcIdx);
    return { positions, normals, indices, vcount };
  } finally {
    try { geo.delete(); } catch { /* уже освобождён */ }
  }
}

// По графическому bbox (м, Y-up) получить IFC-мм bbox.
function graphicBboxToIfc(gmin, gmax) {
  const xs = [gmin.x, gmax.x], ys = [gmin.y, gmax.y], zs = [gmin.z, gmax.z];
  const corners = [];
  for (const x of xs) for (const y of ys) for (const z of zs) {
    corners.push({ x: x * 1000, y: -z * 1000, z: y * 1000 });
  }
  return computeBbox(corners);
}

// Сколько вершин стены держим для точной рамки (ограничение памяти).
const MAX_PLAN_POINTS = 4000;

export async function loadIfcModel(arrayBuffer, {
  fileName = 'model.ifc',
  limits = LIMITS,
} = {}) {
  await initIfc();
  const a = getIfcApi();
  const data = arrayBuffer instanceof Uint8Array ? arrayBuffer : new Uint8Array(arrayBuffer);
  validateIfcBytes(data, { maxBytes: limits.maxIfcBytes });

  let modelID;
  try {
    modelID = a.OpenModel(data, { COORDINATE_TO_ORIGIN: false });
  } catch (e) {
    throw new ImportError('PARSE_FAILED', 'Не удалось разобрать IFC-файл: повреждённый или неподдерживаемый формат',
      { cause: String(e && e.message) });
  }
  if (!(typeof modelID === 'number' && modelID >= 0)) {
    throw new ImportError('PARSE_FAILED', 'Не удалось разобрать IFC-файл: повреждённый или неподдерживаемый формат',
      { modelID });
  }

  try {
    return buildModelDataset(a, modelID, { fileName, limits, data });
  } catch (e) {
    // Любая ошибка разбора — закрываем модель, чтобы не текла WASM-память.
    try { a.CloseModel(modelID); } catch { /* ignore */ }
    if (e instanceof ImportError) throw e;
    throw new ImportError('PARSE_FAILED', 'Не удалось прочитать IFC-модель: ' + safeText(e?.message, 160),
      { cause: String(e && e.message) });
  }
}

function buildModelDataset(a, modelID, { fileName, limits, data }) {
  const schema = safeText(a.GetModelSchema(modelID), 40);
  if (!schema) {
    throw new ImportError('NO_SCHEMA', 'IFC-файл не содержит схемы (повреждённый или пустой)');
  }
  const projectIds = a.GetLineIDsWithType(modelID, TYPE.IFCPROJECT);
  if (projectIds.size() === 0) {
    throw new ImportError('NO_PROJECT', 'В IFC-файле нет проекта (IfcProject) — нечего отображать');
  }

  const units = detectUnits(a, modelID);
  const storeys = readStoreys(a, modelID).map((s) => ({
    id: s.id,
    globalId: s.globalId,
    name: s.name,
    elevationMm: s.elevationRaw * units.scaleToMm,
  }));
  const containment = readContainment(a, modelID);
  const { byCategory, total } = collectProductIds(a, modelID);
  if (total > limits.maxElements) {
    throw new ImportError('TOO_COMPLEX',
      `Модель слишком сложная: ${total} элементов при лимите ${limits.maxElements}`);
  }

  const meshes = [];
  const elementMap = new Map(); // id -> element record
  const bboxAcc = new Map();    // id -> {min,max} в графических метрах
  const planAcc = new Map();    // wallId -> вершины IFC-мм для точной рамки
  let triangleCount = 0;
  let meshCount = 0;
  const geometryProducts = new Set();

  function ensureElement(id) {
    if (elementMap.has(id)) return elementMap.get(id);
    let line = null;
    try { line = a.GetLine(modelID, id); } catch { /* битая строка — элемент без атрибутов */ }
    let typeName = 'UNKNOWN';
    try { typeName = a.GetNameFromTypeCode(a.GetLineType(modelID, id)); } catch { /* ignore */ }
    const category = categoryFromTypeName(typeName);
    const el = {
      id,
      globalId: safeText(val(line?.GlobalId), 64) || null,
      name: safeText(val(line?.Name), LIMITS.maxLabelLength) || null,
      typeName: safeText(typeName, 64),
      category,
      storeyId: containment.get(id) ?? null,
      bboxIFC: null,
      plan: null,
      planAccuracy: null,
      hasGeometry: false,
    };
    elementMap.set(id, el);
    return el;
  }

  function addGeometryForProduct(id, pg) {
    const g = bakeGeometry(a, modelID, pg);
    if (g.indices.length === 0) return;
    triangleCount += g.indices.length / 3;
    if (triangleCount > limits.maxTriangles) {
      throw new ImportError('TOO_COMPLEX',
        `Модель слишком сложная: больше ${limits.maxTriangles} треугольников`);
    }
    const el = ensureElement(id);
    meshCount++;
    geometryProducts.add(id);
    // графический bbox
    let mnx = Infinity, mny = Infinity, mnz = Infinity;
    let mxx = -Infinity, mxy = -Infinity, mxz = -Infinity;
    for (let k = 0; k < g.positions.length; k += 3) {
      const x = g.positions[k], y = g.positions[k + 1], z = g.positions[k + 2];
      if (x < mnx) mnx = x; if (x > mxx) mxx = x;
      if (y < mny) mny = y; if (y > mxy) mxy = y;
      if (z < mnz) mnz = z; if (z > mxz) mxz = z;
    }
    const prev = bboxAcc.get(id);
    if (prev) {
      prev.min.x = Math.min(prev.min.x, mnx); prev.min.y = Math.min(prev.min.y, mny); prev.min.z = Math.min(prev.min.z, mnz);
      prev.max.x = Math.max(prev.max.x, mxx); prev.max.y = Math.max(prev.max.y, mxy); prev.max.z = Math.max(prev.max.z, mxz);
    } else {
      bboxAcc.set(id, { min: { x: mnx, y: mny, z: mnz }, max: { x: mxx, y: mxy, z: mxz } });
    }
    // вершины для точной рамки стены (IFC-мм, Z-up)
    if (el.category === 'wall') {
      let pts = planAcc.get(id);
      if (!pts) { pts = []; planAcc.set(id, pts); }
      if (pts.length < MAX_PLAN_POINTS) {
        for (let k = 0; k < g.positions.length; k += 3) {
          if (pts.length >= MAX_PLAN_POINTS) break;
          const gx = g.positions[k], gy = g.positions[k + 1], gz = g.positions[k + 2];
          pts.push({ x: gx * 1000, y: -gz * 1000, z: gy * 1000 });
        }
      }
    }
    const c = pg.color || { x: 0.8, y: 0.8, z: 0.8, w: 1 };
    meshes.push({
      productId: id, category: el.category,
      positions: g.positions, normals: g.normals, indices: g.indices,
      color: [c.x, c.y, c.z], opacity: c.w ?? 1,
    });
  }

  // 1) Всё, кроме помещений. Vector<FlatMesh> освобождаем явно.
  const interesting = new Set();
  for (const set of byCategory.values()) for (const id of set) interesting.add(id);
  const all = a.LoadAllGeometry(modelID, true);
  try {
    for (let i = 0; i < all.size(); i++) {
      const fm = all.get(i);
      const id = fm.expressID;
      if (!interesting.has(id)) continue;
      const geoms = fm.geometries;
      for (let j = 0; j < geoms.size(); j++) addGeometryForProduct(id, geoms.get(j));
    }
  } finally {
    try { all.delete?.(); } catch { /* ignore */ }
  }

  // 2) Помещения (LoadAllGeometry их не отдаёт) — через GetFlatMesh поштучно.
  const spaceIds = byCategory.get('space') || new Set();
  for (const id of spaceIds) {
    const fm = a.GetFlatMesh(modelID, id, true);
    try {
      const geoms = fm?.geometries;
      if (!geoms) continue;
      for (let j = 0; j < geoms.size(); j++) addGeometryForProduct(id, geoms.get(j));
    } catch (e) {
      // помещение без корректного тела — пропускаем
    } finally {
      try { fm?.delete?.(); } catch { /* ignore */ }
    }
  }

  // Перечислить ВСЕ элементы категорий (даже без body-геометрии).
  for (const set of byCategory.values()) for (const id of set) ensureElement(id);

  // Габариты (IFC-мм) и точные рамки стен.
  const elements = [...elementMap.values()];
  for (const el of elements) {
    const acc = bboxAcc.get(el.id);
    if (acc) {
      el.bboxIFC = graphicBboxToIfc(acc.min, acc.max);
      el.hasGeometry = true;
    }
    if (el.category === 'wall') {
      const pts = planAcc.get(el.id);
      const plan = pts ? wallPlanFromPoints(pts) : null;
      if (plan) { el.plan = plan; el.planAccuracy = 'exact'; }
      else if (el.bboxIFC) { el.planAccuracy = 'approx'; }
    }
  }
  planAcc.clear();

  // Отнесение элементов без явного этажа — по центру Z к ближайшему этажу.
  for (const el of elements) {
    if (el.storeyId == null && el.bboxIFC && storeys.length) {
      const z = el.bboxIFC.center.z;
      let best = storeys[0], bd = Infinity;
      for (const s of storeys) { const d = Math.abs(s.elevationMm - z); if (d < bd) { bd = d; best = s; } }
      el.storeyId = best.id;
    }
  }

  // Уникальность GlobalId: дубликаты и пустые помечаем (по ним нельзя связывать).
  const seenGuids = new Set();
  for (const el of elements) {
    if (el.globalId && isValidIfcGuid(el.globalId) && !seenGuids.has(el.globalId)) {
      seenGuids.add(el.globalId);
      el.guidUnique = true;
    } else {
      el.guidUnique = false;
      if (!el.globalId || !isValidIfcGuid(el.globalId)) el.globalId = null;
    }
  }

  const categoryCounts = {};
  let withGeometry = 0;
  for (const el of elements) {
    const c = el.category || 'other';
    categoryCounts[c] = (categoryCounts[c] || 0) + 1;
    if (el.hasGeometry) withGeometry++;
  }

  return {
    modelID,
    schema,
    modelName: safeText(fileName, LIMITS.maxLabelLength) || 'model.ifc',
    bytes: data.byteLength,
    units,
    storeys,
    elements,
    meshes,
    stats: {
      elementCount: elements.length,
      meshCount,
      geometryProductCount: geometryProducts.size,
      withGeometry,
      triangleCount: Math.round(triangleCount),
      categoryCounts,
    },
  };
}

// Закрыть модель и освободить WASM-память. Безопасно при повторном вызове.
export function closeModel(modelID) {
  if (!(typeof modelID === 'number' && modelID >= 0)) return false;
  try { getIfcApi().CloseModel(modelID); return true; } catch { return false; }
}

// Освободить все ресурсы модели (WASM). Геометрию Three.js освобождает Viewer.
export function disposeModel(model) {
  if (!model || model.disposed) return false;
  const ok = closeModel(model.modelID);
  model.disposed = true;
  model.meshes = [];
  model.elements = [];
  return ok;
}

// Диагностика памяти WASM (для тестов на утечки).
export function getWasmMemoryInfo() {
  const a = getIfcApi();
  const m = a.wasmModule;
  return {
    heapBytes: m?.HEAPU8?.buffer?.byteLength ?? null,
  };
}
