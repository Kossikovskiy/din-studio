// Alpha 8 · пакет D: рабочий PanelAdapter действующего редактора Щитовой.
// Не создаёт второй store, второй журнал истории или собственный сериализатор:
// все изменения идут через обработчики main.tsx и его commit(). Контракт B
// используется как есть; дедупликация commandId делегирована реестру владельца
// транзакций (commandLedger в guards.ts), поэтому окно 256 команд не блокирует
// длительную сессию.

import {
  ADAPTER_CONTRACT_VERSION,
  type AdapterDescription,
  type AdapterEvent,
  type AdapterEventListener,
  type AdapterHost,
  type AdapterLifecycle,
  type AdapterStatus,
  type AdapterUnsubscribe,
  type ActivatedDocument,
  type AttachContext,
  type AttachedInfo,
  type CommandDescriptor,
  type CommandName,
  type CommandResult,
  type CommandValue,
  type DeactivateOptions,
  type DeactivatedInfo,
  type DocumentRef,
  type DocumentRevision,
  type ExecuteRequest,
  type Generation,
  type HistoryRequest,
  type LocalId,
  type ObjectKind,
  type OperationResult,
  type PanelAdapter,
  type PanelSelection,
  type PanelSnapshot,
  type ResizeRequest,
  type SelectionRequest,
  type ViewState,
  type ViewportInfo,
} from './contract.ts';
import {
  createContractGuard,
  createSnapshotCopy,
  documentRevision,
  type ContractGuard,
  type HistoryOwner,
} from './guards.ts';
import { getEditorHandle, subscribeEditor, type PanelEditorHandle } from '../panel/editor-bridge.ts';
import type { Project } from '../model.ts';

const COMMANDS: readonly CommandDescriptor[] = [
  { name: 'device.add', title: 'Установить оборудование', enabled: true },
  { name: 'device.move', title: 'Переместить оборудование', enabled: true },
  { name: 'device.remove', title: 'Удалить оборудование', enabled: true },
  { name: 'wire.add', title: 'Проложить провод', enabled: true },
  { name: 'wire.remove', title: 'Удалить провод', enabled: true },
];

const PANELS = [{ id: 'panel', title: 'Щитовая', available: true, ownsContent: true as const }];

function error(code: Parameters<typeof adapterError>[0], message: string) {
  return adapterError(code, message);
}

function adapterError(
  code:
    | 'not-attached' | 'not-active' | 'already-active' | 'disposed' | 'stale-generation'
    | 'stale-revision' | 'wrong-document' | 'not-available' | 'forbidden' | 'cancelled',
  message: string,
) {
  return {
    code,
    message,
    retryable: code === 'not-attached' || code === 'stale-generation' || code === 'stale-revision',
  };
}

export interface PanelAdapterOptions {
  /** Подмена моста только для тестов; по умолчанию используется активный редактор. */
  readonly getHandle?: () => PanelEditorHandle | null;
}

export interface LivePanelAdapter extends PanelAdapter<Project> {
  /** Поддерживает адресацию адаптера при смене проекта редактором. */
  syncGeneration(next: Generation): void;
}

export function createPanelAdapter(options: PanelAdapterOptions = {}): LivePanelAdapter {
  const resolveHandle = options.getHandle ?? getEditorHandle;
  const listeners = new Set<AdapterEventListener>();
  let lifecycle: AdapterLifecycle = 'detached';
  let host: AdapterHost | null = null;
  let context: AttachContext | null = null;
  let guard: ContractGuard | null = null;
  let unregister: AdapterUnsubscribe | null = null;
  let unsubscribeEditor: AdapterUnsubscribe | null = null;
  let view: ViewState = { zoom: 1, x: 0, y: 0 };
  let viewport: ViewportInfo = { bounds: { width: 0, height: 0 }, scale: 1 };

  function publish(event: AdapterEvent): void {
    host?.publish(event);
    for (const listener of listeners) listener(event);
  }

  function requireHandle(): OperationResult<PanelEditorHandle> {
    const handle = resolveHandle();
    if (!handle) return { status: 'unavailable', error: error('not-available', 'Редактор Щитовой не подключён.') };
    return { status: 'applied', value: handle };
  }

  function requireActive(): OperationResult<{ handle: PanelEditorHandle; guard: ContractGuard; context: AttachContext }> {
    if (lifecycle === 'disposed') return { status: 'unavailable', error: error('disposed', 'Адаптер освобождён.') };
    if (lifecycle !== 'active' || !guard || !context) {
      return { status: 'unavailable', error: error('not-active', 'Документ не активирован.') };
    }
    const found = requireHandle();
    if (found.status !== 'applied') return found;
    guard.syncRevision(documentRevision(found.value.getInfo().revision));
    return { status: 'applied', value: { handle: found.value, guard, context } };
  }

  function checkDocument(document: DocumentRef, guardValue: ContractGuard): OperationResult<void> {
    if (!guardValue.isCurrentGeneration(document.generation)) {
      return { status: 'unavailable', error: error('stale-generation', 'Поколение проекта устарело.') };
    }
    const current = guardValue.document;
    if (!current) return { status: 'unavailable', error: error('not-active', 'Документ не активирован.') };
    if (
      document.projectId !== current.projectId ||
      document.documentId !== current.documentId ||
      document.kind !== current.kind
    ) {
      return { status: 'forbidden', error: error('wrong-document', 'Ссылка относится к другому документу.') };
    }
    return { status: 'applied', value: undefined };
  }

  function historyOwner(handle: PanelEditorHandle): HistoryOwner {
    return {
      canUndo: () => handle.canUndo(),
      canRedo: () => handle.canRedo(),
      undo: () => { const value = handle.undo(); return value === null ? null : documentRevision(value); },
      redo: () => { const value = handle.redo(); return value === null ? null : documentRevision(value); },
    };
  }

  function applyCommand<N extends CommandName>(
    request: ExecuteRequest<N>,
    _current: Parameters<Parameters<ContractGuard['execute']>[1]>[1],
    history: HistoryOwner,
  ) {
    void _current; void history;
    const found = requireHandle();
    if (found.status !== 'applied') {
      return { status: 'unavailable' as const, error: error('not-available', 'Редактор Щитовой не подключён.') };
    }
    const commands = found.value.commands;
    let value: CommandValue<N>;
    switch (request.name) {
      case 'device.add': {
        const args = request.args as unknown as { readonly modelId: string; readonly position?: { readonly x: number; readonly y: number } };
        const id = commands.addDevice(args.modelId, args.position);
        if (!id) return { status: 'unavailable' as const, error: error('cancelled', 'Оборудование не установлено.') };
        value = { id: id as LocalId } as CommandValue<N>;
        break;
      }
      case 'device.move': {
        const args = request.args as unknown as { readonly ids: readonly string[]; readonly delta: { readonly x: number; readonly y: number } };
        const ids = commands.moveDevices(args.ids.map(String), args.delta);
        if (!ids) return { status: 'unavailable' as const, error: error('cancelled', 'Перемещение невозможно.') };
        value = { ids: ids as LocalId[] } as CommandValue<N>;
        break;
      }
      case 'device.remove': {
        const args = request.args as unknown as { readonly ids: readonly string[] };
        const ids = commands.removeDevices(args.ids.map(String));
        if (!ids) return { status: 'unavailable' as const, error: error('cancelled', 'Удаление невозможно.') };
        value = { ids: ids as LocalId[] } as CommandValue<N>;
        break;
      }
      case 'wire.add': {
        const args = request.args as unknown as { readonly from: { readonly device: string; readonly side: 'top' | 'bottom'; readonly pole: number; readonly contactId?: string }; readonly to: { readonly device: string; readonly side: 'top' | 'bottom'; readonly pole: number; readonly contactId?: string } };
        const id = commands.addWire(args.from, args.to);
        if (!id) return { status: 'unavailable' as const, error: error('cancelled', 'Провод не добавлен.') };
        value = { id: id as LocalId } as CommandValue<N>;
        break;
      }
      case 'wire.remove': {
        const args = request.args as unknown as { readonly ids: readonly string[] };
        const ids = commands.removeWires(args.ids.map(String));
        if (!ids) return { status: 'unavailable' as const, error: error('cancelled', 'Провод не удалён.') };
        value = { ids: ids as LocalId[] } as CommandValue<N>;
        break;
      }
      default:
        return { status: 'unavailable' as const, error: error('not-available', 'Команда не поддерживается редактором.') };
    }
    return {
      status: 'applied' as const,
      value,
      documentRevision: documentRevision(found.value.getInfo().revision),
      historyRecorded: true as const,
    };
  }

  const adapter: LivePanelAdapter = {
    contractVersion: ADAPTER_CONTRACT_VERSION,

    syncGeneration(next) {
      if (!guard || !context || lifecycle === 'disposed') return;
      if (guard.isCurrentGeneration(next)) return;
      const wasActive = lifecycle === 'active';
      context = { ...context, generation: next };
      guard.switchGeneration(next);
      if (wasActive) {
        const handle = resolveHandle();
        if (handle) {
          guard.activate({
            documentId: context.documentId,
            projectRevision: context.projectRevision,
            documentRevision: documentRevision(handle.getInfo().revision),
            history: historyOwner(handle),
          });
        }
      }
      lifecycle = wasActive ? 'active' : 'attached';
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },

    async attach(target, ctx) {
      if (lifecycle === 'disposed') {
        return { status: 'unavailable', error: error('disposed', 'Адаптер освобождён.') };
      }
      if (lifecycle !== 'detached') {
        return { status: 'unavailable', error: error('forbidden', 'Адаптер уже присоединён.') };
      }
      if (target.contractVersion !== ADAPTER_CONTRACT_VERSION) {
        return { status: 'unavailable', error: error('not-available', 'Несовместимая версия контракта оболочки.') };
      }
      const found = requireHandle();
      if (found.status !== 'applied') return found;
      host = target;
      context = ctx;
      guard = createContractGuard({
        projectId: ctx.projectId,
        generation: ctx.generation,
        commandLedger: found.value.ledger,
      });
      unregister = host.registerCommands(COMMANDS);
      unsubscribeEditor = subscribeEditor(() => {
        const handle = resolveHandle();
        if (handle && guard && guard.document) {
          guard.syncRevision(documentRevision(handle.getInfo().revision));
        }
      });
      lifecycle = 'attached';
      const info: AttachedInfo = { lifecycle: 'attached', projectId: ctx.projectId, generation: ctx.generation };
      publish({ type: 'attached', projectId: ctx.projectId, generation: ctx.generation });
      return { status: 'applied', value: info };
    },

    async describe() {
      const ready = requireActive();
      if (ready.status !== 'applied') return ready;
      const info = ready.value.handle.getInfo();
      const status: AdapterStatus = info.warnings.length
        ? { state: 'blocked', message: info.warnings.join(' · ') }
        : { state: ready.value.guard.document ? 'ready' : 'busy', message: info.status };
      const description: AdapterDescription = {
        adapter: 'panel',
        contractVersion: ADAPTER_CONTRACT_VERSION,
        lifecycle,
        projectId: ready.value.context.projectId,
        generation: ready.value.context.generation,
        document: ready.value.guard.document,
        tree: info.tree,
        commands: COMMANDS,
        panels: PANELS,
        status,
      };
      return { status: 'applied', value: description };
    },

    async activate(snapshot, requestedView) {
      if (lifecycle === 'disposed') return { status: 'unavailable', error: error('disposed', 'Адаптер освобождён.') };
      if (lifecycle !== 'attached' || !guard || !context) {
        return { status: 'unavailable', error: error('not-attached', 'Сначала выполните attach.') };
      }
      const found = requireHandle();
      if (found.status !== 'applied') return found;
      if (
        snapshot.projectId !== context.projectId ||
        snapshot.documentId !== context.documentId ||
        snapshot.generation !== context.generation
      ) {
        return { status: 'conflict', error: error('wrong-document', 'Снимок относится к другому документу.'), currentRevision: documentRevision(snapshot.documentRevision) };
      }
      const activated = guard.activate({
        documentId: context.documentId,
        projectRevision: snapshot.projectRevision,
        documentRevision: snapshot.documentRevision,
        history: historyOwner(found.value),
      });
      if (activated.status !== 'applied') return activated;
      view = requestedView
        ? { zoom: requestedView.zoom, x: requestedView.x, y: requestedView.y }
        : { zoom: 1, x: 0, y: 0 };
      found.value.setView({ zoom: view.zoom, x: view.x, y: view.y });
      lifecycle = 'active';
      const document = guard.document!;
      const value: ActivatedDocument = { lifecycle: 'active', document, view };
      publish({ type: 'activated', document, documentRevision: document.documentRevision });
      return { status: 'applied', value, documentRevision: document.documentRevision };
    },

    select(request) {
      const ready = requireActive();
      if (ready.status !== 'applied') return ready;
      const mismatch = checkDocument(request.document, ready.value.guard);
      if (mismatch.status !== 'applied') return mismatch;
      const ref = request.ref;
      if (ref && (ref.kind !== 'device' && ref.kind !== 'wire' && ref.kind !== 'mount')) {
        return { status: 'forbidden', error: error('forbidden', 'Неизвестный тип объекта.') };
      }
      const ok = ready.value.handle.select(ref?.kind ?? null, ref?.localId ? String(ref.localId) : null);
      if (!ok) return { status: 'forbidden', error: error('forbidden', 'Объект недоступен в активном документе.') };
      const selection: PanelSelection = ref ? { ...ref } : null;
      publish({ type: 'selectionChanged', document: request.document, selection, origin: request.origin });
      return { status: 'applied', value: selection };
    },

    async execute<N extends CommandName>(request: ExecuteRequest<N>): Promise<CommandResult<CommandValue<N>>> {
      const ready = requireActive();
      if (ready.status !== 'applied') {
        return {
          status: ready.status,
          commandId: request.commandId,
          error: ready.error,
        } as CommandResult<CommandValue<N>>;
      }
      const mismatch = checkDocument(request.document, ready.value.guard);
      if (mismatch.status !== 'applied') {
        return {
          status: mismatch.status,
          commandId: request.commandId,
          error: mismatch.error,
        } as CommandResult<CommandValue<N>>;
      }
      const result = ready.value.guard.execute(request, (req, current, history) => applyCommand(req, current, history));
      if (result.status === 'applied') {
        publish({
          type: 'documentChanged',
          document: request.document,
          documentRevision: result.documentRevision,
          commandId: request.commandId,
        });
      }
      return result;
    },

    async undo(request: HistoryRequest) {
      return history(request, 'undo');
    },

    async redo(request: HistoryRequest) {
      return history(request, 'redo');
    },

    async snapshot() {
      const ready = requireActive();
      if (ready.status !== 'applied') return ready;
      const document = ready.value.guard.document!;
      const project = createSnapshotCopy(ready.value.handle.getProject());
      const result: PanelSnapshot<Project> = {
        projectId: ready.value.context.projectId,
        documentId: ready.value.context.documentId,
        kind: document.kind,
        generation: document.generation,
        projectRevision: document.projectRevision,
        documentRevision: document.documentRevision,
        project,
      };
      publish({ type: 'snapshot', document, documentRevision: document.documentRevision });
      return { status: 'applied', value: result };
    },

    resize(request) {
      if (lifecycle === 'disposed') return { status: 'unavailable', error: error('disposed', 'Адаптер освобождён.') };
      if (!guard) return { status: 'unavailable', error: error('not-attached', 'Адаптер не присоединён.') };
      const mismatch = checkDocument(request.document, guard);
      if (mismatch.status !== 'applied') return mismatch;
      viewport = { bounds: request.bounds, scale: request.scale };
      publish({ type: 'resized', generation: request.document.generation, bounds: request.bounds, scale: request.scale });
      return { status: 'applied', value: viewport };
    },

    async deactivate(options?: DeactivateOptions) {
      if (lifecycle !== 'active' || !guard || !context) {
        return { status: 'unavailable', error: error('not-active', 'Документ не активирован.') };
      }
      const handle = resolveHandle();
      const dirty = handle ? handle.getInfo().dirty : false;
      if (dirty && !options?.discardChanges) {
        return { status: 'cancelled', error: error('cancelled', 'Есть несохранённые изменения.') };
      }
      const document = guard.document!;
      guard.deactivate();
      lifecycle = 'attached';
      publish({ type: 'deactivated', document });
      const value: DeactivatedInfo = { dirty, discarded: dirty && Boolean(options?.discardChanges) };
      return { status: 'applied', value };
    },

    async dispose() {
      if (lifecycle === 'disposed') return { status: 'applied', value: undefined };
      const document = context && guard?.document
        ? { projectId: context.projectId, documentId: context.documentId, kind: guard.document.kind, generation: context.generation }
        : null;
      guard?.dispose();
      unsubscribeEditor?.();
      unregister?.();
      listeners.clear();
      lifecycle = 'disposed';
      void document;
      publish({ type: 'disposed', projectId: context?.projectId ?? null, generation: context?.generation ?? null });
      return { status: 'applied', value: undefined };
    },
  };

  function history(request: HistoryRequest, direction: 'undo' | 'redo'): Promise<CommandResult<DocumentRevision>> {
    const ready = requireActive();
    if (ready.status !== 'applied') {
      return Promise.resolve({
        status: ready.status,
        commandId: request.commandId,
        error: ready.error,
      } as CommandResult<DocumentRevision>);
    }
    const mismatch = checkDocument(request.document, ready.value.guard);
    if (mismatch.status !== 'applied') {
      return Promise.resolve({
        status: mismatch.status,
        commandId: request.commandId,
        error: mismatch.error,
      } as CommandResult<DocumentRevision>);
    }
    const result = direction === 'undo'
      ? ready.value.guard.undo(request)
      : ready.value.guard.redo(request);
    if (result.status === 'applied') {
      publish({
        type: 'documentChanged',
        document: request.document,
        documentRevision: result.value,
        commandId: request.commandId,
      });
    }
    return Promise.resolve(result);
  }

  return adapter;
}

