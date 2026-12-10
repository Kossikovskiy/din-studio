#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod portable;
use base64::Engine as _;
use serde::{Deserialize, Serialize};
use std::{fs, io::{Read, Write}, path::{Path,PathBuf}, sync::Mutex};
use tauri::{AppHandle, Manager};

const LIMIT: usize = 150_000_000;
const DINPROJ_LIMIT: usize = 200_000_000;
type Res<T> = Result<T,String>;
fn err(e:impl std::fmt::Display)->String { e.to_string() }

#[derive(Default)]
struct Files { current: Option<PathBuf>, pending: Option<PathBuf>, recent: Vec<PathBuf> }
#[derive(Serialize)]
struct Opened { text: String, name: String }
#[derive(Serialize)]
struct OpenedBinary { data: String, name: String }
#[derive(Serialize)]
struct Recent { index: usize, name: String, path: String }
#[derive(Serialize,Deserialize)]
struct Recents { paths: Vec<PathBuf> }

fn data_root(app:&AppHandle)->portable::DataRoot {
    let exe = std::env::current_exe().ok().and_then(|p| p.parent().map(|p| p.to_path_buf()));
    let app_data = app.path().app_data_dir().ok();
    portable::resolve_and_pin(exe.as_deref(), app_data.as_deref())
}
fn recent_path(app:&AppHandle)->Res<PathBuf> { Ok(data_root(app).root.join(portable::RECENT_FILE)) }
fn name(path:&Path)->String { path.file_name().map(|p|p.to_string_lossy().into_owned()).unwrap_or_default() }
fn validate(text:&str)->Res<()> {
    portable::validate_project(text)
}
fn read_project(path:&Path)->Res<String> {
    let mut data=Vec::new();
    fs::File::open(path).map_err(err)?.take((LIMIT+1) as u64).read_to_end(&mut data).map_err(err)?;
    if data.len()>LIMIT{return Err("Project exceeds 150 MB".into())}
    let text=String::from_utf8(data).map_err(err)?;
    validate(&text)?;
    Ok(text.trim_start_matches('\u{feff}').to_owned())
}
fn validate_dinproj(bytes:&[u8])->Res<()> {
    if bytes.is_empty(){return Err("Empty DINPROJ archive".into())}
    if bytes.len()>DINPROJ_LIMIT{return Err("DINPROJ archive exceeds 200 MB".into())}
    // ZIP local header or empty-archive EOCD signature.
    if !(bytes.starts_with(b"PK\x03\x04") || bytes.starts_with(b"PK\x05\x06")) {return Err("Not a DINPROJ (ZIP) archive".into())}
    Ok(())
}
fn read_dinproj(path:&Path)->Res<Vec<u8>> {
    let mut data=Vec::new();
    fs::File::open(path).map_err(err)?.take((DINPROJ_LIMIT+1) as u64).read_to_end(&mut data).map_err(err)?;
    validate_dinproj(&data)?;
    Ok(data)
}
fn base64_encode(bytes:&[u8])->String { base64::engine::general_purpose::STANDARD.encode(bytes) }
fn base64_decode(text:&str)->Res<Vec<u8>> { base64::engine::general_purpose::STANDARD.decode(text).map_err(err) }
fn atomic_write(path:&Path,bytes:&[u8])->Res<()> {
    let parent=path.parent().ok_or("Missing parent directory")?;
    let mut tmp=tempfile::NamedTempFile::new_in(parent).map_err(err)?;
    tmp.write_all(bytes).map_err(err)?;
    tmp.as_file().sync_all().map_err(err)?;
    tmp.persist(path).map_err(err)?;
    Ok(())
}
fn record(app:&AppHandle,state:&mut Files,path:PathBuf) {
    state.recent.retain(|p|p!=&path);
    state.recent.insert(0,path); state.recent.truncate(12);
    if let Ok(file)=recent_path(app) {
        if let Some(dir)=file.parent(){let _=fs::create_dir_all(dir);}
        if let Ok(data)=serde_json::to_vec(&Recents{paths:state.recent.clone()}) {let _=atomic_write(&file,&data);}
    }
}
#[tauri::command]
async fn project_open(app:AppHandle,recent:Option<usize>)->Res<Option<Opened>>{
    tauri::async_runtime::spawn_blocking(move || {
        let store=app.state::<Mutex<Files>>();
        let mut state=store.try_lock().map_err(|_|"File operation already running".to_string())?;
        state.pending=None;
        let path=match recent {
          Some(i)=>Some(state.recent.get(i).ok_or("Recent project not found")?.clone()),
          None=>rfd::FileDialog::new().set_title("Open DIN Studio project").add_filter("DIN Studio JSON",&["json"]).pick_file(),
        };
        let Some(path)=path else{return Ok(None)};
        let text=read_project(&path)?;
        let result=Opened{text,name:name(&path)};
        state.pending=Some(path);
        Ok(Some(result))
    }).await.map_err(err)?
}
#[tauri::command]
fn project_accept(app:AppHandle)->Res<()>{
    let store=app.state::<Mutex<Files>>();
    let mut state=store.try_lock().map_err(|_|"File operation already running".to_string())?;
    let path=state.pending.take().ok_or("No project selected")?;
    state.current=Some(path.clone());
    record(&app,&mut state,path); Ok(())
}
#[tauri::command]
async fn project_save(app:AppHandle,text:String,suggested:String,save_as:bool)->Res<Option<String>>{
    tauri::async_runtime::spawn_blocking(move || {
        validate(&text)?;
        let store=app.state::<Mutex<Files>>();
        let mut state=store.try_lock().map_err(|_|"File operation already running".to_string())?;
        let path=if !save_as&&state.current.is_some(){state.current.clone()}else{
            let safe:String=suggested.chars().filter(|c|!c.is_control()&&!"<>:\"/\\|?*".contains(*c)).take(120).collect();
            rfd::FileDialog::new().set_title("Save DIN Studio project").add_filter("DIN Studio JSON",&["json"]).set_file_name(format!("{}.json",if safe.trim().is_empty(){"Project"}else{safe.trim()})).save_file()
        };
        let Some(mut path)=path else{return Ok(None)};
        if path.extension().is_none(){path.set_extension("json");}
        if !path.extension().is_some_and(|x|x.eq_ignore_ascii_case("json")){return Err("Choose a .json project file".into())}
        atomic_write(&path,text.as_bytes())?;
        state.current=Some(path.clone()); let result=name(&path);
        record(&app,&mut state,path); Ok(Some(result))
    }).await.map_err(err)?
}
#[tauri::command]
async fn project_open_dinproj(app:AppHandle,recent:Option<usize>)->Res<Option<OpenedBinary>>{
    tauri::async_runtime::spawn_blocking(move || {
        let store=app.state::<Mutex<Files>>();
        let mut state=store.try_lock().map_err(|_|"File operation already running".to_string())?;
        state.pending=None;
        let path=match recent {
          Some(i)=>Some(state.recent.get(i).ok_or("Recent project not found")?.clone()),
          None=>rfd::FileDialog::new().set_title("Open DIN Studio project").add_filter("DIN Studio DINPROJ",&["dinproj"]).pick_file(),
        };
        let Some(path)=path else{return Ok(None)};
        let bytes=read_dinproj(&path)?;
        let result=OpenedBinary{data:base64_encode(&bytes),name:name(&path)};
        state.pending=Some(path);
        Ok(Some(result))
    }).await.map_err(err)?
}
#[tauri::command]
async fn project_save_dinproj(app:AppHandle,data:String,suggested:String,save_as:bool)->Res<Option<String>>{
    tauri::async_runtime::spawn_blocking(move || {
        let bytes=base64_decode(&data)?;
        validate_dinproj(&bytes)?;
        let store=app.state::<Mutex<Files>>();
        let mut state=store.try_lock().map_err(|_|"File operation already running".to_string())?;
        let path=if !save_as&&state.current.is_some(){state.current.clone()}else{
            let safe:String=suggested.chars().filter(|c|!c.is_control()&&!"<>:\"/\\|?*".contains(*c)).take(120).collect();
            rfd::FileDialog::new().set_title("Save DIN Studio project").add_filter("DIN Studio DINPROJ",&["dinproj"]).set_file_name(format!("{}.dinproj",if safe.trim().is_empty(){"Project"}else{safe.trim()})).save_file()
        };
        let Some(mut path)=path else{return Ok(None)};
        if path.extension().is_none(){path.set_extension("dinproj");}
        if !path.extension().is_some_and(|x|x.eq_ignore_ascii_case("dinproj")){return Err("Choose a .dinproj project file".into())}
        atomic_write(&path,&bytes)?;
        state.current=Some(path.clone()); let result=name(&path);
        record(&app,&mut state,path); Ok(Some(result))
    }).await.map_err(err)?
}
#[tauri::command]
fn project_clear(app:AppHandle)->Res<()> {
    let store=app.state::<Mutex<Files>>();let mut state=store.try_lock().map_err(|_|"File operation already running".to_string())?;
    state.current=None;state.pending=None;Ok(())
}

#[derive(Serialize)]
struct DataInfo {
    mode:String, root:String, writable:bool, reason:String, degraded:bool,
    webview2_dir:String, cache_dir:String, logs_dir:String, temp_dir:String,
}

#[tauri::command]
fn data_info(app:AppHandle)->Res<DataInfo> {
    let r=data_root(&app);
    let writable=!r.root.as_os_str().is_empty() && portable::ensure_dir_writable(&r.root);
    let path:fn(&Path)->String=if r.portable {|p|p.to_string_lossy().into_owned()} else {|_|String::new()};
    Ok(DataInfo{
        mode: if r.portable {"portable".to_string()} else {"standard".to_string()},
        root: r.root.to_string_lossy().into_owned(),
        writable,
        reason: r.reason,
        degraded: r.degraded,
        webview2_dir:path(&r.webview2_dir),
        cache_dir:path(&r.cache_dir),
        logs_dir:path(&r.logs_dir),
        temp_dir:path(&r.temp_dir),
    })
}

/// Opt in to portable mode explicitly by placing `portable.flag` beside the EXE.
/// Returns the newly resolved mode so the caller can report it.
#[tauri::command]
fn portable_enable(app:AppHandle)->Res<DataInfo> {
    let exe=std::env::current_exe().ok().and_then(|p|p.parent().map(|p|p.to_path_buf())).ok_or("Application directory is unknown")?;
    portable::create_portable_flag(&exe)?;
    data_info(app)
}

#[tauri::command]
fn settings_get(app:AppHandle)->Res<serde_json::Value> {
    let r=data_root(&app);
    if r.root.as_os_str().is_empty(){return Err("Data directory is unavailable".into())}
    // A corrupt settings file is reported instead of being replaced by `{}`,
    // so the next save cannot wipe the user's configuration silently.
    portable::read_settings(&r.root)
}

#[tauri::command]
async fn settings_set(app:AppHandle,value:serde_json::Value)->Res<()> {
    tauri::async_runtime::spawn_blocking(move || {
        let r=data_root(&app);
        if r.root.as_os_str().is_empty(){return Err("Data directory is unavailable".to_string())}
        portable::write_settings(&r.root,&value)
    }).await.map_err(err)?
}

#[tauri::command]
fn backup_list(app:AppHandle)->Res<Vec<String>> { portable::backup_list(&data_root(&app).root) }

#[tauri::command]
async fn backup_create(app:AppHandle,text:String,suggested:String)->Res<String> {
    tauri::async_runtime::spawn_blocking(move || portable::backup_create(&data_root(&app).root,&text,&suggested)).await.map_err(err)?
}

#[tauri::command]
fn backup_restore(app:AppHandle,name:String)->Res<String> { portable::backup_read(&data_root(&app).root,&name) }

#[tauri::command]
fn library_list(app:AppHandle)->Res<Vec<String>> { portable::library_list(&data_root(&app).root) }

#[tauri::command]
async fn library_import(app:AppHandle,name:String,text:String,overwrite:Option<bool>)->Res<()> {
    tauri::async_runtime::spawn_blocking(move || portable::library_import(&data_root(&app).root,&name,&text,overwrite.unwrap_or(false))).await.map_err(err)?
}

#[tauri::command]
fn library_export(app:AppHandle,name:String)->Res<String> { portable::library_read(&data_root(&app).root,&name) }

#[derive(Serialize)]
struct MigrateReportOut { mode:String, source:String, dest:String, items:Vec<portable::MigrateItem>, deleted:bool }

#[tauri::command]
fn portable_migrate(app:AppHandle)->Res<MigrateReportOut> {
    let r=data_root(&app);
    let app_data=app.path().app_data_dir().ok().unwrap_or_default();
    let rep=portable::migrate(&app_data,&r.root);
    Ok(MigrateReportOut{ mode:rep.mode, source:rep.source, dest:rep.dest, items:rep.items, deleted:rep.deleted })
}

#[tauri::command]
fn project_recent(app:AppHandle)->Res<Vec<Recent>>{
    let store=app.state::<Mutex<Files>>();let state=store.try_lock().map_err(|_|"File operation already running".to_string())?;
    Ok(state.recent.iter().enumerate().map(|(index,path)|Recent{index,name:name(path),path:path.to_string_lossy().into_owned()}).collect())
}
fn main() {
    // Must happen before the webview is created: WebView2 reads these
    // environment variables when it initializes its user data folder.
    if let Err(message)=portable::prepare_portable_startup() {
        portable::show_fatal(&message);
        std::process::exit(1);
    }
    let result=tauri::Builder::default()
        .manage(Mutex::new(Files::default()))
        .setup(|app|{
            if let Ok(file)=recent_path(app.handle()) {
                if let Ok(data)=fs::read(file) {
                    if data.len()<100_000 {if let Ok(recent)=serde_json::from_slice::<Recents>(&data){
                        let store=app.state::<Mutex<Files>>();
                        if let Ok(mut state)=store.lock(){state.recent=recent.paths.into_iter().filter(|p|p.is_absolute()&&p.extension().is_some_and(|x|x.eq_ignore_ascii_case("json")||x.eq_ignore_ascii_case("dinproj"))).take(12).collect();};
                    }}
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![project_open,project_accept,project_save,project_recent,project_clear,project_open_dinproj,project_save_dinproj,data_info,portable_enable,settings_get,settings_set,backup_list,backup_create,backup_restore,library_list,library_import,library_export,portable_migrate])
        .run(tauri::generate_context!());
    if let Err(error)=result {
        portable::show_fatal(&format!(
            "Не удалось запустить DIN Studio.\n\n{error}\n\n\
             Проверьте, что установлен Microsoft Edge WebView2 Runtime. Для автономной работы \
             распакуйте рядом с приложением папку WebView2Runtime с фиксированной версией WebView2."
        ));
        std::process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const VALID:&str = r#"{"version":4,"devices":[],"wires":[]}"#;
    #[test]
    fn validates_json_and_rejects_non_project() {
        assert!(validate(VALID).is_ok());
        assert!(validate("broken").is_err());
        assert!(validate("{}").is_err());
        assert!(validate(r#"{"devices":{},"wires":[]}"#).is_err());
    }
    #[test]
    fn atomic_roundtrip_and_replace() {
        let dir=tempfile::tempdir().unwrap();
        let path=dir.path().join("test.json");
        atomic_write(&path,VALID.as_bytes()).unwrap();
        assert_eq!(read_project(&path).unwrap(),VALID);
        let next=r#"{"version":4,"title":"updated","devices":[],"wires":[]}"#;
        atomic_write(&path,next.as_bytes()).unwrap();
        assert_eq!(read_project(&path).unwrap(),next);
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(),1);
    }
    #[test]
    fn invalid_utf8_and_invalid_json_are_rejected() {
        let dir=tempfile::tempdir().unwrap();
        let path=dir.path().join("bad.json");
        fs::write(&path,[0xff,0xfe]).unwrap();assert!(read_project(&path).is_err());
        fs::write(&path,b"bad JSON").unwrap();assert!(read_project(&path).is_err());
    }
    #[test]
    fn failed_replace_keeps_existing_directory() {
        let dir=tempfile::tempdir().unwrap();
        let dest=dir.path().join("existing.json");fs::create_dir(&dest).unwrap();
        assert!(atomic_write(&dest,VALID.as_bytes()).is_err());
        assert!(dest.is_dir());
    }
    #[test]
    fn dinproj_validate_and_base64_roundtrip() {
        assert!(validate_dinproj(b"PK\x03\x04rest").is_ok());
        assert!(validate_dinproj(b"PK\x05\x06rest").is_ok());
        assert!(validate_dinproj(b"not a zip").is_err());
        assert!(validate_dinproj(b"").is_err());
        let bytes:Vec<u8>=(0..=255u8).cycle().take(1000).collect();
        let encoded=base64_encode(&bytes);
        assert_eq!(base64_decode(&encoded).unwrap(),bytes);
    }
}