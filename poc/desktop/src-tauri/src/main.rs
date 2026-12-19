#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod core_session;
mod portable;
use base64::Engine as _;
use serde::{Deserialize, Serialize};
use std::{fs, io::{Read, Write}, path::{Path,PathBuf}, sync::Mutex};
use tauri::{AppHandle, Manager};

const LIMIT: usize = 150_000_000;
const DINPROJ_LIMIT: usize = din_storage::zip::MAX_ARCHIVE_BYTES;
type Res<T> = Result<T,String>;
fn err(e:impl std::fmt::Display)->String { e.to_string() }

#[derive(Default)]
struct Files { current: Option<PathBuf>, pending: Option<PathBuf>, recent: Vec<PathBuf> }
/// Одна активная v2-сессия Project Core: реестр и ревизии принадлежат Rust,
/// путь и отпечаток открытого файла — хранилищу.
#[derive(Default)]
struct CoreState { session: Option<core_session::CoreSession> }
#[derive(Serialize)]
#[serde(tag="format", rename_all="lowercase")]
enum OpenedProject {
    Json { name: String, text: String },
    Dinproj { name: String, data: String },
    V2 { name: String },
}
enum OpenKind { Json(String), Dinproj(Vec<u8>), V2 }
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
#[cfg(test)]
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
/// Предварительное определение контейнера v2 по manifest. Служит только для
/// маршрутизации открытия: полную проверку и открытие выполняет din-storage.
fn is_v2_container(bytes:&[u8])->bool {
    matches!(
        din_storage::probe(bytes),
        Ok(probe) if probe.format.as_deref()==Some(din_storage::FORMAT_ID)
            && probe.version==Some(din_storage::CONTAINER_VERSION)
    )
}
/// Формат выбранного файла определяется по содержимому, а не по расширению:
/// ZIP-подпись + манифест v2 → v2, другой ZIP → DINPROJ v1, иначе JSON.
fn classify_open_bytes(bytes:Vec<u8>)->Res<OpenKind> {
    if bytes.starts_with(b"PK\x03\x04") || bytes.starts_with(b"PK\x05\x06") {
        validate_dinproj(&bytes)?;
        if is_v2_container(&bytes) { Ok(OpenKind::V2) } else { Ok(OpenKind::Dinproj(bytes)) }
    } else {
        if bytes.len()>LIMIT { return Err("Project exceeds 150 MB".into()); }
        let text=String::from_utf8(bytes).map_err(err)?;
        validate(&text)?;
        Ok(OpenKind::Json(text.trim_start_matches('\u{feff}').to_owned()))
    }
}
/// Активный v2-проект нельзя сохранять старым писателем: это была бы потеря
/// формата. Проверка выполняется до любой записи.
fn ensure_no_v2_session(app:&AppHandle)->Res<()> {
    let store=app.state::<Mutex<CoreState>>();
    let state=store.try_lock().map_err(|_|"File operation already running".to_string())?;
    if state.session.is_some(){
        return Err("Активный проект открыт в DINPROJ v2. Сохранение в JSON или DINPROJ v1 заблокировано: используйте «Сохранить как».".into());
    }
    Ok(())
}
fn read_dinproj(path:&Path)->Res<Vec<u8>> {
    let mut data=Vec::new();
    fs::File::open(path).map_err(err)?.take((DINPROJ_LIMIT+1) as u64).read_to_end(&mut data).map_err(err)?;
    validate_dinproj(&data)?;
    Ok(data)
}
fn base64_encode(bytes:&[u8])->String { base64::engine::general_purpose::STANDARD.encode(bytes) }
fn base64_decode(text:&str)->Res<Vec<u8>> {
    if text.len() > DINPROJ_LIMIT.div_ceil(3) * 4 {
        return Err("Контейнер DINPROJ превышает 200 МиБ.".into());
    }
    base64::engine::general_purpose::STANDARD.decode(text).map_err(err)
}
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
/// Единая команда открытия: JSON, DINPROJ v1 и DINPROJ v2 в одном диалоге.
/// Формат определяется по содержимому; для v2 байты не копируются через IPC,
/// сессию Project Core затем открывает `core_open` по пути из pending.
#[tauri::command]
async fn project_open(app:AppHandle,recent:Option<usize>)->Res<Option<OpenedProject>>{
    tauri::async_runtime::spawn_blocking(move || {
        let store=app.state::<Mutex<Files>>();
        let mut state=store.try_lock().map_err(|_|"File operation already running".to_string())?;
        state.pending=None;
        let path=match recent {
          Some(i)=>Some(state.recent.get(i).ok_or("Recent project not found")?.clone()),
          None=>rfd::FileDialog::new().set_title("Открыть проект DIN Studio")
            .add_filter("Проекты DIN Studio (JSON, DINPROJ)",&["json","dinproj"])
            .add_filter("JSON проект",&["json"])
            .add_filter("DINPROJ",&["dinproj"])
            .pick_file(),
        };
        let Some(path)=path else{return Ok(None)};
        let mut bytes=Vec::new();
        fs::File::open(&path).map_err(err)?.take((DINPROJ_LIMIT+1) as u64).read_to_end(&mut bytes).map_err(err)?;
        if bytes.len()>DINPROJ_LIMIT{return Err("Файл проекта превышает 200 МиБ.".into())}
        let file_name=name(&path);
        let result=match classify_open_bytes(bytes)? {
            OpenKind::Json(text)=>OpenedProject::Json{name:file_name,text},
            OpenKind::Dinproj(bytes)=>OpenedProject::Dinproj{name:file_name,data:base64_encode(&bytes)},
            OpenKind::V2=>OpenedProject::V2{name:file_name},
        };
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
        ensure_no_v2_session(&app)?;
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
async fn project_save_dinproj(app:AppHandle,data:String,suggested:String,save_as:bool)->Res<Option<String>>{
    tauri::async_runtime::spawn_blocking(move || {
        ensure_no_v2_session(&app)?;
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
fn safe_file_name(suggested:&str,extension:&str)->String {
    let safe:String=suggested.chars().filter(|c|!c.is_control()&&!"<>:\"/\\|?*".contains(*c)).take(120).collect();
    format!("{}.{}",if safe.trim().is_empty(){"Project"}else{safe.trim()},extension)
}
/// Открыть выбранный файл как v2-сессию Project Core. Путь берётся из
/// `project_open` (pending), поэтому диалог не дублируется.
#[tauri::command]
async fn core_open(app:AppHandle)->Res<serde_json::Value> {
    tauri::async_runtime::spawn_blocking(move || {
        let pending={
            let store=app.state::<Mutex<Files>>();
            let state=store.try_lock().map_err(|_|"File operation already running".to_string())?;
            state.pending.clone()
        };
        let Some(path)=pending else{return Err("Файл проекта не выбран.".to_string())};
        let bytes=read_dinproj(&path)?;
        if !is_v2_container(&bytes){
            return Ok(serde_json::json!({
                "kind":"notV2",
                "code":"NOT_V2",
                "message":"Контейнер не является DINPROJ v3.",
            }));
        }
        let (session,opened)=core_session::CoreSession::open(&path,1).map_err(err)?;
        let mut value=serde_json::to_value(&opened).map_err(err)?;
        if let Some(map)=value.as_object_mut(){map.insert("kind".into(),serde_json::json!("opened"));}
        {
            let store=app.state::<Mutex<Files>>();
            let mut state=store.try_lock().map_err(|_|"File operation already running".to_string())?;
            state.pending=None;
            // JSON/v1-писатели не должны перепривязаться к v2-файлу.
            state.current=None;
            record(&app,&mut state,path)?;
        }
        let store=app.state::<Mutex<CoreState>>();
        let mut state=store.lock().map_err(|_|"Project Core state is unavailable".to_string())?;
        if let Some(mut previous)=state.session.take(){previous.close();}
        state.session=Some(session);
        Ok(value)
    }).await.map_err(err)?
}
/// Подтвердить снимки изменённых документов и записать новую ревизию v2.
#[tauri::command]
async fn core_save(
    app:AppHandle,
    documents:Vec<core_session::SaveDocument>,
    equipment:Option<serde_json::Value>,
    command_id:String,
    save_as:bool,
    suggested:String,
)->Result<Option<core_session::SaveReport>,core_session::SessionError>{
    tauri::async_runtime::spawn_blocking(move || {
        let target=if save_as {
            let picked=rfd::FileDialog::new()
                .set_title("Сохранить копию DINPROJ")
                .add_filter("DIN Studio DINPROJ",&["dinproj"])
                .set_file_name(safe_file_name(&suggested,"dinproj"))
                .save_file();
            let Some(mut path)=picked else{return Ok(None)};
            if path.extension().is_none(){path.set_extension("dinproj");}
            if !path.extension().is_some_and(|x|x.eq_ignore_ascii_case("dinproj")){
                return Err(core_session::SessionError::new("invalid-arguments","Выберите файл .dinproj."));
            }
            core_session::SaveTarget::SaveAs(path)
        } else {
            core_session::SaveTarget::InPlace
        };
        let store=app.state::<Mutex<CoreState>>();
        let mut state=store.lock().map_err(|_|core_session::SessionError::new("not-available","Состояние Project Core недоступно."))?;
        let session=state.session.as_mut().ok_or_else(||core_session::SessionError::new("not-available","Проект DINPROJ не открыт."))?;
        session.save(documents,equipment,&command_id,target).map(Some)
    }).await.map_err(|error|core_session::SessionError::new("transport",error.to_string()))?
}
/// Собрать проверенный DINPROJ для локального восстановления в WebView2.
#[tauri::command]
async fn core_checkpoint(
    app: AppHandle,
    documents: Vec<core_session::SaveDocument>,
    equipment: serde_json::Value,
) -> Res<tauri::ipc::Response> {
    tauri::async_runtime::spawn_blocking(move || {
        let store = app.state::<Mutex<CoreState>>();
        let state = store.lock().map_err(err)?;
        let session = state.session.as_ref().ok_or("Проект DINPROJ не открыт.")?;
        let bytes = session.checkpoint(documents, Some(equipment)).map_err(err)?;
        Ok(tauri::ipc::Response::new(bytes))
    }).await.map_err(err)?
}

/// Записать отдельную копию DINPROJ v3, собранную общим сериализатором TS.
#[tauri::command]
async fn core_create_v2(
    app:AppHandle,
    container:String,
    suggested:String,
)->Result<Option<serde_json::Value>,core_session::SessionError>{
    tauri::async_runtime::spawn_blocking(move || {
        let bytes=base64_decode(&container).map_err(|message|core_session::SessionError::new("invalid-arguments",message))?;
        din_storage::verify(&bytes).map_err(core_session::SessionError::from)?;
        let picked=rfd::FileDialog::new()
            .set_title("Сохранить копию в DINPROJ")
            .add_filter("DIN Studio DINPROJ",&["dinproj"])
            .set_file_name(safe_file_name(&suggested,"dinproj"))
            .save_file();
        let Some(mut path)=picked else{return Ok(None)};
        if path.extension().is_none(){path.set_extension("dinproj");}
        if !path.extension().is_some_and(|x|x.eq_ignore_ascii_case("dinproj")){
            return Err(core_session::SessionError::new("invalid-arguments","Выберите файл .dinproj."));
        }
        // Существующий файл не перезаписывается: `save` сам выбирает свободное
        // имя рядом и возвращает фактический путь. Открывать нужно именно его,
        // иначе сессия ссылается на несуществующий файл.
        let path=match din_storage::save(&path,&bytes,&din_storage::SaveOptions{owner:"din-studio-core".into(),..din_storage::SaveOptions::default()}){
            din_storage::SaveOutcome::Saved{path,..}=>path,
            din_storage::SaveOutcome::IoError(message)=>return Err(core_session::SessionError::new("IO_ERROR",message)),
            other=>return Err(core_session::SessionError::new("CONFLICT",format!("Не удалось записать копию DINPROJ: {other:?}."))),
        };
        let (session,opened)=core_session::CoreSession::open(&path,1)?;
        let mut value=serde_json::to_value(&opened).map_err(|error|core_session::SessionError::new("transport",error.to_string()))?;
        if let Some(map)=value.as_object_mut(){map.insert("kind".into(),serde_json::json!("opened"));}
        {
            let store=app.state::<Mutex<Files>>();
            let mut state=store.try_lock().map_err(|_|core_session::SessionError::new("not-available","Файловая операция уже выполняется."))?;
            state.pending=None;
            state.current=None;
            record(&app,&mut state,path).map_err(|message|core_session::SessionError::new("IO_ERROR",message))?;
        }
        let store=app.state::<Mutex<CoreState>>();
        let mut state=store.lock().map_err(|_|core_session::SessionError::new("not-available","Состояние Project Core недоступно."))?;
        if let Some(mut previous)=state.session.take(){previous.close();}
        state.session=Some(session);
        Ok(Some(value))
    }).await.map_err(|error|core_session::SessionError::new("transport",error.to_string()))?
}
/// Закрыть v2-сессию (смена проекта, возврат на стартовый экран).
#[tauri::command]
fn core_close(app:AppHandle)->Res<()> {
    let store=app.state::<Mutex<CoreState>>();
    let mut state=store.lock().map_err(|_|"Project Core state is unavailable".to_string())?;
    if let Some(mut session)=state.session.take(){session.close();}
    Ok(())
}
/// Текущее состояние v2-сессии для UI и проверок.
#[tauri::command]
fn core_state(app:AppHandle)->Res<Option<core_session::SessionState>> {
    let store=app.state::<Mutex<CoreState>>();
    let state=store.lock().map_err(|_|"Project Core state is unavailable".to_string())?;
    Ok(state.session.as_ref().map(|session|session.state()))
}
/// Переключить активный документ v2-сессии (редактируются только щиты).
#[tauri::command]
fn core_select_document(app:AppHandle,document_id:String)->Result<core_session::SessionState,core_session::SessionError>{
    let store=app.state::<Mutex<CoreState>>();
    let mut state=store.lock().map_err(|_|core_session::SessionError::new("not-available","Состояние Project Core недоступно."))?;
    let session=state.session.as_mut().ok_or_else(||core_session::SessionError::new("not-available","Проект DINPROJ не открыт."))?;
    session.select_document(&document_id)
}
/// Создать здание в реестре открытого проекта.
#[tauri::command]
fn core_create_building(app:AppHandle,title:String,command_id:String)->Result<core_session::StructureResult,core_session::SessionError>{
    let store=app.state::<Mutex<CoreState>>();
    let mut state=store.lock().map_err(|_|core_session::SessionError::new("not-available","Состояние Project Core недоступно."))?;
    let session=state.session.as_mut().ok_or_else(||core_session::SessionError::new("not-available","Проект DINPROJ не открыт."))?;
    session.create_document(din_core::DocumentKind::Building,&title,None,None,&command_id)
}
/// Создать щит (новый независимый документ) и при необходимости связать его
/// со зданием. Содержимое проекта приходит от действующего редактора.
#[tauri::command]
fn core_create_board(app:AppHandle,building_id:Option<String>,project:serde_json::Value,command_id:String)->Result<core_session::StructureResult,core_session::SessionError>{
    let store=app.state::<Mutex<CoreState>>();
    let mut state=store.lock().map_err(|_|core_session::SessionError::new("not-available","Состояние Project Core недоступно."))?;
    let session=state.session.as_mut().ok_or_else(||core_session::SessionError::new("not-available","Проект DINPROJ не открыт."))?;
    session.create_document(din_core::DocumentKind::Board,"",building_id.as_deref(),Some(project),&command_id)
}
/// Удалить документ вместе со ссылками на него.
#[tauri::command]
fn core_delete_document(app:AppHandle,document_id:String,command_id:String)->Result<core_session::SessionState,core_session::SessionError>{
    let store=app.state::<Mutex<CoreState>>();
    let mut state=store.lock().map_err(|_|core_session::SessionError::new("not-available","Состояние Project Core недоступно."))?;
    let session=state.session.as_mut().ok_or_else(||core_session::SessionError::new("not-available","Проект DINPROJ не открыт."))?;
    session.delete_documents(&[document_id],&command_id)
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
    state.current=None;state.pending=None;
    drop(state);
    let core=app.state::<Mutex<CoreState>>();
    let mut core=core.lock().map_err(|_|"Project Core state is unavailable".to_string())?;
    if let Some(mut session)=core.session.take(){session.close();}
    Ok(())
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
        .manage(Mutex::new(CoreState::default()))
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
        .invoke_handler(tauri::generate_handler![project_open,project_accept,project_save,project_recent,project_clear,project_save_dinproj,dinproj_v2_inspect,core_open,core_save,core_checkpoint,core_create_v2,core_close,core_state,core_select_document,core_create_building,core_create_board,core_delete_document,data_info,portable_enable,settings_get,settings_set,backup_list,backup_create,backup_restore,library_list,library_import,library_export,portable_migrate])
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
    #[test]
    fn v1_container_is_not_routed_to_project_core() {
        let manifest=br#"{"schema":"dinproj.manifest","format":"din-studio-dinproj","version":1,"projectId":"proj-1","projectRevision":1}"#.to_vec();
        let entries:Vec<(&str,Vec<u8>)>=vec![("manifest.json",manifest),("project.json",b"{}".to_vec())];
        let archive=din_storage::zip::write_zip(&entries).unwrap();
        assert!(!is_v2_container(&archive));
        assert!(!is_v2_container(b"not a zip"));
    }
    #[test]
    fn open_format_is_detected_by_content_not_extension() {
        let seed=br#"{"format":"panel-workbench","version":4,"title":"json","devices":[],"wires":[]}"#;
        assert!(matches!(classify_open_bytes(seed.to_vec()).unwrap(),OpenKind::Json(text) if text.contains("panel-workbench")));
        let manifest=br#"{"schema":"dinproj.manifest","format":"din-studio-dinproj","version":1,"projectId":"proj-1","projectRevision":1}"#.to_vec();
        let entries:Vec<(&str,Vec<u8>)>=vec![("manifest.json",manifest),("project.json",b"{}".to_vec())];
        let v1=din_storage::zip::write_zip(&entries).unwrap();
        assert!(matches!(classify_open_bytes(v1).unwrap(),OpenKind::Dinproj(_)));
        let (v2,_)=din_storage::migrate_json(seed,&din_storage::MigrateOptions{project_id:"proj-test".into(),board_id:"board-1".into(),..din_storage::MigrateOptions::default()}).unwrap();
        assert!(matches!(classify_open_bytes(v2).unwrap(),OpenKind::V2));
        assert!(classify_open_bytes(Vec::new()).is_err());
        assert!(classify_open_bytes(b"not json".to_vec()).is_err());
    }
    #[test]
    fn v2_container_is_detected_by_manifest() {
        let seed=br#"{"format":"panel-workbench","version":4,"title":"v2","devices":[],"wires":[]}"#;
        let (bytes,_)=din_storage::migrate_json(seed,&din_storage::MigrateOptions{project_id:"proj-test".into(),board_id:"board-1".into(),..din_storage::MigrateOptions::default()}).unwrap();
        assert!(is_v2_container(&bytes));
    }
    #[test]
    fn opened_project_serializes_tagged_format_for_ui() {
        let json=serde_json::to_value(OpenedProject::Json{name:"a.json".into(),text:"{}".into()}).unwrap();
        assert_eq!(json["format"],"json"); assert_eq!(json["name"],"a.json"); assert_eq!(json["text"],"{}");
        let v1=serde_json::to_value(OpenedProject::Dinproj{name:"a.dinproj".into(),data:"UEs=".into()}).unwrap();
        assert_eq!(v1["format"],"dinproj"); assert_eq!(v1["data"],"UEs=");
        let v2=serde_json::to_value(OpenedProject::V2{name:"a.dinproj".into()}).unwrap();
        assert_eq!(v2["format"],"v2"); assert_eq!(v2["name"],"a.dinproj");
        assert!(v2.get("data").is_none());
    }
    #[test]
    fn v2_copy_opens_by_the_path_that_was_written() {
        let dir=tempfile::tempdir().unwrap();
        let requested=dir.path().join("Квартирный щит.dinproj");
        let seed=br#"{"format":"panel-workbench","version":4,"title":"legacy","devices":[],"wires":[]}"#;
        let (bytes,_)=din_storage::migrate_json(seed,&din_storage::MigrateOptions{project_id:"proj-test".into(),board_id:"board-1".into(),..din_storage::MigrateOptions::default()}).unwrap();
        // Копия никогда не заменяет выбранный файл: запись получает новое имя.
        let written=match din_storage::save(&requested,&bytes,&din_storage::SaveOptions{owner:"din-studio-core".into(),..din_storage::SaveOptions::default()}){
            din_storage::SaveOutcome::Saved{path,..}=>path,
            other=>panic!("v2-копия не записана: {other:?}"),
        };
        assert!(written.exists());
        assert_ne!(written,requested,"копия должна получить свободное имя");
        // Регрессия ALPHA8-I-FIX: сессия открывается по фактическому пути, иначе
        // миграция legacy → v2 падает с IO_ERROR на несуществующем файле.
        assert!(din_storage::open(&written).is_ok());
    }
    #[test]
    fn suggested_names_are_sanitised() {
        assert_eq!(safe_file_name("Щит 1", "dinproj"), "Щит 1.dinproj");
        assert_eq!(safe_file_name("a/b:c*", "dinproj"), "abc.dinproj");
        assert_eq!(safe_file_name("   ", "dinproj"), "Project.dinproj");
    }
    fn section<'a>(source:&'a str,start:&str,end:&str)->Option<&'a str> {
        let begin=source.find(start)?+start.len();
        let rest=&source[begin..];
        Some(&rest[..rest.find(end)?])
    }
    fn quoted_list(text:&str)->Vec<String> {
        text.split('"').enumerate().filter(|(index,_)|index%2==1).map(|(_,part)|part.to_string()).collect()
    }
    fn command_list(text:&str)->Vec<String> {
        text.split(',').map(str::trim).filter(|part|!part.is_empty()).map(str::to_string).collect()
    }
    /// Регрессия блокирующего дефекта Portable: команда, зарегистрированная в
    /// `invoke_handler`, должна быть объявлена в `build.rs` и разрешена
    /// capability основного окна. Проверяются все три списка без ослабления ACL.
    #[test]
    fn every_invoked_command_is_declared_and_allowed_by_acl() {
        let root=env!("CARGO_MANIFEST_DIR");
        let source=fs::read_to_string(format!("{root}/src/main.rs")).unwrap();
        let invoked=command_list(section(&source,"generate_handler![","]").expect("invoke_handler"));
        let build=fs::read_to_string(format!("{root}/build.rs")).unwrap();
        let declared=quoted_list(section(&build,".commands(&[","])").expect("AppManifest commands"));
        let capabilities:serde_json::Value=serde_json::from_str(
            &fs::read_to_string(format!("{root}/capabilities/main.json")).unwrap()
        ).unwrap();
        let windows:Vec<String>=capabilities["windows"].as_array().expect("windows")
            .iter().filter_map(|value|value.as_str()).map(str::to_string).collect();
        assert_eq!(windows,vec!["main".to_string()],"capability выдаётся только основному окну");
        let permissions:Vec<String>=capabilities["permissions"].as_array().expect("permissions")
            .iter().filter_map(|value|value.as_str())
            .filter_map(|value|value.strip_prefix("allow-"))
            .map(|value|value.replace('-',"_"))
            .collect();
        assert!(!invoked.is_empty());
        for command in &invoked {
            assert!(declared.contains(command),"команда {command} не объявлена в build.rs (AppManifest)");
            assert!(permissions.contains(command),"команда {command} не разрешена в capabilities/main.json");
        }
        for command in &declared {
            assert!(invoked.contains(command),"build.rs объявляет незарегистрированную команду {command}");
        }
        for command in &permissions {
            assert!(invoked.contains(command),"capability разрешает незарегистрированную команду {command}");
        }
    }
}