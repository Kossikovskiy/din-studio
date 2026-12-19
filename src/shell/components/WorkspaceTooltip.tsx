import { useEffect, useState } from 'react';

export function WorkspaceTooltip() {
  const [hint, setHint] = useState<{ text: string; x: number; top: number; above: boolean } | null>(null);

  useEffect(() => {
    let pending: number | undefined;
    let anchor: HTMLElement | null = null;
    function hide() {
      window.clearTimeout(pending);
      anchor = null;
      setHint(null);
    }
    function show(event: PointerEvent | FocusEvent) {
      const next = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-tooltip]') : null;
      if (next === anchor) return;
      hide();
      if (!next?.dataset.tooltip || ('pointerType' in event && event.pointerType === 'touch')) return;
      if (event.type === 'focusin' && !next.matches(':focus-visible')) return;
      anchor = next;
      pending = window.setTimeout(() => {
        if (!next.isConnected || next.closest('[hidden]')) return;
        const rect = next.getBoundingClientRect();
        const above = innerHeight - rect.bottom < 100;
        setHint({ text: next.dataset.tooltip!, x: rect.left + rect.width / 2, top: above ? rect.top - 7 : rect.bottom + 7, above });
      }, 400);
    }
    function leave(event: PointerEvent | FocusEvent) {
      if (!(event.relatedTarget instanceof Node) || !anchor?.contains(event.relatedTarget)) hide();
    }
    function dismiss(event: KeyboardEvent) {
      if (event.key === 'Escape') hide();
    }
    for (const name of ['pointerover', 'focusin'] as const) document.addEventListener(name, show);
    for (const name of ['pointerout', 'focusout'] as const) document.addEventListener(name, leave);
    document.addEventListener('pointerdown', hide);
    window.addEventListener('keydown', dismiss, true);
    document.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    return () => {
      window.clearTimeout(pending);
      for (const name of ['pointerover', 'focusin'] as const) document.removeEventListener(name, show);
      for (const name of ['pointerout', 'focusout'] as const) document.removeEventListener(name, leave);
      document.removeEventListener('pointerdown', hide);
      window.removeEventListener('keydown', dismiss, true);
      document.removeEventListener('scroll', hide, true);
      window.removeEventListener('resize', hide);
    };
  }, []);

  return hint && <div className="workspace-tooltip" aria-hidden="true" data-above={hint.above}
    style={{ left: `clamp(min(140px, 50vw), ${hint.x}px, max(calc(100vw - 140px), 50vw))`, top: hint.top }}>
    {hint.text}
  </div>;
}
