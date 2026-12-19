// Alpha 8 · пакет E: единый реестр команд поверх точки расширения пакета C.
// C остаётся единственным каналом register/request/onRequest; здесь хранятся
// только описания и обработчики, чтобы палитра и горячие клавиши не создавали
// второй механизм диспетчеризации.

import type { ShellCommandRegistrar } from '../integration.ts';
import type { CommandDefinition } from './types.ts';

export interface CommandRegistry {
  /** Полная замена набора команд (в том числе динамических объектов документа). */
  replace(definitions: readonly CommandDefinition[]): void;
  /** Выполнение по идентификатору; true означает «команда известна и обработана». */
  dispatch(id: string): boolean;
  /** Вызов через точку расширения пакета C. */
  request(id: string): boolean;
  has(id: string): boolean;
  byShortcut(shortcut: string): CommandDefinition | undefined;
  all(): readonly CommandDefinition[];
  /** Установка единственного onRequest-обработчика. */
  connect(): () => void;
}

export function createCommandRegistry(point: ShellCommandRegistrar): CommandRegistry {
  let definitions: readonly CommandDefinition[] = [];
  let byId = new Map<string, CommandDefinition>();
  let byShortcut = new Map<string, CommandDefinition>();
  let unregister: (() => void) | null = null;

  function dispatch(id: string): boolean {
    const command = byId.get(id);
    if (!command) return false;
    // Недоступная команда всё равно считается обработанной: клавиша не должна
    // проваливаться в обработчик Alpha 7 и исполнять действие дважды.
    if (command.enabled) command.run();
    return true;
  }

  const registry: CommandRegistry = {
    replace(next) {
      unregister?.();
      definitions = next;
      byId = new Map(next.map((command) => [command.id, command]));
      byShortcut = new Map();
      for (const command of next) {
        if (command.shortcut && !byShortcut.has(command.shortcut)) {
          byShortcut.set(command.shortcut, command);
        }
      }
      unregister = point.register(next.map((command) => ({
        id: command.id,
        title: command.title,
        hint: command.reason ?? command.description,
      })));
    },
    dispatch,
    request: (id) => point.request(id),
    has: (id) => byId.has(id),
    byShortcut: (shortcut) => byShortcut.get(shortcut),
    all: () => definitions,
    connect: () => point.onRequest(dispatch),
  };
  return registry;
}
