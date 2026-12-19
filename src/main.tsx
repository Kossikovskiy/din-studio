import { PositionEditor } from './PositionEditor';
import { ContextMenu, type MenuItem } from './ContextMenu';
import { contextTarget } from './contextTarget';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, ReactNode, CSSProperties, DragEvent as ReactDragEvent, PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { AlignStartVertical, AlignCenterVertical, AlignEndVertical, AlignStartHorizontal, AlignCenterHorizontal, AlignEndHorizontal, AlignHorizontalSpaceBetween, AlignVerticalSpaceBetween, ArrowDownToLine, ArrowRight, Box, Building2, Cable, Check, CircleHelp, Crosshair, FilePlus2, FolderOpen, Grid2X2, Hand, Layers2, List, Magnet, Minus, MousePointer2, Plus, Printer, Redo2, Search, Trash2, Undo2, X } from 'lucide-react';
import { Board, BoardArt, DeviceDrawing, initialView, maxZoom } from './Board';
import type { Mode, Selection, View } from './Board';
import { groupSelection, expandGroups, captureDevices, pasteDevices, type DeviceClipboard, arrangeSelection, type ArrangeAction, mountLayer, blankProject, wireStyle, defaultWireDraft, validateWireDraft, normalizeWireIndices, nextWireIndex, wireIndex, wireKindName, wireLabel, ferrulePresent, ferruleSize, ferruleSummary, sharedFerrule, profileSection, resolveFerruleColor, isCatalogModel, setCustomFigures, registerEmbeddedFigures, translateSelection, duplicateSelection, equipmentVariants, changeEquipmentVariant, routeConflicts, deviceModel, isFrameDevice, frameFromDevice, convertFrame, changeFrame, frameRailAttachments, isBusDevice, busFromDevice, changeBus, isCrossDevice, convertCross, changeCross, equipmentSummary, validateLibrary, figureModelIds, prepareFigureImport, exportFigureLibrary, clamp, defaultPanel, defaultLayer, generatePanel, guideSnap, mechanicalSnap, edgeSnap, resolvePhaseColor, visibleDevice, layerFlag, includedWire, deviceFits, endpointName, equalEndpoint, exampleProject, findEndpointAt, retargetWire, END_SNAP_RADIUS, findSlot, parseProject, positionDevice, projectEnclosure, routeLength, sections, uid, wireColors, snapGroupDelta, occupancyDevices, defaultCabinet, cabinetMountLabels, validateCabinet, newCabinetProject, changeCabinet, cabinetOverflow, projectMounts, createMount, duplicateMount, removeMount, changeMount, moveMount, mountOverflow, mountAttachments, bindDeviceMount, mountKindLabels, RAIL_HEIGHT } from './model';
import type { Device, Endpoint, Point, Project, Wire, PanelConfig, Layer, CustomFigure, WireDraft, ImportPlan, CabinetConfig, CabinetMount, MountElement, MountKind } from './model';
import './tokens.css';
import './styles.css';
import './panel/dock-content.css';
import { EquipmentCatalog } from './panel/EquipmentCatalog';
import { ArrowLeftRight, GripHorizontal, PanelLeft, PanelRight, RectangleHorizontal, SquareDashed, Tags, Waypoints } from 'lucide-react';
import { EditorToolbar } from './EditorToolbar';
import { setProjectModelResolver } from './model';
import {
  projectEditorModel, setProjectEquipmentDocument, withProjectEquipmentDocument, withProjectEquipmentOverlay,
} from './library/project-overlay';
// Проектный overlay: снимки открытого проекта приоритетнее общего каталога.
setProjectModelResolver((id, instanceId)=>projectEditorModel(id, instanceId));
import { WireSettings } from './WireSettings';
import { FrameEditor } from './FrameEditor';
import { BusEditor } from './BusEditor';
import { CrossEditor } from './CrossEditor';
import { TerminalEditor } from './TerminalEditor';
import { TerminalContactEditor } from './TerminalContactEditor';
import { changeTerminalAssembly, terminalParts, registerTerminalVisuals, withNewTerminalPorts, isTerminalPortDevice, changeTerminalPorts } from './model';
import { FigureEditor, newFigure } from './FigureEditor';
import {nativeFiles} from './nativeFiles';
import type {RecentProject} from './nativeFiles';
import IfcWorkspace from './IfcWorkspace';
import type {IfcWorkspaceHandle, IfcSnapshot} from './IfcWorkspace';
import {adoptProject, beginProjectSwitch, getSession, isSaveCurrent, setPanel} from './session';
import {adoptUnifiedProject, currentUnifiedEquipment, packUnifiedDinproj, resetUnifiedProject, unpackUnifiedDinproj} from './project/app-file';
import type {UnifiedPackDocument, UnpackedUnified} from './project/app-file';
import { buildProjectEquipment } from './project/equipment';
import { getLibraryIndex } from './library/unified-library';
import type {CoreDocumentInfo, CoreSessionState, OpenedDocument, OpenedProject, OpenedV2, ProjectFormat} from './dinproj-v2';
import {coreErrorMessage, electricalOf, isOpenedV2, isZipBytes, saveCommandId, saveRoute} from './dinproj-v2';
import {buildProjectTree} from './shell/project-tree';
import { useRouteSnapshot } from './useRouteSnapshot';
import { createCommandLedger } from './adapter/guards';
import type { TreeNode } from './adapter/contract';
import {
  setEditorHandle, subscribeEditor,
  type EditorAction, type EditorCapabilities, type EditorTarget,
  type PanelEditorHandle, type PanelEditorInfo, type PanelEditorSlots,
} from './panel/editor-bridge';
import { resolveCatalogEntry } from './library';

/**
 * Снимок независимого документа проекта: содержимое щита, его собственная
 * история Undo/Redo и состояние вида. Активный документ живёт в обычном
 * состоянии редактора, остальные хранятся здесь и восстанавливаются при
 * переключении. Второй экземпляр редактора не создаётся.
 */
interface DocumentSnapshot {
  readonly kind: string;
  project: Project;
  past: Project[];
  future: Project[];
  dirty: boolean;
  view: View;
  /** Сырое содержимое документа из контейнера: сохраняется при переименовании. */
  content: unknown;
  name: string;
}

const storageKey = 'panel-workbench-v4';
const defaultsKey='din-studio-wire-defaults';
function loadWireDefaults(project:Project):WireDraft{if(project.wireDefaults)return project.wireDefaults;try{const v=localStorage.getItem(defaultsKey);if(v)return validateWireDraft(JSON.parse(v));}catch{}return structuredClone(defaultWireDraft);}
type PaneName='catalog'|'inspector';
type PaneLayout={swapped:boolean;leftOpen:boolean;rightOpen:boolean;leftWidth:number;rightWidth:number};
const paneLayoutKey='din-studio-pane-layout';
const paneDragType='application/x-din-pane';
const defaultPaneLayout:PaneLayout={swapped:false,leftOpen:true,rightOpen:true,leftWidth:250,rightWidth:250};
function loadPaneLayout():PaneLayout{
  try{
    const raw=localStorage.getItem(paneLayoutKey);
    if(!raw)return defaultPaneLayout;
    const value=JSON.parse(raw) as Partial<PaneLayout>;
    const width=(v:unknown,fallback:number)=>typeof v==='number'&&Number.isFinite(v)?clamp(Math.round(v),180,470):fallback;
    return {
      swapped:value.swapped===true,
      leftOpen:typeof value.leftOpen==='boolean'?value.leftOpen:true,
      rightOpen:typeof value.rightOpen==='boolean'?value.rightOpen:true,
      leftWidth:width(value.leftWidth,250),
      rightWidth:width(value.rightWidth,250),
    };
  }catch{return defaultPaneLayout;}
}
const millimeters = (number: number) => new Intl.NumberFormat('ru', { maximumFractionDigits: 1 }).format(number);
const tools: { mode: Mode; label: string; key: string; icon: typeof Hand }[] = [
  { mode: 'select', label: 'Выбор', key: 'V', icon: MousePointer2 }, { mode: 'wire', label: 'Провод', key: 'W', icon: Cable }, { mode: 'pan', label: 'Перемещение', key: 'H', icon: Hand },
];

function loadInitial() {
  try { const saved = localStorage.getItem(storageKey) ?? localStorage.getItem('panel-workbench-v3') ?? localStorage.getItem('panel-workbench-v2') ?? localStorage.getItem('panel-workbench-v1'); if (saved) return parseProject(saved); } catch { /* Start with the example if this browser cannot read its copy. */ }
  return null;
}
let localDb:Promise<IDBDatabase>|undefined;
function projectDb(){return localDb??=new Promise((resolve,reject)=>{try{const r=indexedDB.open('din-studio-projects',1);r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains('projects'))r.result.createObjectStore('projects');};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onblocked=()=>reject(new Error('IndexedDB blocked'));}catch(e){reject(e);}});}
async function readLocalProject():Promise<{project:Project|null;corrupted:boolean}>{
  try{
    const db=await projectDb();
    const value=await new Promise<unknown>((resolve,reject)=>{const r=db.transaction('projects','readonly').objectStore('projects').get('current');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
    if(value!==undefined&&value!==null){
      try{return {project:parseProject(JSON.stringify(value)),corrupted:false};}
      catch{return {project:loadInitial(),corrupted:true};}
    }
  }catch{}
  const legacy=loadInitial();
  return {project:legacy,corrupted:false};
}
async function readCheckpoint():Promise<Uint8Array|null>{
  const db=await projectDb();
  return new Promise((resolve,reject)=>{
    const request=db.transaction('projects').objectStore('projects').get('dinproj');
    request.onsuccess=()=>{
      const bytes:unknown=request.result;
      if(bytes==null)resolve(null);
      else if(bytes instanceof Uint8Array)resolve(bytes);
      else reject(new Error('Некорректная локальная копия DINPROJ.'));
    };
    request.onerror=()=>reject(request.error);
  });
}

async function writeCheckpoint(bytes:Uint8Array):Promise<void>{
  const db=await projectDb();
  await new Promise<void>((resolve,reject)=>{
    const tx=db.transaction('projects','readwrite',{durability:'strict'});
    tx.oncomplete=()=>resolve();
    tx.onabort=()=>reject(tx.error);
    tx.objectStore('projects').put(bytes,'dinproj');
  });
}

function download(filename: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const anchor = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}
function downloadBinary(filename: string, bytes: Uint8Array, type: string) {
  const url = URL.createObjectURL(new Blob([bytes as unknown as BlobPart], { type }));
  const anchor = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}
function bytesToBase64(bytes: Uint8Array): string {
  const CHUNK = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK) binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return btoa(binary);
}
function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
function filename(title: string) { return title.trim().replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '') || 'Проект'; }
function nextLabel(project: Project, prefix: string) {
  let number = 1;
  while (project.devices.some(device => device.label.toUpperCase() === `${prefix}${number}`)) number++;
  return `${prefix}${number}`;
}
function IconButton({ title, children, onClick, disabled }: { title: string; children: ReactNode; onClick: () => void; disabled?: boolean }) {
  return <button className="icon-button" type="button" title={title} aria-label={title} onClick={onClick} disabled={disabled}>{children}</button>;
}

export interface PanelEditorProps {
  readonly initial: Project | null;
  readonly embeddedRoutingCatalog?: string;
  /** Слоты оболочки Alpha 8; без них редактор работает автономно. */
  readonly slots?: PanelEditorSlots;
}

export function App({initial,embeddedRoutingCatalog,slots}:PanelEditorProps) {
  const embedded = Boolean(slots);
  const [project,setProject]=useState<Project>(()=>initial??blankProject('Новый проект','free'));
  const { routes: routeSnapshot, state: routeState } = useRouteSnapshot(project, embeddedRoutingCatalog);
  const routePending = routeSnapshot === undefined;
  const routeStatus = routeState === 'failed' ? 'Ошибка расчёта маршрутов' : 'Расчёт маршрутов…';
  const [home,setHome]=useState(!embedded);
  // В оболочке локальная копия читается асинхронно: до её завершения автосохранение
  // не должно записать пустой проект поверх предыдущей сессии.
  const [localReady,setLocalReady]=useState(false);
  const revisionRef=useRef(0);
  const projectRef=useRef(project);projectRef.current=project;
  const ledger=useMemo(()=>createCommandLedger(),[]);
  const [recovery,setRecovery]=useState<Project|null>(initial);
  const checkpointInFlight=useRef<Promise<void>|null>(null);
  const checkpointTimer=useRef<number|undefined>(undefined);
  const checkpointAction=useRef<()=>Promise<void>>(async()=>{});
  const [nativeFile,setNativeFile]=useState<string|null>(null);
  // Формат текущего файла определяется при открытии и сохраняется до следующего
  // открытия/нового проекта. Ссылка нужна синхронно в обработчиках меню.
  const formatRef=useRef<ProjectFormat|null>(null);
  const nativeFileRef=useRef<string|null>(null);nativeFileRef.current=nativeFile;
  // Активная v2-сессия Project Core. Пока она открыта, JSON/DINPROJ v1-писатели
  // не используются: сохранение идёт через Rust, а путь v2 не перепривязывается.
  const [v2Session,setV2Session]=useState<CoreSessionState|null>(null);
  const v2Ref=useRef<CoreSessionState|null>(null);v2Ref.current=v2Session;
  // Многодокументная структура v2: реестр зданий/щитов и содержимое неактивных
  // документов. Переключение щита не теряет правки и историю Undo/Redo.
  const [documents,setDocuments]=useState<readonly CoreDocumentInfo[]>([]);
  const [activeDocumentId,setActiveDocumentId]=useState<string|null>(null);
  const activeDocumentRef=useRef<string|null>(null);
  const documentsRef=useRef<Map<string,DocumentSnapshot>>(new Map());
  const [recents,setRecents]=useState<RecentProject[]>([]);
  const [fileBusy,setFileBusy]=useState(false);
  const busyRef=useRef(false);
  const refreshRecents=()=>{if(nativeFiles)void nativeFiles.recent().then(setRecents).catch(()=>{});};
  useEffect(()=>{refreshRecents();},[]);
  useMemo(()=>setCustomFigures(project.customFigures),[project.customFigures]);
  useEffect(()=>{setPanel(project);},[project]);
  const [figureDraft,setFigureDraft]=useState<CustomFigure|null>(null);
  const libraryInput=useRef<HTMLInputElement>(null);
  const [importPlan,setImportPlan]=useState<ImportPlan|null>(null);const [importBusy,setImportBusy]=useState(false);
  const [past, setPast] = useState<Project[]>([]);
  const [future, setFuture] = useState<Project[]>([]);
  const pastRef=useRef(past);pastRef.current=past;
  const futureRef=useRef(future);futureRef.current=future;
  const [selection, setSelectionBase] = useState<Selection>(null);
  const [selectedIds,setSelectedIds]=useState<string[]>([]);
  const [showContacts,setShowContacts]=useState(false);
  const [groupGhost,setGroupGhost]=useState<Project|null>(null);
  const [clipboard,setClipboard]=useState<DeviceClipboard|null>(null);
  const pointer=useRef<Point|null>(null);
  const [menu,setMenu]=useState<Point|null>(null);
  function setSelection(next:Selection){
    if(next?.kind==='device'&&project.devices.find(d=>d.id===next.id)?.layoutGroup){selectDevices([next.id],false);return;}
    setSelectionBase(next);setSelectedIds(next?.kind==='device'?[next.id]:[]);}
  function selectDevices(ids:string[],additive:boolean){
    const known=new Set(project.devices.map(d=>d.id));
    if(ids.every(id=>known.has(id)))ids=expandGroups(project,ids);
    const next=additive?[...selectedIds.filter(id=>!ids.includes(id)),...ids.filter(id=>!selectedIds.includes(id))]:ids;setSelectedIds(next);setSelectionBase(next.length===1?{kind:'device',id:next[0]}:null);}

  const [terminalAssembly,setTerminalAssembly]=useState<string|null>(null);
  const [ghost, setGhost] = useState<Device | null>(null);
  const [mode, setMode] = useState<Mode>('select');
  const [start, setStart] = useState<Endpoint | null>(null);
  const [snap, setSnap] = useState(true);
  const [edge, setEdge]=useState(true); const [guideX,setGuideX]=useState(5);const [guideY,setGuideY]=useState(5);
  const [view, setView] = useState<View>(initialView);
  const viewRef=useRef(view);viewRef.current=view;
  const [search, setSearch] = useState('');
  const [customCatalogSession, setCustomCatalogSession] = useState(0);
  const [inspectorTab, setInspectorTab] = useState<'properties' | 'connections' | 'layers'>('properties');
  const [panes,setPanes]=useState<PaneLayout>(loadPaneLayout);
  const {leftOpen,rightOpen,leftWidth,rightWidth,swapped}=panes;
  function setLeftOpen(value:boolean){setPanes(p=>({...p,leftOpen:value}));}
  function setRightOpen(value:boolean){setPanes(p=>({...p,rightOpen:value}));}
  function setPaneWidth(side:'left'|'right',width:number){setPanes(p=>side==='left'?{...p,leftWidth:width}:{...p,rightWidth:width});}
  function swapPanes(){if(slots?.swapDocks)slots.swapDocks();else setPanes(p=>({...p,swapped:!p.swapped}));}
  const canvasArea=useRef<HTMLDivElement>(null);const paneDrag=useRef<{side:'left'|'right';x:number;width:number}|null>(null);
  function beginPaneResize(e:ReactPointerEvent<HTMLDivElement>,side:'left'|'right'){
    // Стартуем от реально показанной панели: сохранённая ширина может быть
    // ограничена CSS после уменьшения окна, и иначе первый dx уходит впустую.
    const pane=e.currentTarget.parentElement?.querySelector<HTMLElement>(side==='left'?'.library':'.inspector');
    const shown=pane?Math.round(pane.getBoundingClientRect().width):side==='left'?leftWidth:rightWidth;
    paneDrag.current={side,x:e.clientX,width:shown};
    e.currentTarget.setPointerCapture(e.pointerId);e.preventDefault();
  }
  function resizePane(e:ReactPointerEvent<HTMLDivElement>){
    const p=paneDrag.current;if(!p)return;
    const direction=(p.side==='left')!==swapped?1:-1;
    // Тот же предел, что и в CSS min(...,26vw): сохранённое число совпадает с показанным.
    const max=Math.max(180,Math.min(470,Math.round(window.innerWidth*.26)));
    setPaneWidth(p.side,Math.round(clamp(p.width+(e.clientX-p.x)*direction,180,max)));
  }
  function startPaneDrag(e:ReactDragEvent<HTMLDivElement>,panel:PaneName){if(!e.dataTransfer)return;e.dataTransfer.setData(paneDragType,panel);e.dataTransfer.setData('text/plain',panel);e.dataTransfer.effectAllowed='move';}
  function paneDragOver(e:ReactDragEvent<HTMLElement>){if(e.dataTransfer?.types&&Array.from(e.dataTransfer.types).includes(paneDragType))e.preventDefault();}
  function paneDrop(e:ReactDragEvent<HTMLElement>,target:PaneName){const source=e.dataTransfer?.getData(paneDragType);if((source==='catalog'||source==='inspector')&&source!==target){e.preventDefault();e.stopPropagation();swapPanes();}}
  function paneDropOnCanvas(e:ReactDragEvent<HTMLElement>){const source=e.dataTransfer?.getData(paneDragType);if(source!=='catalog'&&source!=='inspector')return;const rect=e.currentTarget.getBoundingClientRect();const side=e.clientX<rect.left+rect.width/2?'left':'right';const current=source==='catalog'?(swapped?'right':'left'):(swapped?'left':'right');if(side!==current){e.preventDefault();e.stopPropagation();swapPanes();}}
  useEffect(()=>{try{localStorage.setItem(paneLayoutKey,JSON.stringify(panes));}catch{}},[panes]);
  const [page, setPage] = useState<'editor' | 'list'>('editor');
  const specificationDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = specificationDialog.current;
    if (page === 'list' && dialog && !dialog.open) dialog.showModal();
  }, [page]);
  const [workspace, setWorkspace] = useState<'panel' | 'ifc'>('panel');
  // Remounting the IFC workspace on a project change discards the old viewer
  // instance; workspace switches inside one project keep the same key.
  const [projectKey, setProjectKey] = useState(0);
  const ifcRef = useRef<IfcWorkspaceHandle>(null);
  const [autosave, setAutosave] = useState(true);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [help, setHelp] = useState(false);
  const [newMenu, setNewMenu] = useState(false);
  const newMenuRef=useRef<HTMLButtonElement>(null);
  const [activeLayer, setActiveLayer] = useState('base');
  const [panelDialog,setPanelDialog]=useState(false);
  const [panelConfig,setPanelConfig]=useState<PanelConfig>({...defaultPanel});
  const [cabinetDialog,setCabinetDialog]=useState(false);
  const [cabinetDraft,setCabinetDraft]=useState<CabinetConfig>({...defaultCabinet});
  const [mountDialog,setMountDialog]=useState<MountKind|null>(null);
  const [mountDraft,setMountDraft]=useState<MountElement>({id:'',kind:'rail',name:'',x:30,y:100,width:600,height:RAIL_HEIGHT});
  const [mountGhost,setMountGhost]=useState<Project|null>(null);
  const [guideAxis,setGuideAxis]=useState<'x'|'y'>('x');
  const [guidePosition,setGuidePosition]=useState(0);
  const layerId=project.layers.some(l=>l.id===activeLayer)?activeLayer:'base';
  const automatic=['base','din-case','din-ducts','din-wires'].includes(layerId);
  const deviceLayer=automatic?'base':layerId;
  const wireLayer=automatic&&project.layers.some(l=>l.id==='din-wires')?'din-wires':layerId;
  const updateLayer=(id:string,patch:Partial<Layer>)=>{
    if(patch.hidden||patch.locked)clearDrawing();
    commit({...project,layers:project.layers.map(l=>l.id===id?{...l,...patch}:l)});
  };
  const [wireDraft,setWireDraft]=useState<WireDraft>(()=>loadWireDefaults(project));
  const [wireStarts,setWireStarts]=useState<Endpoint[]>([]);const [wireEnds,setWireEnds]=useState<Endpoint[]>([]);
  const drawingColors=wireDraft.style.kind==='power'?[wireDraft.color]:wireDraft.style.kind==='twisted'?(wireDraft.pairMode==='single'?[wireDraft.pairColor]:['#f8f8f8',wireDraft.pairColor]):wireDraft.conductors;
  const clearDrawing=()=>{setStart(null);setWireStarts([]);setWireEnds([]);};
  function changeWireDefaults(d:WireDraft){setWireDraft(d);if(d.style.kind!==wireDraft.style.kind||d.pairMode!==wireDraft.pairMode||d.conductors.length!==wireDraft.conductors.length||d.interfaceName!==wireDraft.interfaceName)clearDrawing();try{localStorage.setItem(defaultsKey,JSON.stringify(d));}catch{}commit({...project,wireDefaults:d});}

  const fileInput = useRef<HTMLInputElement>(null);
  function saveFigure(f:CustomFigure){const existing=project.customFigures.find(x=>x.id===f.id);const used=existing&&project.devices.some(d=>figureModelIds(existing).includes(d.model));if(used){f={...f,id:uid(),name:f.name+' (новая редакция)'};}const figures=validateLibrary([...project.customFigures.filter(x=>x.id!==f.id),f]);commit({...project,customFigures:figures});setFigureDraft(null);setCustomCatalogSession(session=>session+1);setSearch('');setNotice(used?'Сохранена новая редакция, старые экземпляры не изменены.':'Фигура сохранена в каталоге проекта.');}
  async function importLibrary(e:ChangeEvent<HTMLInputElement>){const files=Array.from(e.target.files??[]);e.target.value='';if(!files.length)return;setImportBusy(true);setError('');try{if(files.length>2000||files.reduce((n,f)=>n+f.size,0)>150_000_000)throw new Error('Пакет превышает 2000 файлов или 150 МБ.');const plan=prepareFigureImport(await Promise.all(files.map(async file=>({name:file.name,text:await file.text()}))),project.customFigures);setImportPlan(plan);}catch(e){setError(e instanceof Error?e.message:'Ошибка импорта');}finally{setImportBusy(false);}}
  function applyFigureImport(){if(!importPlan)return;try{const plan=prepareFigureImport([{name:'preview.json',text:exportFigureLibrary(importPlan.incoming)}],project.customFigures);if(plan.added)commit({...project,customFigures:plan.figures});setImportPlan(null);setCustomCatalogSession(session=>session+1);setSearch('');setNotice('Добавлено фигур: '+plan.added+'; без изменений: '+plan.unchanged+'. Скачайте JSON проекта для резервной копии.');}catch(e){setError(e instanceof Error?e.message:'Ошибка импорта');setImportPlan(null);}}
  const dirty = useRef(false);
  const selectedDevice = selection?.kind === 'device' ? project.devices.find(device => device.id === selection.id) : undefined;
  const selectedWire = selection?.kind === 'wire' ? project.wires.find(wire => wire.id === selection.id) : undefined;
  const selectedMount = selection?.kind === 'mount' ? projectMounts(project).find(mount => mount.id === selection.id) : undefined;
  const displayProject=groupGhost??mountGhost??project;
  const devices = useMemo(()=>groupGhost?groupGhost.devices:ghost ? project.devices.map(device => device.id === ghost.id ? ghost : device) : project.devices,[groupGhost,ghost,project.devices]);
  const length = useMemo(()=>project.wires.reduce((sum, wire) => sum + routeLength(routeSnapshot?.get(wire.id) ?? []), 0),[project.wires,routeSnapshot]);
  const enclosure = projectEnclosure(project);
  const cabinetOverflowDevices=project.layout==='cabinet'?cabinetOverflow(project):[];
  const printPoints=useMemo(()=>project.layout==='free'?project.devices.flatMap(d=>{const m=deviceModel(d)!;return [{x:d.x-20,y:d.y-20},{x:d.x+m.width+20,y:d.y+m.height+20}];}).concat(project.wires.flatMap(w=>routeSnapshot?.get(w.id)??[])):[],[project,routeSnapshot]);
  const printArt=useMemo(()=><BoardArt devices={project.devices} project={project} routeSnapshot={routeSnapshot} print />,[project,routeSnapshot]);
  const printBox=printPoints.length?(()=>{const x=Math.min(...printPoints.map(p=>p.x))-10,y=Math.min(...printPoints.map(p=>p.y))-10;return `${x} ${y} ${Math.max(...printPoints.map(p=>p.x))-x+10} ${Math.max(...printPoints.map(p=>p.y))-y+10}`;})():`0 0 ${enclosure.width} ${enclosure.height}`;

  checkpointAction.current=saveCheckpoint;
  useEffect(()=>{
    if(home||!localReady||fileBusy||checkpointTimer.current!==undefined)return;
    if(!dirty.current&&!v2Session?.dirty&&![...documentsRef.current.values()].some(item=>item.dirty))return;
    checkpointTimer.current=window.setTimeout(()=>{
      checkpointTimer.current=undefined;
      if(busyRef.current)return;
      void checkpointAction.current().catch(()=>{});
    },350);
  },[project,documents,home,localReady,fileBusy,v2Session]);
  useEffect(()=>()=>window.clearTimeout(checkpointTimer.current),[]);

  useEffect(()=>{
    let active=true;
    const generation=getSession().generation;
    void (async()=>{
      try{
        const bytes=await readCheckpoint();
        if(bytes){
          const unpacked=await unpackUnifiedDinproj(bytes,{parseProject});
          if(!active||generation!==getSession().generation)return;
          setRecovery(unpacked.project);
          if(embedded){
            applyUnifiedContainer(unpacked,null);
            dirty.current=true;
          }
          return;
        }
        const {project:saved,corrupted}=await readLocalProject();
        if(!active||generation!==getSession().generation)return;
        if(corrupted)throw new Error('Некорректная локальная копия проекта.');
        if(saved){
          setRecovery(saved);
          if(embedded)installProject(saved);
        }
      }catch{
        if(active&&generation===getSession().generation)
          setError('Локальная копия недоступна и не перезаписана. Откройте файл или создайте новый проект.');
      }finally{
        if(active&&generation===getSession().generation)setLocalReady(true);
      }
    })();
    return ()=>{active=false;};
  },[embedded]);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 3500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(()=>{
    const blocked=(id?:string)=>layerFlag(project,id,'locked')||layerFlag(project,id,'hidden');
    if((selectedMount&&blocked(mountLayer(selectedMount.kind)))||
       (selectedWire&&blocked(selectedWire.layerId))||
       project.devices.some(d=>blocked(d.layerId)&&selectedIds.includes(d.id))){
      setSelection(null);
    }
  },[project,selection,selectedIds]);
  function commit(next: Project) {
    dirty.current = true;
    revisionRef.current+=1;
    setPast(previous => [...previous.slice(-79), project]);
    setFuture([]);
    setProject(next);
  }
  function changeTool(next: Mode) { setMode(next); clearDrawing(); setError(''); if (next === 'wire') setSelection(null); }
  function resetTemporary() { setTerminalAssembly(null); setSelection(null); setGhost(null);setGroupGhost(null);setMountGhost(null);setMountDialog(null); changeTool('select'); }
  function undo() {
    const prior = past.at(-1);
    if (!prior) return;
    setPast(past.slice(0, -1)); setFuture([project, ...future]); setProject(prior); resetTemporary(); dirty.current = true; revisionRef.current+=1;
  }
  function redo() {
    const next = future[0];
    if (!next) return;
    setPast([...past, project]); setFuture(future.slice(1)); setProject(next); resetTemporary(); dirty.current = true; revisionRef.current+=1;
  }
  function addDevice(modelId: string, requested?: Point): string | null {
    // ALPHA8-J2-A: добавление устройства сверяет стабильный ID с единой
    // библиотекой; геометрия и поведение остаются за редактором Щитовой.
    const entry = resolveCatalogEntry(modelId);
    const model = entry?.model;
    if (!model||!isCatalogModel(modelId)) return null;
    const layerId=deviceLayer;
    if (layerFlag(project,layerId,'locked')||layerFlag(project,layerId,'hidden')) {setError('Выберите видимый незаблокированный слой.');return null;}
    if (!enclosure.free && (model.width > enclosure.width || model.height > enclosure.height)) {
      setError('Фигура больше монтажного поля. Для крупных фигур создай пустой проект со свободным холстом.');
      return null;
    }
    const basePoint = requested ? positionDevice(snap&&enclosure.free?mechanicalSnap(guideSnap(requested,project.guides,{x:guideX,y:guideY}),model,project.devices):requested, model, snap, enclosure, project.devices) : findSlot(model, project.devices, enclosure);
    const point=basePoint&&requested&&snap&&edge&&!enclosure.panelParts?edgeSnap(basePoint,model,project.devices,enclosure):basePoint;
    if (!point || !deviceFits(point, model, project.devices)) { setError(requested ? 'Здесь уже стоит модуль. Выбери свободное место.' : 'На монтажном поле нет свободного места для этого модуля.'); return null; }
    const device = { ...point, id: uid(), model: modelId, layerId, label: model.graphic ? '' : nextLabel(project, model.prefix), notes: '' };
    const base=isFrameDevice(device)?{...device,frame:frameFromDevice(device)}:withNewTerminalPorts(device);
    const created=bindDeviceMount(project,base);
    commit({ ...project, devices: [...project.devices, created] });
    changeTool('select'); setSelection({ kind: 'device', id: device.id });
    return device.id;
  }
  function movingIds(device:Device,ids:string[]){
    if(device.assembly&&ids.length===1){ids=terminalParts(project,device.assembly).map(d=>d.id);}
    if(device.frame&&ids.length===1){const f=device.frame;ids=[device.id,...project.devices.filter(d=>d.id!==device.id&&d.x>=device.x&&d.y>=device.y&&d.x+deviceModel(d)!.width<=device.x+f.width&&d.y+deviceModel(d)!.height<=device.y+f.height).map(d=>d.id)];}
    return ids;
  }
  function positionDeviceExact(device:Device,point:Point){
    if(device.x===point.x&&device.y===point.y){setError('');return;}
    const ids=movingIds(device,[device.id]);
    const moved=translateSelection(project,ids,{x:point.x-device.x,y:point.y-device.y});
    if(!moved){setError('Позиция недоступна. Проверьте границы, наложения и блокировку слоёв.');return;}
    const picked=new Set(ids);
    commit({...moved,devices:moved.devices.map(d=>picked.has(d.id)?bindDeviceMount(moved,d):d)});
    setError('');
  }
  function moveDevice(device: Device, position: Point, done: boolean, free: boolean, ids:string[]) {
    ids=movingIds(device,ids);

    if(ids.length>1){
      let dx=position.x-device.x,dy=position.y-device.y;
      // Группа прилипает по ведущему устройству: остальные получают тот же
      // вектор, поэтому сетка модулей и ряд рейки не ломаются.
      if(snap&&!free){const delta=snapGroupDelta(position,device,deviceModel(device)!,enclosure,occupancyDevices(project,ids));dx=delta.x;dy=delta.y;}
      const delta={x:Math.round(dx*10)/10,y:Math.round(dy*10)/10};const next=translateSelection(project,ids,delta);
      if(!done){setGroupGhost(next??null);return;}setGroupGhost(null);if(!next){setError('Перемещение группы невозможно: пересечение, граница или блокировка.');return;}if(delta.x||delta.y){commit(next);setError('');}return;}

    if(layerFlag(project,device.layerId,'locked'))return;
    const model = deviceModel(device)!;
    const basePoint = positionDevice(snap&&!free&&enclosure.free?mechanicalSnap(guideSnap(position,project.guides,{x:guideX,y:guideY}),model,project.devices,device.id):position, model, snap && !free, enclosure, occupancyDevices(project,[device.id]));
    const point=basePoint&&snap&&!free&&edge&&!enclosure.panelParts?edgeSnap(basePoint,model,project.devices,enclosure,device.id):basePoint;
    if (!point) return;
    const next = { ...device, ...point };
    const fits = deviceFits(next, model, project.devices, device.id);
    if (!done) { setGhost(next); return; }
    setGhost(null);
    if (!fits) { setError('Перемещение отменено: модули перекрываются.'); return; }
    if (device.x !== next.x || device.y !== next.y) updateDevice(next);
    setError('');
  }
  function updateDevice(device: Device) { const bound=bindDeviceMount(project,device);commit({ ...project, devices: project.devices.map(current => current.id === bound.id ? bound : current) }); }
  function moveMountBy(mount:MountElement,position:Point,done:boolean){
    const next={x:Math.round(position.x*10)/10,y:Math.round(position.y*10)/10};
    if(!done){setMountGhost({...project,mounts:projectMounts(project).map(m=>m.id===mount.id?{...m,...next}:m)});return;}
    setMountGhost(null);
    try{const result=moveMount(project,mount.id,next);commit(result.project);setError('');if(result.overflow.length)setNotice('За границами монтажного элемента: '+result.overflow.length+'. Оборудование не удалено.');}
    catch(reason){setError(reason instanceof Error?reason.message:'Не удалось переместить монтажный элемент');}
  }
  function resizeMountBy(mount:MountElement,size:{x:number;width:number},done:boolean){
    const next={name:mount.name,x:Math.round(size.x*10)/10,y:mount.y,width:Math.round(size.width*10)/10};
    if(!done){setMountGhost({...project,mounts:projectMounts(project).map(m=>m.id===mount.id?{...m,...next}:m)});return;}
    setMountGhost(null);
    try{const result=changeMount(project,mount.id,next,false);commit(result.project);setError('');setNotice(result.overflow.length?'Оборудование за границами рейки: '+result.overflow.length+'. Оно не перемещалось и не удалялось.':'Длина рейки изменена.');}
    catch(reason){setError(reason instanceof Error?reason.message:'Не удалось изменить длину рейки');}
  }
  function applyMount(patch:Partial<MountElement>){
    if(!selectedMount)return;
    try{const result=changeMount(project,selectedMount.id,{...selectedMount,...patch});commit(result.project);setError('');if(result.overflow.length)setNotice('За границами монтажного элемента: '+result.overflow.length+'. Оборудование не удалено.');}
    catch(reason){setError(reason instanceof Error?reason.message:'Не удалось изменить монтажный элемент');}
  }
  function openMountDialog(kind:MountKind,at?:Point){
    if(layerFlag(project,mountLayer(kind),'locked')||layerFlag(project,mountLayer(kind),'hidden')){
      setError('Для добавления элемента покажите и разблокируйте его слой.');return;
    }
    const count=projectMounts(project).filter(m=>m.kind===kind).length+1;
    const width=Math.max(10,Math.min(enclosure.free?600:enclosure.width-60,600));
    const height=kind==='rail'?RAIL_HEIGHT:kind==='duct'?Math.min(40,width):Math.max(10,Math.min(enclosure.free?1000:enclosure.height-60,1000));
    setMountDraft({id:'',kind,name:mountKindLabels[kind]+' '+count,x:30,y:Math.min(30+(count-1)*120,Math.max(30,enclosure.height-height-30)),width,height});
    if(at)setMountDraft(d=>({...d,
      x:Math.round((enclosure.free?at.x:clamp(at.x,0,Math.max(0,enclosure.width-width)))*10)/10,
      y:Math.round((enclosure.free?at.y:clamp(at.y,0,Math.max(0,enclosure.height-height)))*10)/10
    }));
    setMountDialog(kind);setError('');
  }
  function applyMountDialog(){
    if(!mountDialog)return;
    try{const result=createMount(project,mountDraft);commit(result.project);setSelection({kind:'mount',id:result.mount.id});setMountDialog(null);setError('');setNotice(mountDialog==='duct'?'Кабельный канал добавлен.':mountDialog==='rail'?'DIN-рейка добавлена.':'Монтажная панель добавлена.');}
    catch(reason){setError(reason instanceof Error?reason.message:'Не удалось добавить монтажный элемент');}
  }
  function updateWire(wire: Wire) {
    const previous = project.wires.find(w => w.id === wire.id);
    if (previous) {
      const startChanged = !equalEndpoint(previous.from, wire.from);
      const endChanged = !equalEndpoint(previous.to, wire.to);
      if (previous.sourceEndLabels && wireStyle(previous).labelMode !== wireStyle(wire).labelMode) wire = { ...wire, sourceEndLabels: undefined };
      else if (previous.sourceEndLabels && (startChanged || endChanged)) {
        // Сбрасываем только подпись перенесённого конца; второй контакт не менялся.
        const sourceEndLabels = {
          start: startChanged ? '' : wire.sourceEndLabels?.start ?? previous.sourceEndLabels.start,
          end: endChanged ? '' : wire.sourceEndLabels?.end ?? previous.sourceEndLabels.end,
        };
        wire = { ...wire, sourceEndLabels: sourceEndLabels.start || sourceEndLabels.end ? sourceEndLabels : undefined };
      }
      if (previous.sourceRoute && (previous.waypoints !== wire.waypoints || previous.bundle !== wire.bundle || previous.avoidObstacles !== wire.avoidObstacles || startChanged || endChanged)) wire = { ...wire, sourceRoute: undefined };
    }
    commit({ ...project, wires: project.wires.map(current => current.id === wire.id ? wire : current) });
  }
  function moveWireEnd(wire: Wire, end: 'start' | 'end', point: Point) {
    setError('');setNotice('');
    if(layerFlag(project,wire.layerId,'locked')){setError('Слой заблокирован.');return;}
    const target=findEndpointAt(project.devices.filter(d=>visibleDevice(project,d)&&!layerFlag(project,d.layerId,'locked')),point,END_SNAP_RADIUS);
    if(!target){setError('Отпустите конец жилы на контакте аппарата.');return;}
    if(equalEndpoint(end==='start'?wire.from:wire.to,target)){setSelection({kind:'wire',id:wire.id});return;}
    const result=retargetWire(wire,end,target,project.wires,project.devices);
    if('error' in result){setError(result.error);return;}
    updateWire(result.wire);
    setSelection({kind:'wire',id:wire.id});
    setNotice('Конец жилы перенесён на другой контакт.');
  }
  function contact(endpoint: Endpoint) {
    const layerId=wireLayer;
    setError('');
    if(layerFlag(project,layerId,'locked')||layerFlag(project,layerId,'hidden')){setError('Выберите доступный слой.');return;}
    const count=drawingColors.length;
    if(wireStarts.length<count){setWireStarts([...wireStarts,endpoint]);setStart(endpoint);return;}
    const i=wireEnds.length,from=wireStarts[i];if(!from)return;
    if(equalEndpoint(from,endpoint)){setError('Начало и конец жилы должны различаться.');return;}
    const duplicate=(a:Endpoint,b:Endpoint)=>project.wires.some(w=>(equalEndpoint(w.from,a)&&equalEndpoint(w.to,b))||(equalEndpoint(w.from,b)&&equalEndpoint(w.to,a)));
    if(duplicate(from,endpoint)||wireEnds.some((end,j)=>(equalEndpoint(wireStarts[j],from)&&equalEndpoint(end,endpoint))||(equalEndpoint(wireStarts[j],endpoint)&&equalEndpoint(end,from)))){setError('Между этими контактами уже есть провод.');return;}
    const ends=[...wireEnds,endpoint];if(ends.length<count){setWireEnds(ends);setStart(wireStarts[ends.length]);return;}
    const currentWires=normalizeWireIndices(project.wires);const groupId=count>1?uid():undefined;const added:Wire[]=[];let profileFallback=false;
    for(let j=0;j<count;j++){const suggested=wireDraft.style.kind==='power'&&wireDraft.style.sectionMode==='profile'?profileSection(project.devices,wireStarts[j],ends[j],wireDraft.profileRules):undefined;if(wireDraft.style.sectionMode==='profile'&&suggested===undefined)profileFallback=true;const section=suggested??wireDraft.section;added.push({id:uid(),index:nextWireIndex([...currentWires,...added]),layerId,avoidObstacles:!wireDraft.style.guideX&&!wireDraft.style.guideY,from:wireStarts[j],to:ends[j],color:wireDraft.style.kind==='power'?resolvePhaseColor(project.devices,wireStarts[j],ends[j],wireDraft,[...currentWires,...added]):drawingColors[j],section,style:{...wireDraft.style,ferruleColor:resolveFerruleColor(wireDraft,section)},...(groupId?{groupId,conductor:`${j+1}/${count}`}:{ }),...(wireDraft.style.kind==='interface'?{cableName:wireDraft.interfaceName}:{})});}
    commit({...project,wireDefaults:wireDraft,wires:[...currentWires,...added]});changeTool('select');setSelection({kind:'wire',id:added[0].id});setNotice(profileFallback?'Соединение добавлено: нет правила профиля, использовано ручное сечение.':count===1?'Провод добавлен':`Кабель добавлен: ${count} жил.`);
  }
  function patchSelectedWire(d:WireDraft){if(!selectedWire||layerFlag(project,selectedWire.layerId,'locked'))return;updateWire({...selectedWire,color:resolvePhaseColor(project.devices,selectedWire.from,selectedWire.to,d,project.wires.filter(w=>w.id!==selectedWire.id)),section:d.section,style:{...d.style,ferruleColor:resolveFerruleColor(d,d.section)}});}

  const selectedGroups=new Set(project.devices.filter(d=>d.layoutGroup&&selectedIds.includes(d.id)).map(d=>d.layoutGroup));
  const hasGroups=selectedGroups.size>0;
  const singleGroup=selectedGroups.size===1&&selectedIds.every(id=>project.devices.find(d=>d.id===id)?.layoutGroup);
  function canvasPoint(at:Point|null){
    const world=canvasArea.current?.querySelector<SVGGElement>('[data-world]')?.getScreenCTM();
    return at&&world?new DOMPoint(at.x,at.y).matrixTransform(world.inverse()):undefined;
  }
  function openContext(e:React.MouseEvent){
    const target=contextTarget(e.target);
    if(!target)return;
    e.preventDefault();
    if(mode!=='select'){changeTool('select');return;}
    if(target.kind==='device'){
      if(!selectedIds.includes(target.id)){
        const ids=expandGroups(project,[target.id]);
        if(!ids.length){setError('В группе есть скрытые или заблокированные фигуры.');return;}
        selectDevices(ids,false);
      }
    }else if(target.kind==='canvas')setSelection(null);
    else setSelection(target);
    setMenu({x:e.clientX,y:e.clientY});
  }
  function contextItems(at:Point):MenuItem[]{
    const items:MenuItem[]=[];
    const properties={label:'Свойства',run:()=>setRightOpen(true)};
    const duplicate={label:'Дублировать',shortcut:'Ctrl+D',run:()=>{
      try{duplicateSelected();}catch(error){setError(error instanceof Error?error.message:'Не удалось создать копию.');}
    }};
    if(selectedIds.length){
      items.push({label:'Копировать',shortcut:'Ctrl+C',run:()=>editSelection('copy')},
        {label:'Вырезать',shortcut:'Ctrl+X',run:()=>editSelection('cut')},duplicate);
      if(selectedIds.length>1&&!singleGroup)items.push({label:'Сгруппировать',shortcut:'Ctrl+G',separator:true,run:()=>editSelection('group')});
      if(hasGroups)items.push({label:'Разгруппировать',shortcut:'Ctrl+Shift+G',run:()=>editSelection('ungroup')});
      if(selectedIds.length>1&&!singleGroup)items.push({label:'Выравнивание и зазоры',run:()=>setRightOpen(true)});
    }else if(selectedMount){
      if(selectedMount.kind==='duct')items.push({label:'Повернуть на 90°',run:()=>applyMount({width:selectedMount.height,height:selectedMount.width})});
      items.push(duplicate);
    }else if(selectedWire){
      items.push({label:'Автоматический маршрут',disabled:!selectedWire.waypoints?.length&&!selectedWire.sourceRoute?.length,run:()=>updateWire({...selectedWire,waypoints:[]})});
    }else{
      items.push({label:'Вставить',shortcut:'Ctrl+V',disabled:!clipboard,run:()=>editSelection('paste',at)},
        {label:'Выделить всё',shortcut:'Ctrl+A',run:()=>selectDevices(project.devices.map(d=>d.id),false)},
        {label:'Монтажная панель',separator:true,run:()=>openMountDialog('panel',canvasPoint(at))},
        {label:'DIN-рейка',run:()=>openMountDialog('rail',canvasPoint(at))},
        {label:'Кабельный канал',run:()=>openMountDialog('duct',canvasPoint(at))},
        {label:'Показать весь щит',separator:true,run:fitBoard},
        {label:'Отменить',shortcut:'Ctrl+Z',disabled:!past.length,run:undo},
        {label:'Повторить',shortcut:'Ctrl+Y',disabled:!future.length,run:redo});
      return items;
    }
    items.push({...properties,separator:true},{label:'Удалить',danger:true,shortcut:'Del',run:removeSelection});
    return items;
  }
  function editSelection(action:'copy'|'cut'|'paste'|'group'|'ungroup',at=pointer.current){
    try{
      setError('');
      if(action==='group'||action==='ungroup'){
        if(action==='ungroup'&&!hasGroups||action==='group'&&singleGroup)return;
        commit(groupSelection(project,selectedIds,action==='ungroup'));
        setNotice(action==='group'?'Фигуры объединены.':'Группировка снята.');
      }else if(action==='paste'){
        if(!clipboard)return;
        const point=canvasPoint(at);
        const next=pasteDevices(project,clipboard,point);
        commit(next.project);selectDevices(next.ids,false);
        // After undo, a cut can be pasted again with its original connections.
        setNotice('Вставлено фигур: '+next.ids.length);
      }else{
        const result=captureDevices(project,selectedIds,action==='cut');
        setClipboard(result.clip);
        if(action==='cut'){commit(result.project);setSelection(null);}
        setNotice((action==='cut'?'Вырезано: ':'Скопировано: ')+result.clip.ids.length+'. Наведите курсор на поле и нажмите Ctrl+V.');
      }
    }catch(reason){setError(reason instanceof Error?reason.message:'Операция отменена.');}
  }
  function arrange(action:ArrangeAction){
    try{
      const next=arrangeSelection(project,selectedIds,action);
      if(next!==project)commit(next);
      setError('');
      setNotice(next===project?'Фигуры уже расположены так.':action.startsWith('gap')?'Зазоры выровнены.':'Фигуры выровнены.');
    }catch(reason){setError(reason instanceof Error?reason.message:'Не удалось расположить фигуры.');}
  }
  function duplicateSelected(){
    if(selection?.kind==='mount'){
      const next=duplicateMount(project,selection.id);
      if(!next){setError('Монтажный элемент не найден.');return;}
      commit(next.project);setSelection({kind:'mount',id:next.mount.id});setNotice('Монтажный элемент скопирован. Оборудование не дублировалось.');return;
    }
    const next=duplicateSelection(project,selectedIds);if(!next){setError('Нет свободного места справа или выбран заблокированный слой.');return;}commit(next.project);selectDevices(next.ids,false);setNotice('Группа скопирована вместе с внутренними соединениями.');}
  function removeSelection() {
    if(selectedIds.length===1&&selectedDevice?.assembly&&terminalParts(project,selectedDevice.assembly).length>1){setTerminalAssembly(selectedDevice.assembly);setRightOpen(true);setNotice('Удалите клемму в конструкторе сборки.');return;}
    if(selectedIds.length>1){const ids=new Set(selectedIds);if(project.devices.some(d=>ids.has(d.id)&&layerFlag(project,d.layerId,'locked'))||project.wires.some(w=>(ids.has(w.from.device)||ids.has(w.to.device))&&layerFlag(project,w.layerId,'locked'))){setError('Группа или связанные провода на заблокированном слое.');return;}commit({...project,devices:project.devices.filter(d=>!ids.has(d.id)),wires:project.wires.filter(w=>!ids.has(w.from.device)&&!ids.has(w.to.device))});resetTemporary();return;}
    if (!selection) return;
    if(selection.kind==='mount'){
      const mount=selectedMount;if(!mount)return;
      const attached=mountAttachments(project,mount);
      if(attached.length&&!window.confirm(`На элементе «${mount.name}» размещено ${attached.length} объектов. Удалить монтажный элемент? Оборудование останется на месте.`))return;
      commit(removeMount(project,mount.id).project);resetTemporary();setNotice('Монтажный элемент удалён. Оборудование не удалено.');return;
    }
    if(layerFlag(project,selectedDevice?.layerId??selectedWire?.layerId,'locked')||(selectedDevice&&project.wires.some(w=>(w.from.device===selectedDevice.id||w.to.device===selectedDevice.id)&&layerFlag(project,w.layerId,'locked')))){setError('Слой заблокирован.');return;}
    if (selection.kind === 'wire') commit({ ...project, wires: project.wires.filter(wire => wire.id !== selection.id) });
    else commit({ ...project, devices: project.devices.filter(device => device.id !== selection.id), wires: project.wires.filter(wire => wire.from.device !== selection.id && wire.to.device !== selection.id) });
    resetTemporary();
  }
  // Команды адаптера Alpha 8: только вызовы существующих правил модели и
  // единственного commit() редактора. Никакой второй истории или копии store.
  function moveDevicesExact(ids: readonly string[], delta: Point): string[] | null {
    const known=new Set(project.devices.map(d=>d.id));
    const target=ids.filter(id=>known.has(id));
    if(!target.length||(delta.x===0&&delta.y===0))return target;
    if(project.devices.some(d=>target.includes(d.id)&&(layerFlag(project,d.layerId,'locked')||layerFlag(project,d.layerId,'hidden'))))return null;
    const next=translateSelection(project,target,delta);
    if(!next)return null;
    const moved=new Set(target);
    commit({...next,devices:next.devices.map(d=>moved.has(d.id)?bindDeviceMount(next,d):d)});
    return target;
  }
  function removeDevicesExact(ids: readonly string[]): string[] | null {
    const target=new Set(ids);
    if(!target.size)return [];
    if(project.devices.some(d=>target.has(d.id)&&layerFlag(project,d.layerId,'locked')))return null;
    if(project.wires.some(w=>(target.has(w.from.device)||target.has(w.to.device))&&layerFlag(project,w.layerId,'locked')))return null;
    const found=project.devices.filter(d=>target.has(d.id)).map(d=>d.id);
    commit({...project,devices:project.devices.filter(d=>!target.has(d.id)),wires:project.wires.filter(w=>!target.has(w.from.device)&&!target.has(w.to.device))});
    resetTemporary();
    return found;
  }
  function addWireExact(from: Endpoint, to: Endpoint): string | null {
    if(layerFlag(project,wireLayer,'locked')||layerFlag(project,wireLayer,'hidden')){setError('Выберите доступный слой.');return null;}
    if(equalEndpoint(from,to)){setError('Начало и конец жилы должны различаться.');return null;}
    const duplicate=project.wires.some(w=>(equalEndpoint(w.from,from)&&equalEndpoint(w.to,to))||(equalEndpoint(w.from,to)&&equalEndpoint(w.to,from)));
    if(duplicate){setError('Между этими контактами уже есть провод.');return null;}
    const id=uid();
    const section=wireDraft.section;
    const wire:Wire={id,index:nextWireIndex(project.wires),layerId:wireLayer,avoidObstacles:true,from,to,color:wireDraft.style.kind==='power'?resolvePhaseColor(project.devices,from,to,wireDraft,project.wires):wireDraft.color,section,style:{...wireDraft.style,ferruleColor:resolveFerruleColor(wireDraft,section)}};
    commit({...project,wireDefaults:wireDraft,wires:[...project.wires,wire]});
    changeTool('select');setSelection({kind:'wire',id});
    return id;
  }
  function removeWiresExact(ids: readonly string[]): string[] | null {
    const target=new Set(ids);
    if(project.wires.some(w=>target.has(w.id)&&layerFlag(project,w.layerId,'locked')))return null;
    const found=project.wires.filter(w=>target.has(w.id)).map(w=>w.id);
    commit({...project,wires:project.wires.filter(w=>!target.has(w.id))});
    resetTemporary();
    return found;
  }

  async function fileOperation(action:()=>Promise<void>){
    if(busyRef.current)return;
    busyRef.current=true;setFileBusy(true);setError('');
    try{await action();}catch(reason){setError(reason instanceof Error?reason.message:String(reason));}
    finally{busyRef.current=false;setFileBusy(false);}
  }
  function installProject(next:Project,file:string|null=null,changed=false,ifc?:IfcSnapshot,format:ProjectFormat|null=null){
    // Single entry point for independent project changes: session data and the
    // viewer instance are replaced together. A panel-only project carries no
    // IFC/electrical payload, so none of the previous project's model leaks in.
    adoptProject({panel:next,electrical:ifc?.electrical??null,ifcBytes:ifc?.ifcBytes??null,ifcName:ifc?.ifcName??null});
    setProjectKey(key=>key+1);
    setClipboard(null);pointer.current=null;
    setProject(next);setWireDraft(loadWireDefaults(next));setPast([]);setFuture([]);resetTemporary();setView(initialView);setPage('editor');setHome(false);setNativeFile(file);setActiveLayer('base');dirty.current=changed;setError('');revisionRef.current=0;ledger.clear();setLocalReady(true);setV2Session(null);
    // Реестр документов принадлежит открытому контейнеру: новый проект/файл
    // начинается без прежних зданий и щитов.
    documentsRef.current=new Map();setDocuments([]);activeDocumentRef.current=null;setActiveDocumentId(null);setProjectEquipmentDocument(null);
    formatRef.current=file?format:null;
    // Проектный overlay оборудования принадлежит только что открытому файлу:
    // JSON/новый проект не наследует снимки предыдущего контейнера.
    if(format!=='dinproj')resetUnifiedProject();
  }
  function mayReplace(){return home||(!dirty.current&&!v2Ref.current?.dirty&&![...documentsRef.current.values()].some(item=>item.dirty))||window.confirm('Заменить текущий проект? Несохранённые изменения могут быть потеряны.');}
  function currentTitle(){return (document.getElementById('project-title') as HTMLInputElement|null)?.value.trim()||project.title;}
  function downloadJson(){
    if(home)return;
    const snapshot=currentTitle()===project.title?project:{...project,title:currentTitle()};
    download(filename(snapshot.title)+'.json',JSON.stringify(snapshot,null,2),'application/json;charset=utf-8');
    if(snapshot!==project)setProject(snapshot);
    dirty.current=false;setNotice('Файл проекта скачан');
  }
  /**
   * Основной формат проекта в браузере: тот же DINPROJ v3, что пишет Portable.
   * ZIP собирается действующим TS-сериализатором, включает manifest,
   * project.json с реестром оборудования, документ щита, relations и IFC.
   */
  function saveBrowserDinproj(){
    if(home)return;
    const title=currentTitle();
    const snapshot=title===project.title?project:{...project,title};
    const snap=ifcSnapshot();
    void fileOperation(async()=>{
      const savedProject=projectRef.current,savedRevision=revisionRef.current;
      const savedDocument=activeDocumentRef.current;
      const savedDocuments=collectUnifiedDocuments(snapshot,snap.electrical);
      const {bytes,manifest,equipment}=await packUnifiedDinproj(snapshot,{
        electrical:snap.electrical,ifcBytes:snap.ifcBytes,ifcName:snap.ifcName,
        documents:savedDocuments,
      },{parseProject});
      const name=filename(snapshot.title)+'.dinproj';
      downloadBinary(name,bytes,'application/zip');
      if(savedDocument!==activeDocumentRef.current
        ||!isSaveCurrent(savedProject,savedRevision,projectRef.current,revisionRef.current)){
        setNotice('Файл DINPROJ скачан, но во время сохранения были правки — сохраните ещё раз.');return;
      }
      adoptUnifiedProject(equipment,manifest.projectId,manifest.projectRevision);
      for(const saved of savedDocuments){
        const stored=documentsRef.current.get(saved.documentId);
        if(stored)documentsRef.current.set(saved.documentId,{...stored,content:saved.content,dirty:false});
      }
      if(snapshot!==project)setProject(snapshot);
      dirty.current=false;formatRef.current='dinproj';
      setNotice('Проект DINPROJ сохранён: '+name);
    });
  }
  /**
   * Единственный обработчик «Сохранить»/«Сохранить как» для меню, Ctrl+S и
   * палитры. v2-сессия пишется по правилам ревизий; открытый JSON/DINPROJ v1
   * сохраняется в прежнем формате; новый проект и «Сохранить как» создают
   * v2-копию, не изменяя исходный файл.
   */
  function saveCurrent(saveAs=false){
    if(home)return;
    const route=saveRoute({native:Boolean(nativeFiles),hasV2Session:Boolean(v2Ref.current),format:formatRef.current,saveAs});
    if(route==='browser-dinproj'){if(saveAs)downloadJson();else saveBrowserDinproj();return;}
    if(route==='v2-in-place'){saveV2Session(false);return;}
    if(route==='v2-copy'){saveV2Session(true);return;}
    if(route==='json-in-place'){saveLegacy('json');return;}
    if(route==='dinproj-in-place'){saveLegacy('dinproj');return;}
    createV2Copy();
  }
  /** Сохранение открытого JSON/DINPROJ v1 в прежнем формате, без миграции. */
  function saveLegacy(format:'json'|'dinproj'){
    if(home)return;
    const title=currentTitle();
    const snapshot=title===project.title?project:{...project,title};
    void fileOperation(async()=>{
      const savedProject=projectRef.current, savedRevision=revisionRef.current;
      let result:string|null;
      let packed:Awaited<ReturnType<typeof packUnifiedDinproj>>|undefined;
      if(format==='json'){
        result=await nativeFiles!.save(JSON.stringify(snapshot,null,2),filename(snapshot.title),false);
      }else{
        const snap=ifcSnapshot();
        packed=await packUnifiedDinproj(snapshot,{electrical:snap.electrical,ifcBytes:snap.ifcBytes,ifcName:snap.ifcName,documents:collectUnifiedDocuments(snapshot,snap.electrical)},{parseProject});
        result=await nativeFiles!.saveDinproj(bytesToBase64(packed.bytes),filename(snapshot.title),false);
      }
      if(!result)return;
      if(!isSaveCurrent(savedProject,savedRevision,projectRef.current,revisionRef.current)){
        setNotice((format==='dinproj'?'Файл DINPROJ записан':'Файл записан')+', но во время сохранения были правки — сохраните ещё раз.');return;
      }
      if(snapshot!==project)setProject(snapshot);
      if(packed)adoptUnifiedProject(packed.equipment,packed.manifest.projectId,packed.manifest.projectRevision);
      setNativeFile(result);dirty.current=false;formatRef.current=format;
      setNotice((format==='dinproj'?'Проект DINPROJ сохранён: ':'Проект сохранён: ')+result);refreshRecents();
    });
  }
  function chooseOpen(recent?:number){
    if(!nativeFiles){fileInput.current?.click();return;}
    if(!mayReplace())return;
    void fileOperation(async()=>{
      const result=await nativeFiles!.open(recent);
      if(!result)return;
      if(result.format==='v2'){
        try{
          const opened=await nativeFiles!.coreOpen();
          if(!opened)return;
          if(!isOpenedV2(opened))throw new Error(opened.message||'Контейнер не является DINPROJ.');
          const next=applyV2(opened);
          const warn=opened.state.warnings.filter(Boolean).join(' ');
          setNotice('Открыт проект DINPROJ «'+next.title+'»'+(warn?' '+warn:''));
          refreshRecents();
        }catch(reason){applyV2Error(reason);}
        return;
      }
      if(result.format==='json'){
        const next=parseProject(result.text);
        await nativeFiles!.coreClose();
        await nativeFiles!.accept();
        installProject(next,result.name,false,undefined,'json');
        setNotice('Открыт проект «'+next.title+'»');refreshRecents();
        return;
      }
      const bytes=base64ToBytes(result.data);
      let unpacked;
      try{
        unpacked=await unpackUnifiedDinproj(bytes,{parseProject});
      }catch(reason){
        throw new Error('Не удалось открыть DINPROJ: '+(reason instanceof Error?reason.message:String(reason)));
      }
      const {project:next}=unpacked;
      await nativeFiles!.coreClose();
      await nativeFiles!.accept();
      // Adopt the container's IFC data only after a successful open: a cancelled
      // or failed open leaves the current project and its model untouched.
      applyUnifiedContainer(unpacked,result.name);
      setNotice('Открыт проект DINPROJ «'+next.title+'»');refreshRecents();
    });
  }
  /** Один file input для автономной сборки; формат также определяется по содержимому. */
  async function openFile(event:ChangeEvent<HTMLInputElement>){
    const file=event.target.files?.[0];event.target.value='';if(!file||!mayReplace())return;
    await fileOperation(async()=>{
      if(file.size>200_000_000)throw Error('Файл превышает лимит 200 МБ.');
      const bytes=new Uint8Array(await file.arrayBuffer());
      if(isZipBytes(bytes)){
        let unpacked;
        try{
          unpacked=await unpackUnifiedDinproj(bytes,{parseProject});
        }catch(reason){
          const message=reason instanceof Error?reason.message:String(reason);
          if(/Неподдерживаемая версия контейнера DINPROJ/.test(message))throw new Error('Этот контейнер DINPROJ открывается в Windows-приложении DIN Studio (Portable).');
          throw new Error('Не удалось открыть DINPROJ: '+message);
        }
        const {project:next}=unpacked;
        await nativeFiles?.coreClose();
        applyUnifiedContainer(unpacked,null);
        setNotice('Открыт проект DINPROJ «'+next.title+'»');
        return;
      }
      const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes).replace(/^\uFEFF/,'');
      const next=parseProject(text);
      await nativeFiles?.coreClose();
      installProject(next,null,false,undefined,'json');
      setNotice('Открыт проект «'+next.title+'»');
    });
  }
  function ifcSnapshot():IfcSnapshot{
    if(ifcRef.current)return ifcRef.current.getSnapshot();
    const s=getSession();return {electrical:s.electrical,ifcBytes:s.ifcBytes,ifcName:s.ifcName};
  }
  /** Содержимое активного щита: проект редактора + неизвестные поля документа. */
  function activeDocumentContent(projectValue:Project,electrical:unknown):unknown{
    const id=activeDocumentRef.current;
    const raw=id?documentsRef.current.get(id)?.content:null;
    const base=raw&&typeof raw==='object'?{...(raw as Record<string,unknown>)}:{};
    const extensions=base.extensions&&typeof base.extensions==='object'
      ?{...(base.extensions as Record<string,unknown>)}:{};
    if(electrical!==undefined&&electrical!==null)extensions.electrical=electrical;
    const previous=base.project&&typeof base.project==='object'?base.project:{};
    const {panel,cabinet,layout,mounts,wireDefaults}=projectValue;
    return {...base,project:{...previous,...projectValue,panel,cabinet,layout,mounts,wireDefaults},extensions};
  }
  /**
   * Изменённые документы для одной транзакции сохранения: активный щит берёт
   * живой проект редактора, остальные — своё сохранённое содержимое.
   */
  function collectSaveDocuments(snapshot:Project,electrical:unknown){
    const list:{documentId:string;content:unknown}[]=[];
    for(const meta of documents){
      const stored=documentsRef.current.get(meta.documentId);
      if(activeDocumentRef.current===meta.documentId){
        if(dirty.current||stored?.dirty)list.push({documentId:meta.documentId,content:activeDocumentContent(snapshot,electrical)});
        continue;
      }
      if(stored?.dirty)list.push({documentId:meta.documentId,content:stored.content});
    }
    return list;
  }
  /**
   * Все документы контейнера для браузерного сохранения. Активный щит берёт
   * живой проект редактора, остальные — сохранённое содержимое; ID документов
   * не меняются, поэтому привязки оборудования остаются валидными.
   */
  function collectUnifiedDocuments(snapshot:Project,electrical:unknown):UnifiedPackDocument[]{
    if(!documents.length)return [];
    return documents.flatMap(meta=>{
      if(meta.kind!=='board'&&meta.kind!=='building'&&meta.kind!=='points')return [];
      const stored=documentsRef.current.get(meta.documentId);
      const content=activeDocumentRef.current===meta.documentId
        ?activeDocumentContent(snapshot,electrical)
        :stored?.content;
      if(content===undefined||content===null)return [];
      return [{documentId:meta.documentId,kind:meta.kind,name:meta.name||meta.documentId,buildingId:meta.buildingId,content}];
    });
  }
  /** Запомнить текущее состояние активного документа перед переключением. */
  function stashActiveDocument(){
    const id=activeDocumentRef.current;
    if(!id)return;
    const stored=documentsRef.current.get(id);
    const title=currentTitle();
    const live=title===projectRef.current.title?projectRef.current:{...projectRef.current,title};
    documentsRef.current.set(id,{
      kind:stored?.kind??'board',
      project:live,
      past:pastRef.current,
      future:futureRef.current,
      dirty:dirty.current,
      view:viewRef.current,
      // Правки выгружаются в снимок сразу: сохранение с другого щита не должно
      // записать устаревшее содержимое этого документа.
      content:dirty.current?activeDocumentContent(live,ifcSnapshot().electrical):(stored?.content??null),
      name:stored?.name??id,
    });
  }
  /** Переключить активный щит: правки и история текущего документа сохраняются. */
  function selectDocument(documentId:string){
    const stored=documentsRef.current.get(documentId);
    if(!stored||stored.kind!=='board')return;
    if(activeDocumentRef.current===documentId)return;
    const previousId=activeDocumentRef.current;
    const previousSelection=selectedIds;
    stashActiveDocument();
    setProjectKey(key=>key+1);
    setProject(stored.project);setWireDraft(loadWireDefaults(stored.project));
    // История принадлежит документу: переключение её не сбрасывает.
    setPast(stored.past);setFuture(stored.future);setView(stored.view);dirty.current=stored.dirty;
    revisionRef.current=0;ledger.clear();setSelectedIds([]);setError('');
    resetTemporary();setActiveLayer('base');
    activeDocumentRef.current=documentId;setActiveDocumentId(documentId);setProjectEquipmentDocument(documentId);
    if(!nativeFiles||!v2Ref.current)return;
    const generation=getSession().generation;
    void nativeFiles.coreSelectDocument(documentId)
      .then(state=>{
        if(generation===getSession().generation&&activeDocumentRef.current===documentId)setV2Session(state);
      })
      .catch(reason=>{
        if(generation!==getSession().generation||activeDocumentRef.current!==documentId)return;
        // Core не переключился: UI возвращается к прежнему согласованному
        // документу, иначе редактор и Rust показывают разные щиты.
        if(previousId&&previousId!==documentId){
          const previous=documentsRef.current.get(previousId);
          if(previous){
            setProject(previous.project);setWireDraft(loadWireDefaults(previous.project));
            setPast(previous.past);setFuture(previous.future);setView(previous.view);
            dirty.current=previous.dirty;setSelectedIds(previousSelection);
            activeDocumentRef.current=previousId;setActiveDocumentId(previousId);setProjectEquipmentDocument(previousId);
          }
        }else{
          activeDocumentRef.current=null;setActiveDocumentId(null);setProjectEquipmentDocument(null);
        }
        setError(coreErrorMessage(reason));
      });
  }
  /**
   * Реестр после структурной операции: несохранённые переименования остаются
   * в UI. Core отдаёт имя из содержимого файла, а правка ещё не записана.
   */
  function mergeDocuments(incoming:readonly CoreDocumentInfo[]){
    return incoming.map(item=>{
      const stored=documentsRef.current.get(item.documentId);
      const pending=stored?.dirty===true||(activeDocumentRef.current===item.documentId&&dirty.current);
      return stored&&pending&&stored.name?{...item,name:stored.name}:item;
    });
  }
  /**
   * Новый щит: документ v2 с layout `panel` обязан нести параметры панели,
   * иначе файл не проходит проверку при следующем открытии.
   */
  function newBoardProject(title:string){
    return {...blankProject(title,'panel'),panel:{...defaultPanel}};
  }
  /** Создать здание; имя задаётся в структуре проекта. */
  function createBuilding(){
    if(!nativeFiles||!v2Ref.current)return;
    void fileOperation(async()=>{
      // commandId с энтропией: метка времени давала коллизии при быстрых
      // действиях, и Core тихо возвращал прошлый результат.
      const result=await nativeFiles!.coreCreateBuilding('Новое здание',`building-${uid()}`);
      const created=result.document;
      if(created)documentsRef.current.set(created.documentId,{kind:created.kind,project:blankProject(created.name,'free'),past:[],future:[],dirty:false,view:initialView,content:created.content,name:created.name});
      setDocuments(mergeDocuments(result.state.documents??[]));setV2Session(result.state);
      setNotice('Здание создано. Переименуйте его в структуре проекта.');
    });
  }
  /** Создать независимый щит и сразу открыть его. */
  function createBoard(buildingId:string|null){
    if(!nativeFiles||!v2Ref.current)return;
    void fileOperation(async()=>{
      const nextProject=newBoardProject('Новый щит');
      const result=await nativeFiles!.coreCreateBoard(buildingId,nextProject,`board-${uid()}`);
      const id=result.documentId;
      if(!id)return;
      const created=result.document;
      documentsRef.current.set(id,{kind:'board',project:nextProject,past:[],future:[],dirty:false,view:initialView,content:created?.content??null,name:created?.name??nextProject.title});
      setDocuments(mergeDocuments(result.state.documents??[]));setV2Session(result.state);
      selectDocument(id);
      setNotice('Щит создан и открыт.');
    });
  }
  /** Переименовать документ реестра; правка входит в следующее сохранение. */
  function renameDocument(documentId:string,title:string){
    const clean=title.trim();
    if(!clean)return;
    if(activeDocumentRef.current===documentId){
      // Имя активного щита хранится в его содержимом: сначала фиксируем снимок,
      // чтобы структурная операция не вернула старое имя из реестра.
      stashActiveDocument();
      const current=documentsRef.current.get(documentId);
      if(current)documentsRef.current.set(documentId,{...current,name:clean,dirty:true});
      commit({...project,title:clean});
      setDocuments(list=>list.map(item=>item.documentId===documentId?{...item,name:clean}:item));
      return;
    }
    const stored=documentsRef.current.get(documentId);
    if(!stored)return;
    const raw=stored.content&&typeof stored.content==='object'?{...(stored.content as Record<string,unknown>)}:{};
    const content=raw.project&&typeof raw.project==='object'
      ?{...raw,project:{...(raw.project as Record<string,unknown>),title:clean}}
      :{...raw,title:clean};
    documentsRef.current.set(documentId,{...stored,content,dirty:true,name:clean});
    revisionRef.current+=1;
    setDocuments(list=>list.map(item=>item.documentId===documentId?{...item,name:clean}:item));
  }
  /** Удалить документ. Здание удаляется без щитов, связи не остаются висячими. */
  function deleteDocument(documentId:string){
    if(!nativeFiles||!v2Ref.current)return;
    const stored=documentsRef.current.get(documentId);
    if(!stored)return;
    // Alpha 8: проект Щитовой не может остаться без щита. Core проверяет это
    // на уровне операции (включая каскадный набор), UI не отправляет запрос и
    // объясняет причину, чтобы правки не потерялись молча.
    const remainingBoards=[...documentsRef.current.entries()].filter(([id,item])=>item.kind==='board'&&id!==documentId).length;
    if(stored.kind==='board'&&remainingBoards===0){
      setError('Нельзя удалить последний щит: в проекте должен остаться хотя бы один щит. Создайте новый щит и повторите.');
      return;
    }
    void fileOperation(async()=>{
      const state=await nativeFiles!.coreDeleteDocument(documentId,`delete-${uid()}`);
      documentsRef.current.delete(documentId);
      setDocuments(mergeDocuments(state.documents??[]));setV2Session(state);
      if(activeDocumentRef.current===documentId){
        const nextBoard=(state.documents??[]).find(item=>item.kind==='board');
        if(nextBoard){activeDocumentRef.current=null;selectDocument(nextBoard.documentId);}
        else{
          activeDocumentRef.current=null;setActiveDocumentId(null);setProjectEquipmentDocument(null);
          setProject(newBoardProject('Новый щит'));setPast([]);setFuture([]);setView(initialView);
          dirty.current=false;revisionRef.current=0;ledger.clear();resetTemporary();
          setProjectKey(key=>key+1);
        }
      }
      setNotice(stored.kind==='building'?'Здание удалено; его щиты остались в проекте.':'Документ удалён.');
    });
  }
  /**
   * Реестр оборудования для сохранения: снимки берутся из общего индекса
   * (включая фигуры проекта), а сохранённые привязки не переезжают на новую
   * ревизию каталога. TS строит снимки, Rust проверяет и записывает.
   */
  function projectEquipmentForSave(snapshot:Project){
    const boards:{documentId:string;devices:readonly {id:string;model:string}[]}[]=[];
    for(const [documentId,stored] of documentsRef.current){
      if(stored.kind!=='board')continue;
      const value=activeDocumentRef.current===documentId?snapshot:stored.project;
      boards.push({documentId,devices:value.devices});
    }
    if(!boards.length)boards.push({documentId:activeDocumentRef.current??'board-main',devices:snapshot.devices});
    return buildProjectEquipment({boards,index:getLibraryIndex(),previous:currentUnifiedEquipment()});
  }
  function saveV2Session(saveAs=false){
    const state=v2Ref.current;
    if(!nativeFiles||!state){setError('Проект DINPROJ не открыт.');return;}
    const title=currentTitle();
    const snapshot=title===project.title?project:{...project,title};
    const snap=ifcSnapshot();
    const payload=collectSaveDocuments(snapshot,snap.electrical);
    const equipment=projectEquipmentForSave(snapshot);
    void fileOperation(async()=>{
      const savedProject=projectRef.current, savedRevision=revisionRef.current;
      const savedDocument=activeDocumentRef.current;
      // Тот же ID и то же содержимое => повторная доставка идемпотентна.
      const commandId=saveCommandId(getSession().generation,savedRevision,JSON.stringify([state.projectRevision,saveAs,payload]));
      let report;
      try{
        report=await nativeFiles!.coreSave(payload,equipment,commandId,saveAs,snapshot.title);
      }catch(reason){
        setV2Session(current=>current?{...current,dirty:true}:current);
        throw new Error(coreErrorMessage(reason));
      }
      if(!report)return;
      // Сохранённый реестр становится overlay: дальнейшая правка продолжает
      // закреплённые ревизии, а не перечитывает каталог.
      adoptUnifiedProject(equipment,report.state.projectId,report.projectRevision);
      const current=savedDocument===activeDocumentRef.current
        &&isSaveCurrent(savedProject,savedRevision,projectRef.current,revisionRef.current);
      if(current&&snapshot!==project)setProject(snapshot);
      const stillDirty=report.dirty||!current;
      dirty.current=stillDirty;
      setNativeFile(report.path);
      formatRef.current='v2';
      setV2Session(report.state);
      setDocuments(current?report.state.documents??[]:mergeDocuments(report.state.documents??[]));
      // Записанные документы чистые; активный щит получает новое содержимое.
      for(const meta of current?report.state.documents??[]:[]){
        const stored=documentsRef.current.get(meta.documentId);
        if(!stored)continue;
        const active=activeDocumentRef.current===meta.documentId;
        documentsRef.current.set(meta.documentId,{...stored,name:meta.name,dirty:false,...(active?{content:activeDocumentContent(snapshot,snap.electrical),project:snapshot}:{})});
      }
      const prefix=report.warning?report.warning+' ':'';
      setNotice(prefix+(stillDirty?'Файл DINPROJ записан, но во время сохранения были правки — сохраните ещё раз.':'DINPROJ сохранён: '+report.path));
      refreshRecents();
    });
  }
  function createV2Copy(){
    if(home)return;
    // Уже открытый v2 сохраняется в свой файл, повторная миграция не нужна.
    if(v2Ref.current){saveV2Session(false);return;}
    if(!nativeFiles){setError('Создание DINPROJ доступно только в приложении Windows.');return;}
    const title=currentTitle();
    const snapshot=title===project.title?project:{...project,title};
    const snap=ifcSnapshot();
    void fileOperation(async()=>{
      const savedProject=projectRef.current,savedRevision=revisionRef.current;
      const savedDocument=activeDocumentRef.current;
      const {bytes}=await packUnifiedDinproj(snapshot,{
        electrical:snap.electrical,ifcBytes:snap.ifcBytes,ifcName:snap.ifcName,
        documents:collectUnifiedDocuments(snapshot,snap.electrical),
      },{parseProject});
      let opened;
      try{
        opened=await nativeFiles!.coreCreateV2(bytesToBase64(bytes),filename(snapshot.title));
      }catch(reason){
        throw new Error('Не удалось создать копию DINPROJ: '+coreErrorMessage(reason));
      }
      if(!opened)return;
      if(!isOpenedV2(opened))throw new Error('Контейнер не является DINPROJ.');
      if(savedDocument!==activeDocumentRef.current
        ||!isSaveCurrent(savedProject,savedRevision,projectRef.current,revisionRef.current)){
        // coreCreateV2 attached the copy; detach it before further editor writes.
        await nativeFiles!.clear();
        setNotice('Копия DINPROJ записана, но во время сохранения были правки — сохраните ещё раз.');return;
      }
      if(snapshot!==project)setProject(snapshot);
      const next=applyV2(opened);
      dirty.current=false;
      setNotice('Создана копия DINPROJ «'+next.title+'»: '+opened.state.path);
      refreshRecents();
    });
  }
  function applyV2(opened:OpenedV2):Project{
    // Документы приходят из Rust целиком; редактор берёт из активного щита
    // только проект, а остальные документы хранит для переключения и
    // переименования. Электрика/IFC остаются в существующем хранилище сессии.
    const active=opened.state.activeDocumentId??opened.documentId;
    const {map,activeSnapshot,next}=withProjectEquipmentOverlay(opened.equipment??null,opened.projectId,()=>{
      const map=new Map<string,DocumentSnapshot>();
      for(const document of opened.documents??[]){
        const project=document.kind==='board'
          ?withProjectEquipmentDocument(document.documentId,()=>parseProject(JSON.stringify((document.content as {project?:unknown}|null)?.project??newBoardProject(document.name))))
          :blankProject(document.name,'free');
        map.set(document.documentId,{kind:document.kind,project,past:[],future:[],dirty:false,view:initialView,content:document.content,name:document.name});
      }
      const activeSnapshot=map.get(active);
      const next=activeSnapshot?activeSnapshot.project:
        withProjectEquipmentDocument(active,()=>parseProject(JSON.stringify(opened.document.project)));
      return {map,activeSnapshot,next};
    });
    // installProject сбрасывает многодокументное состояние, поэтому карта и
    // активный документ восстанавливаются после него.
    installProject(next,opened.state.path,false,{
      electrical:electricalOf(opened.document) as IfcSnapshot['electrical'],
      ifcBytes:opened.ifc?base64ToBytes(opened.ifc):null,
      ifcName:opened.ifcName,
    },'v2');
    documentsRef.current=map;
    setDocuments(opened.state.documents??[]);
    activeDocumentRef.current=activeSnapshot?active:null;
    setActiveDocumentId(activeSnapshot?active:null);
    setProjectEquipmentDocument(activeSnapshot?active:null);
    setV2Session(opened.state);
    // Проектный реестр — тот же overlay, что и в автономной сборке: редактор
    // разрешает модели по снимкам контейнера, а каталог остаётся справочным.
    if(opened.equipment)adoptUnifiedProject(opened.equipment,opened.projectId,opened.state.projectRevision);
    else resetUnifiedProject();
    return next;
  }
  function applyV2Error(reason:unknown){
    setError('Не удалось открыть DINPROJ: '+coreErrorMessage(reason));
  }
  /**
   * Загрузить контейнер DINPROJ v3 в автономной сборке без Rust Core. Все документы
   * контейнера восстанавливаются в том же виде, что и в Portable: здания и
   * щиты остаются отдельными документами, а не сворачиваются в один.
   */
  function applyUnifiedContainer(unpacked:UnpackedUnified,fileName:string|null):Project{
    const map=new Map<string,DocumentSnapshot>();
    for(const document of unpacked.documents){
      const meta=unpacked.modules.find(module=>module.documentId===document.documentId);
      const name=meta?.name||document.documentId;
      const projectValue=unpacked.editorBoards.get(document.documentId)??blankProject(name,'free');
      map.set(document.documentId,{kind:document.kind,project:projectValue,past:[],future:[],dirty:false,view:initialView,content:document.content,name});
    }
    const board=unpacked.documents.find(document=>document.kind==='board');
    const activeSnapshot=board?map.get(board.documentId):undefined;
    if(!board||!activeSnapshot)throw new Error('В контейнере нет документа щита.');
    installProject(activeSnapshot.project,fileName,false,{
      electrical:unpacked.electrical as IfcSnapshot['electrical'],
      ifcBytes:unpacked.ifcBytes,
      ifcName:unpacked.ifcName,
    },'dinproj');
    documentsRef.current=map;
    setDocuments(unpacked.modules.map(module=>({
      documentId:module.documentId,kind:module.kind,name:module.name,
      buildingId:module.buildingId,documentRevision:0,
    })));
    activeDocumentRef.current=board.documentId;
    setActiveDocumentId(board.documentId);
    setProjectEquipmentDocument(board.documentId);
    adoptUnifiedProject(unpacked.equipment,unpacked.manifest.projectId,unpacked.manifest.projectRevision,unpacked);
    return activeSnapshot.project;
  }
  function newProject(kind:'blank'|'example'|'free'|'panel'|'cabinet'){
    setNewMenu(false);if(kind==='panel'){setPanelDialog(true);return;}if(kind==='cabinet'){setCabinetDraft({...defaultCabinet});setCabinetDialog(true);return;}if(!mayReplace())return;
    const next=kind==='example'?exampleProject():kind==='free'?blankProject('Свободный проект','free'):blankProject('Новый проект','free');
    void fileOperation(async()=>{await nativeFiles?.clear();installProject({...next,customFigures:home?[]:project.customFigures,wireDefaults:wireDraft},null,kind!=='example');});
  }
  async function saveCheckpoint(){
    if(checkpointInFlight.current){
      await checkpointInFlight.current.catch(()=>{});
      return checkpointAction.current();
    }
    if(home)return;
    const generation=getSession().generation;
    const title=currentTitle();
    const snapshot=title===project.title?project:{...project,title};
    const snap=ifcSnapshot();
    const operation=(async()=>{
      const bytes=nativeFiles&&v2Ref.current
        ?new Uint8Array(await nativeFiles.coreCheckpoint(
          collectSaveDocuments(snapshot,snap.electrical),projectEquipmentForSave(snapshot),
        ))
        :(await packUnifiedDinproj(snapshot,{
          electrical:snap.electrical,ifcBytes:snap.ifcBytes,ifcName:snap.ifcName,
          documents:collectUnifiedDocuments(snapshot,snap.electrical),
        },{parseProject})).bytes;
      if(generation!==getSession().generation)return;
      await writeCheckpoint(bytes);
      setRecovery(snapshot);
    })();
    checkpointInFlight.current=operation;
    try{
      await operation;
      setAutosave(true);
    }catch(reason){
      setAutosave(false);
      setError('Не удалось записать локальную копию. Сохраните проект в файл.');
      throw reason;
    }finally{
      checkpointInFlight.current=null;
    }
  }

  function recoverProject(){
    if(!recovery)return;
    void fileOperation(async()=>{
      const bytes=await readCheckpoint();
      const unpacked=bytes?await unpackUnifiedDinproj(bytes,{parseProject}):null;
      await nativeFiles?.clear();
      if(unpacked){
        applyUnifiedContainer(unpacked,null);
        dirty.current=true;
      }else{
        installProject(recovery,null,true);
      }
      setNotice('Локальная копия восстановлена. Сохраните её в отдельный файл.');
    });
  }

  function goHome(){
    void fileOperation(async()=>{
      await checkpointAction.current();
      await nativeFiles?.clear();
      beginProjectSwitch();
      setProjectKey(key=>key+1);
      setNativeFile(null);
      formatRef.current=null;
      setHome(true);
      setNewMenu(false);
      dirty.current=false;
      refreshRecents();
    });
  }
  useEffect(() => {
    const listen = (event: KeyboardEvent) => {
      if(menu)return;
      if(event.key==='Escape'&&newMenu){
        // Escape в меню закрывает только меню и возвращает фокус кнопке.
        event.preventDefault();
        newMenuRef.current?.focus();setNewMenu(false);return;
      }
      // Модальный диалог (включая палитру оболочки) перехватывает клавиши:
      // фоновая команда не должна исполняться за открытым окном. Escape
      // остаётся доступен для закрытия самого диалога.
      if(document.querySelector('dialog[open], .workbench-tool-menu:popover-open'))return;
      if(document.querySelector('[role="dialog"], .overlay')&&event.key!=='Escape')return;
      if(busyRef.current){event.preventDefault();return;}
      // В оболочке Alpha 8 Ctrl+O/Ctrl+S обрабатывает единый реестр команд;
      // локальные сочетания нужны только автономной сборке.
      if(!embedded&&(event.ctrlKey||event.metaKey)){
        if(event.code==='KeyO'){event.preventDefault();chooseOpen();return;}
        if(event.code==='KeyS'){event.preventDefault();saveCurrent(event.shiftKey);return;}
      }
      if(home)return;
      if(importPlan&&event.key==='Escape'){setImportPlan(null);return;}if(figureDraft||importPlan||importBusy)return;
      if (event.key === 'Escape') { clearDrawing(); setSelection(null); setError(''); setHelp(false); setNewMenu(false); return; }
      const target = event.target as HTMLElement;
      if (target.closest('input,textarea,select,[contenteditable=true]')) return;
      if (event.ctrlKey || event.metaKey) {
        if(workspace==='panel'&&page==='editor'&&mode==='select'&&!document.querySelector('[role="dialog"],.overlay')){
          const action=event.code==='KeyG'?(event.shiftKey?'ungroup':'group'):event.code==='KeyC'?'copy':event.code==='KeyX'?'cut':event.code==='KeyV'?'paste':null;
          if(action&&(action==='paste'?clipboard:selectedIds.length)){
            event.preventDefault();
            if(!event.repeat)editSelection(action);
            return;
          }
        }
        if(event.code==='KeyD'&&page==='editor'&&!help&&mode==='select'&&(selectedIds.length||selection?.kind==='mount')){event.preventDefault();duplicateSelected();}
        if(event.code==='KeyA'&&page==='editor'&&!help&&mode==='select'){event.preventDefault();selectDevices(project.devices.filter(d=>visibleDevice(project,d)&&!layerFlag(project,d.layerId,'locked')).map(d=>d.id),false);}
        if (event.code === 'KeyZ') { event.preventDefault(); if (event.shiftKey) redo(); else undo(); }
        if (event.code === 'KeyY') { event.preventDefault(); redo(); }
        return;
      }
      if (page !== 'editor' || help) return;
      if (!event.repeat && event.key === 'Delete') { event.preventDefault(); removeSelection(); }
      const tool = tools.find(item => event.code === `Key${item.key}`);
      if (tool) changeTool(tool.mode);
    };
    window.addEventListener('keydown', listen);
    return () => window.removeEventListener('keydown', listen);
  });

  useEffect(() => {
    if (!embedded) return;
    const treeNode=(kind:TreeNode['kind'],id:string,label:string,children?:readonly TreeNode[]):TreeNode=>({id:`${kind}:${id}`,label,kind,...(children?{children}:{})});
    const mounts=projectMounts(project);
    const selectionLabel=()=>{
      if(selection?.kind==='device'){
        const device=project.devices.find(d=>d.id===selection.id);
        return device ? (device.label||deviceModel(device)?.name||device.id) : selection.id;
      }
      if(selection?.kind==='wire'){const wire=project.wires.find(w=>w.id===selection.id);return wire?`Провод ${wireIndex(project.wires,wire)}`:selection.id;}
      if(selection?.kind==='mount')return mounts.find(m=>m.id===selection.id)?.name??selection.id;
      return '';
    };
    const handle:PanelEditorHandle={
      ledger,
      commands:{
        addDevice:(modelId,position)=>addDevice(modelId,position),
        moveDevices:(ids,delta)=>moveDevicesExact(ids,delta),
        removeDevices:(ids)=>removeDevicesExact(ids),
        addWire:(from,to)=>addWireExact(from,to),
        removeWires:(ids)=>removeWiresExact(ids),
      },
      getInfo:():PanelEditorInfo=>{
        const selected=selection?.kind==='device'?project.devices.find(d=>d.id===selection.id):undefined;
        const warnings:string[]=[];
        if(routeState==='failed')warnings.push('Ошибка расчёта маршрутов');
        if(cabinetOverflowDevices.length)warnings.push(`Вне корпуса: ${cabinetOverflowDevices.length}`);
        if(mounts.some(m=>mountOverflow(project,m).length))warnings.push('Оборудование за границами монтажных элементов');
        const panelChildren:TreeNode[]=[
          treeNode('document','panel','Монтажная панель',[
            treeNode('document','mounts',`Монтажные элементы (${mounts.length})`,mounts.map(m=>treeNode('mount',m.id,m.name))),
            treeNode('document','devices',`Оборудование (${project.devices.length})`,project.devices.map(d=>treeNode('device',d.id,`${d.label||deviceModel(d)?.name||d.model}${d.notes?` · ${d.notes}`:''}`))),
            treeNode('document','wires',`Провода (${project.wires.length})`,project.wires.map(w=>treeNode('wire',w.id,`Провод ${wireIndex(project.wires,w)}`))),
            treeNode('document','layers',`Слои (${project.layers.length})`,project.layers.map(l=>treeNode('document',l.id,l.name))),
          ]),
        ];
        // Дерево проекта: здания → щиты. Содержимое раскрывает активный щит.
        const tree=buildProjectTree({
          projectTitle:project.title||'Проект',
          documents,
          activeDocumentId,
          panelChildren,
        });
        const hasActiveDocument=documents.length===0||Boolean(activeDocumentId);
        return {
          generation:getSession().generation,
          title:project.title||'Без названия',
          dirty:dirty.current,
          revision:revisionRef.current,
          view,
          selection:{kind:selection?.kind??null,id:selection?.id??null,label:selectionLabel()},
          status:error||notice||status||(routePending?routeStatus:''),
          warnings,
          coords:selected?`X ${millimeters(selected.x)} · Y ${millimeters(selected.y)} мм`:`X ${millimeters(view.x)} · Y ${millimeters(view.y)}`,
          tree,
          activeDocumentId,
          structureEnabled:Boolean(v2Session),
          capabilities: {
            hasDocument: !home && workspace === 'panel' && hasActiveDocument,
            canUndo: past.length > 0,
            canRedo: future.length > 0,
            hasSelection: Boolean(selection) || selectedIds.length > 0,
            multipleSelection: selectedIds.length > 1,
            hasClipboard: Boolean(clipboard),
            canGroup: selectedIds.length > 1 && !singleGroup,
            canUngroup: hasGroups,
            canAddEquipment: !home && workspace === 'panel' && hasActiveDocument
              && !layerFlag(project, deviceLayer, 'locked') && !layerFlag(project, deviceLayer, 'hidden'),
          } satisfies EditorCapabilities,
          deviceCount:project.devices.length,
          wireCount:project.wires.length,
          mountCount:mounts.length,
        };
      },
      getProject:()=>project,
      subscribe:subscribeEditor,
      select:(kind,id)=>{
        if(!kind||!id){if(selection)setSelection(null);return true;}
        // Идентичный выбор не меняет состояние: защита от цикла дерево → холст.
        if(selection?.kind===kind&&selection.id===id)return true;
        if(kind==='device'&&project.devices.some(d=>d.id===id)){setSelection({kind,id});return true;}
        if(kind==='wire'&&project.wires.some(w=>w.id===id)){setSelection({kind,id});return true;}
        if(kind==='mount'&&mounts.some(m=>m.id===id)){setSelection({kind,id});return true;}
        return false;
      },
      runAction,
      setView:(next)=>setView({zoom:next.zoom,x:next.x,y:next.y}),
      canUndo:()=>past.length>0,
      canRedo:()=>future.length>0,
      undo:()=>{if(!past.length)return null;undo();return revisionRef.current;},
      redo:()=>{if(!future.length)return null;redo();return revisionRef.current;},
      newProject:()=>newProject('blank'),
      openProject:()=>chooseOpen(),
      selectDocument,
      createBuilding,
      createBoard,
      renameDocument,
      deleteDocument,
      save:(as)=>saveCurrent(as),
      setTitle:(title)=>commit({...project,title}),
    };
    setEditorHandle(handle);
    return ()=>setEditorHandle(null);
    // Регистрация только при изменении состояния редактора: подписчики
    // оболочки не должны вызывать новый цикл registration → setState.
  }, [embedded, project, selection, selectedIds, view, past.length, future.length,
    error, notice, mode, wireStarts.length, wireEnds.length, routePending, routeState, ledger,
    documents, activeDocumentId, v2Session]);

  const model = selectedDevice && deviceModel(selectedDevice)!;
  const connectionWires = inspectorTab === 'connections' && !selectedWire
    ? project.wires.filter(wire => !selectedDevice || wire.from.device === selectedDevice.id || wire.to.device === selectedDevice.id)
    : [];
  const wireCount = selectedDevice ? project.wires.reduce(
    (count, wire) => count + Number(wire.from.device === selectedDevice.id || wire.to.device === selectedDevice.id), 0
  ) : 0;
  const variants=model&&!selectedDevice?.bus&&!selectedDevice?.cross?equipmentVariants(model):[];
  const railCounts:Record<string,number>={};if(selectedDevice?.frame)for(const id of frameRailAttachments(project,selectedDevice).values())railCounts[id]=(railCounts[id]??0)+1;
  function fitBoard(){if(routePending)return;if(!enclosure.free||!canvasArea.current||!devices.length){setView(initialView);return;}const visible=devices.filter(d=>visibleDevice(project,d));if(!visible.length){setView(initialView);return;}const bounds=visible.flatMap(d=>{const m=deviceModel(d)!;return [{x:d.x,y:d.y},{x:d.x+m.width,y:d.y+m.height}];}).concat(project.wires.filter(w=>includedWire(project,w)).flatMap(w=>routeSnapshot?.get(w.id)??[]));const minX=Math.min(...bounds.map(p=>p.x)),maxX=Math.max(...bounds.map(p=>p.x)),minY=Math.min(...bounds.map(p=>p.y)),maxY=Math.max(...bounds.map(p=>p.y));const {width,height}=canvasArea.current.getBoundingClientRect();const zoom=clamp(Math.min((width-80)/Math.max(1,maxX-minX),(height-70)/Math.max(1,maxY-minY))/.85,.025,maxZoom),scale=zoom*.85;setView({zoom,x:-(minX+maxX)/2*scale,y:-(minY+maxY)/2*scale});}
  /** Навигация к объекту: меняется только вид, не координаты модели. */
  function revealObject(target: EditorTarget): boolean {
    if (home) return false;
    let center: Point | null = null;
    if (target.kind === 'device') {
      const device = project.devices.find((d) => d.id === target.id);
      const model = device && deviceModel(device);
      if (!device || !model) return false;
      center = { x: device.x + model.width / 2, y: device.y + model.height / 2 };
    } else if (target.kind === 'mount') {
      const mount = projectMounts(project).find((m) => m.id === target.id);
      if (!mount) return false;
      center = { x: mount.x + mount.width / 2, y: mount.y + mount.height / 2 };
    } else {
      const wire = project.wires.find((w) => w.id === target.id);
      if (!wire) return false;
      const points: Point[] = [...(routeSnapshot?.get(wire.id) ?? [])];
      if (!points.length) {
        for (const end of [wire.from, wire.to]) {
          const device = project.devices.find((d) => d.id === end.device);
          const model = device && deviceModel(device);
          if (device && model) points.push({ x: device.x + model.width / 2, y: device.y + model.height / 2 });
        }
      }
      if (!points.length) return false;
      center = {
        x: points.reduce((sum, point) => sum + point.x, 0) / points.length,
        y: points.reduce((sum, point) => sum + point.y, 0) / points.length,
      };
    }
    const area = canvasArea.current;
    if (!area || !area.clientWidth || !area.clientHeight) return false;
    const size = { x: area.clientWidth, y: area.clientHeight };
    // Те же формулы, что и в Board: fit → origin → offset. Вид меняется,
    // геометрия и инженерные данные остаются прежними.
    const fit = enclosure.free ? 0.85 : clamp(Math.min(
      (size.x - 60) / Math.max(1, enclosure.width),
      (size.y - 70) / Math.max(1, enclosure.height),
    ), 0.025, 2.35);
    const scale = fit * view.zoom;
    const origin = enclosure.free ? { x: size.x / 2, y: size.y / 2 }
      : { x: (size.x - enclosure.width * scale) / 2, y: (size.y - enclosure.height * scale) / 2 };
    const screen = { x: origin.x + view.x + center.x * scale, y: origin.y + view.y + center.y * scale };
    const marginX = size.x * 0.15, marginY = size.y * 0.15;
    if (screen.x >= marginX && screen.x <= size.x - marginX && screen.y >= marginY && screen.y <= size.y - marginY) return true;
    setView({ zoom: view.zoom, x: size.x / 2 - origin.x - center.x * scale, y: size.y / 2 - origin.y - center.y * scale });
    return true;
  }

  /** Один вызов существующего обработчика — без второй истории и логики. */
  function runAction(action: EditorAction, target?: EditorTarget): boolean {
    switch (action) {
      case 'delete':
        if (!selection && !selectedIds.length) return false;
        removeSelection(); return true;
      case 'duplicate':
        if (!selection && !selectedIds.length) return false;
        duplicateSelected(); return true;
      case 'group':
        if (selectedIds.length < 2 || singleGroup) return false;
        editSelection('group'); return true;
      case 'ungroup':
        if (!hasGroups) return false;
        editSelection('ungroup'); return true;
      case 'copy':
      case 'cut':
        if (!selectedIds.length) return false;
        editSelection(action); return true;
      case 'paste':
        if (!clipboard) return false;
        editSelection('paste'); return true;
      case 'selectAll':
        selectDevices(project.devices.filter((d) => visibleDevice(project, d) && !layerFlag(project, d.layerId, 'locked')).map((d) => d.id), false);
        return true;
      case 'fit':
        fitBoard(); return true;
      case 'specification':
        setPage('list'); return true;
      case 'tool.select':
      case 'tool.wire':
      case 'tool.pan':
        changeTool(action.slice(5) as Mode); return true;
      case 'reveal':
        return target ? revealObject(target) : false;
      default:
        return false;
    }
  }

  const status = mode === 'wire' ? (wireStarts.length<drawingColors.length?`Начало жилы ${wireStarts.length+1} из ${drawingColors.length}`:`Конец жилы ${wireEnds.length+1} из ${drawingColors.length}`) : mode === 'pan' ? 'Потяни поле, чтобы сместить вид.' : 'Рамка — выделение группы; Ctrl/Shift — добавить или убрать фигуру.';
  const exportWires=useMemo(()=>project.wires.filter(w=>includedWire(project,w)),[project]);
  const equipment=useMemo(()=>equipmentSummary(project),[project]);
  const exportLength=useMemo(()=>exportWires.reduce((n,w)=>n+routeLength(routeSnapshot?.get(w.id)??[]),0),[exportWires,routeSnapshot]);
  function createPanel(){try{generatePanel(panelConfig);if(!mayReplace())return;installProject({...blankProject('Новый щит','panel'),customFigures:project.customFigures,wireDefaults:wireDraft,panel:{...panelConfig}},null,true);setPanelDialog(false);void nativeFiles?.clear();}catch(e){setError(e instanceof Error?e.message:'Ошибка генератора');}}
  function createCabinet(){try{const cabinet=validateCabinet(cabinetDraft);if(!mayReplace())return;installProject(newCabinetProject(cabinet,project),null,true);setCabinetDialog(false);setError('');void nativeFiles?.clear();}catch(e){setError(e instanceof Error?e.message:'Ошибка создания шкафа');}}
  function applyCabinet(patch:Partial<CabinetConfig>){if(!project.cabinet)return;try{const result=changeCabinet(project,{...project.cabinet,...patch});commit(result.project);setError('');setNotice(result.outside.length?`Размеры шкафа обновлены. Вне корпуса: ${result.outside.length}. Оборудование не удалено.`:'Размеры шкафа обновлены.');}catch(e){setError(e instanceof Error?e.message:'Не удалось изменить шкаф');}}
  function exportCsv() {
    if (routePending) return;
    const rows = [
      ['Оборудование', 'Модель', 'Количество, шт.'], ...equipment.map(item => [item.name, item.code, item.count]), [],
      ['Провод', 'Тип', 'Жила', 'Откуда', 'Куда', 'Маркировка начала','Маркировка конца','Сечение, мм²', 'Цвет', 'Длина, мм','Наконечник начала','Наконечник конца'], ...exportWires.map(wire => [wireIndex(project.wires,wire),wireKindName(wire),wire.conductor??'', endpointName(project.devices, wire.from), endpointName(project.devices, wire.to),wireLabel(project.devices,wire,project.wires,'start'),wireLabel(project.devices,wire,project.wires,'end'),wire.section, wireColors.find(color => color.value === wire.color)!.label, Math.round(routeLength(routeSnapshot?.get(wire.id)??[])),ferrulePresent(wire,'start')?`${sharedFerrule(exportWires,wire,'start')?'НШВИ-2':'НШВИ'} ${ferruleSize(wire)}`:'',ferrulePresent(wire,'end')?`${sharedFerrule(exportWires,wire,'end')?'НШВИ-2':'НШВИ'} ${ferruleSize(wire)}`:'']),[],['Наконечники','Количество, шт.'],...ferruleSummary(exportWires).map(f=>[f.name,f.count]),
    ];
    const cell = (value: string | number) => {
      if (typeof value === 'number') return String(value).replace('.', ',');
      const safe = /^[\t\r\n ]*[=+\-@]/.test(value) ? `'${value}` : value;
      return `"${safe.replaceAll('"', '""')}"`;
    };
    download(`${filename(project.title)} — ведомость.csv`, '\uFEFF' + rows.map(row => row.map(cell).join(';')).join('\r\n'), 'text/csv;charset=utf-8'); setNotice('Ведомость скачана');
  }

  const renderWorksheet = () => (<main className="worksheet">
        <div className="worksheet-header"><div><h1>Ведомость проекта</h1><p>{project.title}</p></div><button className="button primary" onClick={exportCsv} disabled={routePending}><ArrowDownToLine size={17}/> Скачать CSV</button></div>
        <section className="table-card"><h2>Оборудование</h2><div className="table-scroll"><table><thead><tr><th>Наименование</th><th>Модель</th><th>Количество, шт.</th></tr></thead><tbody>{equipment.map(item => <tr key={item.id}><td>{item.name}</td><td>{item.code}</td><td>{item.count}</td></tr>)}</tbody></table>{!equipment.length && <p>Оборудование ещё не добавлено.</p>}</div></section>
        <section className="table-card"><h2>Провода <span>{routePending ? routeStatus : millimeters(exportLength)+' мм всего'}</span></h2><div className="table-scroll"><table><thead><tr><th>№</th><th>Тип / жила</th><th>Откуда</th><th>Куда</th><th>Сечение, мм²</th><th>Цвет</th><th>Длина, мм</th><th>Маркировка</th></tr></thead><tbody>{exportWires.map((wire, i) => <tr key={wire.id}><td>{wireIndex(project.wires,wire)}</td><td>{wireKindName(wire)}{wire.conductor?` · ${wire.conductor}`:''}</td><td>{endpointName(project.devices, wire.from)}</td><td>{endpointName(project.devices, wire.to)}</td><td>{wire.section.toLocaleString('ru')}</td><td><span className="swatch" style={{ backgroundColor: wire.color }}/>{wireColors.find(color => color.value === wire.color)?.label}</td><td>{routePending ? '—' : millimeters(routeLength(routeSnapshot?.get(wire.id)??[]))}</td><td>{wireLabel(project.devices,wire,project.wires,'start')} / {wireLabel(project.devices,wire,project.wires,'end')}</td></tr>)}</tbody></table>{!exportWires.length && <p>Провода ещё не добавлены.</p>}</div></section><section className="table-card"><h2>Наконечники</h2><div className="table-scroll"><table><thead><tr><th>Тип и сечение</th><th>Количество, шт.</th></tr></thead><tbody>{ferruleSummary(exportWires).map(f=><tr key={f.name}><td>{f.name}</td><td>{f.count}</td></tr>)}</tbody></table></div></section>
      </main>);
  const into=(node:ReactNode,slot:HTMLElement|null|undefined)=>slot?createPortal(node,slot):node;

  function optimizeAutomaticRoutes() {
    const wires = project.wires.map(wire =>
      !wire.waypoints?.length && !wire.bundle && !layerFlag(project, wire.layerId, 'locked')
      && !wireStyle(wire).guideX && !wireStyle(wire).guideY
        ? { ...wire, avoidObstacles: true }
        : wire
    );
    if (wires.some((wire, i) => wire !== project.wires[i] && !project.wires[i].avoidObstacles)) {
      commit({ ...project, wires });
      setNotice('Автоматические маршруты оптимизированы.');
    } else {
      setNotice('Автоматические маршруты уже включены.');
    }
  }

  if(home)return <main className="start-screen">
    <header className="start-top"><div className="brand"><div className="brand-icon" aria-hidden="true">T<span>6</span></div><strong>Точно</strong></div><span>Щитовая · {nativeFiles?'Windows':'HTML'}</span></header>
    <section className="start-content"><div className="start-intro"><p className="start-kicker">РАБОЧЕЕ ПРОСТРАНСТВО</p><h1>Проекты</h1><p>Создайте новый щит или откройте существующий проект.</p></div>
      <div className="start-actions"><button className="start-card" disabled={fileBusy} onClick={()=>newProject('blank')}><FilePlus2 size={25}/><strong>Создать проект</strong><span>Пустое рабочее поле</span></button><button className="start-card" disabled={fileBusy} onClick={()=>chooseOpen()}><FolderOpen size={25}/><strong>Открыть проект</strong><span>JSON, DINPROJ v1 или v2 · Ctrl+O</span></button><button className="start-card" disabled={fileBusy} onClick={()=>newProject('example')}><Grid2X2 size={25}/><strong>Открыть пример</strong><span>Демонстрационный щит</span></button></div>
      <section className="start-recent"><h2>Недавние проекты</h2>{recents.length?recents.map(r=><button className="recent-row" key={r.path} disabled={fileBusy} onClick={()=>chooseOpen(r.index)}><FolderOpen size={18}/><div><strong>{r.name}</strong><small>{r.path}</small></div><ArrowRight size={17}/></button>):<p className="muted">Пока нет недавних файлов.</p>}</section>
      {recovery&&<section className="start-recovery"><div><h2>Локальная копия</h2><p>{recovery.title} · {recovery.devices.length} мод. · {recovery.wires.length} пров.</p><small>Копия последнего рабочего проекта. Она не заменяет сохранённый файл.</small></div><button className="button secondary" disabled={fileBusy} onClick={recoverProject}>Восстановить проект</button></section>}
      {error&&<p className="start-error" role="alert">{error}</p>}{fileBusy&&<p role="status">Операция с файлом…</p>}
    </section>
    <input ref={fileInput} type="file" accept=".json,.dinproj,application/json,application/octet-stream" className="visually-hidden" aria-label="Файл проекта" onChange={event=>void openFile(event)}/>
  </main>;

  return <>
    <div className={embedded ? 'panel-embedded-root' : workspace === 'ifc' ? 'app-shell ifc-mode' : 'app-shell'}>
      {!embedded && <header className="topbar">
        <div className="brand"><div className="brand-icon" aria-hidden="true">T<span>6</span></div><button className="home-link" title="На стартовый экран" onClick={goHome}>Точно</button></div>
        <nav className="navigation" aria-label="Разделы">
          <button className={workspace === 'panel' ? 'nav-active' : ''} onClick={() => setWorkspace('panel')}><Box size={16} /> Щитовая</button>
          <button className={workspace === 'ifc' ? 'nav-active' : ''} onClick={() => setWorkspace('ifc')}><Building2 size={16} /> IFC 3D</button>
          {workspace === 'panel' && <>
            <button className={page === 'editor' ? 'nav-active' : ''} onClick={() => setPage('editor')}><Grid2X2 size={16} /> Редактор</button>
            <button className={page === 'list' ? 'nav-active' : ''} onClick={() => setPage('list')}><List size={17} /> Ведомость</button>
          </>}
        </nav>
        <div className="file-actions">
          <div className="new-wrap" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node))setNewMenu(false);}}><button ref={newMenuRef} className="button secondary" title="Новый проект или пример" aria-expanded={newMenu} onClick={() => setNewMenu(!newMenu)}><FilePlus2 size={17}/>Создать</button>
            {newMenu && <div className="menu"><button onClick={() => newProject('blank')}><FilePlus2 size={16} /> Новый проект</button><button onClick={() => newProject('free')}>Свободный холст</button><button onClick={() => newProject('cabinet')}>Шкаф с размерами</button><button onClick={() => newProject('panel')}>Генератор щита</button><button onClick={() => newProject('example')}><Grid2X2 size={16} /> Открыть пример</button></div>}</div>
          <button className="button secondary" aria-label="Открыть проект" onClick={() => chooseOpen()}><FolderOpen size={17} /> <span>Открыть</span></button>
          <button className="button primary" aria-label={nativeFiles?"Сохранить":"Скачать проект"} onClick={()=>saveCurrent()} disabled={fileBusy}><ArrowDownToLine size={17}/> <span>{nativeFiles?"Сохранить":"Скачать проект"}</span></button>{nativeFiles&&<button className="button secondary" onClick={()=>saveCurrent(true)} disabled={fileBusy} title="Копия проекта в формате DINPROJ">Сохранить как</button>}
        </div>
        <input ref={fileInput} type="file" accept=".json,.dinproj,application/json,application/octet-stream" className="visually-hidden" tabIndex={-1} aria-label="Файл проекта" onChange={event => void openFile(event)} />
      </header>}
      {embedded && <>
        <input ref={fileInput} type="file" accept=".json,.dinproj,application/json,application/octet-stream" className="visually-hidden" tabIndex={-1} aria-label="Файл проекта" onChange={event => void openFile(event)} />
      </>}

      {workspace === 'ifc' ? <IfcWorkspace key={projectKey} ref={ifcRef} /> : <>
      {!embedded && <section className="project-header">
        <div className="project-identity">
          <div className="project-mark"><Layers2 size={21}/></div>
          <div><label className="project-label" htmlFor="project-title">Проект</label><input id="project-title" key={project.title} defaultValue={project.title} placeholder="Без названия" maxLength={100} onBlur={event => { if (event.target.value.trim() !== project.title) commit({ ...project, title: event.target.value.trim() || 'Без названия' }); }} onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }} /></div>
        </div>
        <div className="project-actions"><span className="local-status"><span className={autosave ? 'status-dot' : 'status-dot caution'} />{nativeFile?nativeFile:autosave?'Локальная копия':'Сохраните проект в файл'}</span><button className="button secondary" onClick={() => {if(!routePending)window.print();}} disabled={routePending} title="Открыть печать или сохранить в PDF"><Printer size={16} /> <span>Печать</span></button></div>
      </section>}

      {embedded || page === 'editor' ? <main className={embedded ? 'panel-embedded-workspace' : 'workspace compact-workspace'+(swapped?' swapped':'')} style={{'--left-pane':(swapped?rightOpen:leftOpen)?`min(${swapped?rightWidth:leftWidth}px,26vw)`:'0px','--right-pane':(swapped?leftOpen:rightOpen)?`min(${swapped?leftWidth:rightWidth}px,26vw)`:'0px','--left-grip':(swapped?rightOpen:leftOpen)?'5px':'0px','--right-grip':(swapped?leftOpen:rightOpen)?'5px':'0px'} as CSSProperties}>
        {leftOpen&&into(<aside className="library equipment-dock" onDragOver={paneDragOver} onDrop={e=>paneDrop(e,'catalog')}>
          {!embedded && <div className="pane-heading" draggable title="Перетащите на противоположную сторону, чтобы поменять панели местами" onDragStart={e=>startPaneDrag(e,'catalog')}><div className="pane-symbol"><Grid2X2 size={17}/></div><div><h2>Каталог</h2></div><IconButton title="Свернуть каталог" onClick={()=>setLeftOpen(false)}><X size={15}/></IconButton></div>}
          <label className="search equipment-search"><Search size={16}/><input type="search" aria-label="Поиск оборудования" placeholder="Поиск оборудования" value={search} onChange={event => setSearch(event.target.value)} /></label>
          <EquipmentCatalog key={customCatalogSession} initialScope={customCatalogSession ? 'Мои' : 'Все'} embedded={embedded} search={search} onAdd={addDevice} onEdit={id => {
            const figure = project.customFigures.find(item => item.id === id);
            if (figure) setFigureDraft(figure);
          }} />
          <details className="equipment-library-actions">
            <summary>Управление библиотекой</summary>
            <div className="figure-actions"><button className="button secondary" onClick={()=>{setTerminalAssembly(uid());setRightOpen(true)}}>+ Клеммная сборка</button><button className="button primary" onClick={()=>setFigureDraft(newFigure())}>+ Своя фигура</button><button className="button secondary" title="Пакетный импорт JSON и SVG" disabled={importBusy} onClick={()=>libraryInput.current?.click()}>{importBusy?'Читаю…':'Импорт'}</button><button className="button secondary" title="Экспорт библиотеки" onClick={()=>download('Щитовая — библиотека.json',exportFigureLibrary(project.customFigures),'application/json;charset=utf-8')}>Экспорт</button><input ref={libraryInput} type="file" className="visually-hidden" accept=".json,.svg,application/json,image/svg+xml" multiple aria-label="Файл библиотеки" onChange={e=>void importLibrary(e)}/></div>
            <button className="help-link" onClick={() => setHelp(true)}><CircleHelp size={17}/> Справка и клавиши <ArrowRight size={14}/></button>
          </details>
        </aside>,slots?.catalog)}
        {!embedded&&leftOpen&&<div className="pane-grip left-grip" role="separator" aria-label="Ширина каталога" aria-orientation="vertical" onPointerDown={e=>beginPaneResize(e,'left')} onPointerMove={resizePane} onPointerUp={()=>paneDrag.current=null} onPointerCancel={()=>paneDrag.current=null}/>}
        {into(<section className="drawing-area" aria-label="Редактор схемы" onDragOver={paneDragOver} onDrop={paneDropOnCanvas}>
          {into(<EditorToolbar groups={[
            { label: 'Режим работы', showLabels: true, commands: tools.map(tool => ({
              label: tool.label, title: `${tool.label} · ${tool.key}`, icon: tool.icon,
              pressed: mode === tool.mode, run: () => changeTool(tool.mode),
            })) },
            { label: 'История', commands: [
              { label: 'Отменить', title: 'Отменить · Ctrl+Z', icon: Undo2, run: undo, disabled: !past.length },
              { label: 'Повторить', title: 'Повторить · Ctrl+Y', icon: Redo2, run: redo, disabled: !future.length },
            ] },
            { label: 'Добавить на щит', commands: [
              { label: 'Добавить монтажную панель', icon: RectangleHorizontal, run: () => openMountDialog('panel') },
              { label: 'Добавить DIN-рейку', icon: GripHorizontal, run: () => openMountDialog('rail') },
              { label: 'Добавить кабельный канал', icon: Cable, run: () => openMountDialog('duct') },
            ] },
            { label: 'Размещение и разводка', commands: [
              ...(enclosure.rails.length > 0 || enclosure.free ? [{
                label: 'Привязка', title: 'Привязка к рейкам, фигурам и направляющим · Alt для свободного движения',
                icon: Magnet, run: () => setSnap(!snap), pressed: snap,
              }] : []),
              ...(snap ? [{ label: 'Привязка по краям', icon: SquareDashed, run: () => setEdge(!edge), pressed: edge }] : []),
              { label: 'Оптимизировать трассы', title: 'Оптимизировать автоматические маршруты', icon: Waypoints, run: optimizeAutomaticRoutes },
              { label: 'Контакты', title: 'Показать подписи контактов', icon: Tags, run: () => setShowContacts(!showContacts), pressed: showContacts },
            ] },
            { label: 'Панели', overflow: embedded, commands: [
              ...(!embedded ? [
                { label: 'Показать или скрыть каталог', icon: PanelLeft, run: () => setLeftOpen(!leftOpen), pressed: leftOpen },
                { label: 'Показать или скрыть свойства', icon: PanelRight, run: () => setRightOpen(!rightOpen), pressed: rightOpen },
              ] : []),
              { label: 'Поменять панели местами', icon: ArrowLeftRight, run: swapPanes, pressed: slots?.docksSwapped ?? swapped },
            ] },
          ]}/>,slots?.toolbar)}
          <div className="canvas-wrap" onContextMenu={openContext} ref={canvasArea} onPointerMove={e=>{pointer.current={x:e.clientX,y:e.clientY};}} onPointerLeave={()=>{pointer.current=null;}}>
            {menu&&<ContextMenu x={menu.x} y={menu.y} items={contextItems(menu)} onClose={()=>setMenu(null)}/>}
            <Board project={displayProject} committedProject={ghost||groupGhost||mountGhost?project:undefined} routeSnapshot={routeSnapshot} devices={devices} selection={selection} selectedIds={selectedIds} showContacts={showContacts} onSelectDevices={selectDevices} mode={mode} start={start} view={view} onSelect={setSelection} onContact={contact} onMove={moveDevice} onMoveMount={moveMountBy} onResizeMount={resizeMountBy} onCancelMove={() => {setGhost(null);setGroupGhost(null);setMountGhost(null);}} onView={setView} onAdd={addDevice} onRouteChange={updateWire} onMoveWireEnd={moveWireEnd} />
            {!embedded && <div className="zoom"><IconButton title="Уменьшить масштаб" onClick={() => setView({ ...view, zoom: clamp(view.zoom / 1.2, 0.55, maxZoom) })}><Minus size={16}/></IconButton><span>{Math.round(view.zoom * 100)}%</span><IconButton title="Увеличить масштаб" onClick={() => setView({ ...view, zoom: clamp(view.zoom * 1.2, 0.55, maxZoom) })}><Plus size={16}/></IconButton><i/><IconButton title="Показать весь щит" onClick={fitBoard} disabled={routePending}><Crosshair size={16}/></IconButton></div>}
          </div>
          {into(<div className="statusbar"><span>{status}</span><span>{project.devices.length} мод. <b>·</b> {project.wires.length} пров. <b>·</b> {routePending ? routeStatus : millimeters(length)+' мм'+(routeState==='fallback'?' · расчёт в основном потоке':'')}</span></div>,slots?.status)}
        </section>,slots?.board)}

        {!embedded&&rightOpen&&<div className="pane-grip right-grip" role="separator" aria-label="Ширина свойств" aria-orientation="vertical" onPointerDown={e=>beginPaneResize(e,'right')} onPointerMove={resizePane} onPointerUp={()=>paneDrag.current=null} onPointerCancel={()=>paneDrag.current=null}/>}
        {rightOpen&&into(<aside className="inspector context-inspector" onDragOver={paneDragOver} onDrop={e=>paneDrop(e,'inspector')}>
          <div className="inspector-tabs" aria-label="Разделы инспектора" draggable={!embedded} onDragStart={e=>startPaneDrag(e,'inspector')}>
            <button type="button" aria-pressed={inspectorTab==='properties'} onClick={()=>setInspectorTab('properties')}>Свойства</button>
            <button type="button" aria-pressed={inspectorTab==='connections'} onClick={()=>setInspectorTab('connections')}>Связи</button>
            <button type="button" aria-pressed={inspectorTab==='layers'} onClick={()=>setInspectorTab('layers')}>Слои</button>
            {!embedded && <IconButton title="Свернуть свойства" onClick={()=>setRightOpen(false)}><X size={15}/></IconButton>}
          </div>
          {!terminalAssembly && inspectorTab==='layers' ? <div className="inspector-scroll inspector-layers">
            <section className="inspector-layer-list" aria-label="Слои проекта">{project.layers.map(l=><div key={l.id} className="layer-row" style={{paddingLeft:l.parentId?16:0}}><button className={layerId===l.id?'selected-layer':''} onClick={()=>setActiveLayer(l.id)} title="Активный слой">{l.name}</button><button title="Видимость" aria-label={`Видимость ${l.name}`} onClick={()=>updateLayer(l.id,{hidden:!l.hidden})}>{l.hidden?'◌':'●'}</button><button title="Блокировка" aria-label={`Блокировка ${l.name}`} onClick={()=>updateLayer(l.id,{locked:!l.locked})}>{l.locked?'🔒':'🔓'}</button><button title="Учёт в ведомости" aria-label={`Учёт ${l.name}`} onClick={()=>updateLayer(l.id,{exclude:!l.exclude})}>{l.exclude?'−':'✓'}</button></div>)}<div className="layer-controls"><button onClick={()=>{const name=window.prompt('Название слоя');if(name?.trim()){const id=uid();commit({...project,layers:[...project.layers,{...defaultLayer,id,name:name.trim()}]});setActiveLayer(id);}}}>+ Слой</button><button onClick={()=>{const name=window.prompt('Название подслоя');if(name?.trim()){const id=uid();commit({...project,layers:[...project.layers,{...defaultLayer,id,name:name.trim(),parentId:layerId}]});setActiveLayer(id);}}}>+ Подслой</button></div></section>
          </div> : !terminalAssembly && inspectorTab==='connections' ? <div className="inspector-scroll">
            <div className="inspector-content">
              <header className="object-title"><h3>{selectedWire ? `Провод ${wireIndex(project.wires, selectedWire)}` : selectedDevice?.label || model?.name || 'Связи проекта'}</h3>
                <span>{selectedWire ? wireKindName(selectedWire) : selectedDevice ? model?.name : project.title}</span>
              </header>
              {selectedWire ? <section className="inspector-section">
                <h4>Точки подключения</h4>
                {([['Откуда', selectedWire.from], ['Куда', selectedWire.to]] as const).map(([label, endpoint]) =>
                  <button className="inspector-link" key={label} type="button" onClick={()=>{setSelection({kind:'device',id:endpoint.device});setInspectorTab('properties');}}>
                    <span>{label}</span><strong>{endpointName(devices, endpoint)}</strong>
                  </button>
                )}
              </section> : <section className="inspector-section">
                <h4>Провода</h4>
                {connectionWires.length ? connectionWires.slice(0, 100).map(wire => <button className="inspector-link" key={wire.id} type="button" onClick={()=>{setSelection({kind:'wire',id:wire.id});setInspectorTab('properties');}}>
                  <strong>Провод {wireIndex(project.wires, wire)}</strong>
                  <span>{endpointName(devices, wire.from)} → {endpointName(devices, wire.to)}</span>
                </button>) : <p className="muted">Подключений пока нет.</p>}
                {connectionWires.length > 100 && <p className="muted">Показаны первые 100 из {connectionWires.length}</p>}
              </section>}
            </div>
          </div> : <div className="inspector-scroll">
          {terminalAssembly?<TerminalEditor key={terminalAssembly} project={project} assembly={terminalAssembly} onClose={()=>setTerminalAssembly(null)} onApply={(parts,label,extras)=>{try{const next=changeTerminalAssembly(project,terminalAssembly,parts,label,terminalParts(project,terminalAssembly)[0]?.layerId??layerId,extras);commit(next.project);setTerminalAssembly(null);selectDevices(next.ids,false);setNotice("Клеммная сборка обновлена");setError("")}catch(e){setError(e instanceof Error?e.message:String(e))}}}/>:selectedIds.length>1?<div className="inspector-content"><div className="object-title"><h3>Выбрано: {selectedIds.length}</h3><p>Перетащите любую выбранную фигуру для перемещения группы.</p></div>{!singleGroup&&<section className="arrange-controls">
              <h4>Выровнять по выделению</h4>
              <div>{([
                ['left','По левому краю',AlignStartVertical],['centerX','По вертикальной оси',AlignCenterVertical],['right','По правому краю',AlignEndVertical],
                ['top','По верхнему краю',AlignStartHorizontal],['centerY','По горизонтальной оси',AlignCenterHorizontal],['bottom','По нижнему краю',AlignEndHorizontal]
              ] as const).map(([action,title,Icon])=><button key={action} title={title} aria-label={title} onClick={()=>arrange(action)}><Icon size={17}/></button>)}</div>
              <h4>Равные зазоры</h4>
              <button disabled={selectedIds.length<3} onClick={()=>arrange('gapX')}><AlignHorizontalSpaceBetween size={16}/>По горизонтали</button>
              <button disabled={selectedIds.length<3} onClick={()=>arrange('gapY')}><AlignVerticalSpaceBetween size={16}/>По вертикали</button>
              <small>{selectedIds.length<3?'Выберите минимум три фигуры.':'Крайние фигуры останутся на месте.'}</small>
            </section>}<form className="batch-notes" key={selectedIds.join(',')} onSubmit={e=>{
              e.preventDefault();
              const notes=String(new FormData(e.currentTarget).get('notes')??'');
              const ids=new Set(selectedIds);
              if(project.devices.some(d=>ids.has(d.id)&&d.notes!==notes)){
                commit({...project,devices:project.devices.map(d=>ids.has(d.id)?{...d,notes}:d)});
                setNotice('Описание обновлено у выбранных фигур.');
              }
            }}>
              <label className="field">Общее описание<textarea name="notes" aria-label="Описание группы" maxLength={250} required placeholder="Заменить описание у всех выбранных"/></label>
              <button className="button secondary">Применить описание</button>
            </form><label className="field">Перенести группу на слой<select aria-label="Слой группы" value="" onChange={e=>{const layer=e.target.value;if(!layer)return;const ids=new Set(selectedIds);if(layerFlag(project,layer,'locked')||layerFlag(project,layer,'hidden')||project.devices.some(d=>ids.has(d.id)&&layerFlag(project,d.layerId,'locked'))){setError('Слой недоступен.');return;}commit({...project,devices:project.devices.map(d=>ids.has(d.id)?{...d,layerId:layer}:d)});}}><option value="">Выберите слой</option>{project.layers.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></label>{project.devices.find(d=>selectedIds.includes(d.id))?.assembly&&<button className="button secondary" onClick={()=>setTerminalAssembly(project.devices.find(d=>selectedIds.includes(d.id))!.assembly!)}>Редактировать сборку</button>}<button className="button secondary" onClick={duplicateSelected}>Дублировать группу</button><button className="danger-button" onClick={removeSelection}><Trash2 size={16}/> Удалить группу</button><button className="button secondary" onClick={()=>setSelection(null)}>Снять выделение</button></div>:selectedDevice && model ? <div className="inspector-content" key={selectedDevice.id}>{selectedDevice.assembly&&<><button className="button secondary" onClick={()=>setTerminalAssembly(selectedDevice.assembly!)}>Редактировать сборку</button><button className="button secondary" onClick={()=>selectDevices(terminalParts(project,selectedDevice.assembly!).map(d=>d.id),false)}>Выбрать всю сборку</button></>}
            <header className="object-title">
              <h3>{selectedDevice.label || model.name}</h3>
              <span>{[selectedDevice.label ? model.name : '', model.code].filter(Boolean).join(' · ')}</span>
              {!isCatalogModel(selectedDevice.model) && <small>Архивная фигура из старого файла.</small>}
            </header>
            <section className="inspector-section">
              <h4>Основные данные</h4>
              <label className="field">Обозначение<input key={selectedDevice.label} aria-label="Обозначение" defaultValue={selectedDevice.label} maxLength={40} onBlur={event => { if (event.target.value.trim() !== selectedDevice.label) updateDevice({ ...selectedDevice, label: event.target.value.trim() }); }} onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }}/></label>
              <label className="field">Описание<textarea key={selectedDevice.notes} aria-label="Описание" defaultValue={selectedDevice.notes} maxLength={250} placeholder="Например, освещение" onBlur={event => { if (event.target.value !== selectedDevice.notes) updateDevice({ ...selectedDevice, notes: event.target.value }); }}/></label>
            </section>
            <details className="prop-section" open>
              <summary>Визуализация</summary>
              <div className="inspector-preview">
                <svg aria-hidden="true" viewBox={model.artwork
                  ? `${model.artwork.x} ${model.artwork.y} ${model.artwork.width} ${model.artwork.height}`
                  : `0 0 ${model.width} ${model.height}`}><DeviceDrawing model={model} /></svg>
                <dl>
                  <div><dt>Габариты</dt><dd>{millimeters(model.width)} × {millimeters(model.height)} мм</dd></div>
                  {model.brand && <div><dt>Производитель</dt><dd>{model.brand} {model.series}</dd></div>}
                </dl>
              </div>
            </details>
            <details className="prop-section" open>
              <summary>Монтажные данные</summary>
              <PositionEditor x={(ghost??selectedDevice).x} y={(ghost??selectedDevice).y} onApply={point=>positionDeviceExact(selectedDevice,point)}/>
              <label className="field">Слой<select aria-label="Слой модуля" value={selectedDevice.layerId??'base'} disabled={layerFlag(project,selectedDevice.layerId,'locked')} onChange={e=>updateDevice({...selectedDevice,layerId:e.target.value})}>{project.layers.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
            </details>
            <section className="inspector-section">
              <button className="inspector-link inspector-connection-shortcut" type="button" onClick={()=>setInspectorTab('connections')}>
                <strong>Подключения</strong><span>{wireCount} · контактов {model.contacts.length}</span>
              </button>
            </section>
            {(model.parameters||model.attributes||variants.length>0||model.customId)&&<details className="prop-section"><summary>Данные каталога</summary>{model.parameters&&<p>{model.parameters}</p>}{model.attributes&&<dl className="metrics">{Object.entries(model.attributes).map(([key,value])=><div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>}{variants.length>0&&<label className="field">Вариант оборудования<select aria-label="Вариант оборудования" value={model.id} disabled={layerFlag(project,selectedDevice.layerId,'locked')} onChange={e=>{const next=changeEquipmentVariant(project,selectedDevice.id,e.target.value);if(next){commit(next);setNotice('Вариант изменён, соединения сохранены.');}else setError('Невозможно заменить вариант без изменения контактов или заблокированных соединений.');}}><option value={model.id}>{model.code||model.name}</option>{variants.map(v=><option key={v.id} value={v.id}>{v.code} · {v.variantName||v.name}</option>)}</select></label>}{model.customId&&<button className="button secondary" onClick={()=>setFigureDraft(project.customFigures.find(f=>f.id===model.customId)!)}>Редактировать фигуру</button>}</details>}
            {isTerminalPortDevice(selectedDevice)&&<details className="prop-section"><summary>Контакты клеммы</summary><TerminalContactEditor key={selectedDevice.id+JSON.stringify(selectedDevice.terminalPorts??null)} device={selectedDevice} locked={layerFlag(project,selectedDevice.layerId,'locked')} connected={new Set(project.wires.flatMap(w=>[w.from,w.to].filter(e=>e.device===selectedDevice.id).map(e=>e.contactId??model.contacts.filter(c=>c.side===e.side)[e.pole]?.id??'')))} onApply={draft=>{try{commit(changeTerminalPorts(project,selectedDevice.id,draft));setError('');setNotice('Точки подключения обновлены, ID проводов сохранены.')}catch(e){setError(e instanceof Error?e.message:String(e))}}}/></details>}
            {(isCrossDevice(selectedDevice)||isBusDevice(selectedDevice)||isFrameDevice(selectedDevice))&&<details className="prop-section"><summary>Размеры и конструкция</summary>{isCrossDevice(selectedDevice)&&(selectedDevice.cross?<CrossEditor key={JSON.stringify(selectedDevice.cross)} cross={selectedDevice.cross} locked={layerFlag(project,selectedDevice.layerId,'locked')} connected={new Set(project.wires.flatMap(w=>[w.from,w.to].filter(e=>e.device===selectedDevice.id).map(e=>e.contactId??model.contacts.filter(c=>c.side===e.side)[e.pole]?.id??'')))} onApply={draft=>{commit(changeCross(project,selectedDevice.id,draft));setNotice('Кросс-модуль обновлён. Подключения сохранены.');}}/>:<button className="button primary" disabled={layerFlag(project,selectedDevice.layerId,'locked')} onClick={()=>{try{commit(convertCross(project,selectedDevice.id));setNotice('Кросс-модуль преобразован; исходные подключения сохранены.');}catch(e){setError(e instanceof Error?e.message:'Не удалось преобразовать блок.');}}}>Редактировать кросс-модуль</button>)}{isBusDevice(selectedDevice)&&(selectedDevice.bus?<BusEditor key={JSON.stringify(selectedDevice.bus)} bus={selectedDevice.bus} locked={layerFlag(project,selectedDevice.layerId,'locked')} connected={new Set(project.wires.flatMap(w=>[w.from,w.to].filter(e=>e.device===selectedDevice.id).map(e=>e.contactId??model.contacts.filter(c=>c.side===e.side)[e.pole]?.id??'')))} onApply={draft=>{commit(changeBus(project,selectedDevice.id,draft));setNotice('Шина обновлена. Подключения сохранены.');}}/>:<button className="button primary" disabled={layerFlag(project,selectedDevice.layerId,'locked')} onClick={()=>{try{commit(changeBus(project,selectedDevice.id,busFromDevice(selectedDevice)));setNotice('Шина преобразована в редактируемую геометрию; артикул требует проверки.');}catch(e){setError(e instanceof Error?e.message:'Не удалось преобразовать шину.');}}}>Редактировать шину / гребёнку</button>)}{isFrameDevice(selectedDevice)&&(selectedDevice.frame?<FrameEditor key={JSON.stringify(selectedDevice.frame)} frame={selectedDevice.frame} locked={layerFlag(project,selectedDevice.layerId,'locked')} counts={railCounts} onApply={(draft,move)=>{const next=changeFrame(project,selectedDevice.id,draft,move);commit(next);setNotice('Рама обновлена.');}}/>:<button className="button primary" disabled={layerFlag(project,selectedDevice.layerId,'locked')} onClick={()=>{try{commit(convertFrame(project,selectedDevice.id));setNotice('Рама переведена в редактируемую модель.');}catch(e){setError(e instanceof Error?e.message:'Не удалось преобразовать раму.');}}}>Редактировать раму и рейки</button>)}</details>}
            {project.devices.find(d=>selectedIds.includes(d.id))?.assembly&&<button className="button secondary" onClick={()=>setTerminalAssembly(project.devices.find(d=>selectedIds.includes(d.id))!.assembly!)}>Редактировать сборку</button>}<button className="button secondary" onClick={duplicateSelected}>Дублировать модуль</button><button className="danger-button" onClick={removeSelection}><Trash2 size={16}/> Удалить модуль</button>
          </div> : selectedMount ? <div className="inspector-content" key={selectedMount.id}>
            <div className="object-title"><h3>{selectedMount.name}</h3><span>{mountKindLabels[selectedMount.kind]}</span></div>
            <dl className="metrics"><div><dt>Тип элемента</dt><dd>{mountKindLabels[selectedMount.kind]}</dd></div><div><dt>{selectedMount.kind==='rail'?'Длина':'Размер'}</dt><dd>{millimeters(selectedMount.width)} мм{selectedMount.kind!=='rail'?` × ${millimeters(selectedMount.height)} мм`:''}</dd></div><div><dt>X</dt><dd>{millimeters(selectedMount.x)} мм</dd></div><div><dt>Y</dt><dd>{millimeters(selectedMount.y)} мм</dd></div>{selectedMount.kind==='duct'?<div><dt>Направление</dt><dd>{selectedMount.width===selectedMount.height?'Квадрат':selectedMount.width>selectedMount.height?'Горизонтально':'Вертикально'}</dd></div>:<div><dt>Оборудование</dt><dd>{mountAttachments(project,selectedMount).length}</dd></div>}</dl>
            <div className="panel-config">
              <label className="field">Наименование<input key={'mn-'+selectedMount.name} aria-label="Наименование монтажного элемента" defaultValue={selectedMount.name} maxLength={100} onBlur={e=>{if(e.target.value.trim()!==selectedMount.name)applyMount({name:e.target.value.trim()});}} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}}/></label>
              <label className="field">{selectedMount.kind==='rail'?'Длина, мм':'Ширина, мм'}<input key={'mw-'+selectedMount.width} aria-label={selectedMount.kind==='rail'?'Длина рейки, мм':selectedMount.kind==='duct'?'Ширина канала, мм':'Ширина панели, мм'} type="number" min="10" max="5000" defaultValue={selectedMount.width} onBlur={e=>{if(Number(e.target.value)!==selectedMount.width)applyMount({width:Number(e.target.value)});}} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}}/></label>
              {selectedMount.kind!=='rail'&&<label className="field">Высота, мм<input key={'mh-'+selectedMount.height} aria-label={selectedMount.kind==='duct'?'Высота канала, мм':'Высота панели, мм'} type="number" min="10" max="5000" defaultValue={selectedMount.height} onBlur={e=>{if(Number(e.target.value)!==selectedMount.height)applyMount({height:Number(e.target.value)});}} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}}/></label>}
              <label className="field">X, мм<input key={'mx-'+selectedMount.x} aria-label="X монтажного элемента, мм" type="number" defaultValue={selectedMount.x} onBlur={e=>{if(Number(e.target.value)!==selectedMount.x)applyMount({x:Number(e.target.value)});}} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}}/></label>
              <label className="field">Y, мм<input key={'my-'+selectedMount.y} aria-label="Y монтажного элемента, мм" type="number" defaultValue={selectedMount.y} onBlur={e=>{if(Number(e.target.value)!==selectedMount.y)applyMount({y:Number(e.target.value)});}} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}}/></label>
            </div>
            {mountOverflow(project,selectedMount).length>0&&<div className="callout warning" role="status"><span>За границами элемента: {mountOverflow(project,selectedMount).length}. Оборудование не перемещалось и не удалялось.</span></div>}
            {selectedMount.kind==='duct'?<><button className="button secondary" onClick={()=>applyMount({width:selectedMount.height,height:selectedMount.width})}>Повернуть на 90°</button><p className="muted">Поворот сохраняет левый верхний угол. Перемещение канала не меняет маршруты проводов.</p></>:<p className="muted">Перетащите элемент мышью или измените координаты. Рейку можно тянуть за ручки на концах; установленное оборудование переносится вместе с ней.</p>}
            <button className="button secondary" onClick={duplicateSelected}>Дублировать элемент</button><button className="danger-button" onClick={removeSelection}><Trash2 size={16}/> Удалить элемент</button>
          </div> : selectedWire || mode === 'wire' ? <div className="inspector-content" key={selectedWire?.id??'draft'}>
            <div className="object-title"><h3>{selectedWire ? `Провод ${wireIndex(project.wires,selectedWire)}` : 'Новый провод'}</h3><span>{selectedWire ? `${wireKindName(selectedWire)} · ${routePending ? routeStatus : millimeters(routeLength(routeSnapshot?.get(selectedWire.id)??[]))+' мм по трассе'}` : status}</span></div>
            {selectedWire && <dl className="metrics"><div><dt>Откуда</dt><dd>{endpointName(devices, selectedWire.from)}</dd></div><div><dt>Куда</dt><dd>{endpointName(devices, selectedWire.to)}</dd></div></dl>}
            {selectedWire&&<div className="route-actions"><button className="button secondary" disabled={routePending} onClick={()=>{const route=routeSnapshot?.get(selectedWire.id);if(!route?.length)return;const point=route[Math.floor(route.length/2)];updateWire({...selectedWire,waypoints:[...(selectedWire.waypoints??[]),point]});}}>+ Точка</button><button className="button secondary" title="Сбросить ручные точки и построить маршрут автоматически" onClick={()=>updateWire({...selectedWire,waypoints:[]})}>Автомаршрут</button></div>}
            <label className="field">{selectedWire?'Слой провода':'Активный слой'}<select aria-label="Слой провода" value={selectedWire?.layerId??wireLayer} onChange={e=>selectedWire?updateWire({...selectedWire,layerId:e.target.value}):setActiveLayer(e.target.value)}>{project.layers.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></label><WireSettings draft={selectedWire?{...wireDraft,color:selectedWire.color,section:selectedWire.section,style:wireStyle(selectedWire)}:wireDraft} existing={!!selectedWire} locked={!!selectedWire&&layerFlag(project,selectedWire.layerId,'locked')} onChange={selectedWire?patchSelectedWire:changeWireDefaults}/>
            {selectedWire&&<details className="prop-section"><summary>Маршрут и жгут</summary><fieldset className="wire-box" disabled={layerFlag(project,selectedWire.layerId,'locked')}><label className="wire-check"><input type="checkbox" checked={!!selectedWire.avoidObstacles} onChange={e=>updateWire({...selectedWire,avoidObstacles:e.target.checked})}/>Обход оборудования и разнос трасс</label>{routeConflicts(devices,selectedWire,project)>0&&<p role="alert">Маршрут проходит через оборудование. Измените трассу или расположение фигур.</p>}{(selectedWire.waypoints??[]).map((point,i)=><div className="wire-grid" key={i}><label className="wire-field">X точки {i+1}<input type="number" value={point.x} onChange={e=>updateWire({...selectedWire,waypoints:selectedWire.waypoints!.map((p,j)=>j===i?{...p,x:clamp(Number(e.target.value),-100000,100000)}:p)})}/></label><label className="wire-field">Y точки {i+1}<input type="number" value={point.y} onChange={e=>updateWire({...selectedWire,waypoints:selectedWire.waypoints!.map((p,j)=>j===i?{...p,y:clamp(Number(e.target.value),-100000,100000)}:p)})}/></label><button className="button secondary" onClick={()=>updateWire({...selectedWire,waypoints:selectedWire.waypoints!.filter((_,j)=>i!==j)})}>Удалить точку</button></div>)}<p>Ручные точки имеют приоритет над жгутом и обходом.{selectedWire.sourceRoute&&<span> Исходная трасса Visio сохранена до ручного изменения маршрута.</span>}</p><h4>Жгут</h4><label className="wire-field">Имя жгута<input value={selectedWire.bundle?.name??''} onChange={e=>{const name=e.target.value;const existing=project.wires.find(w=>w.id!==selectedWire.id&&w.bundle?.name===name)?.bundle;updateWire({...selectedWire,bundle:name?existing??{name,axis:'x',position:0}:undefined});}}/></label>{selectedWire.bundle&&<div className="wire-grid"><label className="wire-field">Ось общей трассы<select value={selectedWire.bundle.axis} onChange={e=>{const bundle={...selectedWire.bundle!,axis:e.target.value as 'x'|'y'};commit({...project,wires:project.wires.map(w=>w.bundle?.name===bundle.name&&!layerFlag(project,w.layerId,'locked')?{...w,bundle}:w)});}}><option value="x">Вертикальная</option><option value="y">Горизонтальная</option></select></label><label className="wire-field">Координата жгута<input type="number" value={selectedWire.bundle.position} onChange={e=>{const bundle={...selectedWire.bundle!,position:clamp(Number(e.target.value),-100000,100000)};commit({...project,wires:project.wires.map(w=>w.bundle?.name===bundle.name&&!layerFlag(project,w.layerId,'locked')?{...w,bundle}:w)});}}/></label></div>}<p>Одинаковое имя объединяет трассу, сохраняя отдельные соединения и ведомость.</p></fieldset></details>}
            {selectedWire&&<details className="prop-section"><summary>Наконечники и кабель</summary><div className="wire-box wire-info">{(['start','end'] as const).map(end=><div key={end}>{end==='start'?'Начало':'Конец'}: {ferrulePresent(selectedWire,end)?`${sharedFerrule(project.wires,selectedWire,end)?'НШВИ-2':'НШВИ'} ${ferruleSize(selectedWire)} мм²`:'без наконечника'}</div>)}{selectedWire.groupId&&<p>Жила {selectedWire.conductor??''} · {project.wires.filter(w=>w.groupId===selectedWire.groupId).length} соединений в кабеле</p>}</div></details>}
            {mode==='wire'&&wireStarts.length>0&&<button className="button secondary" onClick={clearDrawing}>Отменить текущую прокладку</button>}
            {selectedWire && <button className="danger-button" onClick={removeSelection}><Trash2 size={16}/> Удалить провод</button>}
          </div> : <div className="inspector-content">
            <header className="object-title"><h3>{project.layout==='cabinet' && project.cabinet ? project.cabinet.name || 'Щит' : project.title || 'Щит'}</h3>
              <span>{project.layout==='panel'?'Параметрический щит':project.layout==='cabinet'?'Корпус шкафа':enclosure.free?'Свободный холст':enclosure.rails.length?'DIN-рейки':'Свободная компоновка'}</span>
            </header>
            {project.layout==='cabinet'&&project.cabinet&&<>
              <h4 className="inspector-kicker">Параметры корпуса</h4>
              <div className="panel-config">
                <label className="field">Наименование<input key={'cn-'+project.cabinet.name} aria-label="Наименование шкафа" defaultValue={project.cabinet.name} maxLength={100} onBlur={e=>{if(e.target.value.trim()!==project.cabinet!.name)applyCabinet({name:e.target.value.trim()});}} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}}/></label>
                <label className="field">Ширина, мм<input key={'cw-'+project.cabinet.width} aria-label="Ширина шкафа, мм" type="number" min="100" max="5000" defaultValue={project.cabinet.width} onBlur={e=>{if(Number(e.target.value)!==project.cabinet!.width)applyCabinet({width:Number(e.target.value)});}} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}}/></label>
                <label className="field">Высота, мм<input key={'ch-'+project.cabinet.height} aria-label="Высота шкафа, мм" type="number" min="100" max="5000" defaultValue={project.cabinet.height} onBlur={e=>{if(Number(e.target.value)!==project.cabinet!.height)applyCabinet({height:Number(e.target.value)});}} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}}/></label>
                <label className="field">Глубина, мм<input key={'cd-'+project.cabinet.depth} aria-label="Глубина шкафа, мм" type="number" min="10" max="2000" defaultValue={project.cabinet.depth} onBlur={e=>{if(Number(e.target.value)!==project.cabinet!.depth)applyCabinet({depth:Number(e.target.value)});}} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}}/></label>
                <label className="field">Тип монтажа<select aria-label="Тип монтажа" value={project.cabinet.mount} onChange={e=>applyCabinet({mount:e.target.value as CabinetMount})}>{(Object.keys(cabinetMountLabels) as CabinetMount[]).map(key=><option key={key} value={key}>{cabinetMountLabels[key]}</option>)}</select></label>
              </div>
              {cabinetOverflowDevices.length>0&&<div className="callout warning" role="status"><span>Вне корпуса: {cabinetOverflowDevices.length}. Оборудование не удалено — уменьшите или переместите его вручную.</span></div>}
              <p className="muted">Количество DIN-модулей определяется добавленным оборудованием, а не размерами корпуса.</p>
            </>}
            <section className="inspector-section">
              <h4>Монтажное поле</h4>
              <dl className="metrics"><div><dt>Ширина</dt><dd>{millimeters(enclosure.width)} мм</dd></div><div><dt>Высота</dt><dd>{millimeters(enclosure.height)} мм</dd></div><div><dt>Аппараты</dt><dd>{project.devices.length}</dd></div><div><dt>Провода</dt><dd>{project.wires.length}</dd></div></dl>
            </section>
            <details className="prop-section v02-guides"><summary>Направляющие (мм)</summary><label className="field">Радиус привязки X (0 = выкл.)<input type="number" min="0" max="1000" value={guideX} onChange={e=>setGuideX(clamp(Number(e.target.value),0,1000))}/></label><label className="field">Радиус привязки Y (0 = выкл.)<input type="number" min="0" max="1000" value={guideY} onChange={e=>setGuideY(clamp(Number(e.target.value),0,1000))}/></label><div className="guide-controls"><select aria-label="Ось направляющей" value={guideAxis} onChange={e=>setGuideAxis(e.target.value as 'x'|'y')}><option value="x">Вертикальная X</option><option value="y">Горизонтальная Y</option></select><input type="number" aria-label="Координата направляющей" value={guidePosition} onChange={e=>setGuidePosition(Number(e.target.value))}/><button onClick={()=>{if(Number.isFinite(guidePosition)&&Math.abs(guidePosition)<=100000)commit({...project,guides:[...project.guides,{id:uid(),axis:guideAxis,position:guidePosition}]});}}>Добавить</button></div>{project.guides.map(g=><div key={g.id} className="layer-row"><span>{g.axis.toUpperCase()} = {g.position}</span><button aria-label="Удалить направляющую" onClick={()=>commit({...project,guides:project.guides.filter(x=>x.id!==g.id)})}>×</button></div>)}</details>
          </div>}
          </div>}
          {inspectorTab==='properties'&&!terminalAssembly&&mode==='select'&&(selectedIds.length>0||clipboard)&&<div className="clipboard-actions">
            {selectedIds.length>0&&<><button title="Копировать (Ctrl+C)" onClick={()=>editSelection('copy')}>Копировать</button><button title="Вырезать (Ctrl+X)" onClick={()=>editSelection('cut')}>Вырезать</button></>}
            {clipboard&&<button title="Вставить (Ctrl+V)" onClick={()=>editSelection('paste')}>Вставить</button>}
            {selectedIds.length>1&&!singleGroup&&<button title="Сгруппировать (Ctrl+G)" onClick={()=>editSelection('group')}>Сгруппировать</button>}
            {hasGroups&&<button title="Разгруппировать (Ctrl+Shift+G)" onClick={()=>editSelection('ungroup')}>Разгруппировать</button>}
          </div>}
        </aside>,slots?.inspector)}
      </main> : renderWorksheet()}
      {embedded && page === 'list' && <dialog ref={specificationDialog} className="shell-specification" aria-label="Спецификация" onClose={() => setPage('editor')}>
        <div className="specification-actions">
          <IconButton title="Закрыть спецификацию" onClick={() => specificationDialog.current?.close()}><X size={18} /></IconButton>
        </div>
        {renderWorksheet()}
      </dialog>}
      </>}
      {fileBusy&&<div className="file-busy-overlay" role="status">Операция с файлом…</div>}
      {notice && <div className="toast" role="status"><Check size={17}/>{notice}</div>}
      {error && <div className="toast toast-error" role="alert"><span>{error}</span><IconButton title="Закрыть сообщение" onClick={() => setError('')}><X size={16}/></IconButton></div>}
      {importPlan&&<div className="overlay"><section role="dialog" aria-modal="true" aria-label="Предпросмотр импорта" className="import-preview"><div className="dialog-title"><h2>Пакетный импорт фигур</h2><IconButton title="Отменить импорт" onClick={()=>setImportPlan(null)}><X size={19}/></IconButton></div><p>Техническая проверка пройдена. Источники и права использования задаёт автор пакета; электрическая точность не проверяется.</p><div className="import-metrics"><b>{importPlan.incoming.length} семейств</b><b>{importPlan.variants} вариантов</b><b>{importPlan.added} новых</b><b>{importPlan.unchanged} уже есть</b></div><p>{Object.entries(importPlan.brands).map(([brand,n])=>brand+': '+n).join(' · ')}</p><div className="import-figures">{importPlan.incoming.slice(0,60).map(f=><article key={f.id}><img alt="" src={'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(f.svg)}/><div><strong>{f.name}</strong><small>{f.code} · {f.width} × {f.height} мм · {f.contacts.length} контактов · {f.variants.length} вариантов</small><small>{f.brand} / {f.category}</small></div></article>)}</div>{importPlan.incoming.length>60&&<p>Показаны первые 60 фигур; будут импортированы все {importPlan.incoming.length} прошедших проверку.</p>}<div className="import-actions"><button className="button secondary" onClick={()=>setImportPlan(null)}>Отмена</button><button className="button primary" onClick={applyFigureImport}>Импортировать {importPlan.added} фигур</button></div></section></div>}
      {figureDraft&&<FigureEditor initial={figureDraft} onSave={saveFigure} onClose={()=>setFigureDraft(null)}/>}
      {panelDialog&&<div className="overlay"><section role="dialog" aria-label="Генератор щита" className="help-dialog"><div className="dialog-title"><h2>Генератор щита</h2><IconButton title="Закрыть генератор" onClick={()=>setPanelDialog(false)}><X size={19}/></IconButton></div><div className="panel-config">{([['modulesPerRail','Модулей на рейку'],['totalModules','Всего модулей'],['rows','Рядов на раму'],['moduleWidth','Ширина модуля, мм'],['rowSpacing','Шаг рядов, мм'],['frameGap','Зазор рам, мм']] as [keyof PanelConfig,string][]).map(([key,label])=><label className="field" key={key}>{label}<input type="number" min="1" value={panelConfig[key]} onChange={e=>setPanelConfig({...panelConfig,[key]:Number(e.target.value)})}/></label>)}</div><button className="button primary" onClick={createPanel}>Создать щит</button></section></div>}
      {cabinetDialog&&<div className="overlay"><section role="dialog" aria-label="Шкаф с размерами" className="help-dialog"><div className="dialog-title"><h2>Шкаф с размерами</h2><IconButton title="Закрыть создание шкафа" onClick={()=>setCabinetDialog(false)}><X size={19}/></IconButton></div><p>Внешние габариты задаются в миллиметрах. Внутренние размеры, артикулы и характеристики производителя не вычисляются.</p><div className="panel-config">
        <label className="field">Наименование шкафа<input aria-label="Наименование шкафа" value={cabinetDraft.name} maxLength={100} onChange={e=>setCabinetDraft({...cabinetDraft,name:e.target.value})}/></label>
        <label className="field">Ширина, мм<input aria-label="Ширина шкафа, мм" type="number" min="100" max="5000" value={cabinetDraft.width} onChange={e=>setCabinetDraft({...cabinetDraft,width:Number(e.target.value)})}/></label>
        <label className="field">Высота, мм<input aria-label="Высота шкафа, мм" type="number" min="100" max="5000" value={cabinetDraft.height} onChange={e=>setCabinetDraft({...cabinetDraft,height:Number(e.target.value)})}/></label>
        <label className="field">Глубина, мм<input aria-label="Глубина шкафа, мм" type="number" min="10" max="2000" value={cabinetDraft.depth} onChange={e=>setCabinetDraft({...cabinetDraft,depth:Number(e.target.value)})}/></label>
        <label className="field">Тип монтажа<select aria-label="Тип монтажа" value={cabinetDraft.mount} onChange={e=>setCabinetDraft({...cabinetDraft,mount:e.target.value as CabinetMount})}>{(Object.keys(cabinetMountLabels) as CabinetMount[]).map(key=><option key={key} value={key}>{cabinetMountLabels[key]}</option>)}</select></label>
      </div><button className="button primary" onClick={createCabinet}>Создать шкаф</button></section></div>}
      {mountDialog&&<div className="overlay"><section role="dialog" aria-label={mountDialog==='duct'?'Добавление кабельного канала':mountDialog==='rail'?'Добавление DIN-рейки':'Добавление монтажной панели'} className="help-dialog"><div className="dialog-title"><h2>{mountDialog==='duct'?'Добавить кабельный канал':mountDialog==='rail'?'Добавить DIN-рейку':'Добавить монтажную панель'}</h2><IconButton title="Отменить добавление" onClick={()=>setMountDialog(null)}><X size={19}/></IconButton></div><p>Размеры и координаты задаются в миллиметрах. {mountDialog==='duct'?'Задайте габариты на плане. Длинная сторона определяет направление канала.':'Монтажный элемент не занимает DIN-слоты.'}</p><div className="panel-config">
        <label className="field">Наименование<input aria-label="Наименование монтажного элемента" value={mountDraft.name} maxLength={100} onChange={e=>setMountDraft({...mountDraft,name:e.target.value})}/></label>
        <label className="field">{mountDialog==='rail'?'Длина, мм':'Ширина, мм'}<input aria-label={mountDialog==='rail'?'Длина рейки, мм':mountDialog==='duct'?'Ширина канала, мм':'Ширина панели, мм'} type="number" min="10" max="5000" value={mountDraft.width} onChange={e=>setMountDraft({...mountDraft,width:Number(e.target.value)})}/></label>
        {mountDialog!=='rail'&&<label className="field">Высота, мм<input aria-label={mountDialog==='duct'?'Высота канала, мм':'Высота панели, мм'} type="number" min="10" max="5000" value={mountDraft.height} onChange={e=>setMountDraft({...mountDraft,height:Number(e.target.value)})}/></label>}
        {mountDialog==='duct'&&<label className="field">Направление<select aria-label="Направление канала" value={mountDraft.width>=mountDraft.height?'horizontal':'vertical'} onChange={()=>setMountDraft({...mountDraft,width:mountDraft.height,height:mountDraft.width})}><option value="horizontal">Горизонтально</option><option value="vertical">Вертикально</option></select></label>}
        <label className="field">X, мм<input aria-label="X монтажного элемента, мм" type="number" value={mountDraft.x} onChange={e=>setMountDraft({...mountDraft,x:Number(e.target.value)})}/></label>
        <label className="field">Y, мм<input aria-label="Y монтажного элемента, мм" type="number" value={mountDraft.y} onChange={e=>setMountDraft({...mountDraft,y:Number(e.target.value)})}/></label>
      </div><div className="import-actions"><button className="button secondary" onClick={()=>setMountDialog(null)}>Отмена</button><button className="button primary" onClick={applyMountDialog}>{mountDialog==='duct'?'Создать канал':mountDialog==='rail'?'Создать рейку':'Создать панель'}</button></div></section></div>}
      {help && <div className="overlay" onClick={() => setHelp(false)}><section role="dialog" aria-modal="true" aria-label="Справка" className="help-dialog" onClick={event => event.stopPropagation()}><div className="dialog-title"><h2>Как работать со схемой</h2><IconButton title="Закрыть справку" onClick={() => setHelp(false)}><X size={19}/></IconButton></div><ul><li>Клик по карточке добавляет модуль на свободное место. Можно перетащить карточку сразу на нужную рейку.</li><li>Кнопки «Панель» и «DIN-рейка» на панели инструментов добавляют фоновые монтажные элементы с размерами в мм. Рейку можно перемещать вместе с оборудованием и тянуть за ручки на концах.</li><li>В режиме <kbd>V</kbd> перетаскивай модули. <kbd>Alt</kbd> временно отключает привязку.</li><li>В режиме <kbd>W</kbd> кликни по началу и концу провода.</li><li>Колесо меняет масштаб, средняя кнопка или <kbd>H</kbd> смещает поле.</li><li><kbd>Ctrl</kbd> + <kbd>Z</kbd> отменяет правку, <kbd>Ctrl</kbd> + <kbd>S</kbd> сохраняет проект (Windows) или скачивает JSON (браузер).</li></ul></section></div>}
    </div>
    <div className="print-layout"><h1>{project.title}</h1>{routePending?<p>{routeState==='failed'?'Ошибка расчёта маршрутов.':'Маршруты рассчитываются. Дождитесь завершения расчёта и повторите печать.'}</p>:<><svg viewBox={printBox} aria-label="Лист компоновки">{printArt}</svg><p>{project.devices.length} мод. · {project.wires.length} пров. · Монтажное поле {enclosure.width} × {enclosure.height} мм</p></>}</div>
  </>;
}

async function boot(){
  const root=document.getElementById('root');
  // Оболочка импортирует этот модуль ради компонента и монтируется в тот же
  // #root: автозапуск нужен только автономной HTML-сборке без data-din-shell.
  if(!root||root.hasAttribute('data-din-shell'))return;
  const embedded=document.getElementById('din-embedded-library');
  let embeddedRoutingCatalog:string|undefined;
  try{
    if(embedded){
      root.textContent='Загрузка встроенной библиотеки оборудования…';
      const bytes=Uint8Array.from(atob(embedded.textContent!.trim()),c=>c.charCodeAt(0));
      const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
      embeddedRoutingCatalog=await new Response(stream).text();
      registerEmbeddedFigures(embeddedRoutingCatalog);
      embedded.remove();
    }
    const terminalVisuals=document.getElementById('din-terminal-visuals');
    if(terminalVisuals){
      root.textContent='Загрузка локальных CAD-визуалов клемм…';
      const data=Uint8Array.from(atob(terminalVisuals.textContent!.trim()),c=>c.charCodeAt(0));
      const stream=new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'));
      registerTerminalVisuals(await new Response(stream).text());
      terminalVisuals.remove();
    }
    const initial=(await readLocalProject()).project;
    createRoot(root).render(<App initial={initial} embeddedRoutingCatalog={embeddedRoutingCatalog}/>);
  }catch(error){root.textContent='Не удалось загрузить встроенную библиотеку: '+(error instanceof Error?error.message:String(error));}
}
void boot();
