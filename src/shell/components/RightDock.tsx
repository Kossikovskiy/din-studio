import { X } from 'lucide-react';
import type { CatalogSample, DemoDevice, DemoDocument, DemoProject } from '../demo.ts';
import { DOCK_LIMITS } from '../profile.ts';
import { ResizeHandle } from './ResizeHandle.tsx';

interface RightDockProps {
  readonly width: number;
  readonly project: DemoProject | undefined;
  readonly document: DemoDocument | null;
  readonly device: DemoDevice | null;
  readonly sample: CatalogSample | null;
  readonly onResize: (width: number) => void;
  readonly onHide: () => void;
}

function Field({ label, value }: { readonly label: string; readonly value: string }) {
  return <div className="property-field"><span>{label}</span><b>{value}</b></div>;
}

export function RightDock({ width, project, document, device, sample, onResize, onHide }: RightDockProps) {
  return (
    <aside className="shell-right" style={{ width, flexBasis: width }} aria-label="Инспектор">
      <ResizeHandle
        orientation="vertical"
        label="Ширина правого дока"
        value={width}
        min={DOCK_LIMITS.right.min}
        max={DOCK_LIMITS.right.max}
        onResize={onResize}
      />
      <div className="dock-tabs">
        <strong className="dock-title">Свойства</strong>
        <button type="button" className="dock-close" aria-label="Скрыть инспектор" onClick={onHide}><X size={16} /></button>
      </div>
      <div className="dock-content">
        <h4>Документ</h4>
        <Field label="Проект" value={project?.name ?? '—'} />
        <Field label="Документ" value={document?.name ?? '—'} />
        <Field label="Тип" value={document?.kind ?? '—'} />
        <h4>{device ? 'Выбранный объект' : sample ? 'Образец каталога' : 'Выбор отсутствует'}</h4>
        {device ? (
          <>
            <Field label="Обозначение" value={device.ref} />
            <Field label="Тип" value={device.type} />
            <Field label="Рейка" value={String(device.rail)} />
            <Field label="Позиция" value={String(device.position)} />
            <Field label="Слой" value={device.layer} />
          </>
        ) : sample ? (
          <>
            <Field label="Модель" value={sample.name} />
            <Field label="Габарит" value={sample.size} />
            <p className="empty-note">Только просмотр. Установка доступна в рабочем редакторе (пакет D).</p>
          </>
        ) : (
          <p className="empty-note">Выберите объект в дереве или на демонстрационном листе. Пока показан паспорт документа.</p>
        )}
        <h4>Единицы и связи</h4>
        <Field label="Система единиц" value="мм" />
        <Field label="Связи" value="не проверены" />
      </div>
    </aside>
  );
}
