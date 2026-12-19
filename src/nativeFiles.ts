import type { CoreOpenResult, CoreSessionState, OpenedProject, SaveDocumentPayload, SaveV2Report, StructureResult } from './dinproj-v2.ts';

export type RecentProject={index:number;name:string;path:string};

/**
 * Resolved storage location reported by the desktop host.
 * `reason` explains the decision (`flag`, `legacy-store`, `pinned`,
 * `pin-ignored`, `default`, `portable-unwritable`); `degraded` is true when the intended portable root is
 * unavailable. Portable mode never falls back to AppData — the UI must warn and
 * the user must move the folder to a writable location.
 *
 * The path fields are only populated in portable mode; they are empty for an
 * installed copy, which uses the standard Windows app-data location.
 */
export type DataInfo={mode:'portable'|'standard';root:string;writable:boolean;reason:string;degraded:boolean;webview2_dir?:string;cache_dir?:string;logs_dir?:string;temp_dir?:string;legacy_webview2_dir?:string|null;warning?:string|null};
export type MigrateItem={file:string;status:string;bytes:number|null;sha256:string|null};
export type MigrateReport={mode:string;source:string;dest:string;items:MigrateItem[];deleted:boolean};
type Invoke=<T>(command:string,args?:Record<string,unknown>)=>Promise<T>;
const invoke:Invoke|undefined=(window as Window&{__TAURI__?:{core?:{invoke?:Invoke}}}).__TAURI__?.core?.invoke;
export const nativeFiles=invoke?{
  /**
   * Единая команда открытия: диалог принимает `.json` и `.dinproj`, формат
   * (JSON, DINPROJ v1, DINPROJ v2) определяется по содержимому файла.
   */
  open:(recent?:number)=>invoke<OpenedProject|null>('project_open',{recent:recent??null}),
  /** Сохранить JSON-проект в прежнем формате (на месте или через диалог). */
  save:(text:string,suggested:string,saveAs:boolean)=>invoke<string|null>('project_save',{text,suggested,saveAs}),
  /** Сохранить DINPROJ v1 в прежнем формате без перевода в v2. */
  saveDinproj:(data:string,suggested:string,saveAs:boolean)=>invoke<string|null>('project_save_dinproj',{data,suggested,saveAs}),
  /** Подтвердить успешно прочитанный JSON/v1: путь становится текущим и попадает в недавние. */
  accept:()=>invoke<void>('project_accept'),
  recent:()=>invoke<RecentProject[]>('project_recent'),
  clear:()=>invoke<void>('project_clear'),
  dataInfo:()=>invoke<DataInfo>('data_info'),
  /** Create `portable.flag` beside the EXE and return the newly resolved mode. */
  portableEnable:()=>invoke<DataInfo>('portable_enable'),
  settingsGet:()=>invoke<Record<string,unknown>>('settings_get'),
  settingsSet:(value:Record<string,unknown>)=>invoke<void>('settings_set',{value}),
  backupList:()=>invoke<string[]>('backup_list'),
  backupCreate:(text:string,suggested:string)=>invoke<string>('backup_create',{text,suggested}),
  backupRestore:(name:string)=>invoke<string>('backup_restore',{name}),
  libraryList:()=>invoke<string[]>('library_list'),
  /** Without `overwrite`, differing content is rejected instead of replaced. */
  libraryImport:(name:string,text:string,overwrite=false)=>invoke<void>('library_import',{name,text,overwrite}),
  libraryExport:(name:string)=>invoke<string>('library_export',{name}),
  /** Copy-only migration; sources are never deleted. */
  portableMigrate:()=>invoke<MigrateReport>('portable_migrate'),
  /** Открыть выбранный v2-контейнер как сессию Rust Project Core. */
  coreOpen:()=>invoke<CoreOpenResult>('core_open'),
  /**
   * Подтвердить снимки изменённых документов и записать новую ревизию v2.
   * `suggested` нужен команде всегда: Rust использует его для имени копии.
   */
  coreSave:(documents:readonly SaveDocumentPayload[],equipment:unknown|null,commandId:string,saveAs:boolean,suggested:string)=>invoke<SaveV2Report|null>('core_save',{documents,equipment,commandId,saveAs,suggested}),
  coreCheckpoint:(documents:readonly SaveDocumentPayload[],equipment:unknown)=>invoke<ArrayBuffer>('core_checkpoint',{documents,equipment}),
  /** Создать v2-копию из текущего проекта; исходный файл не изменяется. */
  coreCreateV2:(container:string,suggested:string)=>invoke<CoreOpenResult|null>('core_create_v2',{container,suggested}),
  coreClose:()=>invoke<void>('core_close'),
  coreState:()=>invoke<CoreSessionState|null>('core_state'),
  /** Переключить активный документ (щит) открытой v2-сессии. */
  coreSelectDocument:(documentId:string)=>invoke<CoreSessionState>('core_select_document',{documentId}),
  /** Создать здание в реестре открытого проекта. */
  coreCreateBuilding:(title:string,commandId:string)=>invoke<StructureResult>('core_create_building',{title,commandId}),
  /** Создать независимый щит; содержимое проекта приходит от редактора. */
  coreCreateBoard:(buildingId:string|null,project:unknown,commandId:string)=>invoke<StructureResult>('core_create_board',{buildingId,project,commandId}),
  /** Удалить документ вместе со ссылками на него. */
  coreDeleteDocument:(documentId:string,commandId:string)=>invoke<CoreSessionState>('core_delete_document',{documentId,commandId})
}:null;
