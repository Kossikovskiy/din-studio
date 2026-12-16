import { useRef, type PointerEvent as ReactPointerEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react';

interface ResizeHandleProps {
  readonly orientation: 'vertical' | 'horizontal';
  readonly label: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly onResize: (value: number) => void;
}

/** Перетаскивание с клавиатурной альтернативой (стрелки, Home, End). */
export function ResizeHandle({ orientation, label, value, min, max, onResize }: ResizeHandleProps) {
  const start = useRef<{ pos: number; value: number } | null>(null);
  const clamp = (v: number) => Math.min(max, Math.max(min, Math.round(v)));

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    start.current = { pos: orientation === 'vertical' ? event.clientX : event.clientY, value };
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!start.current) return;
    const pos = orientation === 'vertical' ? event.clientX : event.clientY;
    onResize(clamp(start.current.value + pos - start.current.pos));
  };
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const decrease = orientation === 'vertical' ? 'ArrowLeft' : 'ArrowUp';
    const increase = orientation === 'vertical' ? 'ArrowRight' : 'ArrowDown';
    if (event.key === decrease) { onResize(clamp(value - 16)); event.preventDefault(); }
    else if (event.key === increase) { onResize(clamp(value + 16)); event.preventDefault(); }
    else if (event.key === 'Home') { onResize(min); event.preventDefault(); }
    else if (event.key === 'End') { onResize(max); event.preventDefault(); }
  };

  return (
    <div
      className={`resize-handle resize-${orientation}`}
      role="separator"
      aria-label={label}
      aria-orientation={orientation === 'vertical' ? 'vertical' : 'horizontal'}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={() => { start.current = null; }}
      onPointerCancel={() => { start.current = null; }}
      onKeyDown={onKeyDown}
    />
  );
}
