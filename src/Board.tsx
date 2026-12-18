import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { DragEvent, PointerEvent as ReactPointerEvent, RefObject } from 'react';
import { expandGroups, mountLayer, clamp, contactId, visibleDevice, visibleWire, layerFlag, contactPoint, contactsOn, endpointName, wireStyle, wireIndex, wireLabel, ferrulePresent, ferruleSize, sharedFerrule, terminalGeometry, wireMarkGeometry, shiftWireSegment, snapWireAxis, terminalOffset, terminalWires, equalEndpoint, getModel, pathData, projectEnclosure, deviceModel, railBounds, busContacts, crossContacts, wireRoute, devicesInRectangle, isTerminalPortDevice, findEndpointAt, END_SNAP_RADIUS, cabinetMountLabels, projectMounts, mountKindLabels } from './model';
import type { Device, Endpoint, Model, Point, Project, Wire, FrameConfig, BusConfig, CrossConfig, MountElement } from './model';
import { SmartGuides } from './SmartGuides';

export type Mode = 'select' | 'wire' | 'pan';
export type Selection = { kind: 'device' | 'wire' | 'mount'; id: string } | null;
export type View = { zoom: number; x: number; y: number };
export const initialView: View = { zoom: 1, x: 0, y: 0 };
export const maxZoom = 10;

export const DeviceDrawing = memo(function DeviceDrawing({ model }: { model: Model }) {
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
});

export const CrossDrawing = memo(function CrossDrawing({cross:c}:{cross:CrossConfig}){
 const colors:Record<string,string>={generic:'#bba45d',L1:'#aa7855',L2:'#9196a0',L3:'#b5b6bc',N:'#84bce4',PE:'#b6cf71',PEN:'#c6d789'};
 return <g className="cross-drawing"><rect x=".3" y=".3" width={c.width-.6} height={c.height-.6} rx="1" fill="#eef1f5" stroke="#53606e" strokeWidth=".6"/>
 <rect x="0" y="0" width={c.holderWidth} height={c.height} fill="#c4cad3" stroke="#53606e" strokeWidth=".5"/><rect x={c.width-c.holderWidth} y="0" width={c.holderWidth} height={c.height} fill="#c4cad3" stroke="#53606e" strokeWidth=".5"/>
 {c.rows.map(r=><g key={r.id}><rect x={r.x} y={r.y-r.height/2} width={r.width} height={r.height} rx=".5" fill={colors[r.role]} stroke="#76684b" strokeWidth=".5"/>{r.contacts.map((p,i)=>{const x=r.x+r.firstX+i*r.pitch,radius=Math.min(2.4,r.pitch*.3,r.height*.33);return <g key={p.id}><circle cx={x} cy={r.y} r={radius} fill={p.role==='input'?'#ece0aa':'#e6e5dc'} stroke="#5f5e53" strokeWidth=".4"/><path d={`M${x-radius*.6} ${r.y}H${x+radius*.6}`} stroke="#66614f" strokeWidth=".38"/></g>;})}</g>)}
 {c.cover&&<rect x="1" y="1" width={c.width-2} height={c.height-2} rx="1" fill="#82b6db" fillOpacity=".2" stroke="#5196b9" strokeWidth=".6" strokeDasharray="2 1" pointerEvents="none"/>}
 </g>;
});
export const BusDrawing = memo(function BusDrawing({bus:b}:{bus:BusConfig}){
 const c=busContacts(b),comb=b.kind==='comb',up=b.side==='top',body=comb?b.height*.55:b.height,by=comb&&up?b.height-body:0,r=Math.max(.25,Math.min(b.pitch*.28,b.height*.25,2.8));
 return <g className="bus-drawing"><rect x="0" y={by} width={b.width} height={body} rx={Math.min(1.1,body*.1)} fill={comb?'#e0e4e8':b.role==='neutral'?'#8ac4e8':b.role==='earth'?'#c7d675':'#baa05b'} stroke="#675d3e" strokeWidth=".5"/>
 {c.map((p,i)=>comb?<g key={p.id}><rect x={p.x-r*.7} y={up?p.y:by+body} width={r*1.4} height={Math.max(.3,up?by-p.y:p.y-(by+body))} fill="#c39443" stroke="#806638" strokeWidth=".25"/><circle cx={p.x} cy={p.y} r={Math.min(r,1.2)} fill="#82673b"/>{b.poles>1&&<text x={p.x} y={by+body/2} dominantBaseline="central" textAnchor="middle" fontSize={Math.min(2.8,body*.65,b.pitch*.4)} fill="#344055">{i%b.poles+1}</text>}</g>:<g key={p.id}><circle cx={p.x} cy={p.y} r={r} fill="#e7e2cb" stroke="#685c3f" strokeWidth=".38"/><path d={`M${p.x-r*.55} ${p.y}H${p.x+r*.55}`} stroke="#726446" strokeWidth=".4"/></g>)}
 </g>;
});
export const FrameDrawing = memo(function FrameDrawing({frame:f}:{frame:FrameConfig}){
 const h=f.height-f.standTop-f.standBottom;
 return <g className="frame-drawing">
 <rect x={f.standInset} y={f.standTop} width={f.standWidth} height={h} fill="#e7eaed" stroke="#75808d" strokeWidth=".6"/>
 <rect x={f.width-f.standInset-f.standWidth} y={f.standTop} width={f.standWidth} height={h} fill="#e7eaed" stroke="#75808d" strokeWidth=".6"/>
 {f.rails.map(r=>{const b=railBounds(f,r);return <g key={r.id}><rect {...b} fill="#eceef0" stroke="#737c86" strokeWidth=".8" rx=".6"/><path d={`M${b.x} ${b.y+b.height*.2}H${b.x+b.width}M${b.x} ${b.y+b.height*.8}H${b.x+b.width}`} stroke="#7b8592" strokeWidth=".6" fill="none"/><rect x={b.x+2} y={b.y+b.height*.31} width={Math.max(0,b.width-4)} height={b.height*.38} fill="#d8dde2" stroke="#8e96a0" strokeWidth=".35"/></g>;})}
 </g>;
});
/** Фоновая монтажная панель или отдельная рейка. Отрисовывается до оборудования. */
// Keep background panels behind all editable rails and ducts, including in print.
function drawingMounts(project:Project){
  return projectMounts(project).filter(m=>!layerFlag(project,mountLayer(m.kind),'hidden')).sort((a,b)=>Number(b.kind==='panel')-Number(a.kind==='panel'));
}
export const MountDrawing = memo(function MountDrawing({mount,selected=false}:{mount:MountElement;selected?:boolean}){
  const {x,y,width,height}=mount,rail=mount.kind==='rail';
  if(mount.kind==='duct'){
    const vertical=height>width, length=Math.max(width,height), breadth=Math.min(width,height);
    return <g className="mount-drawing">
      <g transform={vertical?`translate(${x+width} ${y}) rotate(90)`:`translate(${x} ${y})`}>
        <rect data-mount-surface={mount.id} className={selected?'mount-surface selected':'mount-surface'} width={length} height={breadth} rx={1} fill="#dce9ec" stroke={selected?undefined:'#62868e'} strokeWidth={selected?1.6:0.8}/>
        <path d={`M2 2H${length-2} M2 ${breadth-2}H${length-2}`} stroke="#819fa6" strokeDasharray="2 3" strokeWidth="2.5" pointerEvents="none"/>
        <path d={`M1 4H${length-1} M1 ${breadth-4}H${length-1}`} stroke="#9cb7bf" strokeWidth=".5" pointerEvents="none"/>
      </g>
      <text x={x+2} y={y-4} className="rail-caption" pointerEvents="none">{mount.name}</text>
    </g>;
  }
  return <g className="mount-drawing">
    <rect data-mount-surface={mount.id} className={selected?'mount-surface selected':'mount-surface'} x={x} y={y} width={width} height={height} rx={rail?1.6:3} fill={rail?'#dee4ee':'#f0f3f9'} fillOpacity={rail?1:0.96} stroke={selected?undefined:rail?'#8fa0bd':'#93a2bc'} strokeWidth={selected?1.6:0.9} strokeDasharray={rail?undefined:'7 4'}/>
    {rail?<>
      <path d={`M${x} ${y+height*.22}H${x+width}M${x} ${y+height*.78}H${x+width}`} stroke="#aab8cf" strokeWidth=".6"/>
      <rect x={x+2} y={y+height*.34} width={Math.max(0,width-4)} height={height*.32} fill="#d2dae7" stroke="#9aa9c0" strokeWidth=".3"/>
      {Array.from({length:Math.min(80,Math.max(1,Math.floor((width-12)/18)))},(_,i)=><rect key={i} x={x+8+i*18} y={y+height/2-1.5} width="5" height="3" rx="1.5" fill="#aebbd0"/>)}
    </>:<path d={`M${x+12} ${y+12}H${x+width-12}M${x+12} ${y+height-12}H${x+width-12}`} stroke="#d8dfec" strokeWidth=".8" strokeDasharray="2 2"/>}
    <text x={x+4} y={y-4} className="rail-caption" pointerEvents="none">{mountKindLabels[mount.kind]} · {mount.name}</text>
  </g>;
});
function pointAlong(points:Point[],distance:number):{point:Point;angle:number}{let remain=Math.max(0,distance);for(let i=1;i<points.length;i++){const a=points[i-1],b=points[i],len=Math.hypot(b.x-a.x,b.y-a.y);if(!len)continue;const angle=Math.atan2(b.y-a.y,b.x-a.x)*180/Math.PI;if(remain<=len)return {point:{x:a.x+(b.x-a.x)*remain/len,y:a.y+(b.y-a.y)*remain/len},angle};remain-=len;}return {point:points.at(-1)!,angle:0};}
const WireDecorations = memo(function WireDecorations({wire,points,project,devices}:{wire:Wire;points:Point[];project:Project;devices:Device[]}){const s=wireStyle(wire);return <g pointerEvents="none">{(['start','end'] as const).map(end=>{const g=terminalGeometry(devices,wire,end,project.wires),label=wireLabel(devices,wire,project.wires,end),height=s.markWidth,loc=wireMarkGeometry(devices,wire,end,project.wires),len=loc.length,angle=loc.angle;return <g key={end}>{g.owner&&<g transform={`translate(${g.collarX},${g.tip.y}) scale(1,${g.dir})`}><rect x={-g.width*.31} y={g.pinStart} width={g.width*.62} height={g.collarStart+1-g.pinStart} rx=".18" fill="#aab5bf" stroke="#596575" strokeWidth=".22"/><path d={`M${-g.width/2} ${g.collarStart} H${g.width/2} V${g.collarStart+g.collarLength-1} L${g.width*.35} ${g.collarStart+g.collarLength} H${-g.width*.35} L${-g.width/2} ${g.collarStart+g.collarLength-1} Z`} fill={s.ferruleColor} stroke="#46556a" strokeWidth=".3"/><path d={`M${-g.width*.32} ${g.collarStart+.6} V${g.collarStart+g.collarLength-1.2}`} stroke="#ffffff" opacity=".38" strokeWidth=".35"/><title>{g.group?'Двойной':'Одинарный'} наконечник {ferruleSize(wire)} мм²</title></g>}{label&&loc&&<g transform={`translate(${loc.point.x},${loc.point.y}) rotate(${angle})`}><rect x={-len/2} y={-height/2} width={len} height={height} rx=".25" fill={s.markColor} stroke="#56504a" strokeWidth=".22"/><text textAnchor="middle" dominantBaseline="central" fontSize={Math.min(height*.76,(len-1)/Math.max(1,label.length)*1.65)} fill="#202935">{label}</text></g>}</g>;})}</g>;});

const WireStroke = memo(function WireStroke({wire,points,selected=false}:{wire:Wire;points:Point[];selected?:boolean}){const s=wireStyle(wire),width=s.lineWidth/3.78,path=pathData(points,s.rounding/3.78);return <><path d={path} fill="none" stroke={selected?'var(--pp-accent-300)':'#f5f6fa'} strokeWidth={width+(selected?5:1.4)} strokeLinecap="round" strokeLinejoin="round"/><path d={path} fill="none" stroke={selected?'var(--pp-accent-700)':'#85909e'} strokeWidth={width+(selected?2:.35)} strokeLinecap="round" strokeLinejoin="round"/><path d={path} fill="none" stroke={wire.color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round"/>{wire.color==='#93ad23'&&<path d={path} fill="none" stroke="#e8ce2d" strokeWidth={width} strokeDasharray="4 4" strokeLinecap="butt"/>}</>;});

type Props = {
  committedProject?: Project;
  routeSnapshot: ReadonlyMap<string, Point[]> | undefined;
  project: Project; devices: Device[]; selection: Selection; selectedIds:string[]; showContacts:boolean; mode: Mode; start: Endpoint | null; view: View;
  onSelect: (selection: Selection) => void; onSelectDevices:(ids:string[],additive:boolean)=>void; onContact: (endpoint: Endpoint) => void;
  onMove: (device: Device, position: Point, done: boolean, free: boolean, ids:string[]) => void;
  onMoveMount:(mount:MountElement, position:Point, done:boolean)=>void;
  onResizeMount:(mount:MountElement, size:{x:number;width:number}, done:boolean)=>void;
  onRouteChange:(wire:Wire)=>void; onCancelMove: () => void; onView: (view: View) => void; onAdd: (model: string, position: Point) => void;
  onMoveWireEnd:(wire:Wire,end:'start'|'end',point:Point)=>void;
};

export const BoardArt = memo(function BoardArt({ devices, project, routeSnapshot, print = false }: { devices: Device[]; project: Project; routeSnapshot?: ReadonlyMap<string, Point[]>; print?: boolean }) {
  const enclosure = projectEnclosure(project);
  const figures = useMemo(()=>devices.filter(device=>visibleDevice(project,device)).map(device => ({ device, model: deviceModel(device)! })),[project,devices]);
  const printFigure = ({ device, model }: (typeof figures)[number]) =>
    <g key={device.id} transform={`translate(${device.x},${device.y})`}>{device.frame?<FrameDrawing frame={device.frame}/>:device.bus?<BusDrawing bus={device.bus}/>:device.cross?<CrossDrawing cross={device.cross}/>:<DeviceDrawing model={model} />}<DeviceLabel device={device} /></g>;
  return <>

    {!layerFlag(project,'din-case','hidden')&&!enclosure.free && (enclosure.panelParts ? <>{enclosure.panelParts.map((part,i)=><rect key={i} data-panel-part={part.kind} x={part.x} y={part.y} width={part.width} height={part.height} rx={part.kind==='case'?4:1} fill={part.kind==='case'?'#f4f6fb':part.kind==='rail'?'#dee4ee':'none'} stroke={part.kind==='rail'?'#9aabc3':'#b3bfd2'} strokeWidth="0.8" strokeDasharray={part.kind==='door'||part.kind==='cover'?'3 2':undefined}/>)}</> : enclosure.cabinet ? <>
      <rect data-cabinet-case x="0" y="0" width={enclosure.width} height={enclosure.height} rx="5" fill={print ? '#fff' : '#f4f6fb'} stroke="#93a0ba" strokeWidth="0.65" />
      <text data-cabinet-label x="8" y="12" className="rail-caption">{enclosure.cabinet.name} · {cabinetMountLabels[enclosure.cabinet.mount]}</text>
    </> : <><rect x="0" y="0" width={enclosure.width} height={enclosure.height} rx="5" fill={print ? '#fff' : '#f4f6fb'} stroke="#93a0ba" strokeWidth="0.65" />
    <rect x="8" y="8" width={enclosure.width - 16} height={enclosure.height - 16} rx="3" fill="none" stroke="#d3d9e7" strokeWidth="0.55" />
    <path d={`M30 13H${enclosure.width - 30}M30 ${enclosure.height - 13}H${enclosure.width - 30}`} stroke="#d4dbea" strokeWidth="0.75" strokeDasharray="1.5 2" />
    {enclosure.rails.map((rail, index) => <g key={rail}>
      <text x="30" y={rail - 13} className="rail-caption">DIN {String(index + 1).padStart(2, '0')}</text>
      <rect x="27" y={rail - 9} width={enclosure.width - 54} height="18" rx="1.6" fill="#dee4ee" stroke="#b6c1d4" strokeWidth="0.55" />
      <path d={`M28 ${rail - 6}H${enclosure.width - 28}M28 ${rail + 6}H${enclosure.width - 28}`} stroke="#c2cadd" strokeWidth="0.65" />
      {Array.from({ length: 16 }, (_, i) => <rect key={i} x={36 + 18 * i} y={rail - 1.5} width="5" height="3" rx="1.5" fill="#aebbd0" />)}
    </g>)}</>)}
    {print && <>
      {drawingMounts(project).map(mount => <MountDrawing key={mount.id} mount={mount} />)}
      {figures.filter(({ model }) => model.graphic).map(printFigure)}
      {project.wires.filter(w=>visibleWire(project,w)).flatMap(wire => {const points=routeSnapshot?.get(wire.id);return points?[<g key={wire.id}><WireStroke wire={wire} points={points}/><WireDecorations wire={wire} points={points} project={project} devices={devices}/></g>]:[];})}
      {figures.filter(({ model }) => !model.graphic).map(printFigure)}
    </>}
  </>;
});

function DeviceLabel({ device }: { device: Device }) {
  const model = deviceModel(device)!;
    if(device.assembly&&device.label){const x=model.width/2,y=-1.5;return <text x={x} y={y} transform={`rotate(-90 ${x} ${y})`} textAnchor="start" dominantBaseline="middle" className="device-label" style={{fontSize:Math.min(3.1,model.width*.72),strokeWidth:.35}}>{device.label}</text>;}
  return device.label ? <text x={model.width / 2} y="-6" textAnchor="middle" className="device-label">{device.label}</text> : null;
}

export function Board({ project, committedProject, routeSnapshot, devices, selection, selectedIds, showContacts, mode, start, view, onSelect, onSelectDevices, onContact, onMove, onMoveMount, onResizeMount, onCancelMove, onView, onAdd, onRouteChange, onMoveWireEnd }: Props) {
  const enclosure = projectEnclosure(project);
  const surface = useRef<HTMLDivElement>(null);
  const scrollCapture = useRef<SVGSVGElement>(null);
  const routeDrag=useRef<{wire:Wire;index:number;segment?:{points:Point[];start:Point;startCount:number;endCount:number}}|null>(null);const [routeGhost,setRouteGhost]=useState<Wire|null>(null);
  const endDrag=useRef<{wire:Wire;end:'start'|'end'}|null>(null);const [endGhost,setEndGhost]=useState<{point:Point;endpoint?:Endpoint}|null>(null);
  const gesture = useRef<null | { device: Device; start: Point; moved: boolean; ids:string[] } | { pan: View; start: Point } | {marquee:true;start:Point;additive:boolean} | { mount: MountElement; start: Point; moved: boolean } | { resize: MountElement; edge:'start'|'end'; start: Point; startX: number; startWidth: number }>(null);
  const [size, setSize] = useState<Point>({ x: 1, y: 1 });
  const [marquee,setMarquee]=useState<{a:Point;b:Point}|null>(null);
  const [smartDrag,setSmartDrag]=useState<{id:string;moved:boolean}|null>(null);
  const [smartMuted,setSmartMuted]=useState(false);
  const cursorPreview = useRef<SVGPathElement>(null);
  const clearPreview=()=>cursorPreview.current?.setAttribute("d","");
  const cancelGesture = () => {
    const active = !!(gesture.current || routeDrag.current || endDrag.current);
    gesture.current = null;
    routeDrag.current = null;
    endDrag.current = null;
    setMarquee(null);
    setSmartDrag(null);
    setSmartMuted(false);
    setRouteGhost(null);
    setEndGhost(null);
    if (active) onCancelMove();
    clearPreview();
  };
  const cancelGestureRef = useRef(cancelGesture);
  cancelGestureRef.current = cancelGesture;
  const activeSingleDeviceDrag = () => {
    const drag = gesture.current;
    return !!drag && 'device' in drag && drag.moved && drag.ids.length === 1;
  };
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { cancelGestureRef.current(); return; }
      // Alt должен гасить подсказки сразу, без нового pointermove.
      if (event.key === 'Alt' && activeSingleDeviceDrag()) setSmartMuted(true);
    };
    const keyup = (event: KeyboardEvent) => {
      if (event.key === 'Alt' && activeSingleDeviceDrag()) setSmartMuted(false);
    };
    window.addEventListener('keydown', keydown);
    window.addEventListener('keyup', keyup);
    return () => { window.removeEventListener('keydown', keydown); window.removeEventListener('keyup', keyup); };
  }, []);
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
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      // ResizeObserver runs before paint. Keep the SVG transform and hit targets
      // in the same frame as the flex layout while a dock is moving.
      flushSync(() => setSize({ x: width, y: height }));
    });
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
      if (event.button === 0 && mode === 'select') {const point=local(event);gesture.current={marquee:true,start:point,additive:event.shiftKey||event.ctrlKey||event.metaKey};setMarquee({a:point,b:point});event.currentTarget.setPointerCapture(event.pointerId);}
      return;
    }
    event.preventDefault();
    gesture.current = { pan: view, start: local(event) };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function dragDevice(event: ReactPointerEvent<SVGGElement>, device: Device) {
    if (mode !== 'select' || event.button !== 0) return;
    event.stopPropagation();
    if(event.shiftKey||event.ctrlKey||event.metaKey){onSelectDevices([device.id],true);return;}
    const ids=selectedIds.includes(device.id)?selectedIds:expandGroups(project,[device.id]);
    if(!ids.length)return;
    onSelectDevices(ids,false);
    if(layerFlag(project,device.layerId,'locked'))return;
    setSmartDrag(ids.length===1?{id:device.id,moved:false}:null);
    setSmartMuted(false);
    gesture.current = { device, start: local(event), moved: false,ids };
    scrollCapture.current!.setPointerCapture(event.pointerId);
  }
  function startMountDrag(event: ReactPointerEvent<SVGGElement>, mount: MountElement) {
    if (mode !== 'select' || event.button !== 0) return;
    event.stopPropagation();
    onSelect({ kind: 'mount', id: mount.id });
    gesture.current = { mount, start: local(event), moved: false };
    scrollCapture.current!.setPointerCapture(event.pointerId);
  }
  function startMountResize(event: ReactPointerEvent<SVGRectElement>, mount: MountElement, edge:'start'|'end') {
    if (mode !== 'select' || event.button !== 0) return;
    event.stopPropagation();
    gesture.current = { resize: mount, edge, start: local(event), startX: mount.x, startWidth: mount.width };
    scrollCapture.current!.setPointerCapture(event.pointerId);
  }
  function dragWire(event:ReactPointerEvent<SVGPathElement>,wire:Wire,points:Point[]){
    if(mode!=='select'||event.button!==0)return;
    event.stopPropagation();
    if(layerFlag(project,wire.layerId,'locked'))return;
    onSelect({kind:'wire',id:wire.id});
    if(wire.sourceRoute?.length)return;
    const start=world(local(event));
    const startCount=terminalGeometry(devices,wire,'start',project.wires).points.length;
    const endCount=terminalGeometry(devices,wire,'end',project.wires).points.length;
    let index=-1,best=Infinity;
    for(let i=0;i<points.length-1;i++){
      const a=points[i],b=points[i+1];
      const x=clamp(start.x,Math.min(a.x,b.x),Math.max(a.x,b.x));
      const y=clamp(start.y,Math.min(a.y,b.y),Math.max(a.y,b.y));
      const distance=Math.hypot(start.x-x,start.y-y);
      if(distance<best){best=distance;index=i;}
    }
    if(best*scale>6||index<startCount-1||index+1>points.length-endCount)return;
    if(Math.hypot(points[index].x-points[index+1].x,points[index].y-points[index+1].y)<8)return;
    if(points[index].x!==points[index+1].x&&points[index].y!==points[index+1].y)return;
    routeDrag.current={wire,index,segment:{points,start,startCount,endCount}};
    scrollCapture.current!.setPointerCapture(event.pointerId);
  }
  function move(event: ReactPointerEvent<SVGSVGElement>, done: boolean) {
    if(endDrag.current){const {wire,end}=endDrag.current,p=world(local(event)),point={x:Math.round(clamp(p.x,-100000,100000)*10)/10,y:Math.round(clamp(p.y,-100000,100000)*10)/10};if(done){endDrag.current=null;setEndGhost(null);onMoveWireEnd(wire,end,point);}else setEndGhost({point,endpoint:findEndpointAt(connectDevices,point,END_SNAP_RADIUS)});return;}
    if(routeDrag.current){
      const {wire,index,segment}=routeDrag.current,p=world(local(event));
      const tolerance=event.altKey?0:6/scale;
      let waypoints:Point[];
      if(segment){
        const {points,start,startCount,endCount}=segment;
        const delta=points[index].x===points[index+1].x?p.x-start.x:p.y-start.y;
        if(Math.abs(delta)*scale<5){
          if(done)routeDrag.current=null;
          setRouteGhost(null);
          return;
        }
        const axis=points[index].x===points[index+1].x?'x':'y';
        const origin=points[index][axis];
        const targets=[points[Math.max(startCount-1,index-1)][axis],points[Math.min(points.length-endCount,index+2)][axis]];
        if(snapWireAxis(origin+delta,targets,tolerance)===origin){
          if(done)routeDrag.current=null;
          setRouteGhost(null);
          return;
        }
        waypoints=shiftWireSegment(points,index,delta,startCount,endCount,tolerance);
      }else{
        const point={x:Math.round(clamp(p.x,-100000,100000)*10)/10,y:Math.round(clamp(p.y,-100000,100000)*10)/10};
        const anchors=wire.waypoints!;
        const prev=anchors[index-1]??terminalGeometry(devices,wire,'start',project.wires).points.at(-1)!;
        const next=anchors[index+1]??terminalGeometry(devices,wire,'end',project.wires).points.at(-1)!;
        point.x=snapWireAxis(point.x,[prev.x,next.x],tolerance);
        point.y=snapWireAxis(point.y,[prev.y,next.y],tolerance);
        waypoints=anchors.map((v,i)=>i===index?point:v);
        if(done&&anchors.length>1&&((point.x===prev.x&&point.y===prev.y)||(point.x===next.x&&point.y===next.y))){
          waypoints.splice(index,1);
        }
      }
      const next={...wire,sourceRoute:undefined,waypoints};
      if(done){routeDrag.current=null;setRouteGhost(null);onRouteChange(next);}
      else setRouteGhost(next);
      return;
    }
    const point = local(event);
    if (mode === 'wire' && startPoint && cursorPreview.current){const p=world(point);cursorPreview.current.setAttribute('d',"M"+startPoint.x+' '+startPoint.y+' V'+p.y+' H'+p.x);}
    const drag = gesture.current;
    if (!drag) return;
    if (done) {
      gesture.current = null;
      setSmartDrag(null);
      setSmartMuted(false);
    }
    const dx = point.x - drag.start.x;
    const dy = point.y - drag.start.y;
    if ('resize' in drag) {
      if (Math.hypot(dx, dy) < 1 && !done) return;
      const delta = dx / scale, min = 10;
      const size = drag.edge === 'start'
        ? { x: drag.startX + Math.min(drag.startWidth - min, delta), width: Math.max(min, drag.startWidth - delta) }
        : { x: drag.startX, width: Math.max(min, drag.startWidth + delta) };
      onResizeMount(drag.resize, size, done);
      return;
    }
    if ('mount' in drag) {
      if (Math.hypot(dx, dy) >= 3) drag.moved = true;
      if (drag.moved) onMoveMount(drag.mount, { x: drag.mount.x + dx / scale, y: drag.mount.y + dy / scale }, done);
      return;
    }
    if ('marquee' in drag){if(done){setMarquee(null);if(Math.hypot(dx,dy)<3){if(!drag.additive)onSelect(null);}else onSelectDevices(devicesInRectangle(project,world(drag.start),world(point)),drag.additive);}else setMarquee({a:drag.start,b:point});return;}
    if ('pan' in drag) { onView({ ...drag.pan, x: drag.pan.x + dx, y: drag.pan.y + dy }); return; }
    const justMoved = !drag.moved && Math.hypot(dx, dy) >= 3;
    if (justMoved) {
      drag.moved = true;
      if (!done) setSmartDrag(prev => prev && !prev.moved ? { ...prev, moved: true } : prev);
    }
    if (!done && event.altKey !== smartMuted) setSmartMuted(event.altKey);
    if (drag.moved) onMove(drag.device, { x: drag.device.x + dx / scale, y: drag.device.y + dy / scale }, done, event.altKey, drag.ids);
  }
  function drop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    const model = getModel(event.dataTransfer.getData('application/x-panel-device'));
    if (!model) return;
    const point = world(local(event));
    onAdd(model.id, { x: point.x - model.width / 2, y: point.y - model.height / 2 });
  }

  const routingProject=committedProject??project;
  const routingDevices=committedProject?.devices??devices;
  const routedWires=useMemo(()=>routingProject.wires.filter(w=>visibleWire(routingProject,w)).flatMap(wire=>{
    const points=routeGhost?.id===wire.id?wireRoute(routingDevices,routeGhost,routingProject):routeSnapshot?.get(wire.id);
    return points?[{wire,points}]:[];
  }),[routingProject,routingDevices,routeGhost,routeSnapshot]);
  // Пока Worker считает точные трассы (routeSnapshot === undefined), рисуем
  // дешёвую прямую по текущим контактам. Отдельная группа: не попадает в
  // длины, выбор, печать, data-wire и ручки; готовый снимок сразу её убирает.
  const pendingPreview=useMemo(()=>{
    if(routeSnapshot!==undefined)return [];
    const deviceById=new Map(devices.map(device=>[device.id,device]));
    const validEnd=(end:Endpoint)=>{const device=deviceById.get(end.device);if(!device)return false;const model=deviceModel(device);return !!model&&!!(contactsOn(model,end.side)[end.pole]??model.contacts?.find(c=>c.id===end.contactId));};
    return project.wires.flatMap(wire=>{
      if(!visibleWire(project,wire)||wire.id===routeGhost?.id)return [];
      if(!validEnd(wire.from)||!validEnd(wire.to))return [];
      return [{wire,from:contactPoint([deviceById.get(wire.from.device)!],wire.from),to:contactPoint([deviceById.get(wire.to.device)!],wire.to)}];
    });
  },[routeSnapshot,project,devices,routeGhost]);
  const wires=routedWires.map(w=>({...w,selected:selection?.kind==='wire'&&w.wire.id===selection.id}));
  const startPoint = start && devices.some(device => device.id === start.device) ? contactPoint(devices, start) : null;
  useEffect(()=>{clearPreview();},[start,mode,startPoint?.x,startPoint?.y,scale,offset.x,offset.y]);
  const figures = useMemo(()=>devices.filter(device=>visibleDevice(project,device)).map(device => ({ device, model: deviceModel(device)! })),[project,devices]);
  // Цели переноса жилы — только видимые контакты; тот же набор использует
  // App при отпускании, чтобы подсветка и результат не расходились.
  const connectDevices = useMemo(()=>devices.filter(device=>visibleDevice(project,device)&&!layerFlag(project,device.layerId,'locked')),[project,devices]);
  function drawDevice({ device, model }: (typeof figures)[number]) {
    const selected = selectedIds.includes(device.id);
    const locked=layerFlag(project,device.layerId,'locked');
    return <g key={device.id} className={locked?'locked-object':undefined} {...(locked?{inert:true}:{})}>
      <g data-device={device.id} transform={`translate(${device.x},${device.y})`} role="button" aria-label={device.label ? `${device.label}, ${model.name}` : model.name} tabIndex={!locked && mode === 'select' ? 0 : -1} className="device-target" onPointerDown={event => dragDevice(event, device)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') onSelect({ kind: 'device', id: device.id }); }}>
        {device.frame?<FrameDrawing frame={device.frame}/>:device.bus?<BusDrawing bus={device.bus}/>:device.cross?<CrossDrawing cross={device.cross}/>:<DeviceDrawing model={model} />}<DeviceLabel device={device} />
        {selected && <g fill="none" pointerEvents="none">
          <rect x="0" y="0" width={model.width} height={model.height} rx={1.5/scale}
            stroke="var(--pp-accent-200)" strokeWidth={5/scale}/>
          <rect x="0" y="0" width={model.width} height={model.height} rx={1.5/scale}
            className="device-selection" strokeWidth={2/scale}/>
        </g>}
      </g>
      {(mode==='wire'||showContacts)&&(['top', 'bottom'] as const).flatMap(side => contactsOn(model, side).map((contact, pole) => {
        const end = { device: device.id, side, pole, contactId:contactId(model,side,pole) };
        const { x, y } = contactPoint(devices, end);
        const isStart = !!start && equalEndpoint(start, end);
        const count=terminalWires(project.wires,end).length;const connected=count>0;
        const terminal=isTerminalPortDevice(device),radius=terminal?Math.min(1.35,model.width*.25):model.artwork?1.65:2.4;const hit=terminal?Math.min(3,model.width*.43):model.artwork?3:5;
        return <g key={`${side}-${pole}`} transform={`translate(${x},${y})`} className={mode === 'wire' ? 'port-target' : ''} role={mode === 'wire' ? 'button' : undefined} aria-label={mode === 'wire' ? `Контакт ${endpointName(devices, end)}` : undefined} tabIndex={!locked && mode === 'wire' ? 0 : undefined} pointerEvents={mode === 'wire' ? terminal?'visiblePainted':'bounding-box' : 'none'} onPointerDown={event => { if (mode === 'wire' && event.button === 0) event.stopPropagation(); }} onClick={() => mode === 'wire' && onContact(end)} onKeyDown={event => { if (mode === 'wire' && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); onContact(end); } }}>
          <title>{contact.name}</title>
          {mode==='wire'&&<circle r={hit} fill="transparent" />}
          {mode==='wire'&&<circle r={isStart ? radius+(terminal ? .35 : 1) : radius} className={`contact-dot${connected || isStart ? ' connected' : ''}${isStart ? ' start' : ''}`} strokeWidth={isStart ? 1.4 : 0.85} />}
          {count>1&&<text x="-4" y={side==='top'?'-4':'6'} className="contact-label" textAnchor="end">×{count}</text>}
          {(showContacts||mode==='wire')&&<g transform={`translate(0,${side==='top'?-3:3}) rotate(${side==='top'?-90:90})`} pointerEvents="none"><rect x="0" y="-1.9" width={Math.max(4.8,contact.name.length*1.9+1.5)} height="3.8" rx=".3" fill="#fff" stroke="#9aa4b6" strokeWidth=".3"/><text x=".8" y="0" dominantBaseline="central" fontSize="2.8" fill="#313b50">{contact.name}</text></g>}
        </g>;
      }))}
    </g>;
  }
  return <div ref={surface} className={`board board-${mode}`} onDragOver={event => event.preventDefault()} onDrop={drop}>
    <svg ref={scrollCapture} width="100%" height="100%" aria-label="Рабочее поле щита" onPointerDown={panStart} onPointerMove={event => move(event, false)} onPointerUp={event => move(event, true)} onPointerCancel={cancelGesture} onPointerLeave={clearPreview}>
      <defs>
        <pattern id="small-grid" width="16" height="16" patternUnits="userSpaceOnUse">
          <circle cx="8" cy="8" r=".75" fill="var(--pp-accent-400)" opacity=".43"/>
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#small-grid)" aria-hidden="true"/>
      <g data-world="true" transform={`translate(${offset.x},${offset.y}) scale(${scale})`}>
        {!layerFlag(project,'din-case','hidden')&&!enclosure.free&&<text x="0" y="-13" className="board-dimension" data-board-size>{enclosure.width.toLocaleString('ru')} × {enclosure.height.toLocaleString('ru')}{enclosure.cabinet?` × ${enclosure.cabinet.depth.toLocaleString('ru')}`:''} мм</text>}
        {project.guides.map(g=><line key={g.id} x1={g.axis==='x'?g.position:-100000} x2={g.axis==='x'?g.position:100000} y1={g.axis==='y'?g.position:-100000} y2={g.axis==='y'?g.position:100000} strokeWidth={1/scale} strokeDasharray={`${5/scale} ${4/scale}`} className="board-guide" pointerEvents="none"/>)}
        <BoardArt devices={devices} project={project} />
        {drawingMounts(project).map(mount => {
          const locked=layerFlag(project,mountLayer(mount.kind),'locked');
          const selected = selection?.kind === 'mount' && selection.id === mount.id;
          return <g key={mount.id} data-mount={mount.id} data-mount-kind={mount.kind} className={locked?'mount-target locked-object':'mount-target'} {...(locked?{inert:true}:{})} role="button" aria-label={`${mountKindLabels[mount.kind]} ${mount.name}`} tabIndex={!locked && mode === 'select' ? 0 : -1} onPointerDown={event => startMountDrag(event, mount)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') onSelect({ kind: 'mount', id: mount.id }); }}>
            <MountDrawing mount={mount} selected={selected} />
          </g>;
        })}
        {figures.filter(({ model }) => model.graphic).map(drawDevice)}
        {pendingPreview.length>0&&<g data-route-preview="true" aria-hidden="true" pointerEvents="none">{pendingPreview.map(({wire,from,to})=><line key={wire.id} x1={from.x} y1={from.y} x2={to.x} y2={to.y} fill="none" stroke={wire.color} strokeOpacity={0.35} strokeWidth={wireStyle(wire).lineWidth/3.78} strokeDasharray="4 3" strokeLinecap="round"/>)}</g>}
        {wires.map(({wire,points,selected})=><g key={wire.id} className={layerFlag(project,wire.layerId,'locked')?'locked-object':undefined} {...(layerFlag(project,wire.layerId,'locked')?{inert:true}:{})}>
          <WireStroke wire={wire} points={points} selected={selected}/>
          <path data-wire={wire.id} d={pathData(points,wireStyle(wire).rounding/3.78)} fill="none" stroke="transparent" strokeWidth={Math.max(9,wireStyle(wire).lineWidth/3.78+5)} className="wire-target" style={{cursor:wire.sourceRoute?.length||layerFlag(project,wire.layerId,'locked')?'pointer':'move'}} tabIndex={mode==='select'&&!layerFlag(project,wire.layerId,'locked')?0:-1} role="button" aria-label={`Выбрать провод ${wireIndex(project.wires,wire)}`} onPointerDown={event=>dragWire(event,wire,points)} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();onSelect({kind:'wire',id:wire.id});}}}/>
          <WireDecorations wire={wire} points={points} project={project} devices={devices}/>
        </g>)}
        {selection?.kind==='wire'&&mode==='select'&&project.wires.filter(w=>w.id===selection.id&&!w.sourceRoute?.length&&!layerFlag(project,w.layerId,'locked')).flatMap(w=>(routeGhost?.id===w.id?routeGhost.waypoints:w.waypoints)?.map((p,i)=><circle data-context-wire={w.id} key={i} cx={p.x} cy={p.y} r={5/scale} className="route-handle" strokeWidth={2/scale} style={{cursor:'move'}} role="button" aria-label={`Переместить точку маршрута ${i+1}`} onPointerDown={e=>{if(e.button!==0)return;e.stopPropagation();routeDrag.current={wire:w,index:i};scrollCapture.current!.setPointerCapture(e.pointerId);}}/>)??[])}
        {mode==='select'&&wires.filter(v=>v.selected&&!v.wire.sourceRoute?.length&&!layerFlag(project,v.wire.layerId,'locked')).flatMap(({wire,points})=>{const a=terminalGeometry(devices,wire,'start',project.wires).points.length,b=terminalGeometry(devices,wire,'end',project.wires).points.length;return points.slice(0,-1).map((p,i)=>{const q=points[i+1];if((p.x!==q.x&&p.y!==q.y)||i<a-1||i+1>points.length-b||Math.hypot(q.x-p.x,q.y-p.y)<8)return null;return <rect data-context-wire={wire.id} key={'segment'+i} x={(p.x+q.x)/2-3/scale} y={(p.y+q.y)/2-3/scale} width={6/scale} height={6/scale} className="route-handle" strokeWidth={1.5/scale} role="button" aria-label={'Переместить участок '+(i+1)} style={{cursor:p.x===q.x?'ew-resize':'ns-resize'}} onPointerDown={e=>{if(e.button!==0)return;e.stopPropagation();routeDrag.current={wire,index:i,segment:{points,start:world(local(e)),startCount:a,endCount:b}};scrollCapture.current!.setPointerCapture(e.pointerId);}}/>;});})}
        {endGhost&&<g pointerEvents="none">
          <circle cx={endGhost.point.x} cy={endGhost.point.y} r={3.5/scale} className={endGhost.endpoint ? 'end-ghost end-ghost-valid' : 'end-ghost end-ghost-invalid'} strokeWidth={1.5/scale}/>
          {endGhost.endpoint&&(()=>{const target=contactPoint(connectDevices,endGhost.endpoint!);return <g><circle cx={target.x} cy={target.y} r={7/scale} className="end-ghost-target" strokeWidth={2/scale}/><text x={target.x} y={target.y-10/scale} fontSize={8/scale} textAnchor="middle" className="end-ghost-caption">{endpointName(connectDevices,endGhost.endpoint!)}</text></g>;})()}
        </g>}
        {mode==="wire" && startPoint && <path key={start!.device+":"+start!.side+":"+start!.pole} ref={cursorPreview} d="" fill="none" strokeWidth="1.4" strokeDasharray="3 2" className="wire-preview-line" pointerEvents="none" />}
        {figures.filter(({ model }) => !model.graphic).map(drawDevice)}
        {smartDrag && smartDrag.moved && !smartMuted && <SmartGuides devices={devices} project={project} draggedId={smartDrag.id} scale={scale} />}
        {mode==='select'&&wires.filter(v=>v.selected&&!layerFlag(project,v.wire.layerId,'locked')).flatMap(({wire,points})=>{const last=points[points.length-1];return [
          // Ручки рисуются поверх фигур устройств: иначе аппарат, нарисованный
          // позже, перекрывает ручку и её нельзя схватить мышью.
          <circle data-context-wire={wire.id} key="wire-end-start" data-wire-end="start" cx={points[0].x} cy={points[0].y} r={5/scale} className="wire-end-handle" strokeWidth={2/scale} style={{cursor:'crosshair'}} role="button" aria-label="Перенести начало жилы на другой контакт" onPointerDown={e=>{if(e.button!==0)return;e.stopPropagation();endDrag.current={wire,end:'start'};scrollCapture.current!.setPointerCapture(e.pointerId);}}/>,
          <circle data-context-wire={wire.id} key="wire-end-end" data-wire-end="end" cx={last.x} cy={last.y} r={5/scale} className="wire-end-handle" strokeWidth={2/scale} style={{cursor:'crosshair'}} role="button" aria-label="Перенести конец жилы на другой контакт" onPointerDown={e=>{if(e.button!==0)return;e.stopPropagation();endDrag.current={wire,end:'end'};scrollCapture.current!.setPointerCapture(e.pointerId);}}/>,
        ];})}
         {selection?.kind==='mount'&&mode==='select'&&projectMounts(project).filter(m=>m.id===selection.id&&m.kind==='rail').map(m=><g key={m.id}>
           <rect data-mount={m.id} data-mount-handle="start" x={m.x-4/scale} y={m.y-6/scale} width={8/scale} height={m.height+12/scale} rx={2/scale} className="route-handle" strokeWidth={1.5/scale} style={{cursor:'ew-resize'}} role="button" aria-label="Изменить начало DIN-рейки" onPointerDown={e=>startMountResize(e,m,'start')}/>
           <rect data-mount={m.id} data-mount-handle="end" x={m.x+m.width-4/scale} y={m.y-6/scale} width={8/scale} height={m.height+12/scale} rx={2/scale} className="route-handle" strokeWidth={1.5/scale} style={{cursor:'ew-resize'}} role="button" aria-label="Изменить конец DIN-рейки" onPointerDown={e=>startMountResize(e,m,'end')}/>
         </g>)}
      </g>
      {marquee&&<rect x={Math.min(marquee.a.x,marquee.b.x)} y={Math.min(marquee.a.y,marquee.b.y)} width={Math.abs(marquee.a.x-marquee.b.x)} height={Math.abs(marquee.a.y-marquee.b.y)} className="marquee" strokeDasharray="4 3" pointerEvents="none"/>}
    </svg>
  </div>;
}
