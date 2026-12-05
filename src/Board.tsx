import { useEffect, useRef, useState } from 'react';
import type { DragEvent, PointerEvent as ReactPointerEvent, RefObject } from 'react';
import type { Application, Graphics } from 'pixi.js';
import { clamp, contactId, visibleDevice, visibleWire, layerFlag, contactPoint, contactsOn, corners, endpointName, equalEndpoint, getModel, pathData, projectEnclosure, wireRoute } from './model';
import type { Device, Endpoint, Model, Point, Project } from './model';

export type Mode = 'select' | 'wire' | 'pan';
export type Selection = { kind: 'device' | 'wire'; id: string } | null;
export type View = { zoom: number; x: number; y: number };
export const initialView: View = { zoom: 1, x: 0, y: 0 };
export const maxZoom = 10;

export function DeviceDrawing({ model }: { model: Model }) {
  const { artwork, basic } = model;
  if (artwork) return <image href={artwork.image} x={artwork.x} y={artwork.y} width={artwork.width} height={artwork.height} preserveAspectRatio="none" />;
  if (!basic) return null;
  return <>
    <rect width={model.width} height={model.height} rx="1.8" fill="#fafbfc" stroke="#7c879b" strokeWidth="0.55" />
    <path d={`M1 15H${model.width - 1}M1 47H${model.width - 1}`} stroke="#d5dae4" strokeWidth="0.6" />
    <rect x="1" y="16" width={model.width - 2} height="2.5" fill={basic.bar} />
    <text x={model.width / 2} y="25.4" textAnchor="middle" fontSize={model.width < 18 ? 3.2 : 4.1} fontWeight="700" fill="#2a3445">{basic.cap}</text>
    {Array.from({ length: basic.poles }, (_, pole) => {
      const x = (pole + 0.5) * model.width / basic.poles;
      return <g key={pole}>
        {[8, 52.5].map(y => <g key={y}>
          <circle cx={x} cy={y} r={Math.min(3.2, model.width / 4)} fill="#d5dae4" stroke="#a4afbf" strokeWidth="0.5" />
          <path d={`M${x - 1.15} ${y - 1.15}l2.3 2.3m0 -2.3l-2.3 2.3`} stroke="#768197" strokeWidth="0.55" />
        </g>)}
        <rect x={x - Math.min(4.4, model.width / 3)} y="30" width={Math.min(8.8, model.width * 2 / 3)} height="10" rx="1" fill="#40495c" />
        <path d={`M${x - Math.min(3, model.width / 4)} 34h${Math.min(6, model.width / 2)}`} stroke="#798498" strokeWidth="0.8" />
      </g>;
    })}
  </>;
}

type WireDrawing = { id: string; selected: boolean; color: string; points: Point[] };
function WireRenderer({ host, size, offset, scale, wires, onReady }: { host: RefObject<HTMLDivElement | null>; size: Point; offset: Point; scale: number; wires: WireDrawing[]; onReady: (ready: boolean) => void }) {
  const [renderer, setRenderer] = useState<{ app: Application; graphics: Graphics }>();
  useEffect(() => {
    let active = true;
    let app: Application | undefined;
    let initialized = false;
    async function start() {
      try {
        const { Application, Graphics } = await import('pixi.js');
        if (!active || !host.current) return;
        app = new Application();
        await app.init({ width: 1, height: 1, backgroundAlpha: 0, autoStart: false, antialias: true, autoDensity: true, resolution: Math.min(devicePixelRatio || 1, 2), preference: 'webgl' });
        initialized = true;
        if (!active || !host.current) { app.destroy(true, { children: true }); return; }
        const graphics = new Graphics();
        app.stage.addChild(graphics);
        app.canvas.setAttribute('aria-hidden', 'true');
        host.current.replaceChildren(app.canvas);
        setRenderer({ app, graphics });
      } catch {
        if (active) onReady(false);
      }
    }
    void start();
    return () => { active = false; if (initialized) app?.destroy(true, { children: true }); };
  }, [host, onReady]);

  useEffect(() => {
    if (!renderer || !size.x || !size.y) return;
    const { app, graphics } = renderer;
    try {
      app.renderer.resize(size.x, size.y);
      graphics.clear();
      graphics.position.set(offset.x, offset.y);
      graphics.scale.set(scale);
      for (const wire of wires) {
        const first = wire.points[0];
        const last = wire.points.at(-1)!;
        const draw = (width: number, color: string) => {
          graphics.moveTo(first.x, first.y);
          for (const c of corners(wire.points)) graphics.lineTo(c.before.x, c.before.y).quadraticCurveTo(c.current.x, c.current.y, c.after.x, c.after.y);
          graphics.lineTo(last.x, last.y).stroke({ width, color, cap: 'round', join: 'round' });
        };
        draw(wire.selected ? 6 : 4.5, wire.selected ? '#dbd3fe' : '#f6f7fb');
        draw(wire.selected ? 2.8 : 2.3, wire.color);
      }
      app.render();
      onReady(true);
    } catch { onReady(false); }
  }, [renderer, size.x, size.y, offset.x, offset.y, scale, wires, onReady]);
  return null;
}

type Props = {
  project: Project; devices: Device[]; selection: Selection; mode: Mode; start: Endpoint | null; view: View;
  onSelect: (selection: Selection) => void; onContact: (endpoint: Endpoint) => void;
  onMove: (device: Device, position: Point, done: boolean, free: boolean) => void;
  onCancelMove: () => void; onView: (view: View) => void; onAdd: (model: string, position: Point) => void;
};

export function BoardArt({ devices, project, print = false }: { devices: Device[]; project: Project; print?: boolean }) {
  const enclosure = projectEnclosure(project);
  const figures = devices.filter(device=>visibleDevice(project,device)).map(device => ({ device, model: getModel(device.model)! }));
  const printFigure = ({ device, model }: (typeof figures)[number]) =>
    <g key={device.id} transform={`translate(${device.x},${device.y})`}><DeviceDrawing model={model} /><DeviceLabel device={device} /></g>;
  return <>
    {!enclosure.free && (enclosure.panelParts ? <>{enclosure.panelParts.map((part,i)=><rect key={i} x={part.x} y={part.y} width={part.width} height={part.height} rx={part.kind==='case'?4:1} fill={part.kind==='case'?'#f4f6fb':part.kind==='rail'?'#dee4ee':'none'} stroke={part.kind==='rail'?'#9aabc3':'#b3bfd2'} strokeWidth="0.8" strokeDasharray={part.kind==='door'||part.kind==='cover'?'3 2':undefined}/>)}</> : <><rect x="0" y="0" width={enclosure.width} height={enclosure.height} rx="5" fill={print ? '#fff' : '#f4f6fb'} stroke="#93a0ba" strokeWidth="0.65" />
    <rect x="8" y="8" width={enclosure.width - 16} height={enclosure.height - 16} rx="3" fill="none" stroke="#d3d9e7" strokeWidth="0.55" />
    <path d={`M30 13H${enclosure.width - 30}M30 ${enclosure.height - 13}H${enclosure.width - 30}`} stroke="#d4dbea" strokeWidth="0.75" strokeDasharray="1.5 2" />
    {enclosure.rails.map((rail, index) => <g key={rail}>
      <text x="30" y={rail - 13} className="rail-caption">DIN {String(index + 1).padStart(2, '0')}</text>
      <rect x="27" y={rail - 9} width={enclosure.width - 54} height="18" rx="1.6" fill="#dee4ee" stroke="#b6c1d4" strokeWidth="0.55" />
      <path d={`M28 ${rail - 6}H${enclosure.width - 28}M28 ${rail + 6}H${enclosure.width - 28}`} stroke="#c2cadd" strokeWidth="0.65" />
      {Array.from({ length: 16 }, (_, i) => <rect key={i} x={36 + 18 * i} y={rail - 1.5} width="5" height="3" rx="1.5" fill="#aebbd0" />)}
    </g>)}</>)}
    {print && <>
      {figures.filter(({ model }) => model.graphic).map(printFigure)}
      {project.wires.filter(w=>visibleWire(project,w)).map(wire => <path key={wire.id} d={pathData(wireRoute(devices, wire))} fill="none" stroke={wire.color} strokeWidth="2.3" />)}
      {figures.filter(({ model }) => !model.graphic).map(printFigure)}
    </>}
  </>;
}

function DeviceLabel({ device }: { device: Device }) {
  const model = getModel(device.model)!;
  return device.label ? <text x={model.width / 2} y="-6" textAnchor="middle" className="device-label">{device.label}</text> : null;
}

export function Board({ project, devices, selection, mode, start, view, onSelect, onContact, onMove, onCancelMove, onView, onAdd }: Props) {
  const enclosure = projectEnclosure(project);
  const surface = useRef<HTMLDivElement>(null);
  const scrollCapture = useRef<SVGSVGElement>(null);
  const wireHost = useRef<HTMLDivElement>(null);
  const gesture = useRef<null | { device: Device; start: Point; moved: boolean } | { pan: View; start: Point }>(null);
  const [size, setSize] = useState<Point>({ x: 1, y: 1 });
  const [cursor, setCursor] = useState<Point | null>(null);
  const [pixiReady, setPixiReady] = useState(false);
  const fit = enclosure.free ? 0.85 : Math.max(0.025, Math.min(2.35, (size.x - 60) / enclosure.width, (size.y - 70) / enclosure.height));
  const scale = fit * view.zoom;
  const origin=(factor:number)=>enclosure.free?{x:size.x/2,y:size.y/2}:{x:(size.x-enclosure.width*factor)/2,y:(size.y-enclosure.height*factor)/2};
  const base=origin(scale);
  const offset={x:base.x+view.x,y:base.y+view.y};
  const local = (event: { clientX: number; clientY: number }): Point => {
    const bounds = surface.current!.getBoundingClientRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  };
  const world = (point: Point) => ({ x: (point.x - offset.x) / scale, y: (point.y - offset.y) / scale });

  useEffect(() => {
    const element = surface.current!;
    const observer = new ResizeObserver(([entry]) => setSize({ x: entry.contentRect.width, y: entry.contentRect.height }));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const element = surface.current!;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const mouse = local(event);
      const point = world(mouse);
      const zoom = clamp(view.zoom * Math.exp(-event.deltaY * 0.0012), 0.55, maxZoom);
      const next = zoom * fit;
      const nextOrigin=origin(next);
      onView({ zoom, x: mouse.x-nextOrigin.x-point.x*next, y:mouse.y-nextOrigin.y-point.y*next });
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  });

  function panStart(event: ReactPointerEvent<SVGSVGElement>) {
    if (event.button !== 1 && (mode !== 'pan' || event.button !== 0)) {
      if (event.button === 0 && mode === 'select') onSelect(null);
      return;
    }
    event.preventDefault();
    gesture.current = { pan: view, start: local(event) };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function dragDevice(event: ReactPointerEvent<SVGGElement>, device: Device) {
    if (mode !== 'select' || event.button !== 0) return;
    event.stopPropagation();
    onSelect({ kind: 'device', id: device.id });
    if(layerFlag(project,device.layerId,'locked'))return;
    gesture.current = { device, start: local(event), moved: false };
    scrollCapture.current!.setPointerCapture(event.pointerId);
  }
  function move(event: ReactPointerEvent<SVGSVGElement>, done: boolean) {
    const point = local(event);
    if (mode === 'wire') setCursor(world(point));
    const drag = gesture.current;
    if (!drag) return;
    if (done) gesture.current = null;
    const dx = point.x - drag.start.x;
    const dy = point.y - drag.start.y;
    if ('pan' in drag) { onView({ ...drag.pan, x: drag.pan.x + dx, y: drag.pan.y + dy }); return; }
    if (Math.hypot(dx, dy) >= 3) drag.moved = true;
    if (drag.moved) onMove(drag.device, { x: drag.device.x + dx / scale, y: drag.device.y + dy / scale }, done, event.altKey);
  }
  function drop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    const model = getModel(event.dataTransfer.getData('application/x-panel-device'));
    if (!model) return;
    const point = world(local(event));
    onAdd(model.id, { x: point.x - model.width / 2, y: point.y - model.height / 2 });
  }

  const wires = project.wires.filter(w=>visibleWire(project,w)).map(wire => ({ id: wire.id, selected: selection?.kind === 'wire' && wire.id === selection.id, color: wire.color, points: wireRoute(devices, wire) }));
  const startPoint = start && devices.some(device => device.id === start.device) ? contactPoint(devices, start) : null;
  const figures = devices.filter(device=>visibleDevice(project,device)).map(device => ({ device, model: getModel(device.model)! }));
  function drawDevice({ device, model }: (typeof figures)[number]) {
    const selected = selection?.kind === 'device' && selection.id === device.id;
    return <g key={device.id}>
      <g data-device={device.id} transform={`translate(${device.x},${device.y})`} role="button" aria-label={device.label ? `${device.label}, ${model.name}` : model.name} tabIndex={mode === 'select' ? 0 : -1} className="device-target" onPointerDown={event => dragDevice(event, device)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') onSelect({ kind: 'device', id: device.id }); }}>
        {selected && <rect x="-2" y="-2" width={model.width + 4} height={model.height + 4} rx="3" fill="none" stroke="#6651df" strokeWidth="1.05" />}
        <DeviceDrawing model={model} /><DeviceLabel device={device} />
      </g>
      {(['top', 'bottom'] as const).flatMap(side => contactsOn(model, side).map((contact, pole) => {
        const end = { device: device.id, side, pole, contactId:contactId(model,side,pole) };
        const { x, y } = contactPoint(devices, end);
        const isStart = !!start && equalEndpoint(start, end);
        const connected = project.wires.some(wire => equalEndpoint(wire.from, end) || equalEndpoint(wire.to, end));
        if (!connected && mode !== 'wire' && !selected) return null;
        const radius = model.artwork ? 1.65 : 2.4;
        return <g key={`${side}-${pole}`} transform={`translate(${x},${y})`} className={mode === 'wire' ? 'port-target' : ''} role={mode === 'wire' ? 'button' : undefined} aria-label={mode === 'wire' ? `Контакт ${endpointName(devices, end)}` : undefined} tabIndex={mode === 'wire' ? 0 : undefined} pointerEvents={mode === 'wire' ? 'bounding-box' : 'none'} onPointerDown={event => { if (mode === 'wire' && event.button === 0) event.stopPropagation(); }} onClick={() => mode === 'wire' && onContact(end)} onKeyDown={event => { if (mode === 'wire' && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); onContact(end); } }}>
          <title>{contact.name}</title>
          <circle r={model.artwork ? 3 : 5} fill="transparent" />
          <circle r={isStart ? radius + 1 : radius} fill={connected || isStart ? '#6651df' : '#fcfdff'} stroke={isStart ? '#bcb1ff' : '#6651df'} strokeWidth={isStart ? 1.4 : 0.85} />
          {mode === 'wire' && (!model.artwork||model.customId) && <text y={side === 'top' ? -4.5 : 6.7} x="4" className="contact-label">{contact.name}</text>}
        </g>;
      }))}
    </g>;
  }
  return <div ref={surface} className={`board board-${mode}`} onDragOver={event => event.preventDefault()} onDrop={drop}>
    <svg ref={scrollCapture} width="100%" height="100%" aria-label="Рабочее поле щита" onPointerDown={panStart} onPointerMove={event => move(event, false)} onPointerUp={event => move(event, true)} onPointerCancel={() => { gesture.current = null; onCancelMove(); }} onPointerLeave={() => setCursor(null)}>
      <defs>
        <pattern id="small-grid" width="16" height="16" patternUnits="userSpaceOnUse"><path d="M16 0H0V16" stroke="#e1e5f1" fill="none" /></pattern>
        <pattern id="large-grid" width="80" height="80" patternUnits="userSpaceOnUse"><rect width="80" height="80" fill="url(#small-grid)"/><path d="M80 0H0V80" stroke="#d4daea" fill="none"/></pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#large-grid)" />
      <g transform={`translate(${offset.x},${offset.y}) scale(${scale})`}>
        {!enclosure.free&&<text x="0" y="-13" className="board-dimension">{enclosure.width.toLocaleString('ru')} × {enclosure.height.toLocaleString('ru')} мм</text>}
        {project.guides.map(g=><line key={g.id} x1={g.axis==='x'?g.position:-100000} x2={g.axis==='x'?g.position:100000} y1={g.axis==='y'?g.position:-100000} y2={g.axis==='y'?g.position:100000} stroke="#089a9c" strokeWidth={1/scale} strokeDasharray={`${5/scale} ${4/scale}`} pointerEvents="none"/>)}
        <BoardArt devices={devices} project={project} />
        {figures.filter(({ model }) => model.graphic).map(drawDevice)}
        {wires.map(wire => <g key={wire.id}>
          <path d={pathData(wire.points)} fill="none" stroke={wire.selected ? '#dbd3fe' : '#f6f7fb'} strokeWidth={wire.selected ? 6 : 4.5} visibility={pixiReady ? 'hidden' : 'visible'} />
          <path d={pathData(wire.points)} fill="none" stroke={wire.color} strokeWidth={wire.selected ? 2.8 : 2.3} visibility={pixiReady ? 'hidden' : 'visible'} />
          <path data-wire={wire.id} d={pathData(wire.points)} fill="none" stroke="transparent" strokeWidth="9" className="wire-target" tabIndex={mode === 'select' ? 0 : -1} role="button" aria-label={`Выбрать провод ${project.wires.indexOf(project.wires.find(item => item.id === wire.id)!) + 1}`} onPointerDown={event => { if (mode === 'select' && event.button === 0) { event.stopPropagation(); onSelect({ kind: 'wire', id: wire.id }); } }} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') onSelect({ kind: 'wire', id: wire.id }); }} />
        </g>)}
        {startPoint && cursor && <path d={`M${startPoint.x} ${startPoint.y} V${cursor.y} H${cursor.x}`} fill="none" stroke="#6651df" strokeWidth="1.4" strokeDasharray="3 2" pointerEvents="none" />}
        {figures.filter(({ model }) => !model.graphic).map(drawDevice)}
      </g>
    </svg>
    <div ref={wireHost} className="wire-renderer" aria-hidden="true" />
    <WireRenderer host={wireHost} size={size} offset={offset} scale={scale} wires={wires} onReady={setPixiReady} />
  </div>;
}
