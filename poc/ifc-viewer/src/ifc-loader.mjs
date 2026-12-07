// Загрузчик IFC на web-ifc: открывает модель из ArrayBuffer, извлекает этажи,
// элементы по категориям, их габариты (в IFC-мм) и геометрию (в метрах, Y-up,
// как её отдаёт web-ifc). Чистых зависимостей от three здесь нет.

import { IfcAPI } from 'web-ifc';
import wasmUrl from 'web-ifc/web-ifc.wasm?url';
import { TYPE, categoryFromTypeName } from './ifc-types.mjs';
import { computeBbox } from './geometry-math.mjs';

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
    initPromise = a.Init(() => wasmUrl, true);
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
    const line = a.GetLine(modelID, id);
    storeys.push({
      id,
      globalId: val(line.GlobalId),
      name: val(line.Name) || `Этаж ${i + 1}`,
      elevationRaw: numVal(line.Elevation),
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
    const rel = a.GetLine(modelID, ids.get(i));
    const storeyId = idOf(rel.RelatingStructure);
    const related = rel.RelatedElements || [];
    for (const r of related) {
      const pid = idOf(r);
      if (typeof pid === 'number' && typeof storeyId === 'number') map.set(pid, storeyId);
    }
  }
  return map;
}

// Категории, для которых мы собираем элементы (с учётом наследования подтипов).
const INTEREST = [
  ['wall', TYPE.IFCWALL],
  ['slab', TYPE.IFCSLAB],
  ['window', TYPE.IFCWINDOW],
  ['door', TYPE.IFCDOOR],
  ['space', TYPE.IFCSPACE],
  ['roof', TYPE.IFCROOF],
  ['column', TYPE.IFCCOLUMN],
  ['beam', TYPE.IFCBEAM],
  ['stair', TYPE.IFCSTAIR],
];

function collectProductIds(a, modelID) {
  const byCategory = new Map(); // category -> Set of ids
  const all = new Set();
  for (const [cat, baseType] of INTEREST) {
    const ids = a.GetLineIDsWithType(modelID, baseType, true); // includeInherited
    const set = new Set();
    for (let i = 0; i < ids.size(); i++) {
      const id = ids.get(i);
      set.add(id);
      all.add(id);
    }
    byCategory.set(cat, set);
  }
  return { byCategory, all };
}

// web-ifc отдаёт вершины интерлированными: 6 float на вершину
// [px,py,pz, nx,ny,nz]. Применяем flatTransformation (column-major 4x4)
// к позициям и её линейную часть — к нормалям, затем де-интерлируем.
function bakeGeometry(a, modelID, pg) {
  const geo = a.GetGeometry(modelID, pg.geometryExpressID);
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
    let tx = m[0] * nx + m[4] * ny + m[8] * nz;
    let ty = m[1] * nx + m[5] * ny + m[9] * nz;
    let tz = m[2] * nx + m[6] * ny + m[10] * nz;
    const len = Math.hypot(tx, ty, tz) || 1;
    normals[v * 3] = tx / len; normals[v * 3 + 1] = ty / len; normals[v * 3 + 2] = tz / len;
  }
  const indices = new Uint32Array(iSize);
  const srcIdx = new Uint32Array(heapU.buffer, iPtr, iSize);
  indices.set(srcIdx);
  geo.delete();
  return { positions, normals, indices, vcount };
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

export async function loadIfcModel(arrayBuffer, { fileName = 'model.ifc' } = {}) {
  await initIfc();
  const a = getIfcApi();
  const data = arrayBuffer instanceof Uint8Array ? arrayBuffer : new Uint8Array(arrayBuffer);
  const modelID = a.OpenModel(data, { COORDINATE_TO_ORIGIN: false });

  const schema = a.GetModelSchema(modelID);
  const units = detectUnits(a, modelID);
  const storeysRaw = readStoreys(a, modelID);
  const containment = readContainment(a, modelID);

  // Масштаб перевода «сырых» единиц модели в мм (для Elevation и т.п.)
  const storeys = storeysRaw.map((s) => ({
    id: s.id,
    globalId: s.globalId,
    name: s.name,
    elevationMm: s.elevationRaw * units.scaleToMm,
  }));

  const { byCategory } = collectProductIds(a, modelID);

  // Собираем геометрию: LoadAllGeometry отдаёт всё, кроме помещений.
  const meshes = [];
  const elementMap = new Map(); // id -> element record
  const bboxAcc = new Map();    // id -> {min,max} в графических метрах

  function ensureElement(id) {
    if (elementMap.has(id)) return elementMap.get(id);
    const line = a.GetLine(modelID, id);
    const typeName = a.GetNameFromTypeCode(a.GetLineType(modelID, id));
    const category = categoryFromTypeName(typeName);
    let storeyId = containment.get(id) ?? null;
    const el = {
      id, globalId: val(line?.GlobalId) || null, name: val(line?.Name) || null,
      typeName, category, storeyId, bboxIFC: null, hasGeometry: false,
    };
    elementMap.set(id, el);
    return el;
  }

  function addGeometryForProduct(id, pg) {
    const g = bakeGeometry(a, modelID, pg);
    if (g.indices.length === 0) return;
    const el = ensureElement(id);
    // графический bbox
    let mn = { x: Infinity, y: Infinity, z: Infinity }, mx = { x: -Infinity, y: -Infinity, z: -Infinity };
    for (let k = 0; k < g.positions.length; k += 3) {
      const x = g.positions[k], y = g.positions[k + 1], z = g.positions[k + 2];
      if (x < mn.x) mn.x = x; if (x > mx.x) mx.x = x;
      if (y < mn.y) mn.y = y; if (y > mx.y) mx.y = y;
      if (z < mn.z) mn.z = z; if (z > mx.z) mx.z = z;
    }
    const prev = bboxAcc.get(id);
    if (prev) {
      prev.min.x = Math.min(prev.min.x, mn.x); prev.min.y = Math.min(prev.min.y, mn.y); prev.min.z = Math.min(prev.min.z, mn.z);
      prev.max.x = Math.max(prev.max.x, mx.x); prev.max.y = Math.max(prev.max.y, mx.y); prev.max.z = Math.max(prev.max.z, mx.z);
    } else {
      bboxAcc.set(id, { min: mn, max: mx });
    }
    const c = pg.color || { x: 0.8, y: 0.8, z: 0.8, w: 1 };
    meshes.push({
      productId: id, category: el.category,
      positions: g.positions, normals: g.normals, indices: g.indices,
      color: [c.x, c.y, c.z], opacity: c.w ?? 1,
    });
  }

  // 1) Всё, кроме помещений
  const all = a.LoadAllGeometry(modelID, true);
  const interesting = new Set();
  for (const set of byCategory.values()) for (const id of set) interesting.add(id);
  let meshCount = 0, triangleCount = 0;
  for (let i = 0; i < all.size(); i++) {
    const fm = all.get(i);
    const id = fm.expressID;
    if (!interesting.has(id)) continue;
    const geoms = fm.geometries;
    for (let j = 0; j < geoms.size(); j++) {
      addGeometryForProduct(id, geoms.get(j));
      meshCount++;
    }
  }
  // 2) Помещения (LoadAllGeometry их не отдаёт) — через GetFlatMesh поштучно
  const spaceIds = byCategory.get('space') || new Set();
  for (const id of spaceIds) {
    try {
      const fm = a.GetFlatMesh(modelID, id, true);
      const geoms = fm.geometries;
      for (let j = 0; j < geoms.size(); j++) {
        addGeometryForProduct(id, geoms.get(j));
        meshCount++;
      }
    } catch (e) { /* помещение без тела — пропускаем */ }
  }

  // Перечислить ВСЕ элементы категорий (даже без body-геометрии), чтобы не терять
  // окна/двери/помещения, у которых есть только Axis-представление.
  for (const set of byCategory.values()) {
    for (const id of set) ensureElement(id);
  }

  // Финальный bbox элементов (IFC-мм) + счётчики треугольников
  for (const [id, acc] of bboxAcc) {
    const el = ensureElement(id);
    el.bboxIFC = graphicBboxToIfc(acc.min, acc.max);
    el.hasGeometry = true;
  }
  for (const m of meshes) triangleCount += m.indices.length / 3;

  // Отнесение элементов без явного этажа — по центру Z к ближайшему этажу
  const elements = [...elementMap.values()];
  for (const el of elements) {
    if (el.storeyId == null && el.bboxIFC && storeys.length) {
      const z = el.bboxIFC.center.z;
      let best = storeys[0], bd = Infinity;
      for (const s of storeys) { const d = Math.abs(s.elevationMm - z); if (d < bd) { bd = d; best = s; } }
      el.storeyId = best.id;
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
    modelID, schema, modelName: fileName,
    units,
    storeys,
    elements,
    meshes,
    stats: {
      elementCount: elements.length,
      meshCount,
      triangleCount: Math.round(triangleCount),
      categoryCounts,
    },
  };
}

// Освободить/закрыть модель.
export function closeModel(modelID) {
  try { getIfcApi().CloseModel(modelID); } catch (e) { /* ignore */ }
}
