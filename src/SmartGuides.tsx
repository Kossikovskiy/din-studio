import { deviceModel, visibleDevice } from './model';
import type { Device, Project } from './model';

export type SmartGuideLine = {
  axis: 'x' | 'y';
  position: number;
  from: number;
  to: number;
  kind: 'edge' | 'center';
};

export type SmartGap = { axis: 'x' | 'y'; value: number; x: number; y: number };

type Rect = { x: number; y: number; width: number; height: number };
type Anchor = { value: number; kind: 'edge' | 'center' };

const ALIGN_TOLERANCE_PX = 3;
const GAP_EPS = 1e-6;
const FONT_PX = 10;

function rectOf(device: Device): Rect | null {
  const model = deviceModel(device);
  if (!model) return null;
  return { x: device.x, y: device.y, width: model.width, height: model.height };
}

function anchors(rect: Rect, axis: 'x' | 'y'): Anchor[] {
  const start = axis === 'x' ? rect.x : rect.y;
  const size = axis === 'x' ? rect.width : rect.height;
  return [
    { value: start, kind: 'edge' },
    { value: start + size, kind: 'edge' },
    { value: start + size / 2, kind: 'center' },
  ];
}

/** Значения в миллиметрах, computed по реально отображаемой позиции ghost. */
export function computeSmartGuides(devices: Device[], project: Project, draggedId: string, scale: number) {
  const s = Number.isFinite(scale) && scale > 0 ? scale : 1;
  const draggedDevice = devices.find(device => device.id === draggedId);
  if (!draggedDevice || !visibleDevice(project, draggedDevice)) return { lines: [] as SmartGuideLine[], gaps: [] as SmartGap[] };
  const dragged = rectOf(draggedDevice);
  if (!dragged) return { lines: [] as SmartGuideLine[], gaps: [] as SmartGap[] };
  const box: Rect = dragged;
  const neighbors = devices
    .filter(device => device.id !== draggedId && visibleDevice(project, device))
    .map(rectOf)
    .filter((rect): rect is Rect => !!rect);
  const tolerance = ALIGN_TOLERANCE_PX / s;
  const padding = 5 / s;
  const lines = new Map<string, SmartGuideLine>();

  for (const axis of ['x', 'y'] as const) {
    for (const anchor of anchors(dragged, axis)) {
      for (const neighbor of neighbors) {
        for (const candidate of anchors(neighbor, axis)) {
          if (Math.abs(anchor.value - candidate.value) > tolerance) continue;
          const key = `${axis}:${Math.round(anchor.value * 1000)}`;
          const neighborStart = axis === 'x' ? neighbor.y : neighbor.x;
          const neighborSize = axis === 'x' ? neighbor.height : neighbor.width;
          const draggedStart = axis === 'x' ? dragged.y : dragged.x;
          const draggedSize = axis === 'x' ? dragged.height : dragged.width;
          const from = Math.min(neighborStart, draggedStart) - padding;
          const to = Math.max(neighborStart + neighborSize, draggedStart + draggedSize) + padding;
          const existing = lines.get(key);
          if (existing) {
            existing.from = Math.min(existing.from, from);
            existing.to = Math.max(existing.to, to);
          } else {
            lines.set(key, { axis, position: anchor.value, from, to, kind: anchor.kind });
          }
        }
      }
    }
  }

  function axisGaps(axis: 'x' | 'y'): SmartGap[] {
    const draggedStart = axis === 'x' ? box.x : box.y;
    const draggedSize = axis === 'x' ? box.width : box.height;
    const crossStart = axis === 'x' ? box.y : box.x;
    const crossSize = axis === 'x' ? box.height : box.width;
    let before: SmartGap | null = null;
    let after: SmartGap | null = null;
    for (const neighbor of neighbors) {
      const neighborStart = axis === 'x' ? neighbor.x : neighbor.y;
      const neighborSize = axis === 'x' ? neighbor.width : neighbor.height;
      const neighborCrossStart = axis === 'x' ? neighbor.y : neighbor.x;
      const neighborCrossSize = axis === 'x' ? neighbor.height : neighbor.width;
      const overlapStart = Math.max(crossStart, neighborCrossStart);
      const overlapEnd = Math.min(crossStart + crossSize, neighborCrossStart + neighborCrossSize);
      if (overlapEnd - overlapStart <= 0) continue;
      const crossCenter = (overlapStart + overlapEnd) / 2;
      const gapBefore = draggedStart - (neighborStart + neighborSize);
      const gapAfter = neighborStart - (draggedStart + draggedSize);
      if (gapBefore > GAP_EPS) {
        const candidate: SmartGap = {
          axis, value: gapBefore,
          x: axis === 'x' ? (neighborStart + neighborSize + draggedStart) / 2 : crossCenter,
          y: axis === 'x' ? crossCenter : (neighborStart + neighborSize + draggedStart) / 2,
        };
        if (!before || candidate.value < before.value) before = candidate;
      }
      if (gapAfter > GAP_EPS) {
        const candidate: SmartGap = {
          axis, value: gapAfter,
          x: axis === 'x' ? (draggedStart + draggedSize + neighborStart) / 2 : crossCenter,
          y: axis === 'x' ? crossCenter : (draggedStart + draggedSize + neighborStart) / 2,
        };
        if (!after || candidate.value < after.value) after = candidate;
      }
    }
    return [before, after].filter((gap): gap is SmartGap => !!gap);
  }

  return { lines: [...lines.values()], gaps: [...axisGaps('x'), ...axisGaps('y')] };
}

function formatMm(value: number) {
  return String(Number(value.toFixed(2)));
}

type Props = { devices: Device[]; project: Project; draggedId: string; scale: number };

export function SmartGuides({ devices, project, draggedId, scale }: Props) {
  const s = Number.isFinite(scale) && scale > 0 ? scale : 1;
  const { lines, gaps } = computeSmartGuides(devices, project, draggedId, s);
  if (!lines.length && !gaps.length) return null;
  const fontSize = FONT_PX / s;
  const strokeWidth = 1 / s;
  return <g data-smart-guides="" pointerEvents="none" aria-hidden="true">
    {lines.map((line, index) => <line
      key={`${line.axis}-${index}`}
      data-align-axis={line.axis}
      data-align-kind={line.kind}
      x1={line.axis === 'x' ? line.position : line.from}
      x2={line.axis === 'x' ? line.position : line.to}
      y1={line.axis === 'x' ? line.from : line.position}
      y2={line.axis === 'x' ? line.to : line.position}
      stroke={line.kind === 'center' ? 'var(--pp-accent-700)' : 'var(--pp-accent-400)'}
      strokeWidth={strokeWidth}
      strokeDasharray={`${4 / s} ${3 / s}`}
      pointerEvents="none"
    />)}
    {gaps.map((gap, index) => {
      const text = formatMm(gap.value);
      const width = (text.length * 6 + 8) / s;
      const height = 14 / s;
      return <g key={`gap-${index}`} pointerEvents="none">
        <rect x={gap.x - width / 2} y={gap.y - height / 2} width={width} height={height} rx={2 / s}
          fill="#fff" fillOpacity="0.95" stroke="var(--pp-accent-700)" strokeWidth={strokeWidth} pointerEvents="none" />
        <text data-gap-mm={text} data-gap-unit="mm" x={gap.x} y={gap.y} fontSize={fontSize}
          textAnchor="middle" dominantBaseline="central" fontWeight="700" fill="var(--pp-accent-700)" pointerEvents="none">{text}</text>
      </g>;
    })}
  </g>;
}
