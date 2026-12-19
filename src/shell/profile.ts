// Alpha 8 · пакет C: пользовательский профиль оболочки. Только настройки
// интерфейса (раскладка), отдельно от предметных/демонстрационных данных.
export const PROFILE_SCHEMA_VERSION = 1 as const;
export const PROFILE_STORAGE_KEY = 'din-shell.profile.v1';

export interface ShellLayout {
  leftDockVisible: boolean;
  rightDockVisible: boolean;
  leftDockWidth: number;
  rightDockWidth: number;
  compactNav: boolean;
  problemsVisible: boolean;
  problemsHeight: number;
  activeWorkspaceId: string;
  fullscreen: boolean;
  density: 'compact' | 'comfortable';
}

export const DEFAULT_SHELL_LAYOUT: Readonly<ShellLayout> = Object.freeze({
  leftDockVisible: true,
  rightDockVisible: true,
  leftDockWidth: 264,
  rightDockWidth: 304,
  compactNav: false,
  problemsVisible: false,
  problemsHeight: 180,
  activeWorkspaceId: 'panel',
  fullscreen: false,
  density: 'compact',
});

export const DOCK_LIMITS = Object.freeze({
  left: { min: 208, max: 420 },
  right: { min: 248, max: 460 },
  problems: { min: 180, max: 320 },
});

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(max, Math.max(min, Math.round(value)))
    : fallback;
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

/** Приводит сохранённое значение к допустимой раскладке, не доверяя вводу. */
export function normalizeLayout(value: unknown): ShellLayout {
  const raw = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const d = DEFAULT_SHELL_LAYOUT;
  return {
    leftDockVisible: bool(raw.leftDockVisible, d.leftDockVisible),
    rightDockVisible: bool(raw.rightDockVisible, d.rightDockVisible),
    leftDockWidth: clamp(raw.leftDockWidth, DOCK_LIMITS.left.min, DOCK_LIMITS.left.max, d.leftDockWidth),
    rightDockWidth: clamp(raw.rightDockWidth, DOCK_LIMITS.right.min, DOCK_LIMITS.right.max, d.rightDockWidth),
    compactNav: bool(raw.compactNav, d.compactNav),
    problemsVisible: bool(raw.problemsVisible, d.problemsVisible),
    problemsHeight: clamp(raw.problemsHeight, DOCK_LIMITS.problems.min, DOCK_LIMITS.problems.max, d.problemsHeight),
    activeWorkspaceId: typeof raw.activeWorkspaceId === 'string' && raw.activeWorkspaceId
      ? raw.activeWorkspaceId
      : d.activeWorkspaceId,
    fullscreen: bool(raw.fullscreen, d.fullscreen),
    density: raw.density === 'comfortable' || raw.density === 'compact' ? raw.density : d.density,
  };
}

export function serializeProfile(layout: ShellLayout): string {
  return JSON.stringify({ profileSchemaVersion: PROFILE_SCHEMA_VERSION, layout: normalizeLayout(layout) });
}

/**
 * Новое значение перетаскиваемой границы: смещение курсора от точки захвата
 * с учётом обратного направления, ограничением и округлением до пикселя.
 * Чистая функция — проверяется без React/DOM.
 */
export function resizeByDrag(input: {
  readonly startValue: number;
  readonly startPos: number;
  readonly pos: number;
  readonly reverse?: boolean;
  readonly min: number;
  readonly max: number;
}): number {
  const delta = input.pos - input.startPos;
  return clamp(
    input.startValue + (input.reverse ? -delta : delta),
    input.min, input.max, input.startValue,
  );
}

/** Возвращает null для отсутствующего, повреждённого или устаревшего профиля. */
export function parseProfile(raw: string | null): ShellLayout | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const obj = parsed as Record<string, unknown>;
    if (obj.profileSchemaVersion !== PROFILE_SCHEMA_VERSION) return null;
    return normalizeLayout(obj.layout);
  } catch {
    return null;
  }
}
