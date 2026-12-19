import { useEffect, useMemo, useState } from 'react';
import { ChevronRight, Pencil, Plus } from 'lucide-react';
import { DeviceDrawing } from '../Board';
import { catalog, catalogBrand, catalogRevision, catalogType, hasTerminalVisual, preferredCatalogModel } from '../model';

type CatalogScope = 'Все' | 'Оборудование' | 'Мои';
type GroupOrder = 'type' | 'brand';
const scopes: CatalogScope[] = ['Оборудование', 'Мои', 'Все'];
const allBrands = 'Все производители';
const allCategories = 'Все категории';
const sortRu = (a: string, b: string) => a.localeCompare(b, 'ru');

export function EquipmentCatalog({ search, initialScope, embedded, onAdd, onEdit }: {
  search: string;
  initialScope: CatalogScope;
  embedded: boolean;
  onAdd: (id: string) => void;
  onEdit: (id: string) => void;
}) {
  // The legacy model catalog is a live projection of the unified library.
  const [scope, setScope] = useState(initialScope);
  const [brand, setBrand] = useState(allBrands);
  const [category, setCategory] = useState(allCategories);
  const [order, setOrder] = useState<GroupOrder>(embedded ? 'type' : 'brand');
  const [limit, setLimit] = useState(100);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const revision = catalogRevision();
  const scoped = useMemo(() => catalog.filter(model => preferredCatalogModel(model) && (
    scope === 'Все' || (scope === 'Мои' ? !!model.customId : !!model.artwork && !model.customId)
  )), [revision, scope]);
  const categories = [...new Set(scoped.map(catalogType))].sort(sortRu);
  const brands = [...new Set(scoped.map(catalogBrand))].sort(sortRu);
  const query = search.trim().toLocaleLowerCase('ru');
  const groupBy = order === 'type' ? catalogType : catalogBrand;
  const groups = useMemo(() => {
    const matches = scoped.filter(model => (
      (category === allCategories || catalogType(model) === category) &&
      (brand === allBrands || catalogBrand(model) === brand) &&
      `${model.name} ${model.code} ${model.category} ${catalogBrand(model)} ${model.series ?? ''}`
        .toLocaleLowerCase('ru').includes(query)
    ));
    matches.sort((a, b) => sortRu(groupBy(a), groupBy(b)) || sortRu(a.name, b.name) || sortRu(a.code, b.code));
    const result = new Map<string, typeof matches>();
    for (const model of matches) {
      const key = groupBy(model);
      const items = result.get(key);
      if (items) items.push(model);
      else result.set(key, [model]);
    }
    return result;
  }, [scoped, category, brand, query, groupBy]);
  useEffect(() => { setExpanded({}); setLimit(100); }, [scope, brand, category, query, order]);

  return <>
    <div className="equipment-refine">
      <div className="equipment-scopes" aria-label="Наборы фигур">
        {scopes.map(option => <button key={option} type="button" aria-pressed={option === scope} onClick={() => {
          setScope(option);
          setBrand(allBrands);
          setCategory(allCategories);
        }}>{option}</button>)}
      </div>
      <details className="equipment-filters">
        <summary>Фильтры и группировка{Number(brand !== allBrands) + Number(category !== allCategories) > 0 &&
          <strong>{Number(brand !== allBrands) + Number(category !== allCategories)}</strong>}</summary>
        <label className="field">Производитель<select aria-label="Фильтр производителя" value={brand} onChange={event => setBrand(event.target.value)}>
          {[allBrands, ...brands].map(name => <option key={name}>{name}</option>)}
        </select></label>
        <label className="field">Категория<select aria-label="Фильтр категории" value={category} onChange={event => setCategory(event.target.value)}>
          {[allCategories, ...categories].map(name => <option key={name}>{name}</option>)}
        </select></label>
        <label className="field">Группировка<select aria-label="Группировка каталога" value={order} onChange={event => setOrder(event.target.value as GroupOrder)}>
          <option value="type">По категории</option><option value="brand">По производителю</option>
        </select></label>
      </details>
    </div>
    <div className="catalog equipment-results">
      {[...groups].map(([name, models], index) => {
        const open = expanded[name] ?? ((embedded && index < 3) || !!query || groups.size === 1);
        return <section className="equipment-category" key={name}>
          <button type="button" className="equipment-category-toggle" aria-expanded={open} onClick={() => setExpanded(current => ({...current, [name]: !open}))}>
            <ChevronRight size={14} /><span>{name}</span><small>{models.length}</small>
          </button>
          {open && models.slice(0, limit).map(model => <div key={model.id} className="catalog-wrap equipment-row">
            <button type="button" className="catalog-item" draggable
              onDragStart={event => {
                event.dataTransfer.setData('application/x-panel-device', model.id);
                event.dataTransfer.effectAllowed = 'copy';
              }}
              onClick={() => onAdd(model.id)} aria-label={`Добавить ${model.name}`}>
              <span className="catalog-art"><svg aria-hidden="true" viewBox={model.artwork
                ? `${model.artwork.x} ${model.artwork.y} ${model.artwork.width} ${model.artwork.height}`
                : `0 0 ${model.width} ${model.height}`}><DeviceDrawing model={model} /></svg></span>
              <span className="catalog-copy"><strong title={model.name}>{model.name}</strong>
                <small title={model.code || model.category}>{model.code || catalogBrand(model)} · {model.width.toLocaleString('ru')} мм{hasTerminalVisual(model) ? ' · CAD' : ''}</small>
              </span>
              <Plus className="catalog-plus" size={14} />
            </button>
            {model.customId && <button type="button" className="equipment-edit" aria-label={`Редактировать ${model.name}`}
              onClick={() => onEdit(model.customId!)}><Pencil size={14} /></button>}
          </div>)}
          {open && models.length > limit && <button type="button" className="button secondary catalog-more" onClick={() => setLimit(count => count + 100)}>
            Показать ещё ({models.length - limit})
          </button>}
        </section>;
      })}
      {!groups.size && <p className="no-result">По этому запросу ничего не найдено.</p>}
    </div>
  </>;
}
