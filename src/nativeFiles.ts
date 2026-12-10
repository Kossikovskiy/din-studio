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
type Opened={text:string;name:string};
type OpenedBinary={data:string;name:string};
type Invoke=<T>(command:string,args?:Record<string,unknown>)=>Promise<T>;
const invoke:Invoke|undefined=(window as Window&{__TAURI__?:{core?:{invoke?:Invoke}}}).__TAURI__?.core?.invoke;
export const nativeFiles=invoke?{
 open:(recent?:number)=>invoke<Opened|null>('project_open',{recent:recent??null}),
 accept:()=>invoke<void>('project_accept'),
 save:(text:string,suggested:string,saveAs:boolean)=>invoke<string|null>('project_save',{text,suggested,saveAs}),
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
 /** Binary `.dinproj` container: `data` is base64 of the ZIP archive. */
 openDinproj:(recent?:number)=>invoke<OpenedBinary|null>('project_open_dinproj',{recent:recent??null}),
 saveDinproj:(data:string,suggested:string,saveAs:boolean)=>invoke<string|null>('project_save_dinproj',{data,suggested,saveAs})
}:null;
