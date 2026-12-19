import {useEffect,useState} from 'react';
import type {KeyboardEvent} from 'react';

const mmPattern=/^[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)$/;

function parseMm(text:string):number|undefined{
 const value=text.trim();
 if(!mmPattern.test(value))return undefined;
 const number=Number(value.replace(',','.'));
 return Number.isFinite(number)?number:undefined;
}

function formatMm(value:number){return String(value).replace('.',',')}

export function PositionEditor({x,y,onApply}:{x:number;y:number;onApply:(point:{x:number;y:number})=>void}){
 const [xText,setXText]=useState(()=>formatMm(x));
 const [yText,setYText]=useState(()=>formatMm(y));
 useEffect(()=>{setXText(formatMm(x));setYText(formatMm(y))},[x,y]);
 const validX=parseMm(xText)!==undefined,validY=parseMm(yText)!==undefined;
 const valid=validX&&validY;
 function apply(){
  const nextX=parseMm(xText),nextY=parseMm(yText);
  if(nextX===undefined||nextY===undefined)return;
  onApply({x:nextX,y:nextY});
 }
 function reset(){setXText(formatMm(x));setYText(formatMm(y))}
 function keyDown(e:KeyboardEvent<HTMLDivElement>){
  if(e.key==='Escape'){e.preventDefault();e.stopPropagation();reset();if(e.target instanceof HTMLInputElement)e.target.blur();return}
  if(e.key==='Enter'&&e.target instanceof HTMLInputElement){e.preventDefault();if(valid){apply();e.target.blur()}}
 }
 return <div className="position-editor" onKeyDown={keyDown}>
  <label className="field">X, мм<input aria-label="X, мм" inputMode="decimal" value={xText} aria-invalid={!validX} onChange={e=>setXText(e.target.value)}/></label>
  <label className="field">Y, мм<input aria-label="Y, мм" inputMode="decimal" value={yText} aria-invalid={!validY} onChange={e=>setYText(e.target.value)}/></label>
  <button className="button secondary" disabled={!valid||(parseMm(xText)===x&&parseMm(yText)===y)} onClick={apply}>Применить</button>
 </div>
}
