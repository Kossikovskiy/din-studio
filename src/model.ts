import equipmentLibrary from './equipment-library.json';
import terminalCatalogData from './terminal-catalog.json';

export type Point = { x: number; y: number };
export type Side = 'top' | 'bottom';
export type Endpoint = { device: string; side: Side; pole: number; contactId?: string };
export type Device = Point & { layoutGroup?:string; id: string; model: string; label: string; notes: string; layerId?: string; frame?:FrameConfig; bus?:BusConfig; cross?:CrossConfig; assembly?:string; terminalExtras?:TerminalExtra[]; terminalPorts?:TerminalPortLayout; mountId?:string };
export type Layer = { id: string; name: string; parentId?: string; hidden: boolean; locked: boolean; exclude: boolean };
export type Guide = { id: string; axis: 'x' | 'y'; position: number };
export type BusKind='bar'|'comb';
export type BusConfig={kind:BusKind;role:'generic'|'neutral'|'earth';width:number;height:number;pitch:number;firstX:number;contactY:number;side:Side;poles:number;contacts:{id:string;name:string}[]};
export type CrossRole='generic'|'L1'|'L2'|'L3'|'N'|'PE'|'PEN';
export type CrossRow={id:string;label:string;role:CrossRole;x:number;y:number;width:number;height:number;pitch:number;firstX:number;contacts:{id:string;name:string;side:Side;role?:'input'|'output'|'bidirectional'}[]};
export type CrossConfig={width:number;height:number;holderWidth:number;cover:boolean;rows:CrossRow[]};
export type FrameRail={id:string;y:number;height:number;left?:number;right?:number};
export type FrameConfig={width:number;height:number;standWidth:number;standInset:number;standTop:number;standBottom:number;railLeft:number;railRight:number;rails:FrameRail[]};
export const defaultFrame:FrameConfig={width:660,height:1660,standWidth:30,standInset:8,standTop:8,standBottom:8,railLeft:30,railRight:16,rails:[80,230,380,530,680,880,1030,1210,1600].map((y,i)=>({id:'rail-'+(i+1),y,height:35}))};
export type PanelConfig = { modulesPerRail: number; totalModules: number; rows: number; moduleWidth: number; rowSpacing: number; frameGap: number };
export const defaultPanel: PanelConfig = { modulesPerRail: 12, totalModules: 72, rows: 3, moduleWidth: 18, rowSpacing: 125, frameGap: 50 };
/** Внешние габариты шкафа в миллиметрах. Внутренние размеры и характеристики
 *  производителя не выводятся из этих полей. */
export type CabinetMount = 'din' | 'panel' | 'combined';
export type CabinetConfig = { name: string; width: number; height: number; depth: number; mount: CabinetMount };
export const cabinetMountLabels: Record<CabinetMount, string> = { din: 'DIN-рейки', panel: 'Монтажная панель', combined: 'Комбинированный' };
export const defaultCabinet: CabinetConfig = { name: 'Новый шкаф', width: 1000, height: 1600, depth: 400, mount: 'din' };
/** Монтажный элемент — фоновая панель, отдельная рейка или кабельный канал.
 *  Это не фигура каталога: элемент не занимает DIN-слот и не участвует в ведомости.
 *  У канала width и height — габарит на плане; направление определяется длинной
 *  стороной и не хранится в отдельном поле. Оборудование к каналу не привязывается
 *  и вместе с ним не перемещается. */
export type MountKind = 'panel' | 'rail' | 'duct';
export type MountElement = { id: string; kind: MountKind; name: string; x: number; y: number; width: number; height: number };
export const mountKindLabels: Record<MountKind, string> = { panel: 'Монтажная панель', rail: 'DIN-рейка', duct: 'Кабельный канал' };
/** Условная толщина дорожки рейки на чертеже, как у существующих рам (35 мм).
 *  Не является заявленным габаритом или характеристикой изделия. */
export const RAIL_HEIGHT = 35;
export const defaultLayer: Layer = { id: 'base', name: 'Основной', hidden: false, locked: false, exclude: false };
export const FREE_LIMIT = 100000;
export type PanelPart = { kind: 'case'|'frame'|'rail'|'cover'|'door'; x: number; y: number; width: number; height: number };
export function generatePanel(c: PanelConfig): { width:number; height:number; rails:number[]; parts:PanelPart[] } {
  if (![c.modulesPerRail,c.totalModules,c.rows].every(n=>Number.isInteger(n)&&n>0) || c.modulesPerRail>100 || c.totalModules>1000 || c.rows>20 || ![c.moduleWidth,c.rowSpacing,c.frameGap].every(Number.isFinite) || c.moduleWidth<1 || c.moduleWidth>100 || c.rowSpacing<20 || c.rowSpacing>1000 || c.frameGap<0 || c.frameGap>1000 || c.totalModules%c.modulesPerRail!==0 || (c.totalModules/c.modulesPerRail)%c.rows!==0) throw new Error('Проверьте параметры щита: число модулей должно делиться на вместимость полного ряда и число рядов.');
  const n=c.totalModules/c.modulesPerRail/c.rows, railWidth=c.modulesPerRail*c.moduleWidth, frameWidth=railWidth+40, height=100+(c.rows-1)*c.rowSpacing+80, width=40+n*frameWidth+(n-1)*c.frameGap;
  const parts:PanelPart[]=[{kind:'case',x:0,y:0,width,height}]; const rails:number[]=[];
  for(let f=0;f<n;f++){const x=20+f*(frameWidth+c.frameGap);parts.push({kind:'frame',x,y:20,width:frameWidth,height:height-40});for(let r=0;r<c.rows;r++){const y=70+r*c.rowSpacing;parts.push({kind:'rail',x:x+20,y:y-9,width:railWidth,height:18});if(f===0)rails.push(y);}}
  parts.push({kind:'cover',x:10,y:10,width:width-20,height:height-20},{kind:'door',x:4,y:4,width:width-8,height:height-8});return {width,height,rails,parts};
}
export function layerFlag(project:Project,id:string|undefined,flag:'hidden'|'locked'|'exclude'):boolean { let layer=project.layers?.find(l=>l.id===(id??'base'));const seen=new Set<string>();while(layer&&!seen.has(layer.id)){if(layer[flag])return true;seen.add(layer.id);layer=project.layers?.find(l=>l.id===layer!.parentId);}return false; }
export function visibleDevice(project:Project,device:Device){return !layerFlag(project,device.layerId,'hidden');}
export function visibleWire(project:Project,wire:Wire){return !layerFlag(project,wire.layerId,'hidden')&&[wire.from.device,wire.to.device].every(id=>{const d=project.devices.find(item=>item.id===id);return !!d&&(wire.layerId==='din-wires'||visibleDevice(project,d));});}
export function includedWire(project:Project,wire:Wire){return !layerFlag(project,wire.layerId,'exclude');}
export type WireKind='power'|'twisted'|'interface';
export type MarkMode='none'|'number'|'text'|'endpoint';
export type EndMode='both'|'start'|'end'|'none';
export type Phase='L1'|'L2'|'L3'|'N'|'PE';
export type PhaseMode='manual'|'auto'|Phase;
export const phases:Phase[]=['L1','L2','L3','N','PE'];
export const defaultPhaseColors:Record<Phase,string>={L1:'#c15324',L2:'#222222',L3:'#344055',N:'#66bfe8',PE:'#93ad23'};
export type WireStyle={kind:WireKind;phaseMode:PhaseMode;laneSpacing:number;labelMode:MarkMode;labelText:string;separator:string;withIndex:boolean;lineWidth:number;rounding:number;markWidth:number;markColor:string;startOffset:number;endOffset:number;ferruleMode:'auto'|'manual';ferruleSection:number;ferruleSystem:'KVT'|'IEK'|'custom';ferruleColor:string;ferruleColorMode:'manual'|'palette';ferruleEnds:EndMode;doubleFerrule:boolean;doubleWidth:number;guideX:boolean;guideY:boolean;guideDistanceX:number;guideDistanceY:number;sectionMode:'manual'|'profile'};
export type WireDraft={phaseColors:Record<Phase,string>;color:string;section:number;style:WireStyle;pairMode:'single'|'pair';pairColor:string;interfaceName:string;conductors:string[];profileRules:SectionRule[];ferrulePalette:FerrulePaletteEntry[]};
export type FerrulePaletteEntry={system:'KVT'|'IEK'|'custom';section:number;color:string};
export type SectionRule={curve:'B'|'C'|'D';maxCurrent:number;section:number};
export type Wire = { id: string; from: Endpoint; to: Endpoint; color: string; section: number; layerId?: string; index?:number; style?:WireStyle; groupId?:string; conductor?:string; cableName?:string; waypoints?:Point[]; sourceRoute?:Point[]; sourceEndLabels?:{start:string;end:string}; avoidObstacles?:boolean; bundle?:{name:string;axis:'x'|'y';position:number} };
export const defaultWireStyle:WireStyle={kind:'power',phaseMode:'manual',laneSpacing:4,labelMode:'endpoint',labelText:'',separator:':',withIndex:false,lineWidth:4,rounding:16,markWidth:4,markColor:'#f5e735',startOffset:1,endOffset:1,ferruleMode:'auto',ferruleSection:1.5,ferruleSystem:'custom',ferruleColor:'#a6afba',ferruleColorMode:'manual',ferruleEnds:'both',doubleFerrule:false,doubleWidth:5,guideX:false,guideY:false,guideDistanceX:50,guideDistanceY:50,sectionMode:'manual'};
export const defaultWireDraft:WireDraft={phaseColors:{...defaultPhaseColors},color:'#344055',section:1.5,style:{...defaultWireStyle},pairMode:'pair',pairColor:'#ee862b',interfaceName:'KNX',conductors:['#d83c44','#222222','#f8f8f8','#e6c72c'],profileRules:[],ferrulePalette:[]};
export function wireStyle(w:Wire):WireStyle{return w.style??{...defaultWireStyle,labelMode:'none',lineWidth:8.7,rounding:15.1,ferruleEnds:'none',ferruleSection:w.section};}
export function normalizeWireIndices(wires:Wire[]):Wire[]{const used=new Set<number>();const reserved=new Set(wires.flatMap(w=>w.index!==undefined?[w.index]:[]));return wires.map(w=>{if(w.index!==undefined&&!used.has(w.index)){used.add(w.index);return w;}let n=1;while(used.has(n)||reserved.has(n))n++;used.add(n);return {...w,index:n};});}
export function nextWireIndex(wires:Wire[]):number{const used=new Set(wires.map((w,i)=>w.index??i+1));let n=1;while(used.has(n))n++;return n;}
export function wireIndex(wires:Wire[],wire:Wire){return wire.index??wires.findIndex(w=>w.id===wire.id)+1;}
export function wireKindName(wire:Wire){const k=wireStyle(wire).kind;return k==='power'?'Монтажный провод':k==='twisted'?'Витая пара':wire.cableName||'Интерфейсный кабель';}
export function wireLabel(devices:Device[],wire:Wire,wires:Wire[],end:'start'|'end'):string{const s=wireStyle(wire);if(s.labelMode==='none')return '';if(s.labelMode==='endpoint'&&wire.sourceEndLabels)return wire.sourceEndLabels[end];let result=s.labelMode==='number'?String(wireIndex(wires,wire)):s.labelMode==='text'?s.labelText:endpointName(devices,end==='start'?wire.to:wire.from).replace(':',s.separator);return s.withIndex&&s.labelMode!=='number'?`${wireIndex(wires,wire)} ${result}`:result;}
export function ferrulePresent(wire:Wire,end:'start'|'end'){const s=wireStyle(wire);return s.kind==='power'&&(s.ferruleEnds==='both'||s.ferruleEnds===end);}
export function resolveFerruleColor(draft:WireDraft,section:number):string{const s=draft.style;const size=s.ferruleMode==='auto'?section:s.ferruleSection;return s.ferruleColorMode==='palette'?draft.ferrulePalette.find(r=>r.system===s.ferruleSystem&&r.section===size)?.color??s.ferruleColor:s.ferruleColor;}
export function ferruleSize(w:Wire){const s=wireStyle(w);return s.ferruleMode==='auto'?w.section:s.ferruleSection;}
export function sectionFromProfile(rules:SectionRule[],curve:string,current:number):number|undefined{return rules.filter(r=>r.curve===curve&&Number.isFinite(r.maxCurrent)&&r.maxCurrent>=current).sort((a,b)=>a.maxCurrent-b.maxCurrent)[0]?.section;}
export function profileSection(devices:Device[],from:Endpoint,to:Endpoint,rules:SectionRule[]):number|undefined{const result=[from,to].flatMap(e=>{const d=devices.find(d=>d.id===e.device),m=d&&getModel(d.model);const match=(m?.basic?.cap??m?.name??'').match(/\b([BCD])\s*(\d+(?:[.,]\d+)?)\b/i);if(!match)return [];const v=sectionFromProfile(rules,match[1].toUpperCase(),Number(match[2].replace(',','.')));return v===undefined?[]:[v];});return result.length?Math.max(...result):undefined;}
export function terminalWires(wires:Wire[],endpoint:Endpoint){return wires.flatMap<{wire:Wire;end:'start'|'end';index:number}>((w,i)=>equalEndpoint(w.from,endpoint)?[{wire:w,end:'start' as const,index:w.index??i+1}]:equalEndpoint(w.to,endpoint)?[{wire:w,end:'end' as const,index:w.index??i+1}]:[]).sort((a,b)=>a.index-b.index||a.wire.id.localeCompare(b.wire.id));}
export function terminalOffset(wires:Wire[],wire:Wire,endpoint:Endpoint):number{const list=terminalWires(wires,endpoint);if(list.length<=1)return 0;const index=list.findIndex(x=>x.wire.id===wire.id);return index<0?0:(index-(list.length-1)/2)*3.6;}
export function sharedFerrule(wires:Wire[],wire:Wire,end:'start'|'end'):{owner:string;count:2;size:number;width:number}|undefined{const endpoint=end==='start'?wire.from:wire.to;const list=terminalWires(wires,endpoint);if(list.length!==2||!list.every(x=>ferrulePresent(x.wire,x.end))||!list.some(x=>wireStyle(x.wire).doubleFerrule)||list[0].wire.section!==list[1].wire.section||ferruleSize(list[0].wire)!==ferruleSize(list[1].wire)||!list.some(x=>x.wire.id===wire.id))return;return {owner:list[0].wire.id,count:2,size:ferruleSize(wire),width:Math.max(...list.map(x=>wireStyle(x.wire).doubleWidth))};}
export function ferruleSummary(wires:Wire[]){const counts=new Map<string,number>();for(const w of wires)for(const end of ['start','end'] as const){if(!ferrulePresent(w,end))continue;const group=sharedFerrule(wires,w,end);if(group&&group.owner!==w.id)continue;const key=`${group?'НШВИ-2':'НШВИ'} ${ferruleSize(w)}`;counts.set(key,(counts.get(key)??0)+1);}return Array.from(counts,([name,count])=>({name,count}));}
export function validateWireStyle(v:unknown):WireStyle{if(!isRecord(v))throw new Error('Некорректные настройки провода.');const s={...defaultWireStyle,...v} as WireStyle;const options:Record<string,string[]>={phaseMode:['manual','auto',...phases],kind:['power','twisted','interface'],labelMode:['none','number','text','endpoint'],ferruleMode:['auto','manual'],ferruleSystem:['KVT','IEK','custom'],ferruleColorMode:['manual','palette'],ferruleEnds:['both','start','end','none'],sectionMode:['manual','profile']};for(const [k,allowed] of Object.entries(options))if(!allowed.includes(String(s[k as keyof WireStyle])))throw new Error('Некорректный параметр провода.');for(const [k,min,max] of [['laneSpacing',1,30],['lineWidth',1,30],['rounding',0,100],['markWidth',1,30],['startOffset',0,100],['endOffset',0,100],['doubleWidth',1,30],['guideDistanceX',0,10000],['guideDistanceY',0,10000],['ferruleSection',0.01,1000]] as const)if(!inRange(s[k],min,max))throw new Error('Параметр провода вне диапазона.');for(const k of ['withIndex','doubleFerrule','guideX','guideY'] as const)if(typeof s[k]!=='boolean')throw new Error('Некорректный переключатель провода.');for(const k of ['markColor','ferruleColor'] as const)if(typeof s[k]!=='string'||!/^#[0-9a-f]{6}$/i.test(s[k]))throw new Error('Некорректный цвет.');if(typeof s.labelText!=='string'||typeof s.separator!=='string')throw new Error('Некорректная маркировка.');return {...s,labelText:s.labelText.slice(0,100),separator:s.separator.slice(0,8)};}
export function validateWireDraft(raw:unknown):WireDraft{if(!isRecord(raw))throw new Error('Некорректный профиль провода.');const d={...defaultWireDraft,...raw} as WireDraft;if(!isRecord(d.phaseColors))throw new Error('Некорректная палитра фаз.');d.phaseColors={...defaultPhaseColors,...d.phaseColors};if(!phases.every(p=>wireColors.some(c=>c.value===d.phaseColors[p])))throw new Error('Некорректная палитра фаз.');if(!wireColors.some(c=>c.value===d.color)||!sections.includes(d.section)||!wireColors.some(c=>c.value===d.pairColor)||!['single','pair'].includes(d.pairMode)||typeof d.interfaceName!=='string'||!Array.isArray(d.conductors)||d.conductors.length<1||d.conductors.length>12||!d.conductors.every(c=>wireColors.some(x=>x.value===c))||!Array.isArray(d.profileRules)||d.profileRules.length>100||!d.profileRules.every(r=>isRecord(r)&&['B','C','D'].includes(String(r.curve))&&inRange(r.maxCurrent,0.01,10000)&&sections.includes(r.section as number)))throw new Error('Некорректный профиль провода.');if(!Array.isArray(d.ferrulePalette)||d.ferrulePalette.length>150||!d.ferrulePalette.every(r=>isRecord(r)&&['KVT','IEK','custom'].includes(String(r.system))&&sections.includes(r.section as number)&&typeof r.color==='string'&&/^#[0-9a-f]{6}$/i.test(r.color)))throw new Error('Некорректная таблица цветов наконечников.');return {...d,interfaceName:d.interfaceName.slice(0,80),style:validateWireStyle(d.style)};}

export type Project = { format: 'panel-workbench'; version: 4; wireDefaults?:WireDraft; customFigures: CustomFigure[]; title: string; devices: Device[]; wires: Wire[]; layout?: 'expanded'|'free'|'panel'|'cabinet'; layers: Layer[]; guides: Guide[]; panel?:PanelConfig; cabinet?:CabinetConfig; mounts?:MountElement[] };

export const enclosure = { width: 352, height: 236, rails: [76, 158], left: 30, pitch: 18 };
const expandedEnclosure = { width: equipmentLibrary.page.width, height: equipmentLibrary.page.height, rails: [], left: 4, pitch: 18 };
/** Рейки корпуса берутся из уже размещённых в проекте реек/рам: новые
 *  внутренние размеры и позиции не выдумываются. */
export function railMountPositions(project:Project):number[]{
  return [...new Set((project.mounts??[]).filter(m=>m.kind==='rail').map(m=>Math.round((m.y+m.height/2)*1000)/1000))].sort((a,b)=>a-b);
}
export function cabinetRailPositions(project:Project):number[]{
  const found:number[]=[];
  for(const d of project.devices){
    const model=deviceModel(d);
    if(!model)continue;
    if(d.frame&&model.name){for(const rail of d.frame.rails)found.push(Math.round((d.y+rail.y)*1000)/1000);continue;}
    if(!model.contacts.length&&/^DIN[\s-]?рейка/i.test(model.name))found.push(Math.round((d.y+model.height/2)*1000)/1000);
  }
  return [...new Set([...found,...railMountPositions(project)])].sort((a,b)=>a-b);
}
export function projectEnclosure(project: Project):Enclosure { const added=railMountPositions(project);if(project.layout==='free')return {width:1000,height:700,rails:added,left:0,pitch:18,free:true};if(project.layout==='cabinet'&&project.cabinet){const c=project.cabinet;return {width:c.width,height:c.height,rails:c.mount==='panel'?added:cabinetRailPositions(project),left:30,pitch:18,cabinet:c,tolerant:true};}if(project.layout==='panel'&&project.panel){const p=generatePanel(project.panel);return {width:p.width,height:p.height,rails:p.rails,left:40,pitch:project.panel.moduleWidth,panelParts:p.parts};} const base=project.layout === 'expanded' ? expandedEnclosure : enclosure;return added.length?{...base,rails:[...base.rails,...added]}:base; }
type Enclosure = typeof enclosure & {free?:boolean;panelParts?:PanelPart[];cabinet?:CabinetConfig;tolerant?:boolean};
export const wireColors = [
  { value: '#6651df', label: 'Фиолетовый' }, { value: '#2568cc', label: 'Синий' },
  { value: '#c15324', label: 'Коричневый' }, { value: '#287644', label: 'Зелёный' },
  { value: '#344055', label: 'Серый' },
  {value:'#f8f8f8',label:'Белый'},{value:'#222222',label:'Чёрный'},{value:'#d83c44',label:'Красный'},{value:'#66bfe8',label:'Голубой'},{value:'#e6c72c',label:'Жёлтый'},{value:'#ee862b',label:'Оранжевый'},{value:'#e88cac',label:'Розовый'},{value:'#93ad23',label:'Жёлто-зелёный (ПЕ)'},
];
export const sections = [0.14,0.2,0.25,0.34,0.5,0.75,1,1.5,2.5,4,6,10,16,25,35,50,70,95];

export type Contact = Point & { side: Side; name: string; id?:string; role?:'input'|'output'|'bidirectional'; maxSection?:number };
export type SnapPoint = Point & {id:string; name:string; compatibility:string};
export type SnapLine = {id:string; name:string; axis:'x'|'y'; position:number; from:number; to:number; compatibility:string};
export type FigureVariant = {id:string; name:string; code:string; parameters:string; svg?:string; attributes?:Record<string,string>};
export type CustomFigure = {id:string;name:string;brand:string;series:string;category:string;code:string;prefix:string;width:number;height:number;svg:string;source:string;license:string;contacts:Contact[];snapPoints:SnapPoint[];snapLines:SnapLine[];variants:FigureVariant[];attributes?:Record<string,string>;graphic?:boolean;din?:boolean};
export const contactId=(model:Model,side:Side,pole:number)=>contactsOn(model,side)[pole]?.id??`${side}:${pole}`;
export type Model = {
  id: string; name: string; category: string; code: string; width: number; height: number; prefix: string;
  contacts: Contact[]; graphic?: boolean; basic?: { poles: number; cap: string; bar: string };
  // Явный признак монтажа на DIN-рейку: единственный источник и для прилипания,
  // и для занятости слота (railMounted). Для графики без флага — false.
  din?: boolean;
  customId?:string; familyId?:string; attributes?:Record<string,string>; brand?:string; series?:string; variantName?:string; parameters?:string; source?:string; snapPoints?:SnapPoint[]; snapLines?:SnapLine[];
  artwork?: Point & { image: string; width: number; height: number };
};
const mapImported=(item:typeof equipmentLibrary.models[number]):Model=>({
  ...item, contacts: item.contacts.map(contact => ({ ...contact, id:`${contact.side}:${item.contacts.filter(c=>c.side===contact.side).indexOf(contact)}`, side: contact.side === 'top' ? 'top' : 'bottom' })),
});
const importedModels=equipmentLibrary.models.map(mapImported);
const compatibilityModels:Model[]=equipmentLibrary.legacyModels.map(mapImported);
export type TerminalCatalogKind='terminal'|'plate'|'bridge'|'marker'|'stop'|'divider'|'cover'|'plug'|'adapter'|'other';
export type TerminalCatalogRecord={brand:'DKC'|'EKF';code:string;series:string;kind:TerminalCatalogKind;label:string;source:string;color:string;dimensionSource?:string;width?:number;length?:number;ports?:number;levels?:number;pins?:number;technology?:string;compatible?:string[];compatibilitySource?:string;envelope?:boolean};
export type TerminalExtra={brand:'DKC'|'EKF';code:string;count:number};
export const terminalCatalog=terminalCatalogData as TerminalCatalogRecord[];
const terminalProductKey=(brand:string,code:string)=>brand+'::'+code.toLowerCase();
const terminalIndex=new Map(terminalCatalog.map(r=>[terminalProductKey(r.brand,r.code),r]));
export function terminalProduct(brand:string,code:string){return terminalIndex.get(terminalProductKey(brand,code));}
const sideParts=new Set<TerminalCatalogKind>(['stop','plate','divider','cover']);
export function terminalPlaceable(r:TerminalCatalogRecord){return (r.kind==='terminal'||sideParts.has(r.kind))&&typeof r.width==='number'&&r.width>0&&typeof r.length==='number'&&r.length>0;}
/** Where an end plate has verified thickness and a single matched host length, show a schematic
 * host-size outline. Never treat that length as a measured accessory dimension. */
export function terminalDrawableRecord(r:TerminalCatalogRecord):TerminalCatalogRecord|undefined{
 if(terminalPlaceable(r))return r;
 if(r.kind!=='plate'||!r.width||!r.compatible?.length)return;
 const hosts=r.compatible.map(c=>terminalProduct(r.brand,c));
 if(hosts.some(h=>!h||h.kind!=='terminal'||!h.length))return;
 const lengths=new Set(hosts.map(h=>h!.length!));if(lengths.size!==1)return;
 return {...r,length:[...lengths][0],envelope:true};
}
export function terminalAccessory(r:TerminalCatalogRecord){return r.kind!=='terminal'&&r.kind!=='other';}
const terminalColors:Record<string,string>={gray:'#9099a0',blue:'#4089c9',PE:'#a3ba38',orange:'#e88a35',red:'#c85651',yellow:'#ddc43c',green:'#51986e',black:'#42464a',white:'#e1e4e6',beige:'#d6c4a4'};
const terminalModelId=(r:TerminalCatalogRecord)=>(r.brand==='DKC'?'dkc-':'ekf-terminal-')+(r.brand==='DKC'?r.code.toLowerCase().replace(/[^a-z0-9]+/g,'-'):r.code.toLowerCase().replace(/[^a-z0-9-]/g,c=>'_'+c.charCodeAt(0).toString(16)+'_'));
const pilotDkc=new Set(['VPR-1.5-GY','VPR-1.5-BU','VPR-2.5-TWIN-GY','VPR-2.5-TWIN-BU','VPR-4-BU']);
/** Original schematic views; manufacturer W/L; port positions are illustrative routing anchors. */
function catalogTerminalModel(r:TerminalCatalogRecord):Model{
 const width=r.width!,height=r.length!,n=r.kind==='terminal'?r.ports??0:0;
 const pilot=r.brand==='DKC'&&pilotDkc.has(r.code),top=pilot?1:Math.ceil(n/2),gap=Math.min(7,height/(Math.max(top,n-top)+1));
 const contacts:Contact[]=Array.from({length:n},(_,i)=>({id:'p'+(i+1),name:String(i+1),side:i<top?'top':'bottom',x:width/2,y:i<top?gap*i:height-(i-top)*gap}));
 const color=terminalColors[r.color]??terminalColors.gray,stroke='#404750';
 const pin=(c:Contact)=>{const cy=c.side==='top'?Math.min(height-1,c.y+2):Math.max(1,c.y-2),radius=Math.min(width*.26,1.5,height*.12);
 return r.technology==='screw'?'<circle cx="'+c.x+'" cy="'+cy+'" r="'+radius+'" fill="#c6cbd2" stroke="'+stroke+'" stroke-width=".18"/><path d="M '+(c.x-radius*.7)+' '+cy+' H '+(c.x+radius*.7)+'" stroke="'+stroke+'" stroke-width=".25"/>':'<circle cx="'+c.x+'" cy="'+cy+'" r="'+radius+'" fill="#343b42" stroke="#d6dce0" stroke-width=".18"/>';};
 const innerHeight=Math.min(6,height*.22),pad=Math.min(.14,width*.07,height*.07);
 const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+width+' '+height+'"><rect x="'+pad+'" y="'+pad+'" width="'+(width-2*pad)+'" height="'+(height-2*pad)+'" rx="'+Math.min(.45,width*.15)+'" fill="'+color+'" stroke="'+stroke+'" stroke-width=".18"/>'+(r.color==='PE'?'<path d="M '+(width*.5)+' 0 V '+height+'" stroke="#f6d44b" stroke-width="'+(width*.32)+'"/>':'')+contacts.map(pin).join('')+(n?'<rect x="'+width*.1+'" y="'+(height/2-innerHeight/2)+'" width="'+width*.8+'" height="'+innerHeight+'" fill="#e4e7eb" stroke="#a5aeb9" stroke-width=".12"/>':'')+'</svg>';
 return {id:terminalModelId(r),name:r.label+' '+r.series+' '+r.code,brand:r.brand,series:r.series,category:'Клеммы и шины',code:r.code,prefix:'XT',width,height,contacts,source:r.source,parameters:r.envelope?'Подтверждена толщина; условная длина повторяет корпус клеммы':n?'Собственная схематическая фигура; координаты контактов условные':'Собственная схематическая фигура по габаритам производителя',attributes:{'Источник размеров':r.dimensionSource??r.source,'Тип':r.label,...(r.levels?{'Уровней':String(r.levels)}:{}),'Графика':r.envelope?'Схематический контур по корпусу клеммы; толщина из каталога':'Собственная, схематическая'},artwork:{x:0,y:0,width,height,image:'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg)}};
}
const officialTerminals=terminalCatalog.flatMap(r=>{const drawable=terminalDrawableRecord(r);return drawable?[catalogTerminalModel(drawable)]:[]});
const officialTerminalIds=new Set(officialTerminals.map(m=>m.id));
export function terminalModels(brand:string):Model[]{
 const seen=new Set<string>();
 // Prefer manufacturer-backed dimensions and ports for new assemblies, preserve historic model IDs.
 return catalog.filter(m=>catalogBrand(m)===brand&&!!terminalKind(m)).sort((a,b)=>Number(officialTerminalIds.has(b.id))-Number(officialTerminalIds.has(a.id))).filter(m=>{const k=m.code?terminalProductKey(brand,m.code):m.id;if(seen.has(k))return false;seen.add(k);return true;});
}
export function terminalSkuRecord(m:Model){return terminalProduct(catalogBrand(m),m.code);}
export function preferredCatalogModel(m:Model){const r=terminalSkuRecord(m);return !!m.customId||!r||!terminalDrawableRecord(r)||m.id===terminalModelId(r);}
export function accessoryMatches(r:TerminalCatalogRecord,models:Model[]){return !!r.compatible?.some(code=>models.some(m=>catalogBrand(m)===r.brand&&m.code.toLowerCase()===code.toLowerCase()));}
export function validateTerminalExtras(raw:unknown):TerminalExtra[]{
 if(!Array.isArray(raw)||raw.length>200)throw Error('Некорректные аксессуары сборки.');
 const ids=new Set<string>();return raw.map(a=>{
  if(!isRecord(a)||typeof a.brand!=='string'||typeof a.code!=='string'||!Number.isInteger(a.count)||!inRange(a.count,1,1000))throw Error('Некорректная позиция аксессуара.');
  const r=terminalProduct(a.brand,a.code);if(!r||!terminalAccessory(r))throw Error('Неизвестный артикул аксессуара.');const key=terminalProductKey(r.brand,r.code);if(ids.has(key))throw Error('Повтор аксессуара.');ids.add(key);
  return {brand:r.brand,code:r.code,count:a.count};
 });
}
export const catalog: Model[] = [
  ...officialTerminals,
  ...importedModels,
];
const catalogById = new Map([...catalog,...compatibilityModels].map(model => [model.id, model]));
const baseCatalog= [...catalog];
const embeddedFigures = new Map<string,CustomFigure>();
let embeddedModels:Model[]=[];
const protectedIds=new Set([...baseCatalog,...compatibilityModels].map(m=>m.id));
const allowedTags=new Set('svg g path rect circle ellipse line polyline polygon text tspan defs linearGradient radialGradient stop clipPath mask title desc use'.split(' '));
const allowedAttrs=new Set('xmlns viewBox width height x y x1 y1 x2 y2 cx cy r rx ry d points fill stroke stroke-width stroke-linecap stroke-linejoin stroke-dasharray stroke-miterlimit stroke-dashoffset fill-opacity fill-rule stroke-opacity opacity transform id font-family font-size font-weight text-anchor dominant-baseline dx dy offset stop-color stop-opacity gradientUnits gradientTransform clip-path clip-rule mask maskUnits preserveAspectRatio href stroke-miterlimit font-stretch overflow'.split(' '));
export function validateSvg(raw:unknown):string {
 if(typeof raw!=='string'||raw.length>2000000)throw new Error('SVG отсутствует или превышает 2 МБ.');
 const svg=raw.trim().replace(/^<\?xml[^?]*\?>\s*/i,'').replace(/<!--[\s\S]*?-->/g,'');
 if(!/^<svg(?:\s|>)/.test(svg)||!/<\/svg>\s*$/.test(svg)||/<!|<\?|javascript:|data:|https?:\/\/(?!www\.w3\.org\/2000\/svg)|\bon\w+\s*=|&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);)/i.test(svg))throw new Error('SVG содержит неподдерживаемое или активное содержимое.');
 const stack:string[]=[];let count=0;let last=0;let roots=0;for(const m of svg.matchAll(/<([^<>]+)>/g)){if(svg.slice(last,m.index).includes('<')||svg.slice(last,m.index).includes('>'))throw new Error('Некорректный SVG.');last=m.index!+m[0].length;const token=m[1];const match=/^(\/?)([a-zA-Z]+)([\s\S]*)$/.exec(token);if(!match||!allowedTags.has(match[2])||++count>30000)throw new Error('Неподдерживаемый тег SVG.');const [,close,tag,tail]=match;if(close){if(tail.trim()||stack.pop()!==tag)throw new Error('Некорректная вложенность SVG.');continue;}if(!stack.length&&++roots>1)throw new Error('SVG должен иметь один корневой элемент.');const self=tail.trimEnd().endsWith('/');let attrs=self?tail.trimEnd().slice(0,-1):tail;while(attrs.trim()){const a=/^\s+([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(attrs);if(!a||!allowedAttrs.has(a[1]))throw new Error('Неподдерживаемый атрибут SVG.');const v=a[2]??a[3];if(a[1]==='href'&&(tag!=='use'||!/^#[\w.-]+$/.test(v)))throw new Error('SVG допускает только локальные ссылки use.');if(/url\s*\(/i.test(v)&&!/^url\(#[\w.-]+\)$/.test(v.trim()))throw new Error('SVG с внешними ресурсами запрещён.');attrs=attrs.slice(a[0].length);}if(!self)stack.push(tag);}
 if(stack.length||last!==svg.length)throw new Error('Некорректный SVG.'); return svg;
}
const safeText=(v:unknown,n=100)=>typeof v==='string'?v.trim().slice(0,n):'';
const safeId=(v:unknown)=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(v);
const inRange=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
function validateAttributes(raw:unknown):Record<string,string>|undefined{if(raw===undefined)return undefined;if(!isRecord(raw)||Object.keys(raw).length>40||Object.entries(raw).some(([k,v])=>!safeText(k,60)||typeof v!=='string'||v.length>250))throw new Error('Некорректные параметры оборудования.');return Object.fromEntries(Object.entries(raw).map(([k,v])=>[safeText(k,60),safeText(v,250)]));}
export function validateFigure(v:unknown):CustomFigure {
 if(!isRecord(v)||!safeId(v.id)||!safeText(v.name)||!inRange(v.width,1,10000)||!inRange(v.height,1,10000))throw new Error('Нужны название, идентификатор и положительные размеры фигуры.');const width=v.width,height=v.height;const svg=validateSvg(v.svg);
 if(!Array.isArray(v.contacts)||!Array.isArray(v.snapPoints)||!Array.isArray(v.snapLines)||!Array.isArray(v.variants)||v.contacts.length>200||v.snapPoints.length>200||v.snapLines.length>200||v.variants.length>100)throw new Error('Некорректные списки фигуры.');
 const unique=(items:{id?:string}[])=>{if(new Set(items.map(i=>i.id)).size!==items.length)throw new Error('Повторяющийся идентификатор.');return items;};
 const contacts=v.contacts.map(c=>{if(!isRecord(c)||!safeId(c.id)||!safeText(c.name)||!inRange(c.x,0,width)||!inRange(c.y,0,height)||(c.side!=='top'&&c.side!=='bottom')||(c.role!==undefined&&!['input','output','bidirectional'].includes(String(c.role)))||(c.maxSection!==undefined&&!inRange(c.maxSection,.01,1000)))throw new Error('Некорректный контакт: проверьте координаты и параметры.');return {id:String(c.id),name:safeText(c.name),x:c.x,y:c.y,side:c.side as Side,...(c.role?{role:c.role as Contact['role']}:{ }),...(typeof c.maxSection==='number'?{maxSection:c.maxSection}:{})};});unique(contacts);
 const snapPoints=v.snapPoints.map(c=>{if(!isRecord(c)||!safeId(c.id)||!inRange(c.x,0,width)||!inRange(c.y,0,height))throw new Error('Некорректная точка привязки.');return {id:String(c.id),name:safeText(c.name),compatibility:safeText(c.compatibility),x:c.x,y:c.y};});unique(snapPoints);
 const snapLines=v.snapLines.map(c=>{if(!isRecord(c)||!safeId(c.id)||(c.axis!=='x'&&c.axis!=='y')||!inRange(c.position,0,c.axis==='x'?width:height)||!inRange(c.from,0,c.axis==='x'?height:width)||!inRange(c.to,c.from,c.axis==='x'?height:width))throw new Error('Некорректная линия привязки.');return {id:String(c.id),name:safeText(c.name),compatibility:safeText(c.compatibility),axis:c.axis as 'x'|'y',position:c.position,from:c.from,to:c.to};});unique(snapLines);
 const variants=v.variants.map(c=>{if(!isRecord(c)||!safeId(c.id)||!safeText(c.name)||!safeText(c.code))throw new Error('Вариант требует названия и артикула.');return {id:String(c.id),name:safeText(c.name),code:safeText(c.code),parameters:safeText(c.parameters,300),...(c.svg?{svg:validateSvg(c.svg)}:{}),...(c.attributes!==undefined?{attributes:validateAttributes(c.attributes)}:{})};});unique(variants);if(new Set(variants.map(v=>v.code.toLowerCase())).size!==variants.length)throw new Error('Повтор артикула варианта.');
 return {id:String(v.id),name:safeText(v.name),brand:safeText(v.brand),series:safeText(v.series),category:safeText(v.category)||'Свои фигуры',code:safeText(v.code),prefix:safeText(v.prefix,10)||'X',width,height,svg,source:safeText(v.source,500),license:safeText(v.license,500),contacts,snapPoints,snapLines,variants,...(v.graphic===true?{graphic:true}:{}),...(typeof v.din==='boolean'?{din:v.din}:{}),...(v.attributes!==undefined?{attributes:validateAttributes(v.attributes)}:{})};
}
export function figureModelIds(f:CustomFigure){return [f.id,...f.variants.map(v=>`${f.id}--${v.id}`)];}
function figureModels(f:CustomFigure,custom:boolean):Model[]{const make=(variant?:FigureVariant):Model=>({id:variant?`${f.id}--${variant.id}`:f.id,...(custom?{customId:f.id}:{}),familyId:f.id,...(f.graphic?{graphic:true}:{}),...(typeof f.din==='boolean'?{din:f.din}:{}),...(f.attributes||variant?.attributes?{attributes:{...f.attributes,...variant?.attributes}}:{}),name:variant?`${f.name} · ${variant.name}`:f.name,category:f.category,code:variant?.code??f.code,width:f.width,height:f.height,prefix:f.prefix,contacts:f.contacts,brand:f.brand,series:f.series,variantName:variant?.name,parameters:variant?.parameters,source:f.source,snapPoints:f.snapPoints,snapLines:f.snapLines,artwork:{x:0,y:0,width:f.width,height:f.height,image:'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(variant?.svg??f.svg)}});return [make(),...f.variants.map(make)];}
const sameFigure=(a:CustomFigure,b:CustomFigure)=>JSON.stringify(a)===JSON.stringify(b);
export function stripEmbeddedDuplicates(figures:CustomFigure[]){return figures.filter(f=>{const built=embeddedFigures.get(f.id);return !built||!sameFigure(built,f);});}
function terminalRoutingAnchors(m:Model):Model{const known:Record<string,number>={'plc-jxb-st-1.5':2,'plc-jxb-st-1.5-pen':2,'plc-jxb-st-1.5-3':3,'plc-jxb-st-1.5-4':4,'plc-jxb-st-2.5-3':3,'plc-jxb-st-2.5-4':4};const n=known[m.code.toLowerCase()];if(!n||m.contacts.length||catalogBrand(m)!=='EKF')return m;return {...m,parameters:'Условные точки подключения, не координаты отверстий; число выводов по каталогу EKF',contacts:Array.from({length:n},(_,i)=>({id:'routing-'+(i+1),name:String(i+1),side:i<Math.floor(n/2)?'top':'bottom',x:m.width/2,y:i<Math.floor(n/2)?i*7:m.height-(n-1-i)*7}))};}
export type TerminalPortPlacement={id:string;x:number;y:number;side:Side};
export type TerminalPortLayout={source:'manual'|'cad';ports:TerminalPortPlacement[]};
export type TerminalVisual={brand:'DKC'|'EKF';code:string;width:number;height:number;cadWidth:number;cadLength:number;source:string;license:string;svg:string;portHints?:TerminalPortPlacement[];portHintBasis?:string};
const terminalVisuals=new Map<string,TerminalVisual>();
export function terminalVisualCount(){return terminalVisuals.size;}
export function hasTerminalVisual(m:Model){return terminalVisuals.has(m.id);}
export function isTerminalPortDevice(d:Device){const m=getModel(d.model);return !!m&&terminalSkuRecord(m)?.kind==='terminal'&&m.contacts.length>0&&m.contacts.every(c=>typeof c.id==='string')&&new Set(m.contacts.map(c=>c.id)).size===m.contacts.length&&!d.frame&&!d.bus&&!d.cross;}
export function validateTerminalPorts(raw:unknown,m:Model):TerminalPortLayout{
 if(!isRecord(raw)||!['manual','cad'].includes(String(raw.source))||!Array.isArray(raw.ports)||!m.contacts.length||raw.ports.length!==m.contacts.length)throw Error('Требуется разметка всех существующих контактов.');
 const seen=new Set<string>(),byId=new Map<string,TerminalPortPlacement>();
 for(const p of raw.ports){
  if(!isRecord(p)||typeof p.id!=='string'||!m.contacts.some(c=>c.id===p.id)||seen.has(p.id)||!inRange(p.x,0,m.width)||!inRange(p.y,0,m.height)||(p.side!=='top'&&p.side!=='bottom'))throw Error('Некорректный контакт: ID, сторона или координаты.');
  if([...byId.values()].some(q=>Math.hypot(q.x-Number(p.x),q.y-Number(p.y))<.1))throw Error('Две точки подключения совпадают.');
  seen.add(p.id);byId.set(p.id,{id:p.id,x:p.x,y:p.y,side:p.side});
 }
 return {source:raw.source as TerminalPortLayout['source'],ports:m.contacts.map(c=>byId.get(c.id!)!)};
}
export function terminalCadLayout(m:Model):TerminalPortLayout|undefined{const h=terminalVisuals.get(m.id)?.portHints;return h?{source:'cad',ports:h.map(p=>({...p}))}:undefined;}
export function terminalCadBasis(m:Model){return terminalVisuals.get(m.id)?.portHintBasis;}
export function withNewTerminalPorts(d:Device):Device{const m=getModel(d.model),hint=m&&terminalCadLayout(m);return hint&&isTerminalPortDevice(d)?{...d,terminalPorts:hint}:d;}
export function deviceTerminalContacts(d:Device,m:Model):Contact[]{return d.terminalPorts?m.contacts.map(c=>{const p=d.terminalPorts!.ports.find(p=>p.id===c.id);return p?{...c,...p}:c}):m.contacts;}
export function changeTerminalPorts(project:Project,id:string,raw:TerminalPortLayout|undefined):Project{
 const old=project.devices.find(d=>d.id===id);if(!old||!isTerminalPortDevice(old)||layerFlag(project,old.layerId,'locked'))throw Error('Разметка этой клеммы недоступна.');
 const base=getModel(old.model)!,prev=deviceModel(old)!;
 const next:Device={...old};if(raw===undefined)delete next.terminalPorts;else next.terminalPorts=validateTerminalPorts(raw,base);
 const model=deviceModel(next)!;
 const move=(e:Endpoint,w:Wire)=>{if(e.device!==id)return {endpoint:e,changed:false};const cid=e.contactId??contactId(prev,e.side,e.pole),a=prev.contacts.find(c=>c.id===cid),b=model.contacts.find(c=>c.id===cid);if(!a||!b)throw Error('Контакт не найден.');
  const pole=contactsOn(model,b.side).indexOf(b),changed=a.x!==b.x||a.y!==b.y||a.side!==b.side||pole!==e.pole;
  if(changed&&layerFlag(project,w.layerId,'locked'))throw Error('Подключённый провод заблокирован.');
  return {endpoint:{...e,contactId:cid,side:b.side,pole},changed};
 };
 const wires=project.wires.map(w=>{const a=move(w.from,w),b=move(w.to,w);if(!a.changed&&!b.changed)return w;const {sourceRoute,...rest}=w;return {...rest,from:a.endpoint,to:b.endpoint};});
 return {...project,devices:project.devices.map(d=>d.id===id?next:d),wires};
}
/** A local artwork-only overlay. Model IDs, dimensions, contact IDs and contact points are invariant. */
export function registerTerminalVisuals(text:string){
 if(text.length>24*1024*1024)throw Error('Пакет CAD-визуалов слишком большой.');
 const raw:unknown=JSON.parse(text);if(!isRecord(raw)||raw.format!=='din-studio-terminal-visuals'||raw.version!==1||!Array.isArray(raw.visuals)||raw.visuals.length>500)throw Error('Неизвестный формат пакета CAD-визуалов.');
 const pending=new Map<string,TerminalVisual>();
 for(const v of raw.visuals){
  if(!isRecord(v)||typeof v.brand!=='string'||typeof v.code!=='string'||typeof v.source!=='string'||!/^https:\/\/(?:[a-z0-9-]+\.)?(?:dkc\.ru|ekfgroup\.com)\//i.test(v.source)||!safeText(v.license,500))throw Error('Нет подтверждённого источника CAD-визуала.');
  const r=terminalProduct(v.brand,v.code),model=r&&officialTerminals.find(m=>m.id===terminalModelId(r));if(!r||!model||pending.has(model.id))throw Error('Неизвестный или повторный SKU CAD-визуала.');
  if(!inRange(v.width,.1,1000)||!inRange(v.height,.1,1000)||Math.abs(v.width-model.width)>.001||Math.abs(v.height-model.height)>.001||!inRange(v.cadWidth,.1,1000)||!inRange(v.cadLength,.1,1000)||Math.abs(v.cadWidth-model.width)>Math.max(.5,model.width*.02)||Math.abs(v.cadLength-model.height)>Math.max(.8,model.height*.015))throw Error('CAD-габариты не соответствуют модели '+r.code+'.');
  const svg=validateSvg(v.svg),view=svg.match(/<svg[^>]*\bviewBox\s*=\s*["']([^"']+)["']/)?.[1].trim().split(/[\s,]+/).map(Number);
  if(!view||view.length!==4||view.some(x=>!Number.isFinite(x))||Math.abs(view[0])>.001||Math.abs(view[1])>.001||Math.abs(view[2]-model.width)>.001||Math.abs(view[3]-model.height)>.001)throw Error('Неверный viewBox CAD-визуала '+r.code+'.');
  const hints=v.portHints===undefined?undefined:validateTerminalPorts({source:'cad',ports:v.portHints},model).ports;if(hints&&(r.kind!=='terminal'||!safeText(v.portHintBasis,500)))throw Error('Нет основания разметки CAD.');
  pending.set(model.id,{brand:r.brand,code:r.code,width:model.width,height:model.height,cadWidth:v.cadWidth,cadLength:v.cadLength,source:safeText(v.source,500),license:safeText(v.license,500),svg,...(hints?{portHints:hints,portHintBasis:safeText(v.portHintBasis,500)}:{})});
 }
 const custom=catalog.filter(m=>!!m.customId);
 terminalVisuals.clear();for(const [id,v] of pending)terminalVisuals.set(id,v);resetCatalog(custom);
}
function applyTerminalVisual(m:Model):Model{
 const v=terminalVisuals.get(m.id);if(!v)return m;
 return {...m,parameters:v.portHints?'Фронтальная CAD-проекция; для новых экземпляров доступна разметка центров вводов.':'Фронтальная проекция официальной CAD-геометрии. Точки подключения сохранены из модели редактора; сверка отверстий отдельно.',attributes:{...m.attributes,'Графика':'Локальная проекция STEP; цвет условный','Источник визуала':v.source,'CAD W/L':v.cadWidth.toFixed(3)+' × '+v.cadLength.toFixed(3)+' мм','Права визуала':v.license},artwork:{x:0,y:0,width:m.width,height:m.height,image:'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(v.svg)}};
}
let catalogRevisionToken=0;
/** ALPHA8-J2-A: дешёвая ревизия каталога. Растёт при каждом функциональном
 *  изменении каталога (фигуры, CAD-визуалы) — все изменения идут через resetCatalog.
 *  Потребители (единая библиотека) читают число вместо вычисления подписи. */
export function catalogRevision():number{return catalogRevisionToken;}
function resetCatalog(custom:Model[]){const overrides=new Set(custom.map(m=>m.id));catalog.splice(0,catalog.length,...baseCatalog.map(applyTerminalVisual),...embeddedModels.filter(m=>!overrides.has(m.id)).map(terminalRoutingAnchors),...custom);catalogById.clear();for(const m of [...catalog,...compatibilityModels])catalogById.set(m.id,m);catalogRevisionToken++;}
export function setCustomFigures(figures:CustomFigure[]){resetCatalog(stripEmbeddedDuplicates(figures).flatMap(f=>figureModels(f,true)));}
export function validateLibrary(raw:unknown):CustomFigure[]{if(!Array.isArray(raw)||raw.length>3000)throw new Error('Недопустимый размер каталога.');const figures=raw.map(validateFigure);const ids=figures.flatMap(figureModelIds);if(new Set(ids).size!==ids.length||ids.some(id=>protectedIds.has(id)))throw new Error('Конфликт идентификаторов фигур.');return figures;}
export function registerEmbeddedFigures(text:string){const figures=importFigureLibrary(text);const models=figures.flatMap(f=>figureModels(f,false));embeddedFigures.clear();for(const f of figures)embeddedFigures.set(f.id,f);embeddedModels=models;resetCatalog([]);}
export function importFigureLibrary(text:string):CustomFigure[]{const raw:unknown=JSON.parse(text);if(!isRecord(raw)||raw.format!=='panel-workbench-figures'||raw.version!==1)throw new Error('Неизвестный формат библиотеки.');return validateLibrary(raw.figures);}
export type FigurePackageFile={name:string;text:string};
export type ImportPlan={figures:CustomFigure[];incoming:CustomFigure[];added:number;unchanged:number;variants:number;brands:Record<string,number>};
export function prepareFigureImport(files:FigurePackageFile[],existing:CustomFigure[]=[]):ImportPlan{
 if(!files.length||files.length>2000)throw new Error('Выберите до 2000 файлов пакета.');
 const assets=new Map<string,string>(),manifests:FigurePackageFile[]=[];const assetKey=(name:string)=>name.toLowerCase();
 for(const f of files){if(!/^[^/\\]+\.(json|svg)$/i.test(f.name))throw new Error('Недопустимое имя файла: '+f.name);if(/\.json$/i.test(f.name)){manifests.push(f);continue;}const key=assetKey(f.name);if(assets.has(key))throw new Error('Повтор имени SVG: '+f.name);assets.set(key,f.text);}
 if(!manifests.length)throw new Error('Нужен JSON-манифест с размерами, контактами и ссылками на SVG.');
 const used=new Set<string>(),incoming:CustomFigure[]=[];
 function artwork(value:Record<string,unknown>,required:boolean){const ref=value.svgFile;if(ref!==undefined){if(value.svg!==undefined||typeof ref!=='string'||! /^[^/\\]+\.svg$/i.test(ref))throw new Error('Некорректная ссылка на SVG.');const key=assetKey(ref),svg=assets.get(key);if(svg===undefined)throw new Error('Не найден SVG: '+ref);used.add(key);return svg;}if(value.svg!==undefined)return value.svg;if(required)throw new Error('Не задан SVG для фигуры.');return undefined;}
 for(const file of manifests){try{const v:unknown=JSON.parse(file.text.replace(/^\uFEFF/,''));if(!isRecord(v)||v.format!=='panel-workbench-figures'||(v.version!==1&&v.version!==2)||!Array.isArray(v.figures))throw new Error('Неизвестный формат манифеста.');
 if(v.version===1){incoming.push(...validateLibrary(v.figures));continue;}
 for(const raw of v.figures){if(!isRecord(raw)||!safeText(raw.source)||!safeText(raw.license)||!Array.isArray(raw.variants))throw new Error('Для пакета v2 нужны источник, права использования и список вариантов.');const variants=raw.variants.map(x=>{if(!isRecord(x))throw new Error('Некорректный вариант.');return {...x,svg:artwork(x,false)};});incoming.push(validateFigure({...raw,svg:artwork(raw,true),variants}));}
 }catch(e){throw new Error(file.name+': '+(e instanceof Error?e.message:String(e)));}}
 const extra=[...assets.keys()].filter(k=>!used.has(k));if(extra.length)throw new Error('SVG без ссылки из манифеста: '+extra.slice(0,5).join(', '));
 const combined=new Map(stripEmbeddedDuplicates(existing).map(f=>[f.id,f]));let added=0,unchanged=0;const seen=new Map<string,CustomFigure>();
 for(const f of incoming){const duplicate=seen.get(f.id);if(duplicate&&JSON.stringify(duplicate)!==JSON.stringify(f))throw new Error('Конфликт внутри пакета: '+f.name);if(duplicate)continue;seen.set(f.id,f);const old=combined.get(f.id)??embeddedFigures.get(f.id);if(old){if(JSON.stringify(old)!==JSON.stringify(f))throw new Error('Конфликт редакции: '+f.name+'. Импорт отменён.');unchanged++;}else {combined.set(f.id,f);added++;}}
 const figures=validateLibrary([...combined.values()]),unique=[...seen.values()];const brands:Record<string,number>=Object.create(null);for(const f of unique)brands[f.brand||'Без производителя']=(brands[f.brand||'Без производителя']??0)+1+f.variants.length;
 return {figures,incoming:unique,added,unchanged,variants:unique.reduce((sum,f)=>sum+f.variants.length,0),brands};
}
export function exportFigureLibrary(figures:CustomFigure[]){return JSON.stringify({format:'panel-workbench-figures',version:1,figures},null,2);}
const neutralModelId=(id:string)=>id.replace(/^glaydino-/, 'visio-');
// Проектный overlay подключается без импорта: иначе загрузчик модели в Node
// (data: URL) не смог бы разрешить относительный модуль. Пока overlay не
// установлен, поведение каталога прежнее.
let projectModelResolver: ((id: string, instanceId?: string) => Model | null) | null = null;
export function setProjectModelResolver(resolver: ((id: string, instanceId?: string) => Model | null) | null) {
  projectModelResolver = resolver;
}
export function getModel(id: string, instanceId?: string) {
  // Снимок открытого проекта приоритетен; overlay не меняет общий каталог.
  return (projectModelResolver ? projectModelResolver(id, instanceId) : null) ?? catalogById.get(neutralModelId(id));
}
export function catalogBrand(model:Model):string{
 const text=((model.brand??'')+' '+model.name+' '+(model.series??'')).toLowerCase();
 for(const [canonical,aliases] of [['Systeme Electric',['systeme electric','systeme9','city9']],['Schneider Electric',['schneider electric','schneider']],['Wiren Board',['wirenboard','wiren board']],['Mean Well',['mean well','meanwell']],['EKF',['ekf']],['IEK',['iek']],['ABB',['abb']],['DKC',['dkc']],['WAGO',['wago']],['Legrand',['legrand']],['Chint',['chint']],['Welrok',['welrok']],['Innel',['innel']],['Стример',['стример']]] as [string,string[]][])if(aliases.some(a=>text.includes(a)))return canonical;
 return model.brand||'Без производителя';
}
export function catalogType(model:Model):string{
 const t=(model.name+' '+(model.series??'')+' '+model.category+' '+(model.source??'')).toLowerCase();
 if(t.includes('авдт')||t.includes('дифференциального тока')&&t.includes('автомат')||t.includes('дифференциальный автомат'))return 'АВДТ';
 if(t.includes('узо')||t.includes('вдт')||t.includes('выключатель дифференциального тока')||t.includes('выключатели дифференциального тока'))return 'УЗО / ВДТ';
 if(t.includes('узип')||t.includes('импульсных перенапряжений'))return 'УЗИП';
 if(t.includes('уздп')||t.includes('дугового пробоя'))return 'УЗДП';
 if(t.includes('выключатель нагрузки')||t.includes('выключатели нагрузки')||t.includes('рубильник'))return 'Выключатели нагрузки';
 if(t.includes('автоматическ')||t.includes('автомат ')||t.includes('автомат 1p')||t.includes('ва 47-'))return 'Автоматические выключатели';
 if(t.includes('контактор'))return 'Контакторы';
 if(t.includes('блок питания')||t.includes('блоки питания')||t.includes('питание'))return 'Блоки питания';
 if(t.includes('клемм')||t.includes('колодк'))return 'Клеммы';
 if(t.includes('кросс-модул')||t.includes('распределительный блок'))return 'Распределительные блоки';
 if(t.includes('шин')||t.includes('гребёнк'))return 'Шины и гребёнки';
 if(t.includes('диммер')||t.includes('светорегулятор'))return 'Диммеры';
 if(t.includes('контроллер'))return 'Контроллеры';
 if(t.includes('счётчик')||t.includes('счетчик'))return 'Счётчики';
 if(t.includes('реле'))return 'Реле';
 if(t.includes('щит')||t.includes('шкаф')||t.includes('рама')||t.includes('din-рейк'))return 'Корпуса и монтаж';
 return model.category||'Прочее';
}
export function deviceModel(d:Device):Model|undefined{const m=getModel(d.model,d.id);return m&&d.frame?{...m,width:d.frame.width,height:d.frame.height,graphic:true}:m&&d.bus?{...m,name:busName(d.bus),code:'',width:d.bus.width,height:d.bus.height,contacts:busContacts(d.bus),graphic:d.bus.kind==='comb'||!!m.graphic}:m&&d.cross?{...m,name:crossName(d.cross),code:'',width:d.cross.width,height:d.cross.height,contacts:crossContacts(d.cross),graphic:true}:m&&d.terminalPorts?{...m,contacts:deviceTerminalContacts(d,m)}:m;}
export function isCatalogModel(id:string){return catalog.some(m=>m.id===neutralModelId(id));}
export function contactsOn(model: Model, side: Side) { return model.contacts.filter(contact => contact.side === side); }
export function clamp(value: number, min: number, max: number) { return Math.min(max, Math.max(min, value)); }
export function uid() { return globalThis.crypto?.randomUUID?.()??`id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`; }
export function editorLayers():Layer[]{
  return [['base','Автоматика'],['din-case','Щит'],['din-ducts','Кабельные каналы'],['din-wires','Провода']]
    .map(([id,name])=>({...defaultLayer,id,name}));
}
export function mountLayer(kind:MountKind){return kind==='duct'?'din-ducts':'din-case';}
export function blankProject(title = 'Новый щит', layout?: Project['layout']): Project {
  return { format: 'panel-workbench', version: 4, title, customFigures:[], devices: [], wires: [], layers:editorLayers(),guides:[], ...(layout && { layout }) };
}
export function validateCabinet(raw:unknown):CabinetConfig{
  if(!isRecord(raw))throw new Error('Некорректные параметры шкафа.');
  const name=typeof raw.name==='string'?raw.name.trim():'';
  if(!name||name.length>100)throw new Error('Укажите наименование шкафа (до 100 символов).');
  if(!inRange(raw.width,100,5000)||!inRange(raw.height,100,5000)||!inRange(raw.depth,10,2000))throw new Error('Размеры шкафа должны быть в пределах: ширина и высота 100–5000 мм, глубина 10–2000 мм.');
  if(!['din','panel','combined'].includes(String(raw.mount)))throw new Error('Неизвестный тип монтажа.');
  return {name,width:Math.round(raw.width*10)/10,height:Math.round(raw.height*10)/10,depth:Math.round(raw.depth*10)/10,mount:raw.mount as CabinetMount};
}
export function newCabinetProject(raw:unknown,base?:Project):Project{
  const cabinet=validateCabinet(raw);
  return {...blankProject(cabinet.name,'cabinet'),customFigures:base?.customFigures??[],...(base?.wireDefaults?{wireDefaults:base.wireDefaults}:{}),cabinet};
}
/** Оборудование, вышедшее за внешние габариты после уменьшения корпуса. */
export function cabinetOverflow(project:Project,cabinet:CabinetConfig=project.cabinet??defaultCabinet):Device[]{
  return project.devices.filter(d=>{const model=deviceModel(d);return !!model&&(d.x< -1e-6||d.y< -1e-6||d.x+model.width>cabinet.width+1e-6||d.y+model.height>cabinet.height+1e-6);});
}
/** Меняет только параметры корпуса: фигуры, провода и их ID остаются прежними. */
export function changeCabinet(project:Project,raw:unknown):{project:Project;outside:Device[]}{
  if(project.layout!=='cabinet'||!project.cabinet)throw new Error('В проекте нет шкафа с размерами.');
  const cabinet=validateCabinet(raw),title=project.title===project.cabinet.name?cabinet.name:project.title;
  const next={...project,cabinet,title};
  return {project:next,outside:cabinetOverflow(next)};
}

// --- Монтажные панели и отдельные DIN-рейки -------------------------------
// Панель и рейка — фоновые элементы проекта, а не каталожные фигуры: они не
// занимают DIN-слоты, не попадают в ведомость и не меняют IDs оборудования.
export function projectMounts(project:Project):MountElement[]{return project.mounts??[];}
const roundMm=(value:number)=>Math.round(value*10)/10;
function assertMountBounds(project:Project,mount:MountElement){
  if(mount.x< -FREE_LIMIT||mount.y< -FREE_LIMIT||mount.x+mount.width>FREE_LIMIT||mount.y+mount.height>FREE_LIMIT)throw new Error('Монтажный элемент выходит за границы холста.');
  const board=projectEnclosure(project);
  if(!board.free&&(mount.x<0||mount.y<0||mount.x+mount.width>board.width||mount.y+mount.height>board.height))throw new Error('Монтажный элемент выходит за монтажное поле.');
}
export function validateMount(raw:unknown):MountElement{
  if(!isRecord(raw)||!['panel','rail','duct'].includes(String(raw.kind)))throw new Error('Неизвестный тип монтажного элемента.');
  const kind=String(raw.kind) as MountKind,name=typeof raw.name==='string'?raw.name.trim():'';
  if(!name||name.length>100)throw new Error('Укажите наименование монтажного элемента (до 100 символов).');
  if(!inRange(raw.x,-FREE_LIMIT,FREE_LIMIT)||!inRange(raw.y,-FREE_LIMIT,FREE_LIMIT)||!inRange(raw.width,10,5000))throw new Error('Проверьте координаты и размеры монтажного элемента.');
  const height=kind==='rail'?RAIL_HEIGHT:raw.height;
  if(!inRange(height,10,5000))throw new Error('Проверьте высоту монтажного элемента.');
  return {id:safeId(raw.id)?String(raw.id):uid(),kind,name,x:roundMm(raw.x),y:roundMm(raw.y),width:roundMm(raw.width),height:roundMm(height)};
}
export function parseMount(raw:unknown):MountElement{
  if(!isRecord(raw)||!safeId(raw.id))throw new Error('Некорректный идентификатор монтажного элемента.');
  return validateMount(raw);
}
export function createMount(project:Project,raw:unknown):{project:Project;mount:MountElement}{
  const mount=validateMount(raw);
  if(projectMounts(project).some(m=>m.id===mount.id))throw new Error('Повтор идентификатора монтажного элемента.');
  assertMountBounds(project,mount);
  return {project:{...project,mounts:[...projectMounts(project),mount]},mount};
}
export function duplicateMount(project:Project,id:string):{project:Project;mount:MountElement}|undefined{
  const old=projectMounts(project).find(m=>m.id===id);if(!old)return;
  return createMount(project,{...old,id:uid(),name:(old.name+' (копия)').slice(0,100),x:old.x+20,y:old.y+20});
}
const insideMount=(mount:MountElement,x:number,y:number,width:number,height:number)=>x>=mount.x-1&&y>=mount.y-1&&x+width<=mount.x+mount.width+1&&y+height<=mount.y+mount.height+1;
const onRail=(mount:MountElement,x:number,y:number,width:number,height:number)=>x+width/2>=mount.x-2&&x+width/2<=mount.x+mount.width+2&&Math.abs(y+height/2-(mount.y+mount.height/2))<=Math.max(25,mount.height/2);
/** Оборудование монтажного элемента: явная привязка по ID, а для старых
 *  проектов — прежняя геометрическая проверка (без миграции файлов). */
export function mountAttachments(project:Project,mount:MountElement):Device[]{
  if(mount.kind==='duct')return [];
  return project.devices.filter(d=>{
    const model=deviceModel(d);if(!model)return false;
    if(d.mountId===mount.id)return true;
    if(d.mountId)return false;
    return mount.kind==='rail'?railMounted(model)&&onRail(mount,d.x,d.y,model.width,model.height)
      :!railMounted(model)&&insideMount(mount,d.x,d.y,model.width,model.height);
  });
}
export type DeviceMountKind='rail'|'panel'|'free';
export function deviceMountKind(project:Project,device:Device):DeviceMountKind{
  const model=deviceModel(device);if(!model)return 'free';
  const explicit=device.mountId?projectMounts(project).find(m=>m.id===device.mountId):undefined;
  if(explicit&&explicit.kind!=='duct')return explicit.kind;
  for(const mount of projectMounts(project))if(mount.kind!=='duct'&&mountAttachments(project,mount).some(d=>d.id===device.id))return mount.kind;
  return railMounted(model)&&projectEnclosure(project).rails.some(y=>Math.abs(device.y+model.height/2-y)<=3)?'rail':'free';
}
/** Явная привязка добавляемого или перемещаемого оборудования к element-у. */
export function bindDeviceMount(project:Project,device:Device):Device{
  const model=deviceModel(device);if(!model)return device;
  const mounts=projectMounts(project);
  const rail=railMounted(model)?mounts.find(m=>m.kind==='rail'&&onRail(m,device.x,device.y,model.width,model.height)):undefined;
  const panel=!railMounted(model)?mounts.find(m=>m.kind==='panel'&&insideMount(m,device.x,device.y,model.width,model.height)):undefined;
  const found=rail??panel;
  if(found?.id===device.mountId||(!found&&!device.mountId))return device;
  const next={...device};if(found)next.mountId=found.id;else delete next.mountId;return next;
}
/** Оборудование, вышедшее за границы элемента после уменьшения размеров.
 *  Оно не перемещается, не удаляется и не отключается. */
export function mountOverflow(project:Project,mount:MountElement):Device[]{
  return mountAttachments(project,mount).filter(d=>{const model=deviceModel(d)!;return d.x<mount.x-1e-6||d.x+model.width>mount.x+mount.width+1e-6||(mount.kind==='panel'&&(d.y<mount.y-1e-6||d.y+model.height>mount.y+mount.height+1e-6));});
}
export function changeMount(project:Project,id:string,raw:unknown,moveAttached=true):{project:Project;overflow:Device[]}{
  const old=projectMounts(project).find(m=>m.id===id);
  if(!old)throw new Error('Монтажный элемент не найден.');
  const patch=isRecord(raw)?{...raw,id,kind:old.kind}:raw;
  const mount=validateMount(patch);
  if(mount.id!==id)throw new Error('Идентификатор монтажного элемента неизменён.');
  assertMountBounds(project,mount);
  const dx=mount.x-old.x,dy=mount.y-old.y;
  const attached=moveAttached&&(dx||dy)?mountAttachments(project,old):[];
  const attachedIds=new Set(attached.map(d=>d.id));
  if(attached.some(d=>layerFlag(project,d.layerId,'locked'))||project.wires.some(w=>(attachedIds.has(w.from.device)||attachedIds.has(w.to.device))&&layerFlag(project,w.layerId,'locked')))throw new Error('На монтажном элементе есть заблокированное оборудование или провода.');
  const board=projectEnclosure(project);
  const devices=project.devices.map(d=>attachedIds.has(d.id)?{...d,x:d.x+dx,y:d.y+dy,...(d.mountId===id?{}:{mountId:id})}:d);
  for(const d of devices){
    if(!attachedIds.has(d.id))continue;
    const model=deviceModel(d)!;
    if(!deviceFits(d,model,devices,d.id)||d.x< -FREE_LIMIT||d.y< -FREE_LIMIT||d.x+model.width>FREE_LIMIT||d.y+model.height>FREE_LIMIT||(!board.free&&(d.x<0||d.y<0||d.x+model.width>board.width||d.y+model.height>board.height)))throw new Error('Оборудование не помещается после перемещения монтажного элемента.');
  }
  const wires=project.wires.map(w=>{
    if(!attachedIds.has(w.from.device)||!attachedIds.has(w.to.device))return w;
    return {...w,...(w.waypoints?{waypoints:w.waypoints.map(p=>({x:p.x+dx,y:p.y+dy}))}:{}),...(w.sourceRoute?{sourceRoute:w.sourceRoute.map(p=>({x:p.x+dx,y:p.y+dy}))}:{})};
  });
  const next={...project,mounts:projectMounts(project).map(m=>m.id===id?mount:m),devices,wires};
  return {project:next,overflow:mountOverflow(next,mount)};
}
export function moveMount(project:Project,id:string,position:Point,moveAttached=true){const old=projectMounts(project).find(m=>m.id===id);if(!old)throw new Error('Монтажный элемент не найден.');return changeMount(project,id,{...old,x:position.x,y:position.y},moveAttached);}
export function removeMount(project:Project,id:string):{project:Project;attached:Device[]}{
  const mount=projectMounts(project).find(m=>m.id===id);if(!mount)throw new Error('Монтажный элемент не найден.');
  const attached=mountAttachments(project,mount);
  const devices=project.devices.map(d=>{if(d.mountId!==id)return d;const next={...d};delete next.mountId;return next;});
  return {project:{...project,mounts:projectMounts(project).filter(m=>m.id!==id),devices},attached};
}
export function exampleProject(): Project {
  return {
    ...blankProject('Квартирный щит'),
    devices: [
      { id: 'demo-1', model: 'visio-1-8184', label: 'QF1', notes: 'Ввод', x: 102, y: 33.5 },
      { id: 'demo-2', model: 'visio-1-8414', label: 'QF2', notes: 'Освещение', x: 210, y: 115.5 },
    ],
    wires: [{ id: 'demo-wire', layerId:'din-wires', index:1, from: { device: 'demo-1', side: 'bottom', pole: 1 }, to: { device: 'demo-2', side: 'top', pole: 0 }, color: wireColors[0].value, section: 1.5 }],
  };
}
export function clampFreePoint(point: Point, model: Model, maxX: number, maxY: number, board?: Enclosure): Point {
  const marginX = Math.min(3, maxX / 2);
  const marginY = Math.min(4, maxY / 2);
  const x = clamp(Math.round(point.x * 10) / 10, marginX, maxX - marginX);
  const y = clamp(Math.round(point.y * 10) / 10, marginY, maxY - marginY);
  const frames = (board?.panelParts ?? []).filter(part => part.kind === 'frame'
    && part.width + 0.001 >= model.width && part.height + 0.001 >= model.height);
  if (!frames.length) return { x, y };
  // Свободная установка не должна уезжать в зазор между рамами монтажного поля.
  const distance = (part: PanelPart) => part.x <= point.x && point.x <= part.x + part.width
    && part.y <= point.y && point.y <= part.y + part.height
    ? 0 : Math.hypot(point.x + model.width / 2 - (part.x + part.width / 2), point.y + model.height / 2 - (part.y + part.height / 2));
  const frame = frames.reduce((best, part) => distance(part) < distance(best) ? part : best);
  return {
    x: clamp(x, frame.x, frame.x + frame.width - model.width),
    y: clamp(y, frame.y, frame.y + frame.height - model.height),
  };
}
/** Монтируется на DIN-рейку: явный din для графики, остальные фигуры — да.
 *  Та же проверка используется в deviceFits(), поэтому прилипание и занятость
 *  слота не могут расходиться (включая явный din:false). */
export function railMounted(model: Model): boolean {
  if (typeof model.din === 'boolean') return model.din;
  return !model.graphic;
}
/** Устройства, занимающие место на рейке/полке. Скрытый слой не освобождает
 *  место: иначе аппарат «проваливается» в занятый слот и при показе слоя
 *  оказывается поверх соседа. */
export function occupancyDevices(project: Project, exceptIds: string[] = []): Device[] {
  if (!exceptIds.length) return project.devices;
  const skip = new Set(exceptIds);
  return project.devices.filter(d => !skip.has(d.id));
}
/** Смещение группы при перетаскивании: ведущее устройство прилипает по тем же
 *  правилам, что и одиночное, а остальные сдвигаются на тот же вектор. */
export function snapGroupDelta(position: Point, leader: Device, model: Model, board: Enclosure, others: Device[] = []): Point {
  const snapped = positionDevice(position, model, true, board, others);
  if (!snapped) return { x: position.x - leader.x, y: position.y - leader.y };
  return { x: snapped.x - leader.x, y: snapped.y - leader.y };
}
/** Место на DIN-рейке щита: x по модульной сетке (шаг = ширина модуля), y по центру рейки.
 *  Если точка занята — ищется ближайший свободный модуль на той же рейке.
 *  `others` — аппараты щита без перемещаемого устройства. */
export function panelRailSlot(point: Point, model: Model, board: Enclosure, others: Device[] = []): Point | undefined {
  const pitch = board.pitch > 0 ? board.pitch : 1;
  const center = (part: PanelPart) => part.y + part.height / 2;
  const rails = (board.panelParts ?? []).filter(part => part.kind === 'rail'
    && part.width + 0.001 >= model.width
    && center(part) >= model.height / 2 - 0.001
    && center(part) <= board.height - model.height / 2 + 0.001);
  if (!rails.length) return;
  let rail = rails[0];
  let nearest = Number.POSITIVE_INFINITY;
  for (const part of rails) {
    const distance = Math.hypot(point.x + model.width / 2 - (part.x + part.width / 2), point.y + model.height / 2 - center(part));
    if (distance < nearest) { nearest = distance; rail = part; }
  }
  const slots = Math.floor((rail.width - model.width) / pitch + 1e-9);
  const y = clamp(center(rail) - model.height / 2, 0, board.height - model.height);
  const at = (index: number): Point => ({ x: rail.x + clamp(index, 0, slots) * pitch, y });
  const target = clamp(Math.round((point.x - rail.x) / pitch), 0, slots);
  if (!others.length || deviceFits(at(target), model, others)) return at(target);
  for (let offset = 1; offset <= slots; offset += 1) {
    for (const index of [target - offset, target + offset]) {
      if (index < 0 || index > slots) continue;
      if (deviceFits(at(index), model, others)) return at(index);
    }
  }
  // Полная рейка: занятую позицию не возвращаем, вызывающий переходит
  // к свободной установке так же, как при перетаскивании без привязки.
  return undefined;
}
export function positionDevice(point: Point, model: Model, snap: boolean, board: Enclosure, others: Device[] = []): Point | undefined {
  if(board.free)return {x:clamp(Math.round(point.x*10)/10,-FREE_LIMIT,FREE_LIMIT-model.width),y:clamp(Math.round(point.y*10)/10,-FREE_LIMIT,FREE_LIMIT-model.height)};
  const maxX = board.width - model.width;
  const maxY = board.height - model.height;
  if (maxX < 0 || maxY < 0) return;
  const step = board.pitch / 2;
  if (board.panelParts) {
    const slot = snap && railMounted(model) ? panelRailSlot(point, model, board, others) : undefined;
    return slot ?? clampFreePoint(point, model, maxX, maxY, board);
  }
  const rail = snap && !model.graphic && maxX >= board.left * 2 ? board.rails
    .filter(y => y >= model.height / 2 && y <= board.height - model.height / 2)
    .sort((a, b) => Math.abs(a - point.y - model.height / 2) - Math.abs(b - point.y - model.height / 2))[0] : undefined;
  if (rail !== undefined) {
    const x = board.left + Math.round((point.x - board.left) / step) * step;
    return { x: clamp(x, board.left, board.left + Math.floor((maxX - board.left * 2) / step) * step), y: rail - model.height / 2 };
  }
  return clampFreePoint(point, model, maxX, maxY);
}
export function guideSnap(point:Point, guides:Guide[],distance:number|{x:number;y:number}=5):Point { const p={...point};for(const axis of ['x','y'] as const){const g=guides.filter(g=>g.axis===axis).sort((a,b)=>Math.abs(a.position-p[axis])-Math.abs(b.position-p[axis]))[0];if(g&&(typeof distance==='number'?distance:distance[axis])>0&&Math.abs(g.position-p[axis])<=(typeof distance==='number'?distance:distance[axis]))p[axis]=g.position;}return p;}
export function mechanicalSnap(point:Point,model:Model,devices:Device[],except?:string,distance=5):Point {let best=distance;let result=point;const compatible=(a:string,b:string)=>!!a&&a===b;const consider=(x:number,y:number)=>{const d=Math.hypot(x-point.x,y-point.y);if(d<=best){best=d;result={x,y};}};for(const other of devices){if(other.id===except)continue;const om=getModel(other.model);if(!om)continue;for(const a of model.snapPoints??[]){for(const b of om.snapPoints??[])if(compatible(a.compatibility,b.compatibility))consider(other.x+b.x-a.x,other.y+b.y-a.y);for(const b of om.snapLines??[]){if(!compatible(a.compatibility,b.compatibility))continue;const q=b.axis==='x'?point.y+a.y-other.y:point.x+a.x-other.x;if(q<b.from||q>b.to)continue;if(b.axis==='x')consider(other.x+b.position-a.x,point.y);else consider(point.x,other.y+b.position-a.y);}}}return result;}
export function edgeSnap(point:Point,model:Model,devices:Device[],board:Enclosure,except?:string,distance=10):Point{
 if(model.graphic)return point;
 const candidates:Point[]=[];
 for(const d of devices){if(d.id===except)continue;const m=getModel(d.model);if(!m||m.graphic)continue;
 const overlapY=point.y<d.y+m.height&&point.y+model.height>d.y;
 const overlapX=point.x<d.x+m.width&&point.x+model.width>d.x;
 if(overlapY){for(const x of [d.x+m.width,d.x-model.width]){candidates.push({x,y:point.y});if(board.free&&Math.abs(point.y-d.y)<=distance)candidates.push({x,y:d.y});}}
 if(overlapX&&board.free){for(const y of [d.y+m.height,d.y-model.height]){candidates.push({x:point.x,y});if(Math.abs(point.x-d.x)<=distance)candidates.push({x:d.x,y});}}
 }
 const valid=candidates.filter(p=>Math.hypot(p.x-point.x,p.y-point.y)<=distance&&deviceFits(p,model,devices,except)&&(board.free?Math.abs(p.x)<=FREE_LIMIT&&Math.abs(p.y)<=FREE_LIMIT&&p.x+model.width<=FREE_LIMIT&&p.y+model.height<=FREE_LIMIT:p.x>=0&&p.y>=0&&p.x+model.width<=board.width&&p.y+model.height<=board.height));
 return valid.sort((a,b)=>Math.hypot(a.x-point.x,a.y-point.y)-Math.hypot(b.x-point.x,b.y-point.y))[0]??point;
}
export function deviceFits(position: Point, model: Model, devices: Device[], except?: string) {
  // Занимает слот ровно то, что монтируется на рейку по railMounted().
  // Остальная графика (рамы, шины, гребёнки) — накладка.
  const occupies = (item: Model) => railMounted(item);
  if (!occupies(model)) return true;
  return !devices.some(device => {
    if (device.id === except) return false;
    const placed = deviceModel(device)!;
    return occupies(placed) && position.x < device.x + placed.width - 0.001 && device.x < position.x + model.width - 0.001 &&
      position.y < device.y + placed.height - 0.001 && device.y < position.y + model.height - 0.001;
  });
}
export function findSlot(model: Model, devices: Device[], board: Enclosure): Point | undefined {
  if(board.free){for(let y=0;y<10000;y+=90)for(let x=0;x<10000;x+=18)if(deviceFits({x,y},model,devices))return {x,y};return;}
  if(board.panelParts&&railMounted(model)){for(const rail of board.panelParts.filter(p=>p.kind==='rail')){const y=rail.y+rail.height/2-model.height/2;if(y<-1e-9||y+model.height>board.height+1e-9)continue;for(let x=rail.x;x+model.width<=rail.x+rail.width+0.001;x+=board.pitch){const point={x,y};if(deviceFits(point,model,devices))return point;}}/* Рейка не подошла — та же свободная установка, что и при перетаскивании. */}
  const maxX = board.width - model.width;
  const maxY = board.height - model.height;
  if (maxX < 0 || maxY < 0) return;
  if (model.graphic) return positionDevice({ x: Math.min(maxX / 2, 30), y: Math.min(maxY / 2, 30) }, model, false, board);
  const step = board.pitch / 2;
  const rails = board.rails.map(y => y - model.height / 2).filter(y => y >= 0 && y <= maxY);
  if (rails.length && maxX >= board.left * 2) {
    for (const y of rails) {
      for (let x = board.left; x <= maxX - board.left; x += step) {
        const point = clampFreePoint({ x, y }, model, maxX, maxY, board);
        if (deviceFits(point, model, devices)) return point;
      }
    }
    return;
  }
  const left = Math.min(board.left, maxX / 2);
  const top = Math.min(4, maxY / 2);
  for (let y = top; y <= maxY - top; y += step) {
    for (let x = left; x <= maxX - left; x += step) {
      const point = clampFreePoint({ x, y }, model, maxX, maxY, board);
      if (deviceFits(point, model, devices)) return point;
    }
  }
}
function endpointContact(device: Device, endpoint: Endpoint) {
  const model=deviceModel(device)!; return endpoint.contactId ? model.contacts.find(c=>c.id===endpoint.contactId)??contactsOn(model,endpoint.side)[endpoint.pole] : contactsOn(model,endpoint.side)[endpoint.pole];
}
export function resolvePhaseColor(devices:Device[],from:Endpoint,to:Endpoint,draft:WireDraft,wires:Wire[]=[]):string{
 if(draft.style.kind!=='power'||draft.style.phaseMode==='manual')return draft.color;
 if(draft.style.phaseMode!=='auto')return draft.phaseColors[draft.style.phaseMode];
 const phase=(end:Endpoint):Phase|undefined=>{const d=devices.find(x=>x.id===end.device);if(!d)return;const name=endpointContact(d,end)?.name.trim().toUpperCase();const match=name?.match(/^(L[123]|PE)(?:[ _-](?:IN|OUT))?$|^(N)(?:[12]|[ _-](?:IN|OUT))?$/);return (match?.[1]??match?.[2]) as Phase|undefined;};
 const found=new Set<Phase>();const queue=[from,to];const visited=new Set<string>();while(queue.length){const e=queue.pop()!,key=e.device+':'+e.side+':'+e.pole;if(visited.has(key))continue;visited.add(key);const p=phase(e);if(p)found.add(p);for(const w of wires){if(wireStyle(w).kind!=='power'||wireStyle(w).phaseMode==='manual')continue;const other=equalEndpoint(w.from,e)?w.to:equalEndpoint(w.to,e)?w.from:undefined;if(!other)continue;const mode=wireStyle(w).phaseMode;if(mode!=='auto'&&mode!=='manual')found.add(mode);queue.push(other);}}return found.size===1?draft.phaseColors[[...found][0]]:draft.color;
}
export function contactPoint(devices: Device[], endpoint: Endpoint): Point {
  const device = devices.find(item => item.id === endpoint.device)!;
  const contact = endpointContact(device, endpoint);
  return { x: device.x + contact.x, y: device.y + contact.y };
}
export function endpointName(devices: Device[], endpoint: Endpoint) {
  const device = devices.find(item => item.id === endpoint.device)!;
  return `${device.label || deviceModel(device)!.name}:${endpointContact(device, endpoint).name}`;
}
export function equalEndpoint(a: Endpoint, b: Endpoint) { return a.device === b.device && a.side === b.side && a.pole === b.pole; }
/** Ближайший контакт аппарата к точке — цель для переноса конца жилы перетаскиванием. */
export const END_SNAP_RADIUS = 8;
export function findEndpointAt(devices: Device[], point: Point, radius: number): Endpoint | undefined {
  let best: { endpoint: Endpoint; distance: number } | undefined;
  for (const device of devices) {
    const model = deviceModel(device);
    if (!model) continue;
    for (const side of ['top', 'bottom'] as const) {
      contactsOn(model, side).forEach((contact, pole) => {
        const spot = { x: device.x + contact.x, y: device.y + contact.y };
        const distance = Math.hypot(spot.x - point.x, spot.y - point.y);
        if (distance > radius || (best && distance >= best.distance)) return;
        best = { endpoint: { device: device.id, side, pole, contactId: contactId(model, side, pole) }, distance };
      });
    }
  }
  return best?.endpoint;
}
/** Перенос конца жилы на найденный контакт: сохраняет ID, маркировку и точки трассы,
 *  сбрасывает импортированную трассу, чтобы маршрут пересчитался под новый контакт. */
export function retargetWire(wire: Wire, end: 'start' | 'end', target: Endpoint, wires: Wire[], devices?: Device[]): { wire: Wire } | { error: string } {
  const other = end === 'start' ? wire.to : wire.from;
  const current = end === 'start' ? wire.from : wire.to;
  if (equalEndpoint(current, target)) return { wire };
  if (equalEndpoint(other, target)) return { error: 'Начало и конец жилы должны различаться.' };
  const duplicate = wires.some(w => w.id !== wire.id && ((equalEndpoint(w.from, target) && equalEndpoint(w.to, other)) || (equalEndpoint(w.from, other) && equalEndpoint(w.to, target))));
  if (duplicate) return { error: 'Между этими контактами уже есть провод.' };
  // Устаревает только подпись перенесённого конца: маркировка второго контакта
  // остаётся достоверной и не должна теряться.
  const stale = wire.sourceEndLabels && {
    start: end === 'start' ? '' : wire.sourceEndLabels.start,
    end: end === 'end' ? '' : wire.sourceEndLabels.end,
  };
  const sourceEndLabels = stale && (stale.start || stale.end) ? stale : undefined;
  const next:Wire={...wire,[end==='start'?'from':'to']:target,sourceRoute:undefined,sourceEndLabels};
  // The bend at the end of a vertical lead follows its terminal, not the old contact.
  if(devices&&wire.waypoints?.length){
    const oldX=terminalGeometry(devices,wire,end,wires).x;
    const newX=terminalGeometry(devices,next,end,wires.map(w=>w.id===wire.id?next:w)).x;
    const bends=wire.waypoints.slice();
    const step=end==='start'?1:-1;
    for(let i=step===1?0:bends.length-1;i>=0&&i<bends.length;i+=step){
      if(Math.abs(bends[i].x-oldX)>0.1)break;
      bends[i]={...bends[i],x:newX};
    }
    next.waypoints=compactPoints(bends);
  }
  return {wire:next};
}
export function terminalGeometry(devices:Device[],wire:Wire,end:'start'|'end',wires:Wire[]=[]){
 const endpoint=end==='start'?wire.from:wire.to,p=contactPoint(devices,endpoint),dir=endpoint.side==='top'?-1:1,group=sharedFerrule(wires,wire,end),offset=terminalOffset(wires,wire,endpoint),has=ferrulePresent(wire,end);
 const width=group?.width??Math.max(2,Math.min(5,Math.sqrt(ferruleSize(wire))*1.45));const split=group?6:offset?1.1:0;const x=p.x+offset;const collarStart=group?0.8:offset?2.5:0.8;const collarX=group?p.x:x;const collarLength=has?5.2:0;
 const s=wireStyle(wire),label=wireLabel(devices,wire,wires,end),markLength=label?Math.min(70,Math.max(s.markWidth*1.5,label.length*s.markWidth*.46+2)):0,markStart=Math.max(split+1,has?collarStart+collarLength:0)+(end==='start'?s.startOffset:s.endOffset);const lead=Math.max(7,markStart+markLength+Math.max(2,s.rounding/3.78),collarStart+collarLength+2.5,split+4);const points=[p,{x:p.x,y:p.y+dir*split},{x,y:p.y+dir*split},{x,y:p.y+dir*lead}].filter((v,i,a)=>!i||v.x!==a[i-1].x||v.y!==a[i-1].y);
 return {points,tip:p,dir,x,lead,markStart,markLength,pinStart:group?0:split,collarX,collarStart,collarLength,width,group,has,owner:has&&(!group||group.owner===wire.id)};
}
export function wireMarkGeometry(devices:Device[],wire:Wire,end:'start'|'end',wires:Wire[]=[]){const g=terminalGeometry(devices,wire,end,wires);return {point:{x:g.x,y:g.tip.y+g.dir*(g.markStart+g.markLength/2)},angle:90,length:g.markLength};}
export function wireLane(wire:Wire,wires:Wire[],oneSided=false):number{const siblings=wires.filter(w=>!w.waypoints?.length&&(wire.bundle?w.bundle?.name===wire.bundle.name&&w.bundle?.axis===wire.bundle.axis:!w.bundle&&!w.avoidObstacles&&((w.from.device===wire.from.device&&w.to.device===wire.to.device&&w.from.side===wire.from.side&&w.to.side===wire.to.side)||(w.from.device===wire.to.device&&w.to.device===wire.from.device&&w.from.side===wire.to.side&&w.to.side===wire.from.side)))).sort((a,b)=>(a.index??0)-(b.index??0)||a.id.localeCompare(b.id));const i=siblings.findIndex(w=>w.id===wire.id);return i<0?0:(oneSided?i:i-(siblings.length-1)/2)*Math.max(wireStyle(wire).laneSpacing,...siblings.map(w=>wireStyle(w).laneSpacing));}
export function snapWireAxis(value:number,targets:number[],tolerance:number){
 let best=value,distance=Infinity;
 for(const target of targets){
   const gap=Math.abs(value-target);
   if(gap<=tolerance&&gap<distance){best=target;distance=gap;}
 }
 return best;
}
export function shiftWireSegment(points:Point[],index:number,delta:number,startCount:number,endCount:number,tolerance=0):Point[]{
 const a=points[index],b=points[index+1];
 if(!a||!b||index<startCount-1||index+1>points.length-endCount)return [];
 if(a.x!==b.x&&a.y!==b.y)return points.slice(startCount,points.length-endCount);
 const axis=a.x===b.x?'x':'y';
 // Snap only to adjacent bends or fixed exits, never to unrelated wires.
 const before=points[Math.max(startCount-1,index-1)];
 const after=points[Math.min(points.length-endCount,index+2)];
 const value=snapWireAxis(clamp(a[axis]+delta,-FREE_LIMIT,FREE_LIMIT),[before[axis],after[axis]],tolerance);
 // Keep the two terminal exits fixed. Replace both bends of the moving span.
 const first=startCount-1,last=points.length-endCount;
 const path=[...points.slice(first,Math.max(first+1,index)),
   {...a,[axis]:value},{...b,[axis]:value},
   ...points.slice(Math.min(index+2,last),last+1)];
 const clean:Point[]=[];
 for(const p of path){
   while(clean.length>=2){
     const u=clean[clean.length-2],v=clean[clean.length-1];
     if(!(u.x===v.x&&v.x===p.x||u.y===v.y&&v.y===p.y))break;
     clean.pop();
   }
   const prev=clean.at(-1);
   if(!prev||prev.x!==p.x||prev.y!==p.y)clean.push(p);
 }
 // An empty waypoint list would re-enable automatic routing on a straight run.
 return clean.length<=2 ? [clean[0]] : clean.slice(1,-1);
}
function orthogonal(a:Point,b:Point):Point[]{return [a,{x:b.x,y:a.y},b];}
function compactPoints(p:Point[]){return p.filter((v,i,a)=>!i||v.x!==a[i-1].x||v.y!==a[i-1].y);}
type RouteRect={x:number;y:number;width:number;height:number};
type RouteSegment={a:Point;b:Point};
const segmentsOf=(p:Point[]):RouteSegment[]=>p.slice(1).map((b,i)=>({a:p[i],b}));
export function segmentClear(p:Point,q:Point,rects:RouteRect[]):boolean{
 return !rects.some(r=>{const left=r.x,right=r.x+r.width,top=r.y,bottom=r.y+r.height;return p.x===q.x?p.x>left&&p.x<right&&Math.min(p.y,q.y)<bottom&&Math.max(p.y,q.y)>top:p.y===q.y&&p.y>top&&p.y<bottom&&Math.min(p.x,q.x)<right&&Math.max(p.x,q.x)>left;});
}
function trafficCost(p:Point,q:Point,traffic:RouteSegment[],spacing:number){
 const axis=p.x===q.x?'y':'x',other=axis==='x'?'y':'x',lo=Math.min(p[axis],q[axis]),hi=Math.max(p[axis],q[axis]);let cost=0;
 for(const {a,b} of traffic){const parallel=a[other]===b[other];if(parallel){const overlap=Math.min(hi,Math.max(a[axis],b[axis]))-Math.max(lo,Math.min(a[axis],b[axis]));const distance=Math.abs(p[other]-a[other]);if(overlap>0&&distance<spacing)cost+=overlap*(distance<.01?4:1.6*(1-distance/spacing));}else if(a[axis]>lo&&a[axis]<hi&&p[other]>Math.min(a[other],b[other])&&p[other]<Math.max(a[other],b[other]))cost+=8;}
 return cost;
}
function simplifyRoute(points:Point[]){const p=compactPoints(points);return p.filter((v,i)=>i===0||i===p.length-1||!((v.x===p[i-1].x&&v.x===p[i+1].x)||(v.y===p[i-1].y&&v.y===p[i+1].y)));}
export function avoidRectangles(a:Point,b:Point,rects:RouteRect[],traffic:RouteSegment[]=[],spacing=4):Point[]{
 // Sparse orthogonal coordinate graph. Try inexpensive channels before searching a maze.
 const minX=Math.min(a.x,b.x),maxX=Math.max(a.x,b.x),minY=Math.min(a.y,b.y),maxY=Math.max(a.y,b.y);
 const xs=new Set([a.x,b.x,(a.x+b.x)/2]),ys=new Set([a.y,b.y,(a.y+b.y)/2]);
 for(const r of rects){xs.add(r.x);xs.add(r.x+r.width);ys.add(r.y);ys.add(r.y+r.height);}
 for(const {a:p,b:q} of traffic){if(p.x===q.x&&p.x>=minX-40&&p.x<=maxX+40){xs.add(p.x-spacing);xs.add(p.x+spacing);}if(p.y===q.y&&p.y>=minY-40&&p.y<=maxY+40){ys.add(p.y-spacing);ys.add(p.y+spacing);}}
 const xx=[...xs].sort((a,b)=>a-b),yy=[...ys].sort((a,b)=>a-b);
 const score=(p:Point[])=>routeLength(p)+Math.max(0,simplifyRoute(p).length-2)*5+segmentsOf(p).reduce((sum,{a,b})=>sum+trafficCost(a,b,traffic,spacing),0);
 const candidates=[orthogonal(a,b),[a,{x:a.x,y:b.y},b],...xx.map(x=>[a,{x,y:a.y},{x,y:b.y},b]),...yy.map(y=>[a,{x:a.x,y},{x:b.x,y},b])];
 let best:Point[]|undefined,bestCost=Infinity;for(const p of candidates){if(!segmentsOf(p).every(({a,b})=>segmentClear(a,b,rects)))continue;const c=score(p);if(c<bestCost){best=p;bestCost=c;}}
 if(best&&bestCost<=Math.abs(a.x-b.x)+Math.abs(a.y-b.y)+10)return simplifyRoute(best);
 // A* state includes incoming direction, so turns have a stable cost.
 const nx=xx.length,ny=yy.length;if(nx*ny>50000)return simplifyRoute(best??orthogonal(a,b));
 const sx=xx.indexOf(a.x),sy=yy.indexOf(a.y),tx=xx.indexOf(b.x),ty=yy.indexOf(b.y);
 const state=(x:number,y:number,d:number)=>(y*nx+x)*3+d, decode=(k:number)=>({d:k%3,x:Math.floor(k/3)%nx,y:Math.floor(Math.floor(k/3)/nx)});
 const start=state(sx,sy,0),dist=new Map<number,number>([[start,0]]),prev=new Map<number,number>();
 const queue:[number,number,number][]=[];function push(v:[number,number,number]){queue.push(v);let i=queue.length-1;while(i){const parent=(i-1)>>1;if(queue[parent][0]<=v[0])break;queue[i]=queue[parent];i=parent;}queue[i]=v;}
 function pop(){const first=queue[0],last=queue.pop()!;if(queue.length){let i=0;while(i*2+1<queue.length){let j=i*2+1;if(j+1<queue.length&&queue[j+1][0]<queue[j][0])j++;if(queue[j][0]>=last[0])break;queue[i]=queue[j];i=j;}queue[i]=last;}return first;}
 push([Math.abs(a.x-b.x)+Math.abs(a.y-b.y),0,start]);
 let end:number|undefined,steps=0;while(queue.length&&steps++<12000){const [estimate,g,k]=pop();if(g!==dist.get(k)||estimate>=bestCost)continue;const {x,y,d}=decode(k);if(x===tx&&y===ty){end=k;bestCost=g;break;}
 const p={x:xx[x],y:yy[y]};for(const [dx,dy,dir] of [[1,0,1],[-1,0,1],[0,1,2],[0,-1,2]]){const u=x+dx,v=y+dy;if(u<0||u>=nx||v<0||v>=ny)continue;const q={x:xx[u],y:yy[v]};if(!segmentClear(p,q,rects))continue;const next=state(u,v,dir),ng=g+Math.abs(q.x-p.x)+Math.abs(q.y-p.y)+(d&&d!==dir?5:0)+trafficCost(p,q,traffic,spacing);if(ng>=(dist.get(next)??Infinity))continue;dist.set(next,ng);prev.set(next,k);push([ng+Math.abs(q.x-b.x)+Math.abs(q.y-b.y),ng,next]);}}
 if(end!==undefined){const points:Point[]=[];let k:number|undefined=end;while(k!==undefined){const {x,y}=decode(k);points.push({x:xx[x],y:yy[y]});k=prev.get(k);}return simplifyRoute(points.reverse());}
 return simplifyRoute(best??orthogonal(a,b));
}
function routeSingle(devices:Device[],wire:Wire,project?:Pick<Project,'wires'|'guides'>,traffic:RouteSegment[]=[]):Point[]{
 if(wire.sourceRoute&&wire.sourceRoute.length>=2){const p=wire.sourceRoute,a=contactPoint(devices,wire.from),b=contactPoint(devices,wire.to);if(Math.hypot(a.x-p[0].x,a.y-p[0].y)<.4&&Math.hypot(b.x-p.at(-1)!.x,b.y-p.at(-1)!.y)<.4)return p;}

 const s=wireStyle(wire),wires=project?.wires??[],start=terminalGeometry(devices,wire,'start',wires).points,finish=terminalGeometry(devices,wire,'end',wires).points.reverse(),a=start.at(-1)!,b=finish[0];
 const near=(axis:'x'|'y',target:number,range:number)=>project?.guides.filter(g=>g.axis===axis&&Math.abs(g.position-target)<=range).sort((a,b)=>Math.abs(a.position-target)-Math.abs(b.position-target))[0]?.position;
 let middle:Point[];
 if(wire.waypoints?.length){const anchors=[a,...wire.waypoints,b];middle=anchors.slice(1).flatMap((v,i)=>orthogonal(anchors[i],v));}
 else if(wire.bundle){const {axis}=wire.bundle,position=wire.bundle.position+wireLane(wire,wires);middle=axis==='x'?[a,{x:position,y:a.y},{x:position,y:b.y},b]:[a,{x:a.x,y:position},{x:b.x,y:position},b];}
 else if(wire.avoidObstacles){const obstacles=devices.filter(d=>d.id!==wire.from.device&&d.id!==wire.to.device&&!getModel(d.model)?.graphic).map(d=>{const m=deviceModel(d)!;return {x:d.x-3,y:d.y-3,width:m.width+6,height:m.height+6};});middle=avoidRectangles(a,b,obstacles,traffic,s.laneSpacing);}
 else{const x=s.guideX?near('x',(a.x+b.x)/2,s.guideDistanceX):undefined;if(wire.from.side===wire.to.side&&x===undefined){const lane=wireLane(wire,wires,true);const channel=wire.from.side==='top'?Math.min(a.y,b.y)-5-lane:Math.max(a.y,b.y)+5+lane;const y=s.guideY?near('y',channel,s.guideDistanceY)??channel:channel;middle=[a,{x:a.x,y},{x:b.x,y},b];}else{const k=(x??(a.x+b.x)/2)+wireLane(wire,wires),ya=s.guideY?near('y',a.y,s.guideDistanceY)??a.y:a.y,yb=s.guideY?near('y',b.y,s.guideDistanceY)??b.y:b.y;middle=[a,{x:a.x,y:ya},{x:k,y:ya},{x:k,y:yb},{x:b.x,y:yb},b];}}
 return compactPoints([...start,...middle,...finish]);
}
const routeCache=new WeakMap<object,{devices:Device[];guides:Guide[];wires:Wire[];signature:string;routes:Map<string,Point[]>}>();
export function wireRoute(devices:Device[],wire:Wire,project?:Pick<Project,'wires'|'guides'>):Point[]{
 if(wire.sourceRoute?.length||!project||!project.wires.includes(wire)||!wire.avoidObstacles||wire.waypoints?.length||wire.bundle)return routeSingle(devices,wire,project);
 const signature=JSON.stringify([devices.map(d=>[d.id,d.model,d.x,d.y,d.bus,d.cross,d.terminalPorts]),project.wires,project.guides]);
 let cache=routeCache.get(project);
 if(!cache||cache.devices!==devices||cache.guides!==project.guides||cache.wires!==project.wires||cache.signature!==signature){
  const routes=new Map<string,Point[]>(),traffic:RouteSegment[]=[];
  // Manual and explicit bundle paths are respected before automatic paths.
  const order=[...project.wires].sort((a,b)=>Number(!!a.avoidObstacles&&!a.waypoints?.length&&!a.bundle)-Number(!!b.avoidObstacles&&!b.waypoints?.length&&!b.bundle)||(a.index??0)-(b.index??0)||a.id.localeCompare(b.id));
  for(const w of order){const points=routeSingle(devices,w,project,traffic);routes.set(w.id,points);const start=terminalGeometry(devices,w,'start',project.wires).points.length,end=terminalGeometry(devices,w,'end',project.wires).points.length;traffic.push(...segmentsOf(points.slice(start-1,points.length-end+1)));}
  cache={devices,guides:project.guides,wires:project.wires,signature,routes};routeCache.set(project,cache);
 }
 return cache.routes.get(wire.id)??routeSingle(devices,wire,project);
}
export function routeConflicts(devices:Device[],wire:Wire,project?:Pick<Project,'wires'|'guides'>):number{
 const rects=devices.filter(d=>d.id!==wire.from.device&&d.id!==wire.to.device&&!getModel(d.model)?.graphic).map(d=>{const m=deviceModel(d)!;return {x:d.x,y:d.y,width:m.width,height:m.height};});
 return segmentsOf(wireRoute(devices,wire,project)).filter(({a,b})=>!segmentClear(a,b,rects)).length;
}
export function routeLength(points: Point[]) {
  return points.slice(1).reduce((sum, point, index) => sum + Math.hypot(point.x - points[index].x, point.y - points[index].y), 0);
}
export function corners(points: Point[],requestedRadius=4) {
  const distinct = points.filter((point, index) => !index || Math.hypot(point.x - points[index - 1].x, point.y - points[index - 1].y) > 0.001);
  return distinct.slice(1, -1).map((current, index) => {
    const before = distinct[index];
    const after = distinct[index + 2];
    const lenA = Math.hypot(before.x - current.x, before.y - current.y);
    const lenB = Math.hypot(after.x - current.x, after.y - current.y);
    const radius = Math.min(requestedRadius, lenA / 2, lenB / 2);
    const approach = (point: Point, length: number) => ({ x: current.x + (point.x - current.x) * radius / length, y: current.y + (point.y - current.y) * radius / length });
    return { before: approach(before, lenA), current, after: approach(after, lenB) };
  });
}
export function pathData(points: Point[],radius=4) {
  const a = points[0];
  const b = points.at(-1)!;
  return `M${a.x},${a.y}` + corners(points,radius).map(c => ` L${c.before.x},${c.before.y} Q${c.current.x},${c.current.y} ${c.after.x},${c.after.y}`).join('') + ` L${b.x},${b.y}`;
}

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const isCoordinate = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
function parseDevice(value: unknown, board: Enclosure, layers:Layer[], mounts:MountElement[]=[]): Device {
  if (!isRecord(value) || typeof value.id !== 'string' || typeof value.model !== 'string' || typeof value.label !== 'string' || typeof value.notes !== 'string' || !isCoordinate(value.x) || !isCoordinate(value.y)) throw new Error('В файле есть некорректный модуль.');
  const frame=value.frame===undefined?undefined:validateFrame(value.frame);const bus=value.bus===undefined?undefined:validateBus(value.bus);const cross=value.cross===undefined?undefined:validateCross(value.cross);if([frame,bus,cross].filter(Boolean).length>1)throw new Error('Фигура не может иметь несколько параметрических типов.');const base=getModel(value.model,value.id);if(cross&&(!base||!isCrossModel(base)))throw new Error('Параметры кросс-модуля применимы только к блоку шин.');if(bus&&(!base||!isBusModel(base)))throw new Error('Параметры шины применимы только к шинам и гребёнкам.');if(frame&&(!base?.graphic||base.contacts.length))throw new Error('Рама должна быть монтажной фигурой без электрических контактов.');const model=base&&frame?{...base,width:frame.width,height:frame.height}:base&&bus?{...base,width:bus.width,height:bus.height}:base&&cross?{...base,width:cross.width,height:cross.height}:base;
  if(!model)throw new Error('Модуль неизвестен или находится за пределами щита.');
  const outside=board.free||board.tolerant
    ? Math.abs(value.x)>FREE_LIMIT||Math.abs(value.y)>FREE_LIMIT||value.x+model.width>FREE_LIMIT||value.y+model.height>FREE_LIMIT
    : value.x < 0 || value.x + model.width > board.width + 0.001 || value.y < 0 || value.y + model.height > board.height + 0.001;
  if (outside) throw new Error('Модуль неизвестен или находится за пределами щита.');
  if(value.layerId!==undefined&&!layers.some(l=>l.id===value.layerId))throw new Error('Неизвестный слой модуля.');
  if(typeof value.mountId==='string'&&mounts.some(m=>m.id===value.mountId&&m.kind==='duct'))throw new Error('Оборудование не может быть привязано к кабельному каналу.');
  if(value.layoutGroup!==undefined&&!safeId(value.layoutGroup))throw Error('Некорректный идентификатор группы.');
  return { ...(typeof value.layoutGroup==='string'?{layoutGroup:value.layoutGroup}:{}),id: value.id, model: neutralModelId(value.model), layerId: typeof value.layerId==='string'?value.layerId:'base', label: value.label.slice(0, 40), notes: value.notes.slice(0, 250), x: value.x, y: value.y,...(frame?{frame}:{}),...(bus?{bus}:{}),...(cross?{cross}:{}),...(value.assembly!==undefined?{assembly:safeId(value.assembly)?String(value.assembly):(()=>{throw Error("Некорректный ID сборки")})()}: {}),...(typeof value.mountId==='string'?{mountId:value.mountId.slice(0,100)}:{}),...(value.terminalPorts!==undefined?{terminalPorts:base&&(!frame&&!bus&&!cross)&&terminalSkuRecord(base)?.kind==='terminal'?validateTerminalPorts(value.terminalPorts,base):(()=>{throw Error('Разметка контактов неприменима к этой фигуре.')})()}:{}),...(value.terminalExtras!==undefined?{terminalExtras:safeId(value.assembly)?validateTerminalExtras(value.terminalExtras):(()=>{throw Error('Аксессуары без сборки')})()}: {}) };
}
function parseEndpoint(value: unknown, devices: Map<string, Device>): Endpoint {
  if (!isRecord(value) || typeof value.device !== 'string' || (value.side !== 'top' && value.side !== 'bottom') || typeof value.pole !== 'number' || !Number.isInteger(value.pole)) throw new Error('В файле есть некорректный контакт.');
  const device = devices.get(value.device);
  if (!device || (typeof value.contactId!=='string'&&(value.pole < 0 || !contactsOn(deviceModel(device)!, value.side)[value.pole]))) throw new Error('Провод ссылается на отсутствующий контакт.');
  const model=deviceModel(device)!;if(typeof value.contactId==='string'){const contact=model.contacts.find(c=>c.id===value.contactId);if(!contact)throw new Error('Неизвестный идентификатор контакта.');return {device:value.device,side:contact.side,pole:contactsOn(model,contact.side).indexOf(contact),contactId:value.contactId};}const cid=contactId(model,value.side,value.pole);return { device: value.device, side: value.side, pole: value.pole,contactId:cid };
}
export function parseProject(text: string): Project {
  const source: unknown = JSON.parse(text);
  const previous= catalog.filter(m=>m.customId).map(m=>m);
  try { return parseProjectData(source); } finally {resetCatalog(previous);}
}
function parseProjectData(source:unknown):Project {
  if (!isRecord(source) || source.format !== 'panel-workbench' || (source.version !== 1 && source.version !== 2 && source.version !== 3 && source.version !== 4) || typeof source.title !== 'string' || !Array.isArray(source.devices) || !Array.isArray(source.wires)) throw new Error('Этот файл не является проектом «Щитовой» поддерживаемой версии.');
  if (source.devices.length > 2000 || source.wires.length > 10000) throw new Error('В файле слишком много элементов для этой версии.');
  if (source.layout !== undefined && source.layout !== 'glaydino' && source.layout !== 'expanded' && source.layout !== 'free' && source.layout !== 'panel' && source.layout !== 'cabinet') throw new Error('Неизвестный размер монтажного поля.');
  const project = blankProject(source.title.trim().toLowerCase()==='глядино'?'Монтажное поле':source.title.slice(0,100),source.layout==='glaydino'?'expanded':source.layout);
  if(source.version>=3){project.customFigures=stripEmbeddedDuplicates(validateLibrary(source.customFigures));setCustomFigures(project.customFigures);}else setCustomFigures([]);
  if(source.version>=2){if(!Array.isArray(source.layers)||!Array.isArray(source.guides)||source.layers.length>500||source.guides.length>1000)throw new Error('Некорректные слои или направляющие.');const layers=source.layers.map(l=>{if(!isRecord(l)||typeof l.id!=='string'||typeof l.name!=='string'||typeof l.hidden!=='boolean'||typeof l.locked!=='boolean'||typeof l.exclude!=='boolean'||(l.parentId!==undefined&&typeof l.parentId!=='string'))throw new Error('Некорректный слой.');return {id:l.id,name:l.name.slice(0,100),hidden:l.hidden,locked:l.locked,exclude:l.exclude,...(typeof l.parentId==='string'?{parentId:l.parentId}:{})};});if(!layers.some(l=>l.id==='base')||new Set(layers.map(l=>l.id)).size!==layers.length)throw new Error('Некорректные идентификаторы слоёв.');for(const l of layers){let id=l.parentId;const seen=new Set([l.id]);while(id){if(seen.has(id))throw new Error('Цикл слоёв.');seen.add(id);const p=layers.find(item=>item.id===id);if(!p)throw new Error('Неизвестный родитель слоя.');id=p.parentId;}}project.layers=layers;project.guides=source.guides.map(g=>{if(!isRecord(g)||typeof g.id!=='string'||(g.axis!=='x'&&g.axis!=='y')||!isCoordinate(g.position)||Math.abs(g.position)>FREE_LIMIT)throw new Error('Некорректная направляющая.');return {id:g.id,axis:g.axis,position:g.position};});if(new Set(project.guides.map(g=>g.id)).size!==project.guides.length)throw new Error('Повтор направляющей.');if(source.layout==='panel'){if(!isRecord(source.panel))throw new Error('Нет параметров щита.');const c=source.panel as unknown as PanelConfig;generatePanel(c);project.panel=c;}if(source.layout==='cabinet'){if(!isRecord(source.cabinet))throw new Error('Нет параметров шкафа.');project.cabinet=validateCabinet(source.cabinet);}}
  if(source.version===4&&source.wireDefaults!==undefined)project.wireDefaults=validateWireDraft(source.wireDefaults);
  if(source.mounts!==undefined){
    if(!Array.isArray(source.mounts)||source.mounts.length>200)throw new Error('Некорректный список монтажных элементов.');
    const mounts=source.mounts.map(parseMount);
    if(new Set(mounts.map(m=>m.id)).size!==mounts.length)throw new Error('Повтор идентификатора монтажного элемента.');
    project.mounts=mounts;
  }
  const board = projectEnclosure(project);
  const devices = source.devices.map(value => parseDevice(value, board, project.layers, project.mounts ?? []));
  if(source.version>=2){for(const d of devices)if(!deviceFits(d,deviceModel(d)!,devices,d.id))throw new Error('Модули перекрываются.');}
  const byId = new Map(devices.map(device => [device.id, device]));
  if (byId.size !== devices.length) throw new Error('В файле повторяются идентификаторы модулей.');
  const wires: Wire[] = source.wires.map(value => {
    if (!isRecord(value) || typeof value.id !== 'string' || typeof value.color !== 'string' || !wireColors.some(color => color.value === value.color) || typeof value.section !== 'number' || !sections.includes(value.section)) throw new Error('В файле есть некорректный провод.');
    const from = parseEndpoint(value.from, byId);
    const to = parseEndpoint(value.to, byId);
    if (equalEndpoint(from, to)) throw new Error('Оба конца провода подключены к одному контакту.');
    if(value.layerId!==undefined&&!project.layers.some(l=>l.id===value.layerId))throw new Error('Неизвестный слой провода.');if(value.index!==undefined&&(!Number.isInteger(value.index)||!inRange(value.index,1,1000000)))throw new Error('Некорректный индекс провода.');if(value.waypoints!==undefined&&(!Array.isArray(value.waypoints)||value.waypoints.length>100||!value.waypoints.every(p=>isRecord(p)&&inRange(p.x,-FREE_LIMIT,FREE_LIMIT)&&inRange(p.y,-FREE_LIMIT,FREE_LIMIT))))throw new Error('Некорректные точки маршрута.');if(value.bundle!==undefined&&(!isRecord(value.bundle)||typeof value.bundle.name!=='string'||!['x','y'].includes(String(value.bundle.axis))||!inRange(value.bundle.position,-FREE_LIMIT,FREE_LIMIT)))throw new Error('Некорректный жгут.');if(value.sourceRoute!==undefined&&(!Array.isArray(value.sourceRoute)||value.sourceRoute.length<2||value.sourceRoute.length>102||!value.sourceRoute.every((p,i,a)=>isRecord(p)&&inRange(p.x,-FREE_LIMIT,FREE_LIMIT)&&inRange(p.y,-FREE_LIMIT,FREE_LIMIT)&&(!i||p.x===a[i-1].x||p.y===a[i-1].y))))throw new Error('Некорректная исходная трасса Visio.');if(value.sourceEndLabels!==undefined&&(!isRecord(value.sourceEndLabels)||typeof value.sourceEndLabels.start!=='string'||typeof value.sourceEndLabels.end!=='string'||value.sourceEndLabels.start.length>100||value.sourceEndLabels.end.length>100))throw new Error('Некорректные исходные подписи Visio.');const extra={...(value.sourceEndLabels?{sourceEndLabels:value.sourceEndLabels as Wire['sourceEndLabels']}:{}),...(Array.isArray(value.sourceRoute)?{sourceRoute:value.sourceRoute as Point[]}:{}),...(Array.isArray(value.waypoints)?{waypoints:value.waypoints as Point[]}:{}),...(typeof value.avoidObstacles==='boolean'?{avoidObstacles:value.avoidObstacles}:{}),...(value.bundle?{bundle:value.bundle as Wire['bundle']}:{}),...(value.style!==undefined?{style:validateWireStyle(value.style)}:{}),...(typeof value.index==='number'?{index:value.index}:{}),...(typeof value.groupId==='string'?{groupId:value.groupId.slice(0,100)}:{}),...(typeof value.conductor==='string'?{conductor:value.conductor.slice(0,80)}:{}),...(typeof value.cableName==='string'?{cableName:value.cableName.slice(0,80)}:{})};return { id: value.id, from, to, color: value.color, section: value.section,layerId:typeof value.layerId==='string'?value.layerId:'base',...extra };
  });
  if (new Set(wires.map(wire => wire.id)).size !== wires.length) throw new Error('В файле повторяются идентификаторы проводов.');
  const indices=wires.flatMap(w=>w.index===undefined?[]:[w.index]);if(source.version===4&&new Set(indices).size!==indices.length)throw new Error('Повторяются индексы проводов.');
  // Upgrade the original single default layer without changing custom assignments.
  const base=project.layers.find(l=>l.id==='base')!;
  const legacy=source.version===1||!project.layers.some(l=>l.id==='din-wires');
  if(legacy&&project.layers.length<=497){
    if(base.name==='Основной')base.name='Автоматика';
    for(const layer of editorLayers().slice(1)){
      if(!project.layers.some(l=>l.id===layer.id))project.layers.push(layer);
    }
    if(!base.hidden&&!base.locked&&!base.exclude&&!base.parentId){
      for(const w of wires)if(!w.layerId||w.layerId==='base')w.layerId='din-wires';
    }
  }
  return { ...project, devices, wires:normalizeWireIndices(wires) };
}

// Whole-selection translations retain relative device and internal-wire geometry.
export function translateSelection(project:Project,ids:string[],delta:Point):Project|undefined{
 const selected=new Set(ids), moving=project.devices.filter(d=>selected.has(d.id));
 if(!moving.length||moving.some(d=>layerFlag(project,d.layerId,'locked')||!visibleDevice(project,d))||project.wires.some(w=>(selected.has(w.from.device)||selected.has(w.to.device))&&layerFlag(project,w.layerId,'locked')))return;
 const external=project.devices.filter(d=>!selected.has(d.id)),board=projectEnclosure(project);
 const devices=moving.map(d=>({...d,x:d.x+delta.x,y:d.y+delta.y}));
 if(devices.some(d=>{const m=deviceModel(d)!;return !deviceFits(d,m,external)||(!board.free&&(d.x<0||d.y<0||d.x+m.width>board.width||d.y+m.height>board.height))||d.x < -FREE_LIMIT||d.y < -FREE_LIMIT||d.x+m.width>FREE_LIMIT||d.y+m.height>FREE_LIMIT;}))return;
 const map=new Map(devices.map(d=>[d.id,delta.x||delta.y?bindDeviceMount(project,d):d]));
 return {...project,devices:project.devices.map(d=>map.get(d.id)??d),wires:project.wires.map(w=>selected.has(w.from.device)&&selected.has(w.to.device)&&!layerFlag(project,w.layerId,'locked')?{...w,...(w.waypoints?{waypoints:w.waypoints.map(p=>({x:p.x+delta.x,y:p.y+delta.y}))}:{}),...(w.sourceRoute?{sourceRoute:w.sourceRoute.map(p=>({x:p.x+delta.x,y:p.y+delta.y}))}:{})}:w)};
}
export function devicesInRectangle(project:Project,a:Point,b:Point):string[]{
 const x=Math.min(a.x,b.x),y=Math.min(a.y,b.y),right=Math.max(a.x,b.x),bottom=Math.max(a.y,b.y);
 return project.devices.filter(d=>{const m=deviceModel(d)!;return visibleDevice(project,d)&&!layerFlag(project,d.layerId,'locked')&&d.x>=x&&d.y>=y&&d.x+m.width<=right&&d.y+m.height<=bottom;}).map(d=>d.id);
}

export function expandGroups(project:Project,ids:string[]):string[]{
 const picked=new Set(ids), groups=new Set<string>();
 for(const d of project.devices)if(d.layoutGroup&&picked.has(d.id))groups.add(d.layoutGroup);
 const blocked=new Set(project.devices.filter(d=>d.layoutGroup&&groups.has(d.layoutGroup)&&(!visibleDevice(project,d)||layerFlag(project,d.layerId,'locked'))).map(d=>d.layoutGroup));
 return project.devices.filter(d=>d.layoutGroup?groups.has(d.layoutGroup)&&!blocked.has(d.layoutGroup):picked.has(d.id)&&visibleDevice(project,d)&&!layerFlag(project,d.layerId,'locked')).map(d=>d.id);
}

export function groupSelection(project:Project,ids:string[],ungroup=false):Project{
 const selected=new Set(expandGroups(project,ids));
 if(selected.size<2||ids.some(id=>!selected.has(id)))throw Error('Выберите минимум две доступные фигуры.');
 const assemblies=new Set(project.devices.filter(d=>selected.has(d.id)&&d.assembly).map(d=>d.assembly));
 if(project.devices.some(d=>!selected.has(d.id)&&assemblies.has(d.assembly)))throw Error('Выберите клеммную сборку целиком.');
 const group=uid();
 return {...project,devices:project.devices.map(d=>{
   if(!selected.has(d.id))return d;
   const copy={...d};
   if(ungroup)delete copy.layoutGroup;
   else copy.layoutGroup=group;
   return copy;
 })};
}

export function duplicateSelection(project:Project,ids:string[],gap=10,source=project,offset?:Point):{project:Project;ids:string[]}|undefined{
 const selected=new Set(ids),original=source.devices.filter(d=>selected.has(d.id));
 if(!original.length||original.some(d=>!visibleDevice(project,d)||layerFlag(project,d.layerId,'locked')))return;
 const left=Math.min(...original.map(d=>d.x)),right=Math.max(...original.map(d=>d.x+deviceModel(d)!.width)),board=projectEnclosure(project);
 const dx=offset?.x??(right-left+gap),dy=offset?.y??0,layoutCopies=new Map<string,string>(),mapping=new Map<string,string>(),labels=new Set(project.devices.map(d=>d.label.toUpperCase()));
 const assemblyCopies=new Map<string,string>(),assemblyLabels=new Map<string,string>(),assemblyNumbers=new Map<string,number>();
 for(const d of original.filter(d=>d.assembly).sort((a,b)=>a.x-b.x)){
  const group=d.assembly!;if(!assemblyCopies.has(group)){assemblyCopies.set(group,uid());let i=1;while([...labels].some(l=>l==='XT'+i||l.startsWith('XT'+i+':')))i++;assemblyLabels.set(group,'XT'+i);labels.add('XT'+i);}
  if(d.label&&terminalKind(deviceModel(d)!)==='terminal')assemblyNumbers.set(d.id,original.filter(v=>v.assembly===group&&v.label&&terminalKind(deviceModel(v)!)==='terminal'&&v.x<d.x).length+1);
 }
 const copies=original.map(d=>{const model=deviceModel(d)!,id=uid();mapping.set(d.id,id);let label=d.label;
 if(d.assembly){label=assemblyNumbers.has(d.id)?assemblyLabels.get(d.assembly)+':'+assemblyNumbers.get(d.id):'';}
 else if(label){let i=1;while(labels.has((model.prefix+i).toUpperCase()))i++;label=model.prefix+i;labels.add(label.toUpperCase());}
 if(d.layoutGroup&&!layoutCopies.has(d.layoutGroup))layoutCopies.set(d.layoutGroup,uid());
 const copy={...d,id,label,x:d.x+dx,y:d.y+dy,...(d.layoutGroup?{layoutGroup:layoutCopies.get(d.layoutGroup)}:{}),...(d.assembly?{assembly:assemblyCopies.get(d.assembly)}:{})};if(d.assembly&&project.devices.some(v=>v.assembly===d.assembly&&!selected.has(v.id)))delete copy.terminalExtras;return bindDeviceMount(project,copy);});
 if(copies.some(d=>{const m=deviceModel(d)!;return !deviceFits(d,m,project.devices)||(!board.free&&(d.x+m.width>board.width||d.y+m.height>board.height))||d.x+m.width>FREE_LIMIT||d.y+m.height>FREE_LIMIT||d.x<(board.free?-FREE_LIMIT:0)||d.y<(board.free?-FREE_LIMIT:0);}))return;
 const wires=normalizeWireIndices(project.wires),added:Wire[]=[],groups=new Map<string,string>(),bundles=new Map<string,string>();
 for(const w of source.wires){if(!selected.has(w.from.device)||!selected.has(w.to.device)||layerFlag(project,w.layerId,'locked'))continue;
 if(w.groupId&&!groups.has(w.groupId))groups.set(w.groupId,uid());
 if(w.bundle&&!bundles.has(w.bundle.name))bundles.set(w.bundle.name,w.bundle.name.slice(0,65)+' (копия '+uid().slice(0,8)+')');
 added.push({...w,id:uid(),index:nextWireIndex([...wires,...added]),from:{...w.from,device:mapping.get(w.from.device)!},to:{...w.to,device:mapping.get(w.to.device)!},...(w.groupId?{groupId:groups.get(w.groupId)}:{}),...(w.waypoints?{waypoints:w.waypoints.map(p=>({...p,x:p.x+dx,y:p.y+dy}))}:{}),...(w.sourceRoute?{sourceRoute:w.sourceRoute.map(p=>({...p,x:p.x+dx,y:p.y+dy}))}:{}),...(w.bundle?{bundle:{...w.bundle,name:bundles.get(w.bundle.name)!,position:w.bundle.position+(w.bundle.axis==='x'?dx:dy)}}:{})});
 }
 return {project:{...project,devices:[...project.devices,...copies],wires:[...wires,...added]},ids:copies.map(d=>d.id)};
}

// Only explicit sibling variants or independently exported models with matching contact geometry
// and source can be exchanged. No hypothetical SKU or electrical characteristic is synthesized.
const contactLayout=(m:Model)=>JSON.stringify(m.contacts.map(c=>[c.side,c.name,c.x,c.y]).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b))));
export function equipmentVariants(model:Model):Model[]{
 const geometry=contactLayout(model);
 return catalog.filter(m=>m.id!==model.id&&!!m.code&&m.code!==model.code&&m.width===model.width&&m.height===model.height&&contactLayout(m)===geometry&&((model.familyId&&m.familyId===model.familyId)||(model.source&&m.source===model.source&&catalogBrand(m)===catalogBrand(model)))).sort((a,b)=>a.code.localeCompare(b.code,'ru'));
}
export function changeEquipmentVariant(project:Project,deviceId:string,targetId:string):Project|undefined{
 if(project.devices.find(d=>d.id===deviceId)?.terminalPorts)return;
 const d=project.devices.find(d=>d.id===deviceId),old=d&&getModel(d.model),target=getModel(targetId);if(!d||!old||!target||layerFlag(project,d.layerId,'locked')||!equipmentVariants(old).some(m=>m.id===targetId))return;
 const mapped=(e:Endpoint):Endpoint|undefined=>{if(e.device!==deviceId)return e;const c=e.contactId?old.contacts.find(c=>c.id===e.contactId):contactsOn(old,e.side)[e.pole];if(!c)return;const matches=target.contacts.filter(t=>t.side===c.side&&t.name===c.name&&t.x===c.x&&t.y===c.y);if(matches.length!==1)return;const t=matches[0],pole=contactsOn(target,t.side).indexOf(t);return {...e,side:t.side,pole,contactId:contactId(target,t.side,pole)};};
 const wires:Wire[]=[];for(const w of project.wires){if((w.from.device===deviceId||w.to.device===deviceId)&&layerFlag(project,w.layerId,'locked'))return;const from=mapped(w.from),to=mapped(w.to);if(!from||!to)return;wires.push({...w,from,to});}
 return {...project,devices:project.devices.map(x=>x.id===deviceId?{...x,model:targetId}:x),wires};
}


export function validateFrame(raw:unknown):FrameConfig{
 if(!isRecord(raw))throw new Error('Некорректные параметры рамы.');
 const keys=['width','height','standWidth','standInset','standTop','standBottom','railLeft','railRight'] as const;
 const f=Object.fromEntries(keys.map(k=>[k,raw[k]])) as unknown as FrameConfig;
 if(!inRange(f.width,50,10000)||!inRange(f.height,50,10000)||!inRange(f.standWidth,1,500)||!inRange(f.standInset,0,5000)||!inRange(f.standTop,0,5000)||!inRange(f.standBottom,0,5000)||!inRange(f.railLeft,0,5000)||!inRange(f.railRight,0,5000)||2*(f.standInset+f.standWidth)>f.width||f.standTop+f.standBottom>=f.height||f.railLeft+f.railRight>=f.width||!Array.isArray(raw.rails)||raw.rails.length>100)throw new Error('Проверьте размеры рамы и отступы.');
 f.rails=raw.rails.map(r=>{if(!isRecord(r)||!safeId(r.id)||!inRange(r.height,1,1000)||!inRange(r.y,r.height/2,f.height-r.height/2)||(r.left!==undefined&&!inRange(r.left,0,f.width))||(r.right!==undefined&&!inRange(r.right,0,f.width))||Number(r.left??f.railLeft)+Number(r.right??f.railRight)>=f.width)throw new Error('Рейка выходит за границы рамы.');return {id:String(r.id),y:r.y,height:r.height,...(typeof r.left==='number'?{left:r.left}:{}),...(typeof r.right==='number'?{right:r.right}:{})};}).sort((a,b)=>a.y-b.y);
 if(new Set(f.rails.map(r=>r.id)).size!==f.rails.length||f.rails.some((r,i)=>i>0&&r.y-r.height/2<f.rails[i-1].y+f.rails[i-1].height/2))throw new Error('Рейки не должны перекрываться.');
 return f;
}
export function railBounds(f:FrameConfig,r:FrameRail){const left=r.left??f.railLeft,right=r.right??f.railRight;return {x:left,y:r.y-r.height/2,width:f.width-left-right,height:r.height};}
export function isFrameDevice(d:Device){const m=getModel(d.model);return !!d.frame||!!(m?.graphic&&m.contacts.length===0&&/рама.*DIN|рама.*рейк/i.test(m.name));}
export function frameFromDevice(d:Device):FrameConfig{
 if(d.frame)return d.frame;const m=getModel(d.model)!;
 if(m.id==='visio-1-7726')return validateFrame({width:m.width,height:m.height,standWidth:30,standInset:8,standTop:7.539,standBottom:7.54,railLeft:30.65,railRight:15.945,rails:[82.539,232.539,382.539,532.539,682.539,882.539].map((y,i)=>({id:'rail-'+(i+1),y,height:35}))});
 const f={...defaultFrame,width:m.width,height:m.height,rails:defaultFrame.rails.filter(r=>r.y+r.height/2<m.height)};return validateFrame(f);
}
export function convertFrame(project:Project,id:string):Project{
 const d=project.devices.find(d=>d.id===id);if(!d||!isFrameDevice(d)||layerFlag(project,d.layerId,'locked'))throw new Error('Рама недоступна для редактирования.');
 if(d.frame)return project;const f=frameFromDevice(d),mounted:string[]=[];
 for(const other of project.devices){if(other.id===id||layerFlag(project,other.layerId,'locked')||project.wires.some(w=>w.from.device===other.id||w.to.device===other.id))continue;const m=getModel(other.model);if(!m?.graphic||!/^(?:DIN|дин)[ -]?рейка/i.test(m.name)||other.x<d.x-5||other.x+m.width>d.x+f.width+5||other.y<d.y||other.y+m.height>d.y+f.height)continue;const y=other.y+Math.min(m.height,35)/2-d.y;if(f.rails.some(r=>Math.abs(r.y-y)<25))continue;f.rails.push({id:'rail-'+other.id,y:Math.round(y*1000)/1000,height:35});mounted.push(other.id);}
 return {...project,devices:project.devices.filter(x=>!mounted.includes(x.id)).map(x=>x.id===id?{...x,frame:validateFrame(f)}:x)};
}
export function frameRailAttachments(project:Project,frame:Device):Map<string,string>{
 const f=frame.frame;if(!f)return new Map();const map=new Map<string,string>();
 for(const d of project.devices){if(d.id===frame.id||!visibleDevice(project,d))continue;const m=deviceModel(d);if(!m||m.graphic)continue;const cx=d.x+m.width/2-frame.x,cy=d.y+m.height/2-frame.y;if(cx<0||cx>f.width||cy<0||cy>f.height)continue;
 const candidates=f.rails.filter(r=>{const b=railBounds(f,r);return cx>=b.x-2&&cx<=b.x+b.width+2&&Math.abs(cy-r.y)<=Math.max(25,r.height/2);}).sort((a,b)=>Math.abs(cy-a.y)-Math.abs(cy-b.y));if(candidates[0])map.set(d.id,candidates[0].id);}
 return map;
}
export function changeFrame(project:Project,id:string,raw:FrameConfig,moveAttached=true):Project{
 const frame=project.devices.find(d=>d.id===id);if(!frame?.frame||layerFlag(project,frame.layerId,'locked'))throw new Error('Рама недоступна.');
 const f=validateFrame(raw),old=frame.frame;
 if(frame.x+f.width>FREE_LIMIT||frame.y+f.height>FREE_LIMIT)throw new Error('Рама выходит за границы холста.');
 const board=projectEnclosure(project);if(!board.free&&(frame.x+f.width>board.width||frame.y+f.height>board.height))throw new Error('Рама выходит за монтажное поле.');
 const attached=moveAttached?frameRailAttachments(project,frame):new Map<string,string>();const shifts=new Map<string,number>();
 for(const [device,railId] of attached){const before=old.rails.find(r=>r.id===railId),after=f.rails.find(r=>r.id===railId);if(before&&after&&before.y!==after.y)shifts.set(device,after.y-before.y);}
 if(project.devices.some(d=>shifts.has(d.id)&&layerFlag(project,d.layerId,'locked'))||project.wires.some(w=>(shifts.has(w.from.device)||shifts.has(w.to.device))&&layerFlag(project,w.layerId,'locked')))throw new Error('На перемещаемых рейках есть заблокированное оборудование или провода.');
 const devices=project.devices.map(d=>d.id===id?{...d,frame:f}:shifts.has(d.id)?{...d,y:Math.round((d.y+shifts.get(d.id)!)*1000)/1000}:d);
 for(const d of devices)if(shifts.has(d.id)&&(!deviceFits(d,deviceModel(d)!,devices,d.id)||d.y < -FREE_LIMIT||d.y+deviceModel(d)!.height>FREE_LIMIT||(!board.free&&(d.y<0||d.y+deviceModel(d)!.height>board.height))))throw new Error('После перемещения рейки аппараты перекрываются. Измените расстояния или отключите перенос оборудования.');
 const wires=project.wires.map(w=>{const a=shifts.get(w.from.device),b=shifts.get(w.to.device);if(a===undefined||a!==b)return w;return {...w,...(w.waypoints?{waypoints:w.waypoints.map(p=>({...p,y:p.y+a}))}:{}),...(w.sourceRoute?{sourceRoute:w.sourceRoute.map(p=>({...p,y:p.y+a}))}:{})};});
 return {...project,devices,wires};
}


export const isBusModel=(m:Model)=>/греб[её]н|шин[аок]/i.test(m.name)&&!/^(?:блок|групп|держател|крышк|изолятор|комплект)/i.test(m.name);
export const isBusDevice=(d:Device)=>!!d.bus||!!(getModel(d.model)&&isBusModel(getModel(d.model)!));
export const busName=(b:BusConfig)=>b.kind==='comb'?'Гребёнка '+b.poles+'P · '+b.contacts.length+' зуб. · '+b.width+' мм':'Шина'+(b.role==='neutral'?' N':b.role==='earth'?' PE':'')+' · '+b.contacts.length+' конт. · '+b.width+' мм';
export function busContacts(b:BusConfig):Contact[]{return b.contacts.map((c,i)=>({...c,x:Math.round((b.firstX+i*b.pitch)*1000)/1000,y:b.contactY,side:b.side}));}
export function validateBus(v:unknown):BusConfig{
 if(!isRecord(v)||!['bar','comb'].includes(String(v.kind))||!inRange(v.width,1,10000)||!inRange(v.height,1,1000)||!inRange(v.pitch,.1,1000)||!inRange(v.firstX,0,v.width)||!inRange(v.contactY,0,v.height)||!['top','bottom'].includes(String(v.side))||!inRange(v.poles,1,4)||!Number.isInteger(v.poles)||!Array.isArray(v.contacts)||v.contacts.length<1||v.contacts.length>200||v.firstX+(v.contacts.length-1)*v.pitch>v.width+.0001)throw new Error('Проверьте размеры, шаг и количество контактов: все контакты должны помещаться на шине.');
 const contacts=v.contacts.map(c=>{if(!isRecord(c)||typeof c.id!=='string'||!/^[a-zA-Z0-9_:-]{1,100}$/.test(c.id)||!safeText(c.name,100))throw new Error('Некорректный контакт шины.');return {id:c.id,name:safeText(c.name,100)};});
 if(new Set(contacts.map(c=>c.id)).size!==contacts.length)throw new Error('Повтор идентификатора контакта.');
 if(v.role!==undefined&&!['generic','neutral','earth'].includes(String(v.role)))throw new Error('Неизвестная роль шины.');return {kind:v.kind as BusKind,role:v.kind==='comb'?'generic':(v.role??'generic') as BusConfig['role'],width:v.width,height:v.height,pitch:v.pitch,firstX:v.firstX,contactY:v.contactY,side:v.side as Side,poles:v.kind==='bar'?1:v.poles,contacts};
}
export function busFromDevice(d:Device):BusConfig{
 if(d.bus)return d.bus;const m=getModel(d.model);if(!m||!isBusModel(m))throw new Error('Эта фигура не является одиночной шиной или гребёнкой.');
 const kind:BusKind=/греб[её]н|шина пин/i.test(m.name)?'comb':'bar';
 const sorted=[...m.contacts].sort((a,b)=>a.x-b.x);
 let pitch=kind==='comb'?(/шаг\s*([\d.,]+)/i.exec(m.name)?.[1]?Number(/шаг\s*([\d.,]+)/i.exec(m.name)![1].replace(',','.')):17.7):10;
 const poleMatch=/([1-4])\s*[PР]/i.exec(m.name),poles=kind==='comb'&&poleMatch?Number(poleMatch[1]):1;
 let firstX=Math.min(pitch/2,m.width/2),contactY=m.height,side:Side='bottom',contacts:{id:string;name:string}[]=[];
 if(sorted.length){firstX=sorted[0].x;contactY=sorted[0].y;side=sorted[0].side;if(sorted.length>1)pitch=sorted[1].x-firstX;
  if(pitch<=0||sorted.some((c,i)=>c.side!==side||Math.abs(c.y-contactY)>.001||Math.abs(c.x-firstX-i*pitch)>.001))throw new Error('Исходные контакты не образуют один ряд с равным шагом. Многорядная шина хранится без изменения.');
  contacts=sorted.map(c=>({id:c.id??contactId(m,c.side,contactsOn(m,c.side).indexOf(c)),name:c.name}));
 }else{const n=Math.max(1,Math.floor((m.width-firstX)/pitch)+1);contacts=Array.from({length:Math.min(200,n)},(_,i)=>({id:'p-'+(i+1),name:String(i+1)}));}
 return validateBus({kind,role:/\bPE\b/i.test(m.name)?'earth':/\bN\b/i.test(m.name)?'neutral':'generic',width:m.width,height:m.height,pitch,firstX,contactY,side,poles,contacts});
}
export function changeBus(project:Project,id:string,raw:BusConfig):Project{
 const d=project.devices.find(x=>x.id===id);if(!d||!isBusDevice(d)||layerFlag(project,d.layerId,'locked'))throw new Error('Шина недоступна для редактирования.');
 const old=deviceModel(d)!,bus=validateBus(raw),next={...d,bus},model=deviceModel(next)!,board=projectEnclosure(project);
 if(!deviceFits(next,model,project.devices,d.id)||next.x+model.width>FREE_LIMIT||next.y+model.height>FREE_LIMIT||(!board.free&&(next.x+model.width>board.width||next.y+model.height>board.height)))throw new Error('Шина перекрывает оборудование или выходит за границы поля.');
 const map=(e:Endpoint,w:Wire):Endpoint=>{if(e.device!==id)return e;const oldId=e.contactId??contactId(old,e.side,e.pole);const c=model.contacts.find(c=>c.id===oldId);if(!c)throw new Error('Контакт '+(old.contacts.find(c=>c.id===oldId)?.name??oldId)+' подключён к проводу. Сначала перенесите подключение.');const pole=contactsOn(model,c.side).indexOf(c);const before=old.contacts.find(c=>c.id===oldId);if(layerFlag(project,w.layerId,'locked')&&(e.side!==c.side||e.pole!==pole||before?.x!==c.x||before?.y!==c.y))throw new Error('Связанный провод находится на заблокированном слое.');return {...e,side:c.side,pole,contactId:c.id};};
 const wires=project.wires.map(w=>({...w,from:map(w.from,w),to:map(w.to,w)}));return {...project,devices:project.devices.map(x=>x.id===id?next:x),wires};
}
export function resizeBusContacts(b:BusConfig,count:number):BusConfig{
 const n=clamp(Math.floor(count),1,200);const used=new Set(b.contacts.map(c=>c.id));const contacts=b.contacts.slice(0,n);
 while(contacts.length<n){let id='p-'+uid();while(used.has(id))id='p-'+uid();used.add(id);contacts.push({id,name:String(contacts.length+1)});}
 return {...b,contacts};
}

export function equipmentSummary(project:Project):Array<Model&{count:number}>{
 const items=new Map<string,Model&{count:number}>();
 for(const d of project.devices){if(layerFlag(project,d.layerId,'exclude')||!isCatalogModel(d.model))continue;const m=deviceModel(d);if(!m)continue;const b=d.bus;const record=terminalSkuRecord(m);const key=record?'terminal:'+terminalProductKey(record.brand,record.code):b?d.model+'::'+JSON.stringify([b.kind,b.role,b.width,b.height,b.pitch,b.firstX,b.contactY,b.side,b.poles,b.contacts.length]):d.cross?d.model+'::cross::'+JSON.stringify([d.cross.width,d.cross.height,d.cross.holderWidth,d.cross.cover,d.cross.rows.map(r=>[r.role,r.x,r.y,r.width,r.height,r.pitch,r.firstX,r.contacts.length])]):d.model;const row=items.get(key);if(row)row.count++;else items.set(key,{...m,id:key,count:1});}
 for(const d of project.devices){if(layerFlag(project,d.layerId,'exclude'))continue;for(const a of d.terminalExtras??[]){const record=terminalProduct(a.brand,a.code);if(!record)continue;const key='terminal:'+terminalProductKey(a.brand,a.code),row=items.get(key);if(row)row.count+=a.count;else items.set(key,{id:key,name:record.label+' '+record.brand+' '+record.code,brand:record.brand,series:record.series,category:'Комплектующие клемм',code:record.code,prefix:'XT',width:0,height:0,contacts:[],source:record.source,count:a.count});}}
 return [...items.values()];
}


export const crossRoles:CrossRole[]=['generic','L1','L2','L3','N','PE','PEN'];
export const isCrossModel=(m:Model)=>m.graphic&&/^(?:блок шин|кросс[ -]?модуль|распределительн.*блок шин)/i.test(m.name);
export const isCrossDevice=(d:Device)=>!!d.cross||!!(getModel(d.model)&&isCrossModel(getModel(d.model)!));
export function crossName(c:CrossConfig){const same=c.rows.every(r=>r.contacts.length===c.rows[0]?.contacts.length);return 'Кросс-модуль '+(same?c.rows.length+'×'+c.rows[0].contacts.length:c.rows.length+' ряда · '+c.rows.reduce((n,r)=>n+r.contacts.length,0)+' конт.')+' · '+c.width+'×'+c.height+' мм';}
export function crossContacts(c:CrossConfig):Contact[]{return c.rows.flatMap(r=>r.contacts.map((p,i)=>({...p,x:Math.round((r.x+r.firstX+i*r.pitch)*1000)/1000,y:r.y}))); }
export function validateCross(v:unknown):CrossConfig{
 if(!isRecord(v)||!inRange(v.width,10,10000)||!inRange(v.height,10,10000)||!inRange(v.holderWidth,1,v.width/2)||typeof v.cover!=='boolean'||!Array.isArray(v.rows)||v.rows.length<1||v.rows.length>24)throw new Error('Проверьте размеры кросс-модуля и держателей.');
 const width=v.width,height=v.height;
 const rows:CrossRow[]=v.rows.map(r=>{
 if(!isRecord(r)||!safeId(r.id)||!safeText(r.label,60)||!crossRoles.includes(r.role as CrossRole)||!inRange(r.x,0,width)||!inRange(r.width,1,width-r.x)||!inRange(r.height,1,height)||!inRange(r.y,r.height/2,height-r.height/2)||!inRange(r.pitch,.1,1000)||!inRange(r.firstX,0,r.width)||!Array.isArray(r.contacts)||!r.contacts.length||r.contacts.length>200||r.firstX+(r.contacts.length-1)*r.pitch>r.width+.0001)throw new Error('Проверьте ряд: контакты и шина должны помещаться в блоке.');
 const contacts=r.contacts.map(p=>{if(!isRecord(p)||typeof p.id!=='string'||!/^[a-zA-Z0-9_:-]{1,100}$/.test(p.id)||!safeText(p.name,100)||!['top','bottom'].includes(String(p.side)))throw new Error('Некорректный контакт кросс-модуля.');if(p.role!==undefined&&!['input','output','bidirectional'].includes(String(p.role)))throw new Error('Некорректное назначение контакта.');return {id:p.id,name:safeText(p.name,100),side:p.side as Side,...(p.role?{role:p.role as Contact['role']}:{})};});
 return {id:String(r.id),label:safeText(r.label,60),role:r.role as CrossRole,x:r.x,y:r.y,width:r.width,height:r.height,pitch:r.pitch,firstX:r.firstX,contacts};
 }).sort((a,b)=>a.y-b.y);
 const ids=rows.flatMap(r=>r.contacts.map(p=>p.id));if(ids.length>200||new Set(ids).size!==ids.length||new Set(rows.map(r=>r.id)).size!==rows.length||rows.some((r,i)=>i>0&&r.y-r.height/2<rows[i-1].y+rows[i-1].height/2))throw new Error('Ряды не должны перекрываться; максимум 200 уникальных контактов.');
 return {width:v.width,height:v.height,holderWidth:v.holderWidth,cover:v.cover,rows};
}
export function crossFromDevice(d:Device):CrossConfig{
 if(d.cross)return d.cross;const m=getModel(d.model);if(!m||!isCrossModel(m))throw new Error('Это не поддерживаемый распределительный блок.');
 const match=m.name.match(/(\d+)\s*[×xх*]\s*(\d+)/i);if(!match)throw new Error('Не удалось определить число рядов и мест из названия. Сохраните исходную модель.');
 const rowCount=Number(match[1]),count=Number(match[2]);if(rowCount<1||rowCount>24||count<1||rowCount*count>200)throw new Error('Слишком большая сборка для текущей модели.');
 // For these locally measured assemblies, the imported contact coordinates are authoritative.
 const pitch=8,rowHeight=8,step=rowCount===4&&Math.abs(m.height-87.265)<.1?22:Math.min(22,(m.height-8)/rowCount),barWidth=Math.min(m.width,count*pitch),x=Math.round((m.width-barWidth)/2*1000)/1000,firstX=Math.min(4,barWidth/2);
 const startY=rowCount===4&&Math.abs(m.height-87.265)<.1?15.132:Math.max(rowHeight/2,(m.height-(rowCount-1)*step)/2);
 const rows:CrossRow[]=Array.from({length:rowCount},(_,i)=>({id:'row-'+(i+1),label:'Шина '+(i+1),role:'generic',x,y:Math.round((startY+i*step)*1000)/1000,width:barWidth,height:rowHeight,pitch,firstX,contacts:Array.from({length:count},(_,j)=>({id:'r'+(i+1)+'-p'+(j+1),name:(i+1)+':'+(j+1),side:(startY+i*step<m.height/2?'top':'bottom') as Side}))}));
 // Fit the imported row X offset to exact source ports rather than rounding them away.
 for(const c of m.contacts){const r=rows.reduce((best,r)=>Math.abs(r.y-c.y)<Math.abs(best.y-c.y)?r:best,rows[0]);if(Math.abs(r.y-c.y)>.01)throw new Error('Контакт исходной модели не совпадает с рядом. Необходимо индивидуальное сопоставление.');const i=Math.round((c.x-r.x-r.firstX)/r.pitch);if(i<0||i>=count)throw new Error('Контакт исходной модели вне ряда.');
 r.x=Math.round((c.x-r.firstX-i*r.pitch)*1000)/1000;if(r.x<0||r.x+r.width>m.width+.001)throw new Error('Исходный ряд выходит за границы.');
 const id=c.id??contactId(m,c.side,contactsOn(m,c.side).indexOf(c));r.contacts[i]={id,name:c.name,side:c.side};}
 const config=validateCross({width:m.width,height:m.height,holderWidth:Math.max(1,Math.min(5,m.width/10)),cover:false,rows});const ports=crossContacts(config);
 if(m.contacts.some(c=>!ports.some(p=>p.id===(c.id??contactId(m,c.side,contactsOn(m,c.side).indexOf(c)))&&Math.abs(p.x-c.x)<.002&&Math.abs(p.y-c.y)<.002&&p.side===c.side)))throw new Error('Не удалось сохранить координаты всех исходных контактов.');
 return config;
}
export function changeCross(project:Project,id:string,raw:CrossConfig):Project{
 const d=project.devices.find(x=>x.id===id);if(!d||!isCrossDevice(d)||layerFlag(project,d.layerId,'locked'))throw new Error('Кросс-модуль недоступен.');
 const old=deviceModel(d)!,cross=validateCross(raw),next={...d,cross},model=deviceModel(next)!,board=projectEnclosure(project);
 if(next.x+model.width>FREE_LIMIT||next.y+model.height>FREE_LIMIT||(!board.free&&(next.x+model.width>board.width||next.y+model.height>board.height)))throw new Error('Кросс-модуль выходит за границы поля.');
 const map=(e:Endpoint,w:Wire):Endpoint=>{if(e.device!==id)return e;const oldId=e.contactId??contactId(old,e.side,e.pole);const c=model.contacts.find(p=>p.id===oldId);if(!c)throw new Error('Контакт '+(old.contacts.find(p=>p.id===oldId)?.name??oldId)+' подключён. Сначала перенесите провод.');const pole=contactsOn(model,c.side).indexOf(c),before=old.contacts.find(c=>c.id===oldId);if(layerFlag(project,w.layerId,'locked')&&(e.side!==c.side||e.pole!==pole||before?.x!==c.x||before?.y!==c.y))throw new Error('Связанный провод заблокирован.');return {...e,side:c.side,pole,contactId:c.id};};
 return {...project,devices:project.devices.map(x=>x.id===id?next:x),wires:project.wires.map(w=>({...w,from:map(w.from,w),to:map(w.to,w)}))};
}
export function convertCross(project:Project,id:string):Project{
 const d=project.devices.find(x=>x.id===id);if(!d||!isCrossDevice(d))throw new Error('Кросс-модуль недоступен.');
 if(d.cross)return project;const c=crossFromDevice(d);const covers=project.devices.filter(x=>{if(x.id===id||x.layerId!==d.layerId||layerFlag(project,x.layerId,'locked')||project.wires.some(w=>w.from.device===x.id||w.to.device===x.id))return false;const m=getModel(x.model);return !!(m?.graphic&&!m.contacts.length&&/^крышка/i.test(m.name)&&x.x>=d.x-.1&&x.y>=d.y-.1&&x.x+m.width<=d.x+c.width+.1&&x.y+m.height<=d.y+c.height+.1);});
 const next=changeCross(project,id,{...c,cover:covers.length>0});return {...next,devices:next.devices.filter(d=>!covers.some(c=>c.id===d.id))};
}
export function resizeCrossContacts(r:CrossRow,count:number):CrossRow{
 const n=clamp(Math.floor(count),1,200),contacts=r.contacts.slice(0,n);while(contacts.length<n)contacts.push({id:'p-'+uid(),name:r.label+':'+(contacts.length+1),side:r.contacts[0]?.side??'bottom'});return {...r,contacts};
}
export type TerminalPart = {id:string;model:string};
export function terminalKind(m:Model):'terminal'|'accessory'|undefined{
 const official=terminalSkuRecord(m);if(official?.kind==='terminal')return 'terminal';if(official&&sideParts.has(official.kind))return 'accessory';
 const n=m.name.toLowerCase(),c=m.category.toLowerCase();
 if(/^(заглушка|торцев\w* пластин|ограничитель клемм|разделитель клемм)/i.test(n)&&/клемм|jxb|terminal/.test(n+' '+c))return 'accessory';
 if(/^(колодка клеммная|клемма |terminal block)/i.test(n)&&!/смк|сигнализац|вводная|epro24/.test(n)&&/клемм|terminal/.test(c))return 'terminal';
}
export function terminalParts(project:Project,assembly:string){return project.devices.filter(d=>d.assembly===assembly).sort((a,b)=>a.x-b.x);}
export function changeTerminalAssembly(project:Project,assembly:string,parts:TerminalPart[],label:string,layerId:string,extras?:TerminalExtra[]):{project:Project;ids:string[]}{
 const old=terminalParts(project,assembly),oldIds=new Set(old.map(d=>d.id)),oldMap=new Map(old.map(d=>[d.id,d]));const accessoryList=validateTerminalExtras(extras??old.flatMap(d=>d.terminalExtras??[]));
 if(!safeId(assembly)||!parts.length||parts.length>200||!label.trim()||label.trim().length>25||new Set(parts.map(p=>p.id)).size!==parts.length||parts.some(p=>!safeId(p.id)||!getModel(p.model)||!terminalKind(getModel(p.model)!)))throw Error('Некорректный состав сборки.');
 if(layerFlag(project,layerId,'locked')||layerFlag(project,layerId,'hidden')||old.some(d=>layerFlag(project,d.layerId,'locked')||!visibleDevice(project,d)))throw Error('Слой недоступен.');
 const outside=project.devices.filter(d=>!oldIds.has(d.id));
 if(parts.some(p=>outside.some(d=>d.id===p.id)||oldMap.has(p.id)&&oldMap.get(p.id)!.model!==p.model))throw Error('Модель существующей клеммы нельзя заменить; добавьте новую.');
 const kept=new Set(parts.map(p=>p.id));
 if(project.wires.some(w=>[w.from,w.to].some(e=>oldIds.has(e.device)&&!kept.has(e.device))))throw Error('Нельзя удалить подключённую клемму.');
 const width=parts.reduce((sum,p)=>sum+getModel(p.model)!.width,0),height=Math.max(...parts.map(p=>getModel(p.model)!.height)),board=projectEnclosure(project);
 const anchor=old.length?{x:old[0].x,y:old[0].y+deviceModel(old[0])!.height/2-height/2}:findSlot({...getModel(parts[0].model)!,width,height,graphic:false},outside,board);
 if(!anchor)throw Error('Нет свободного места для сборки.');
 let x=anchor.x,num=0;const devices=parts.map(p=>{const m=getModel(p.model)!,prev=oldMap.get(p.id),d:Device={...prev,id:p.id,model:p.model,assembly,layerId,label:terminalKind(m)==='terminal'?label.trim()+':'+(++num):'',notes:prev?.notes??'',x,y:anchor.y+(height-m.height)/2};x+=m.width;return prev?d:withNewTerminalPorts(d);});
 for(const d of devices)delete d.terminalExtras;if(accessoryList.length)devices[0].terminalExtras=accessoryList;
 for(const d of devices){const m=deviceModel(d)!;if(!deviceFits(d,{...m,graphic:false},outside)||Math.abs(d.x)>FREE_LIMIT||Math.abs(d.y)>FREE_LIMIT||d.x+m.width>FREE_LIMIT||d.y+m.height>FREE_LIMIT||!board.free&&(d.x<0||d.y<0||d.x+m.width>board.width+.001||d.y+m.height>board.height+.001))throw Error('Сборка пересекает оборудование или выходит за границы.');}
 const nextMap=new Map(devices.map(d=>[d.id,d]));
 if(project.wires.some(w=>layerFlag(project,w.layerId,'locked')&&[w.from,w.to].some(e=>{const a=oldMap.get(e.device),b=nextMap.get(e.device);return a&&b&&(a.x!==b.x||a.y!==b.y||a.label!==b.label)})))throw Error('Связанный провод заблокирован.');
 return {project:{...project,devices:[...outside,...devices]},ids:devices.map(d=>d.id)};
}
export type ArrangeAction='left'|'centerX'|'right'|'top'|'centerY'|'bottom'|'gapX'|'gapY';
export function arrangeSelection(project:Project,ids:string[],action:ArrangeAction):Project{
 const selected=new Set(ids);
 const horizontal=['left','centerX','right','gapX'].includes(action);
 const axis=horizontal?'x':'y',size=horizontal?'width':'height';
 const spread=action==='gapX'||action==='gapY';
 const groups=new Map<string,Device[]>();
 for(const d of project.devices){
   if(!selected.has(d.id))continue;
   if(!visibleDevice(project,d)||layerFlag(project,d.layerId,'locked'))throw Error('В выделении есть недоступные фигуры.');
   if(d.frame)throw Error('Для выравнивания оборудования исключите монтажную раму из выделения.');
   const key=d.layoutGroup?'group:'+d.layoutGroup:d.assembly?'assembly:'+d.assembly:'device:'+d.id;
   const group=groups.get(key)??[];
   group.push(d);
   groups.set(key,group);
 }
 if(project.devices.some(d=>d.assembly&&groups.has('assembly:'+d.assembly)&&!selected.has(d.id)))throw Error('Выберите клеммную сборку целиком.');
 const boxes=Array.from(groups.values(),members=>{
   const start=Math.min(...members.map(d=>d[axis]));
   const end=Math.max(...members.map(d=>d[axis]+deviceModel(d)![size]));
   return {members,start,end,length:end-start};
 }).sort((a,b)=>a.start-b.start||a.end-b.end);
 if(boxes.length<(spread?3:2))throw Error(spread?'Выберите не менее трёх объектов.':'Выберите не менее двух объектов.');
 const min=boxes[0].start,max=Math.max(...boxes.map(b=>b.end));
 const gap=(boxes.at(-1)!.end-min-boxes.reduce((sum,b)=>sum+b.length,0))/(boxes.length-1);
 if(spread&&gap< -1e-6)throw Error('Недостаточно места между крайними объектами. Раздвиньте их.');
 const shifts=new Map<string,number>();
 let cursor=min;
 boxes.forEach((box,i)=>{
   const position=spread?(i===boxes.length-1?box.start:cursor)
     :action==='left'||action==='top'?min
     :action==='right'||action==='bottom'?max-box.length:(min+max-box.length)/2;
   const delta=position-box.start;
   if(Math.abs(delta)>1e-7)for(const d of box.members)shifts.set(d.id,delta);
   cursor+=box.length+gap;
 });
 if(!shifts.size)return project;
 const board=projectEnclosure(project);
 const devices=project.devices.map(d=>{
   const delta=shifts.get(d.id);
   if(delta===undefined)return d;
   const moved={...d,[axis]:d[axis]+delta};
   const model=deviceModel(d)!;
   if(moved[axis]<(board.free?-FREE_LIMIT:0)-1e-6||moved[axis]+model[size]>(board.free?FREE_LIMIT:board[size])+1e-6)throw Error('Фигура выходит за границы поля.');
   return bindDeviceMount(project,moved);
 });
 for(const d of devices){
   if(shifts.has(d.id)&&!deviceFits(d,deviceModel(d)!,devices,d.id))throw Error('Операция отменена. Аппараты перекрываются.');
 }
 const wires=project.wires.map(w=>{
   const a=shifts.get(w.from.device)??0,b=shifts.get(w.to.device)??0;
   if(!a&&!b)return w;
   if(layerFlag(project,w.layerId,'locked'))throw Error('Связанный провод находится на заблокированном слое.');
   const move=(p:Point)=>({...p,[axis]:p[axis]+a});
   if(Math.abs(a-b)<1e-7)return {...w,...(w.waypoints&&{waypoints:w.waypoints.map(move)}),...(w.sourceRoute&&{sourceRoute:w.sourceRoute.map(move)})};
   const next={...w,sourceRoute:undefined};
   if(horizontal&&w.waypoints?.length){
     const points=w.waypoints.slice();
     for(const end of ['start','end'] as const){
       const delta=end==='start'?a:b;
       if(!delta)continue;
       const x=terminalGeometry(project.devices,w,end,project.wires).x;
       const i=end==='start'?0:points.length-1;
       if(Math.abs(points[i].x-x)<0.1)points[i]={...points[i],x:x+delta};
     }
     next.waypoints=points;
   }
   return next;
 });
 return {...project,devices,wires};
}

export type DeviceClipboard={source:Project;ids:string[];cut:boolean};
export function captureDevices(project:Project,ids:string[],cut:boolean){
 const picked=new Set(expandGroups(project,ids));
 if(!picked.size||ids.some(id=>!picked.has(id)))throw Error('Выберите доступные аппараты.');
 const members=project.devices.filter(d=>picked.has(d.id));
 const assemblies=new Set(members.filter(d=>d.assembly).map(d=>d.assembly));
 if(project.devices.some(d=>!picked.has(d.id)&&assemblies.has(d.assembly)))throw Error('Выберите клеммную сборку целиком.');
 const touches=(w:Wire)=>picked.has(w.from.device)||picked.has(w.to.device);
 const internal=(w:Wire)=>picked.has(w.from.device)&&picked.has(w.to.device);
 const wires=project.wires.filter(cut?touches:internal);
 if(wires.some(w=>layerFlag(project,w.layerId,'locked')))throw Error('Связанный провод заблокирован.');
 const clip:DeviceClipboard={source:{...project,devices:members,wires},ids:[...picked],cut};
 return {clip,project:cut?{...project,devices:project.devices.filter(d=>!picked.has(d.id)),wires:project.wires.filter(w=>!touches(w))}:project};
}

export function pasteDevices(project:Project,clip:DeviceClipboard,at?:Point){
 const {source,ids}=clip;
 const restore=clip.cut&&!project.devices.some(d=>ids.includes(d.id));
 if(project.devices.length+ids.length>2000)throw Error('Превышен лимит оборудования проекта.');
 const internal=source.wires.filter(w=>ids.includes(w.from.device)&&ids.includes(w.to.device));
 if(project.wires.length+(restore?source.wires.length:internal.length)>10000)throw Error('Превышен лимит проводов проекта.');
 const members=source.devices;
 const available=(id?:string)=>project.layers.some(l=>l.id===(id??'base'))&&!layerFlag(project,id,'locked')&&!layerFlag(project,id,'hidden');
 if(members.some(d=>!available(d.layerId)||!deviceModel(d))||(restore?source.wires:internal).some(w=>!available(w.layerId)))throw Error('Проверьте доступность слоёв и моделей.');
 const minX=Math.min(...members.map(d=>d.x)),minY=Math.min(...members.map(d=>d.y));
 const width=Math.max(...members.map(d=>d.x+deviceModel(d)!.width))-minX;
 const height=Math.max(...members.map(d=>d.y+deviceModel(d)!.height))-minY;
 const offsets:Point[]=[];
 if(at)offsets.push({x:roundMm(at.x-minX),y:roundMm(at.y-minY)});
 if(restore)offsets.push({x:0,y:0});
 for(let i=1;i<=12;i++){
   const x=i*(width+10),y=i*(height+10);
   offsets.push({x,y:0},{x:0,y},{x:-x,y:0},{x:0,y:-y});
 }
 if(restore){
   const devices=[...project.devices,...members];
   const byId=new Map(devices.map(d=>[d.id,d]));
   for(const w of source.wires){
     for(const ep of [w.from,w.to]){
       const d=byId.get(ep.device);
       if(!d||!contactsOn(deviceModel(d)!,ep.side)[ep.pole]||(ep.contactId&&contactId(deviceModel(d)!,ep.side,ep.pole)!==ep.contactId))throw Error('Изменилось внешнее подключение. Отмените изменения перед вставкой.');
     }
   }
   const wires=normalizeWireIndices([...project.wires,...source.wires]);
   for(const offset of offsets){
     const moved=translateSelection({...project,devices,wires},ids,offset);
     if(moved)return {project:{...moved,devices:moved.devices.map(d=>ids.includes(d.id)?bindDeviceMount(project,d):d)},ids};
   }
 }else{
   for(const offset of offsets){
     const result=duplicateSelection(project,ids,10,{...source,wires:internal},offset);
     if(result)return result;
   }
 }
 throw Error('Недостаточно места. Наведите курсор на свободный участок и нажмите Ctrl+V.');
}
