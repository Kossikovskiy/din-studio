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

/// The single resolved data root, decided once before the Tauri builder and
/// stored in managed state. IPC commands never re-decide the mode.
fn data_root(app:&AppHandle)->Res<portable::DataRoot> {
    app.state::<Mutex<portable::DataRoot>>()
        .lock().map_err(|_|"Data state is unavailable".to_string())
        .map(|r|r.clone())
}
fn recent_path(app:&AppHandle)->Res<PathBuf> { Ok(data_root(app)?.root.join(portable::RECENT_FILE)) }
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
/// Recent-project writes must surface errors instead of silently losing state.
fn record(app:&AppHandle,state:&mut Files,path:PathBuf)->Res<()> {
    state.recent.retain(|p|p!=&path);
    state.recent.insert(0,path); state.recent.truncate(12);
    let file=recent_path(app)?;
    if let Some(dir)=file.parent(){fs::create_dir_all(dir).map_err(err)?;}
    let data=serde_json::to_vec(&Recents{paths:state.recent.clone()}).map_err(err)?;
    atomic_write(&file,&data)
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
    record(&app,&mut state,path)?; Ok(())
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
        record(&app,&mut state,path)?; Ok(Some(result))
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
        record(&app,&mut state,path)?; Ok(Some(result))
    }).await.map_err(err)?
}
/// Изолированный read-only мост к Project Core (пакет H): проверяет контейнер
/// DINPROJ v2 и открывает headless-ядро с неизменяемыми снимками документов.
/// Не меняет существующие open/save-команды и не пишет файлы.
#[tauri::command]
fn dinproj_v2_inspect(data:String)->Res<serde_json::Value> {
    let bytes=base64_decode(&data)?;
    let container=din_storage::verify(&bytes).map_err(err)?;
    let project_id=din_core::ProjectId::new(container.manifest.project_id.clone()).map_err(err)?;
    let project_revision=din_core::ProjectRevision::new(container.manifest.project_revision).map_err(err)?;
    let mut documents=Vec::new();
    for record in &container.manifest.documents {
        let content:serde_json::Value=serde_json::from_slice(&container.entries[&record.path]).map_err(err)?;
        let id=din_core::DocumentId::new(record.id.clone()).map_err(err)?;
        let kind=match record.kind {
            din_storage::DocumentKind::Board=>din_core::DocumentKind::Board,
            din_storage::DocumentKind::Building=>din_core::DocumentKind::Building,
            din_storage::DocumentKind::Points=>din_core::DocumentKind::Points,
        };
        documents.push((id,kind,din_core::DocumentRevision::new(1).map_err(err)?,content));
    }
    let core=din_core::ProjectCore::open(project_id,din_core::Generation::new(1),project_revision,documents,Vec::new()).map_err(err)?;
    let core=match core.query(din_core::Query::Describe) {
        din_core::QueryResult::Description(value)=>serde_json::json!({
            "projectId":value.project_id.to_string(),
            "projectRevision":value.project_revision.value(),
            "documentCount":value.documents.len(),
            "dirty":value.dirty,
        }),
        _=>return Err("Project Core description is unavailable".into()),
    };
    Ok(serde_json::json!({
        "ok":true,
        "core":core,
        "warnings":container.warnings.iter().map(|w|w.code).collect::<Vec<_>>(),
    }))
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
    legacy_webview2_dir:Option<String>, warning:Option<String>,
}

#[tauri::command]
fn data_info(app:AppHandle)->Res<DataInfo> {
    // Uses the root resolved at startup: no repeated writability probe, no
    // second mode decision, no race with temporary probe files.
    let r=data_root(&app)?;
    let path:fn(&Path)->String=if r.portable {|p|p.to_string_lossy().into_owned()} else {|_|String::new()};
    let old=if r.portable {r.legacy_webview2.as_ref().map(|p|p.to_string_lossy().into_owned())} else {None};
    let warning=old.as_ref().map(|p|format!(
        "Найден старый профиль WebView2: {p}. Он не удалён и не используется. \
         Для восстановления закройте приложение и скопируйте его содержимое \
         в DINStudioPortable\\webview2\\EBWebView (см. docs/portable-mode.md)."
    ));
    Ok(DataInfo{
        mode: if r.portable {"portable".to_string()} else {"standard".to_string()},
        root: r.root.to_string_lossy().into_owned(),
        writable: r.writable,
        reason: r.reason,
        degraded: r.degraded,
        webview2_dir:path(&r.webview2_dir),
        cache_dir:path(&r.cache_dir),
        logs_dir:path(&r.logs_dir),
        temp_dir:path(&r.temp_dir),
        legacy_webview2_dir:old,
        warning,
    })
}

/// Opt in to portable mode explicitly by placing `portable.flag` beside the EXE.
/// The new root is stored in the same managed state; WebView2 environment
/// variables take effect on the next launch.
#[tauri::command]
fn portable_enable(app:AppHandle)->Res<DataInfo> {
    let exe=std::env::current_exe().ok().and_then(|p|p.parent().map(|p|p.to_path_buf())).ok_or("Application directory is unknown")?;
    portable::create_portable_flag(&exe)?;
    let startup=portable::prepare_portable_startup()?;
    let mut r=portable::DataRoot::with_layout(
        startup.root.clone(), true, &startup.reason, startup.degraded, startup.writable,
    );
    r.legacy_webview2=startup.legacy_webview2.clone();
    *app.state::<Mutex<portable::DataRoot>>()
        .lock().map_err(|_|"Data state is unavailable".to_string())? = r;
    data_info(app)
}

#[tauri::command]
fn settings_get(app:AppHandle)->Res<serde_json::Value> {
    let r=data_root(&app)?;
    if r.root.as_os_str().is_empty(){return Err("Data directory is unavailable".into())}
    // A corrupt settings file is reported instead of being replaced by `{}`,
    // so the next save cannot wipe the user's configuration silently.
    portable::read_settings(&r.root)
}

#[tauri::command]
async fn settings_set(app:AppHandle,value:serde_json::Value)->Res<()> {
    tauri::async_runtime::spawn_blocking(move || {
        let r=data_root(&app)?;
        if r.root.as_os_str().is_empty(){return Err("Data directory is unavailable".to_string())}
        portable::write_settings(&r.root,&value)
    }).await.map_err(err)?
}

#[tauri::command]
fn backup_list(app:AppHandle)->Res<Vec<String>> { let r=data_root(&app)?; portable::backup_list(&r.root) }

#[tauri::command]
async fn backup_create(app:AppHandle,text:String,suggested:String)->Res<String> {
    tauri::async_runtime::spawn_blocking(move || {
        let r=data_root(&app)?;
        portable::backup_create(&r.root,&text,&suggested)
    }).await.map_err(err)?
}

#[tauri::command]
fn backup_restore(app:AppHandle,name:String)->Res<String> { let r=data_root(&app)?; portable::backup_read(&r.root,&name) }

#[tauri::command]
fn library_list(app:AppHandle)->Res<Vec<String>> { let r=data_root(&app)?; portable::library_list(&r.root) }

#[tauri::command]
async fn library_import(app:AppHandle,name:String,text:String,overwrite:Option<bool>)->Res<()> {
    tauri::async_runtime::spawn_blocking(move || {
        let r=data_root(&app)?;
        portable::library_import(&r.root,&name,&text,overwrite.unwrap_or(false))
    }).await.map_err(err)?
}

#[tauri::command]
fn library_export(app:AppHandle,name:String)->Res<String> { let r=data_root(&app)?; portable::library_read(&r.root,&name) }

#[derive(Serialize)]
struct MigrateReportOut { mode:String, source:String, dest:String, items:Vec<portable::MigrateItem>, deleted:bool }

#[tauri::command]
fn portable_migrate(app:AppHandle)->Res<MigrateReportOut> {
    let r=data_root(&app)?;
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
    // Mode and WebView2 environment are decided once, before the builder and
    // before any webview exists. An unwritable portable root is an explicit
    // error: the process never silently uses AppData instead.
    let startup=match portable::prepare_portable_startup() {
        Ok(s)=>s,
        Err(message)=>{
            portable::show_fatal(&message);
            std::process::exit(1);
        }
    };
    let result=tauri::Builder::default()
        .manage(Mutex::new(Files::default()))
        .setup(move |app|{
            // The AppData pin is diagnostic only: it cannot turn an installed
            // copy into a portable one without a flag or an existing store.
            let app_data=app.path().app_data_dir().ok();
            let pin=app_data.as_deref().and_then(portable::read_mode_state);
            let (mode,reason,degraded)=portable::decide_mode(
                startup.flag, startup.legacy_store, pin, startup.writable,
            );
            let portable_mode=mode==portable::Mode::Portable;
            let standard_root=app_data.ok_or_else(||{
                std::io::Error::new(std::io::ErrorKind::NotFound, "AppData directory unavailable")
            })?;
            let root=if portable_mode { startup.root.clone() } else { standard_root };
            let writable=if portable_mode { startup.writable } else { portable::ensure_dir_writable(&root) };
            let mut data=portable::DataRoot::with_layout(root, portable_mode, reason, degraded, writable);
            data.legacy_webview2=startup.legacy_webview2.clone();
            app.manage(Mutex::new(data));
            if let Ok(file)=recent_path(app.handle()) {
                if let Ok(bytes)=fs::read(file) {
                    if bytes.len()<100_000 {if let Ok(recent)=serde_json::from_slice::<Recents>(&bytes){
                        let store=app.state::<Mutex<Files>>();
                        if let Ok(mut state)=store.lock(){state.recent=recent.paths.into_iter().filter(|p|p.is_absolute()&&p.extension().is_some_and(|x|x.eq_ignore_ascii_case("json")||x.eq_ignore_ascii_case("dinproj"))).take(12).collect();};
                    }}
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![project_open,project_accept,project_save,project_recent,project_clear,project_open_dinproj,project_save_dinproj,dinproj_v2_inspect,data_info,portable_enable,settings_get,settings_set,backup_list,backup_create,backup_restore,library_list,library_import,library_export,portable_migrate])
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