// Alpha 8 · пакет E: поиск по командам. Чистая функция над описаниями —
// русские и английские названия, артикулы и маркировка ищутся в одном поле.

import {
  CATEGORY_LABELS, CATEGORY_ORDER,
  type CommandCategory, type CommandDefinition,
} from './types.ts';

export interface SearchHit {
  readonly command: CommandDefinition;
  readonly score: number;
}

export interface ResultGroup {
  readonly category: CommandCategory;
  readonly label: string;
  readonly items: readonly CommandDefinition[];
}

export function normalizeQuery(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, ' ');
}

function haystack(command: CommandDefinition): string {
  return [command.title, command.description, CATEGORY_LABELS[command.category],
    command.shortcut ?? '', ...command.keywords].join(' ').toLowerCase();
}

function score(command: CommandDefinition, query: string, tokens: readonly string[]): number {
  const title = command.title.toLowerCase();
  let value = 0;
  if (title === query) value += 12;
  else if (title.startsWith(query)) value += 8;
  else if (title.includes(query)) value += 5;
  const text = haystack(command);
  for (const token of tokens) {
    if (title.includes(token)) value += 3;
    if (command.keywords.some((keyword) => keyword.toLowerCase().includes(token))) value += 2;
    else if (text.includes(token)) value += 1;
  }
  if (!command.enabled) value -= 20;
  return value;
}

const categoryIndex = (category: CommandCategory) => CATEGORY_ORDER.indexOf(category);

/** При пустом запросе показываем рабочий набор, не утонув в 900 SKU. */
function initial(definitions: readonly CommandDefinition[]): SearchHit[] {
  const counts = new Map<CommandCategory, number>();
  return definitions
    .filter((command) => command.enabled)
    .filter((command) => {
      if (command.category !== 'equipment' && command.category !== 'document') return true;
      const count = counts.get(command.category) ?? 0;
      counts.set(command.category, count + 1);
      return count < 8;
    })
    .map((command) => ({ command, score: 0 }))
    .sort(compare);
}

function compare(a: SearchHit, b: SearchHit): number {
  return b.score - a.score
    || categoryIndex(a.command.category) - categoryIndex(b.command.category)
    || a.command.title.localeCompare(b.command.title, 'ru');
}

export function searchCommands(definitions: readonly CommandDefinition[], raw: string): SearchHit[] {
  const query = normalizeQuery(raw);
  if (!query) return initial(definitions);
  const tokens = query.split(' ');
  const hits: SearchHit[] = [];
  for (const command of definitions) {
    const text = haystack(command);
    if (!tokens.every((token) => text.includes(token))) continue;
    hits.push({ command, score: score(command, query, tokens) });
  }
  return hits.sort(compare);
}

export function groupHits(hits: readonly SearchHit[]): ResultGroup[] {
  const groups = new Map<CommandCategory, CommandDefinition[]>();
  for (const hit of hits) {
    const items = groups.get(hit.command.category) ?? [];
    items.push(hit.command);
    groups.set(hit.command.category, items);
  }
  return CATEGORY_ORDER
    .filter((category) => groups.has(category))
    .map((category) => ({ category, label: CATEGORY_LABELS[category], items: groups.get(category)! }));
}
