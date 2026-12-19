// Alpha 8 · пакет C: типизированные точки расширения для пакетов D и E.
// Реализаций адаптера, реестра команд и Ctrl+K здесь нет: это только
// контракт подключения, не Duplicated глобальные обработчики.

import type { PanelAdapter } from '../adapter/contract.ts';

export interface ShellCommandDescriptor {
  readonly id: string;
  readonly title: string;
  readonly hint?: string;
}

/** Точка подключения пакета E (единый реестр команд и вызов по Ctrl+K). */
export interface ShellCommandRegistrar {
  register(commands: readonly ShellCommandDescriptor[]): () => void;
  request(commandId: string): boolean;
  onRequest(handler: (commandId: string) => boolean): () => void;
}

/** Точка подключения пакета D (адаптер действующего редактора). */
export interface AdapterSlot {
  mount(adapter: PanelAdapter<unknown>): () => void;
  current(): PanelAdapter<unknown> | null;
}

export interface ShellIntegrationPoints {
  readonly commands: ShellCommandRegistrar;
  readonly panelAdapter: AdapterSlot;
}

export function createShellIntegration(): ShellIntegrationPoints {
  const commands = new Map<string, ShellCommandDescriptor>();
  const handlers = new Set<(commandId: string) => boolean>();
  let mounted: PanelAdapter<unknown> | null = null;

  const commandRegistrar: ShellCommandRegistrar = {
    register(list) {
      for (const command of list) commands.set(command.id, command);
      return () => { for (const command of list) commands.delete(command.id); };
    },
    request(commandId) {
      if (!commands.has(commandId)) return false;
      for (const handler of handlers) if (handler(commandId)) return true;
      return false;
    },
    onRequest(handler) {
      handlers.add(handler);
      return () => { handlers.delete(handler); };
    },
  };

  const adapterSlot: AdapterSlot = {
    mount(adapter) {
      mounted = adapter;
      return () => { if (mounted === adapter) mounted = null; };
    },
    current: () => mounted,
  };

  return { commands: commandRegistrar, panelAdapter: adapterSlot };
}
