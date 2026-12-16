// Alpha 8 · пакет E: построение набора команд. Статические команды оболочки и
// динамические проекции каталога и активного документа. Все обработчики —
// вызовы уже существующих методов редактора/оболочки.

import type { EditorAction, EditorCapabilities, EditorTarget } from '../../panel/editor-bridge.ts';
import type { ObjectKind } from '../../adapter/contract.ts';
import {
  CATEGORY_LABELS,
  type CommandDefinition,
  type CommandOutcome,
  type EquipmentCandidate,
  type ObjectCandidate,
} from './types.ts';

export interface CommandActions {
  readonly file: {
    newProject(): boolean;
    open(): boolean;
    openDinproj(): boolean;
    save(): boolean;
    saveCopy(): boolean;
    saveDinproj(): boolean;
    saveV2(): boolean;
  };
  readonly history: { undo(): boolean; redo(): boolean };
  readonly editor: { run(action: EditorAction, target?: EditorTarget): boolean };
  readonly equipment: { add(modelId: string): boolean };
  readonly selection: { focus(kind: ObjectKind, id: string): boolean };
  readonly view: { zoomIn(): boolean; zoomOut(): boolean; reset(): boolean; fit(): boolean };
  readonly panels: {
    toggleLeft(): boolean;
    toggleRight(): boolean;
    toggleFullscreen(): boolean;
    toggleProblems(): boolean;
    reset(): boolean;
  };
  readonly palette: { open(): boolean };
}

export interface DefinitionInput {
  readonly actions: CommandActions;
  readonly capabilities: EditorCapabilities | null;
  readonly objects: readonly ObjectCandidate[];
  readonly equipment: readonly EquipmentCandidate[];
}

const ok: CommandOutcome<undefined> = { ok: true, value: undefined };

function fromBoolean(run: () => boolean, reason: string): () => CommandOutcome<undefined> {
  return () => run() ? ok : { ok: false, reason };
}

function blockedBy(capabilities: EditorCapabilities | null, key: keyof EditorCapabilities, message: string): string | undefined {
  if (capabilities?.[key] === true) return undefined;
  return capabilities?.hasDocument === false ? 'Активный документ не открыт.' : message;
}

export function buildDefinitions(input: DefinitionInput): readonly CommandDefinition[] {
  const { actions, capabilities, objects, equipment } = input;
  const has = (key: keyof EditorCapabilities) => capabilities?.[key] === true;
  const list: CommandDefinition[] = [];
  const define = (definition: CommandDefinition) => { list.push(definition); };

  const file = (
    id: string, title: string, description: string, keywords: readonly string[], run: () => boolean,
    options: { shortcut?: string; capability?: keyof EditorCapabilities; reason?: string } = {},
  ) => {
    const why = options.capability
      ? blockedBy(capabilities, options.capability, options.reason ?? 'Операция недоступна.')
      : undefined;
    define({
      id, title, description, category: 'file', keywords,
      shortcut: options.shortcut, enabled: !why, reason: why,
      run: fromBoolean(run, why ?? 'Операция недоступна.'),
    });
  };

  file('file.new', 'Новый проект', 'Создать пустой проект', ['new', 'создать', 'новый'], actions.file.newProject,
    { capability: 'hasDocument', reason: 'Активный документ не открыт' });
  file('file.open', 'Открыть проект', 'Открыть JSON проекта', ['open', 'открыть', 'json'], actions.file.open,
    { shortcut: 'Ctrl+O' });
  file('file.openDinproj', 'Открыть DINPROJ', 'Открыть проект DINPROJ', ['dinproj', 'открыть', 'open'], actions.file.openDinproj);
  file('file.save', 'Сохранить', 'Сохранить активный проект', ['save', 'сохранить'], actions.file.save,
    { shortcut: 'Ctrl+S', capability: 'hasDocument', reason: 'Активный документ не открыт' });
  file('file.saveCopy', 'Сохранить копию', 'Сохранить копию проекта', ['save as', 'копия', 'сохранить'], actions.file.saveCopy,
    { shortcut: 'Ctrl+Shift+S', capability: 'hasDocument', reason: 'Активный документ не открыт' });
  file('file.saveDinproj', 'Сохранить DINPROJ', 'Сохранить проект в формате DINPROJ', ['dinproj', 'save', 'сохранить'], actions.file.saveDinproj,
    { capability: 'hasDocument', reason: 'Активный документ не открыт' });
  file('file.saveV2', 'Сохранить копию в DINPROJ v2', 'Создать копию проекта в формате DINPROJ v2', ['dinproj v2', 'v2', 'копия', 'сохранить'], actions.file.saveV2,
    { capability: 'hasDocument', reason: 'Активный документ не открыт' });

  const edit = (
    id: string, title: string, description: string, keywords: readonly string[],
    capability: keyof EditorCapabilities, reason: string, action: EditorAction, shortcut?: string,
  ) => {
    const why = blockedBy(capabilities, capability, reason);
    define({
      id, title, description, category: 'objects', keywords, shortcut,
      enabled: !why, reason: why,
      run: fromBoolean(() => actions.editor.run(action), why ?? 'Операция недоступна.'),
    });
  };

  edit('object.delete', 'Удалить выбранное', 'Удалить объект или группу', ['delete', 'удалить', 'del'],
    'hasSelection', 'Сначала выберите объект', 'delete', 'Delete');
  edit('object.duplicate', 'Дублировать выбранное', 'Создать копию выбранных объектов', ['duplicate', 'дублировать'],
    'hasSelection', 'Сначала выберите объект', 'duplicate');
  edit('object.group', 'Сгруппировать', 'Объединить выбранные фигуры', ['group', 'группа'],
    'canGroup', 'Выберите несколько фигур', 'group');
  edit('object.ungroup', 'Разгруппировать', 'Снять группировку', ['ungroup', 'разгруппировать'],
    'canUngroup', 'Выделите группу', 'ungroup');
  edit('object.copy', 'Копировать', 'Скопировать выбранные фигуры', ['copy', 'копировать'],
    'hasSelection', 'Сначала выберите объект', 'copy');
  edit('object.cut', 'Вырезать', 'Вырезать выбранные фигуры', ['cut', 'вырезать'],
    'hasSelection', 'Сначала выберите объект', 'cut');
  edit('object.paste', 'Вставить', 'Вставить скопированные фигуры', ['paste', 'вставить'],
    'hasClipboard', 'Буфер обмена пуст', 'paste');
  edit('object.selectAll', 'Выделить всё', 'Выделить всё оборудование документа', ['select all', 'выделить всё'],
    'hasDocument', 'Активный документ не открыт', 'selectAll');

  const tool = (id: string, title: string, en: string, action: EditorAction, shortcut: string) => define({
    id, title, description: `Инструмент: ${title.toLowerCase()}`, category: 'tools',
    keywords: [en, title, action, 'инструмент', 'tool'], shortcut,
    enabled: has('hasDocument'), reason: has('hasDocument') ? undefined : 'Активный документ не открыт.',
    run: fromBoolean(() => actions.editor.run(action), 'Инструмент недоступен.'),
  });
  tool('tool.select', 'Выбор', 'select', 'tool.select', 'V');
  tool('tool.wire', 'Провод', 'wire', 'tool.wire', 'W');
  tool('tool.pan', 'Перемещение', 'pan', 'tool.pan', 'H');

  const navigate = (
    id: string, title: string, en: string, run: () => boolean, shortcut?: string,
    capability: keyof EditorCapabilities = 'hasDocument', reason = 'Активный документ не открыт',
  ) => {
    const why = blockedBy(capabilities, capability, reason);
    define({
      id, title, description: title, category: 'navigate',
      keywords: [en, title, 'вид', 'view', shortcut ?? ''],
      shortcut, enabled: !why, reason: why,
      run: fromBoolean(run, why ?? 'Команда недоступна.'),
    });
  };
  navigate('history.undo', 'Отменить', 'undo', actions.history.undo, 'Ctrl+Z', 'canUndo', 'Журнал отмены пуст');
  navigate('history.redo', 'Повторить', 'redo', actions.history.redo, 'Ctrl+Y', 'canRedo', 'Журнал повтора пуст');
  navigate('view.zoomIn', 'Приблизить', 'zoom in', actions.view.zoomIn);
  navigate('view.zoomOut', 'Отдалить', 'zoom out', actions.view.zoomOut);
  navigate('view.resetZoom', 'Масштаб 100%', 'reset zoom', actions.view.reset);
  navigate('view.fit', 'Показать весь щит', 'fit', actions.view.fit);
  navigate('command.palette', 'Палитра команд', 'command palette', actions.palette.open, 'Ctrl+K');

  const panel = (id: string, title: string, en: string, run: () => boolean) => define({
    id, title, description: title, category: 'panels', keywords: [en, title, 'панель', 'panel'],
    enabled: true, run: fromBoolean(run, 'Панель недоступна.'),
  });
  panel('panel.toggleLeft', 'Структура / каталог', 'toggle left panel', actions.panels.toggleLeft);
  panel('panel.toggleRight', 'Инспектор', 'toggle right panel', actions.panels.toggleRight);
  panel('panel.toggleFullscreen', 'Полноэкранный режим', 'fullscreen', actions.panels.toggleFullscreen);
  panel('panel.toggleProblems', 'Панель проблем', 'problems', actions.panels.toggleProblems);
  panel('panel.resetLayout', 'Восстановить раскладку', 'reset layout', actions.panels.reset);

  for (const model of equipment) {
    const why = blockedBy(capabilities, 'canAddEquipment', 'Слой оборудования заблокирован или скрыт');
    define({
      id: `equipment.add:${model.modelId}`,
      title: `Установить ${model.name}`,
      description: `Оборудование · ${model.keywords[0] || model.name}`,
      category: 'equipment',
      keywords: [...model.keywords, 'оборудование', 'equipment', 'install', 'установить', model.name.toLowerCase()],
      enabled: !why, reason: why,
      run: fromBoolean(() => actions.equipment.add(model.modelId), why ?? 'Модель недоступна.'),
    });
  }

  for (const object of objects) {
    const kindLabel = object.kind === 'device' ? 'Аппарат' : object.kind === 'wire' ? 'Провод' : 'Монтажный элемент';
    define({
      id: `object.focus:${object.kind}:${object.id}`,
      title: object.label,
      description: `${kindLabel} активного документа`,
      category: 'document',
      keywords: [...object.keywords, object.label.toLowerCase(), kindLabel.toLowerCase(),
        object.kind, CATEGORY_LABELS.document.toLowerCase()],
      enabled: has('hasDocument'),
      reason: has('hasDocument') ? undefined : 'Активный документ не открыт.',
      run: fromBoolean(() => actions.selection.focus(object.kind, object.id), 'Объект недоступен.'),
    });
  }

  return list;
}
