import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export type MenuItem = {
  label: string;
  run: () => void;
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  separator?: boolean;
};

type ContextMenuProps = {
  x: number;
  y: number;
  items: MenuItem[];
  onClose: () => void;
};

const GAP = 4;

export function ContextMenu({ x, y, items, onClose }: ContextMenuProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);
  const [pos, setPos] = useState({ left: x, top: y });
  const [active, setActive] = useState(() => items.findIndex((item) => !item.disabled));

  const latest = useRef({ items, onClose, active });
  latest.current = { items, onClose, active };

  // Позиция в клиентских координатах + корректировка по границам окна и автофокус.
  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    setPos({
      left: Math.min(Math.max(GAP, x), Math.max(GAP, window.innerWidth - width - GAP)),
      top: Math.min(Math.max(GAP, y), Math.max(GAP, window.innerHeight - height - GAP)),
    });
    const first = buttons.current.find((button) => button && !button.disabled);
    first?.focus({preventScroll:true});
  }, [x, y]);

  // Внешние указатель/скролл/ресайз закрывают меню.
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && rootRef.current && !rootRef.current.contains(target)) {
        latest.current.onClose();
      }
    };
    const onScroll = (event:Event) => {
      if(event.target instanceof Node && rootRef.current?.contains(event.target))return;
      latest.current.onClose();
    };
    const onResize = () => latest.current.onClose();

    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  // Клавиши не уходят в window-хоткеи редактора, пока открыто меню.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape'||event.key==='Tab') {
        event.preventDefault();
        event.stopPropagation();
        latest.current.onClose();
        return;
      }

      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        event.stopPropagation();
        const dir = event.key === 'ArrowDown' ? 1 : -1;
        const enabled = buttons.current
          .map((button, index) => ({ button, index }))
          .filter((entry) => entry.button && !entry.button.disabled);
        if (!enabled.length) return;
        const current = enabled.findIndex((entry) => entry.index === latest.current.active);
        const next = enabled[(current + dir + enabled.length) % enabled.length];
        setActive(next.index);
        next.button?.focus();
        return;
      }

      event.stopPropagation();
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);

  return createPortal(
    <div
      ref={rootRef}
      onContextMenu={e=>{e.stopPropagation();e.preventDefault();}}
      role="menu"
      className="din-context"
      style={{ position: 'fixed', left: pos.left, top: pos.top }}
    >
      {items.map((item, index) => (
        <Fragment key={index}>
          {item.separator ? <hr /> : null}
          <button
            ref={(element) => {
              buttons.current[index] = element;
            }}
            onFocus={()=>setActive(index)}
            type="button"
            role="menuitem"
            aria-label={item.label}
            className={item.danger ? 'danger' : undefined}
            disabled={item.disabled}
            onClick={() => {
              latest.current.onClose();
              item.run();
            }}
          >
            <span>{item.label}</span>
            {item.shortcut ? <kbd>{item.shortcut}</kbd> : null}
          </button>
        </Fragment>
      ))}
    </div>,
    document.body,
  );
}
