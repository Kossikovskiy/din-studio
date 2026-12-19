import { Ellipsis, type LucideIcon } from 'lucide-react';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import './editor-toolbar.css';

type Command = {
  label: string;
  icon: LucideIcon;
  run: () => void;
  title?: string;
  pressed?: boolean;
  disabled?: boolean;
};

type Group = {
  label: string;
  commands: Command[];
  overflow?: boolean;
  showLabels?: boolean;
};

export function EditorToolbar({ groups }: { groups: Group[] }) {
  const bar = useRef<HTMLDivElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const popupId = useId();
  const [width, setWidth] = useState(0);

  useLayoutEffect(() => {
    const node = bar.current;
    if (!node) return;
    setWidth(node.clientWidth);
    const observer = new ResizeObserver(() => setWidth(node.clientWidth));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // Match the horizontal padding, separators and buttons in editor-toolbar.css.
  const withLabels = width >= 640;
  const groupWidth = (group: Group) => group.commands.length * (withLabels && group.showLabels ? 100 : 30) + 9;
  const available = groups.filter(group => !group.overflow);
  const needsMenu = available.length !== groups.length
    || available.reduce((sum, group) => sum + groupWidth(group), 12) > width;
  let room = width - 12 - (needsMenu ? 30 : 0);
  const visible = new Set<Group>();
  for (const group of available) {
    const size = groupWidth(group);
    if (room < size) break;
    visible.add(group);
    room -= size;
  }
  const overflow = groups.filter(group => !visible.has(group));

  function renderGroup(group: Group, inMenu: boolean) {
    return <div key={group.label} className={`workbench-tool-group${withLabels && group.showLabels ? ' with-labels' : ''}`}
      role="group" aria-label={group.label}>
      {inMenu && <div className="workbench-tool-heading" aria-hidden="true">{group.label}</div>}
      {group.commands.map(({ label, icon: Icon, run, title, pressed, disabled }) => (
        <button key={label} type="button" className="workbench-command" title={title ?? label}
          aria-label={label} aria-pressed={pressed} disabled={disabled}
          onClick={() => {
            if (inMenu && pressed === undefined) popup.current?.hidePopover();
            run();
          }}>
          <Icon size={16} aria-hidden="true" /><span className="workbench-command-label">{label}</span>
        </button>
      ))}
    </div>;
  }

  return <div ref={bar} className="canvas-toolbar workbench-tools" role="toolbar" aria-label="Инструменты редактора">
    {groups.filter(group => visible.has(group)).map(group => renderGroup(group, false))}
    {overflow.length > 0 && <>
      <button className="workbench-command workbench-more" type="button" title="Другие инструменты"
        aria-label="Другие инструменты" popoverTarget={popupId} onClick={event => {
          const anchor = event.currentTarget.getBoundingClientRect();
          const menu = popup.current;
          if (!menu) return;
          menu.style.top = `${anchor.bottom + 5}px`;
          menu.style.left = `${Math.max(8, Math.min(anchor.right - 236, window.innerWidth - 244))}px`;
          menu.style.maxHeight = `${Math.max(120, window.innerHeight - anchor.bottom - 13)}px`;
        }}><Ellipsis size={17} aria-hidden="true" /></button>
      <div id={popupId} ref={popup} popover="auto" className="workbench-tool-menu" aria-label="Другие инструменты">
        {overflow.map(group => renderGroup(group, true))}
      </div>
    </>}
  </div>;
}
