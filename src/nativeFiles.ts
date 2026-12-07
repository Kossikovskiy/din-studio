export type RecentProject={index:number;name:string;path:string};
type Opened={text:string;name:string};
type Invoke=<T>(command:string,args?:Record<string,unknown>)=>Promise<T>;
const invoke:Invoke|undefined=(window as Window&{__TAURI__?:{core?:{invoke?:Invoke}}}).__TAURI__?.core?.invoke;
export const nativeFiles=invoke?{
 open:(recent?:number)=>invoke<Opened|null>('project_open',{recent:recent??null}),
 accept:()=>invoke<void>('project_accept'),
 save:(text:string,suggested:string,saveAs:boolean)=>invoke<string|null>('project_save',{text,suggested,saveAs}),
 recent:()=>invoke<RecentProject[]>('project_recent'),
 clear:()=>invoke<void>('project_clear')
}:null;
