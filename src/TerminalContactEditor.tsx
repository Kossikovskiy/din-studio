import {useState} from 'react';
import type {PointerEvent} from 'react';
import {DeviceDrawing} from './Board';
import {deviceModel,getModel,terminalCadLayout,terminalCadBasis,validateTerminalPorts,clamp} from './model';
import type {Device,TerminalPortLayout,TerminalPortPlacement,Side} from './model';
export function TerminalContactEditor({device,locked,connected,onApply}:{device:Device;locked:boolean;connected:Set<string>;onApply:(value:TerminalPortLayout|undefined)=>void}){
 const base=getModel(device.model)!,actual=deviceModel(device)!,cad=terminalCadLayout(base);
 const [draft,setDraft]=useState<TerminalPortLayout>(()=>({source:device.terminalPorts?.source??'manual',ports:actual.contacts.map(c=>({id:c.id!,x:c.x,y:c.y,side:c.side}))}));
 const [selected,setSelected]=useState(draft.ports[0]?.id??'');
 const port=draft.ports.find(p=>p.id===selected)??draft.ports[0];
 const update=(delta:Partial<TerminalPortPlacement>)=>setDraft(d=>({source:'manual',ports:d.ports.map(p=>p.id===port.id?{...p,...delta}:p)}));
 let error='';try{validateTerminalPorts(draft,base)}catch(e){error=e instanceof Error?e.message:String(e)}
 function place(e:PointerEvent<SVGSVGElement>){
  if(locked||!port||e.button!==0)return;const svg=e.currentTarget,ctm=svg.getScreenCTM();if(!ctm)return;
  const point=svg.createSVGPoint();point.x=e.clientX;point.y=e.clientY;const q=point.matrixTransform(ctm.inverse());
  if(q.x<0||q.y<0||q.x>base.width||q.y>base.height)return;
  update({x:Math.round(clamp(q.x,0,base.width)*100)/100,y:Math.round(clamp(q.y,0,base.height)*100)/100});
 }
 return <details className="frame-rail terminal-contact-editor"><summary>Точки подключения клеммы</summary>
  <p>{device.terminalPorts?.source==='cad'?'Применены CAD-координаты':device.terminalPorts?'Ручная разметка':'Исходные условные точки'} · {draft.ports.length} контактов. Геометрическая нумерация не определяет электрическую связность.</p>
  {cad&&<><small>{terminalCadBasis(base)}</small><button className="button secondary" disabled={locked} onClick={()=>setDraft(cad)}>Взять разметку CAD</button></>}
  <label className="field">Контакт<select value={port?.id??''} onChange={e=>setSelected(e.target.value)}>{draft.ports.map(p=><option key={p.id} value={p.id}>{base.contacts.find(c=>c.id===p.id)?.name??p.id}{connected.has(p.id)?' · подключён':''}</option>)}</select></label>
  <svg className="terminal-contact-preview" viewBox={`-4 -4 ${base.width+8} ${base.height+8}`} role="img" aria-label="Разметка на контуре клеммы" onPointerDown={place}>
    <DeviceDrawing model={base}/>{draft.ports.map(p=><g key={p.id} transform={`translate(${p.x} ${p.y})`} onPointerDown={e=>{e.stopPropagation();setSelected(p.id)}} style={{cursor:'pointer'}}>
      <circle r={p.id===port?.id?1.25:.85} fill={p.id===port?.id?'#fb3838':'#21c29a'} stroke="#fff" strokeWidth=".16"/><path d="M -1.8 0 H 1.8 M 0 -1.8 V 1.8" fill="none" stroke="#182a43" strokeWidth=".12"/>
      <text x={p.x<base.width/2?-2:2} y=".7" textAnchor={p.x<base.width/2?'end':'start'} fontSize="2" fill="#1b2940" stroke="#fff" strokeWidth=".35" paintOrder="stroke">{base.contacts.find(c=>c.id===p.id)?.name??p.id}</text>
    </g>)}
  </svg><small>Выберите контакт, затем щёлкните по центру видимого ввода. Если вывод сбоку или скрыт — оставьте условную точку либо задайте маршрутизируемую позицию вручную.</small>
  {port&&<><label className="field">X контакта, мм<input type="number" min={0} max={base.width} step=".01" disabled={locked} value={port.x} onChange={e=>update({x:Number(e.target.value)})}/></label>
  <label className="field">Y контакта, мм<input type="number" min={0} max={base.height} step=".01" disabled={locked} value={port.y} onChange={e=>update({y:Number(e.target.value)})}/></label>
  <label className="field">Выход провода<select disabled={locked} value={port.side} onChange={e=>update({side:e.target.value as Side})}><option value="top">Вверх</option><option value="bottom">Вниз</option></select></label></>}
  {connected.size>0&&<p>При применении подключённые провода сохраняют ID и перестраивают подходы. Заблокированные провода защищены.</p>}
  {error&&<p className="error">{error}</p>}
  <button className="button primary" disabled={locked||!!error} onClick={()=>onApply(draft)}>Применить точки подключения</button>
  {device.terminalPorts&&<button className="button secondary" disabled={locked} onClick={()=>onApply(undefined)}>Вернуть исходные точки</button>}
 </details>
}
