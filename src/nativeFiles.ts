export type RecentProject={index:number;name:string;path:string};
type Opened={text:string;name:string};
type DataInfo={mode:string;root:string;writable:boolean};
type Invoke=<T>(command:string,args?:Record<string,unknown>)=>Promise<T>;
const invoke:Invoke|undefined=(window as Window&{__TAURI__?:{core?:{invoke?:Invoke}}}).__TAURI__?.core?.invoke;
export const nativeFiles=invoke?{
 open:(recent?:number)=>invoke<Opened|null>('project_open',{recent:recent??null}),
 accept:()=>invoke<void>('project_accept'),
 save:(text:string,suggested:string,saveAs:boolean)=>invoke<string|null>('project_save',{text,suggested,saveAs}),
 recent:()=>invoke<RecentProject[]>('project_recent'),
 clear:()=>invoke<void>('project_clear'),
 dataInfo:()=>invoke<DataInfo>('data_info'),
 settingsGet:()=>invoke<Record<string,unknown>>('settings_get'),
 settingsSet:(value:Record<string,unknown>)=>invoke<void>('settings_set',{value}),
 backupList:()=>invoke<string[]>('backup_list'),
 backupCreate:(text:string,suggested:string)=>invoke<string>('backup_create',{text,suggested}),
 backupRestore:(name:string)=>invoke<string>('backup_restore',{name}),
 libraryList:()=>invoke<string[]>('library_list'),
 libraryImport:(name:string,text:string)=>invoke<void>('library_import',{name,text}),
 libraryExport:(name:string)=>invoke<string>('library_export',{name}),
 portableMigrate:()=>invoke<{mode:string;source:string;dest:string;items:{file:string;status:string;bytes:number|null}[];deleted:boolean}>('portable_migrate')
}:null;
