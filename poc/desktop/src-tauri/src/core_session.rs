//! Минимальный типизированный мост между действующим TS-редактором и
//! Rust Project Core (`din-core`) + хранилищем DINPROJ v2 (`din-storage`).
//!
//! Модуль не владеет предметной моделью Щитовой: редактор присылает проект как
//! неизменяемые данные, Core подтверждает снимок и повышает ревизию, хранилище
//! пересобирает контейнер и пишет новую ревизию файла. Undo/Redo остаётся в TS.
//!
//! Контракт передачи: `docs/alpha8/project-core-contract.md` §3.

use base64::Engine as _;
use din_core::{
    Command, CommandId, CommandOutcome, DocumentId, DocumentKind as CoreKind, DocumentRevision,
    Generation, ProjectCore, ProjectId, ProjectRevision, Query, QueryResult, SaveGuard,
};
use din_storage::{Diagnostic, SaveOptions, SaveOutcome};
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

pub const FORMAT_V2: &str = "dinproj-v2";
const OWNER: &str = "din-studio-core";

/// Ошибка транспорта: стабильный код + сообщение для UI.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionError {
    pub code: String,
    pub message: String,
    pub current_revision: Option<u64>,
}

impl SessionError {
    pub fn new(code: impl Into<String>, message: impl Into<String>) -> Self {
        Self {
            code: code.into(),
            message: message.into(),
            current_revision: None,
        }
    }
    fn from_diagnostic(diagnostic: Diagnostic) -> Self {
        Self {
            code: diagnostic.code.to_string(),
            message: diagnostic.message,
            current_revision: None,
        }
    }
}

impl From<Diagnostic> for SessionError {
    fn from(value: Diagnostic) -> Self {
        Self::from_diagnostic(value)
    }
}

impl std::fmt::Display for SessionError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}: {}", self.code, self.message)
    }
}

impl std::error::Error for SessionError {}

/// Состояние открытой v2-сессии: путь, поколение, ревизии и признак изменений.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionState {
    pub format: &'static str,
    pub path: String,
    pub name: String,
    pub project_id: String,
    pub project_revision: u64,
    pub document_id: String,
    pub document_revision: u64,
    pub generation: u64,
    pub dirty: bool,
    pub warnings: Vec<String>,
}

/// Результат открытия v2: документ щита целиком (сохраняет неизвестные данные)
/// и вложение IFC, если оно есть в контейнере.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenedV2 {
    pub document: Value,
    pub ifc: Option<String>,
    pub ifc_name: Option<String>,
    pub document_id: String,
    pub project_id: String,
    pub state: SessionState,
}

/// Куда писать: в тот же файл (безопасная условная замена) или в выбранный.
pub enum SaveTarget {
    InPlace,
    SaveAs(PathBuf),
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveReport {
    pub path: String,
    pub name: String,
    pub project_revision: u64,
    pub document_revision: u64,
    pub replaced: bool,
    pub copy: bool,
    pub backup: Option<String>,
    pub warning: Option<String>,
    pub dirty: bool,
}

/// Последнее подтверждение: позволяет повторить доставку той же команды без
/// новой ревизии и без второй копии файла.
#[derive(Clone, Debug)]
struct Confirmation {
    command_id: String,
    expected: DocumentRevision,
    content: Value,
    written: Option<SaveReport>,
}

/// Открытая v2-сессия. Реестр и ревизии принадлежат Core, путь и отпечаток
/// открытого файла — хранилищу; второй изменяемой модели здесь нет.
#[derive(Debug)]
pub struct CoreSession {
    core: ProjectCore,
    document: DocumentId,
    generation: Generation,
    opened: din_storage::Opened,
    warnings: Vec<String>,
    confirmation: Option<Confirmation>,
}

impl CoreSession {
    /// Открыть v2-контейнер с диска. Контейнер проверяется полностью до Core.
    pub fn open(path: &Path, generation: u64) -> Result<(Self, OpenedV2), SessionError> {
        let opened = din_storage::open(path).map_err(SessionError::from_diagnostic)?;
        let container = opened.container.clone();
        let project_id = ProjectId::new(container.manifest.project_id.clone())
            .map_err(|error| SessionError::new(error.code(), error.to_string()))?;
        let project_revision = ProjectRevision::new(container.manifest.project_revision)
            .map_err(|error| SessionError::new(error.code(), error.to_string()))?;

        let mut documents = Vec::new();
        for record in &container.manifest.documents {
            let bytes = container
                .entries
                .get(&record.path)
                .ok_or_else(|| SessionError::new("MANIFEST_INVALID", format!("Нет данных документа {}.", record.id)))?;
            let content: Value = serde_json::from_slice(bytes)
                .map_err(|_| SessionError::new("DOCUMENT_SCHEMA_INVALID", format!("Документ {} повреждён.", record.id)))?;
            let id = DocumentId::new(record.id.clone())
                .map_err(|error| SessionError::new(error.code(), error.to_string()))?;
            let kind = match record.kind {
                din_storage::DocumentKind::Board => CoreKind::Board,
                din_storage::DocumentKind::Building => CoreKind::Building,
                din_storage::DocumentKind::Points => CoreKind::Points,
            };
            let revision = DocumentRevision::new(1)
                .map_err(|error| SessionError::new(error.code(), error.to_string()))?;
            documents.push((id, kind, revision, content));
        }

        let board = container
            .manifest
            .documents
            .iter()
            .find(|record| record.kind == din_storage::DocumentKind::Board)
            .ok_or_else(|| {
                SessionError::new(
                    "NO_BOARD_DOCUMENT",
                    "В контейнере нет документа Щитовой (board). Эта версия редактора открывает только контейнеры со щитом.",
                )
            })?;
        let document = DocumentId::new(board.id.clone())
            .map_err(|error| SessionError::new(error.code(), error.to_string()))?;
        let document_content = container
            .entries
            .get(&board.path)
            .and_then(|bytes| serde_json::from_slice::<Value>(bytes).ok())
            .ok_or_else(|| SessionError::new("DOCUMENT_SCHEMA_INVALID", "Документ щита не читается."))?;

        let generation = Generation::new(generation);
        let core = ProjectCore::open(
            project_id.clone(),
            generation,
            project_revision,
            documents,
            Vec::new(),
        )
        .map_err(|error| SessionError::new(error.code(), error.to_string()))?;

        let mut warnings: Vec<String> = container.warnings.iter().map(|warning| warning.message.clone()).collect();
        let others = container.manifest.documents.len().saturating_sub(1);
        if others > 0 {
            warnings.push(format!(
                "В контейнере ещё {others} документ(ов). Эта версия редактирует только щит; остальные документы сохраняются без изменений."
            ));
        }

        let (ifc, ifc_name) = read_ifc(&container);
        let session = Self {
            core,
            document,
            generation,
            opened,
            warnings,
            confirmation: None,
        };
        let state = session.state();
        Ok((
            session,
            OpenedV2 {
                document: document_content,
                ifc,
                ifc_name,
                document_id: state.document_id.clone(),
                project_id: state.project_id.clone(),
                state,
            },
        ))
    }

    fn guard(&self) -> Result<SaveGuard, SessionError> {
        match self.core.query(Query::SaveGuard(self.document.clone())) {
            QueryResult::SaveGuard(guard) => Ok(guard),
            QueryResult::Unavailable(error) => Err(SessionError::new(error.code(), error.to_string())),
            _ => Err(SessionError::new("not-available", "Токен сохранения недоступен.")),
        }
    }

    fn snapshot(&self) -> Result<Value, SessionError> {
        match self.core.query(Query::Snapshot(self.document.clone())) {
            QueryResult::Snapshot(snapshot) => Ok(snapshot.content),
            QueryResult::Unavailable(error) => Err(SessionError::new(error.code(), error.to_string())),
            _ => Err(SessionError::new("not-available", "Снимок документа недоступен.")),
        }
    }

    pub fn state(&self) -> SessionState {
        let (project_revision, dirty, document_revision) = match self.core.query(Query::Describe) {
            QueryResult::Description(description) => {
                let document_revision = description
                    .documents
                    .iter()
                    .find(|meta| meta.document_id == self.document)
                    .map(|meta| meta.document_revision.value())
                    .unwrap_or(1);
                (description.project_revision.value(), description.dirty, document_revision)
            }
            _ => (0, true, 1),
        };
        SessionState {
            format: FORMAT_V2,
            path: self.opened.path.to_string_lossy().into_owned(),
            name: file_name(&self.opened.path),
            project_id: self.opened.container.manifest.project_id.clone(),
            project_revision,
            document_id: self.document.to_string(),
            document_revision,
            generation: self.generation.value(),
            dirty,
            warnings: self.warnings.clone(),
        }
    }

    /// Подтвердить неизменяемый снимок проекта и записать новую ревизию.
    ///
    /// Порядок: подтверждение в Core → пересборка контейнера → запись →
    /// повторное открытие → `mark_saved`. Проект не считается сохранённым,
    /// пока запись не подтверждена; при появлении ревизии N+1 `dirty` остаётся.
    pub fn save(
        &mut self,
        project: Value,
        electrical: Option<Value>,
        command_id: &str,
        target: SaveTarget,
    ) -> Result<SaveReport, SessionError> {
        if !project.is_object() {
            return Err(SessionError::new("invalid-arguments", "Проект Щитовой должен быть объектом."));
        }
        let guard_before = self.guard()?;
        let content = self.merge_content(project, electrical)?;
        let retry = self
            .confirmation
            .as_ref()
            .filter(|previous| previous.command_id == command_id && previous.content == content);
        // Повторная доставка уже записанной команды не пишет второй файл.
        if let Some(report) = retry.and_then(|previous| previous.written.as_ref()) {
            let still_there = din_storage::open(Path::new(&report.path))
                .map(|opened| opened.container.manifest.project_revision == report.project_revision)
                .unwrap_or(false);
            if still_there {
                return Ok(report.clone());
            }
        }
        // Прерванная попытка повторяется с исходным состоянием ревизии, чтобы
        // дедупликация Core вернула сохранённый результат, а не конфликт.
        let expected_revision = retry
            .map(|previous| previous.expected)
            .unwrap_or(guard_before.document_revision);
        let confirmation = Confirmation {
            command_id: command_id.to_string(),
            expected: expected_revision,
            content: content.clone(),
            written: None,
        };
        let command_id = CommandId::new(command_id)
            .map_err(|error| SessionError::new(error.code(), error.to_string()))?;
        let outcome = self.core.execute_void(Command::ConfirmSnapshot {
            command_id,
            document_id: self.document.clone(),
            generation: self.generation,
            expected_revision,
            content: content.clone(),
        });
        match outcome {
            CommandOutcome::Applied(_) => {}
            CommandOutcome::Rejected {
                error,
                current_revision,
                ..
            } => {
                return Err(SessionError {
                    code: error.code().to_string(),
                    message: error.to_string(),
                    current_revision: current_revision.map(|revision| revision.value()),
                })
            }
        }
        let guard_after = self.guard()?;

        let mut updates = BTreeMap::new();
        updates.insert(
            self.document.to_string(),
            serde_json::to_vec(&content)
                .map_err(|error| SessionError::new("invalid-content", error.to_string()))?,
        );
        let container_revision = self.opened.container.manifest.project_revision;
        let bytes = din_storage::rebase(&self.opened.container, container_revision, &updates)
            .map_err(SessionError::from_diagnostic)?;

        match target {
            SaveTarget::InPlace => {
                let path = self.opened.path.clone();
                let options = SaveOptions {
                    expected_revision: container_revision,
                    expected_hash: Some(self.opened.fingerprint.sha256.clone()),
                    expected_len: Some(self.opened.fingerprint.len),
                    owner: OWNER.into(),
                    allow_replace: true,
                };
                match din_storage::save(&path, &bytes, &options) {
                    SaveOutcome::Saved { path, replaced, backup } => {
                        self.commit(&path, guard_after, replaced, backup, false, None, confirmation)
                    }
                    SaveOutcome::ExternalChange => {
                        // Повторная доставка уже выполненной записи: файл уже
                        // содержит ровно эти байты — второй копии не создаём.
                        if self.file_has_bytes(&path, &bytes) {
                            return self.commit(&path, guard_after, true, None, false, None, confirmation);
                        }
                        let copy = unique_path(&path);
                        self.write_copy(&path, &copy, guard_after, &bytes, "Файл изменён извне; исходный файл не перезаписан.", confirmation)
                    }
                    SaveOutcome::Conflict(message) => {
                        let copy = unique_path(&path);
                        self.write_copy(&path, &copy, guard_after, &bytes, &format!("Файл занят или защищён ({message}); исходный файл не перезаписан."), confirmation)
                    }
                    SaveOutcome::StaleRevision { expected, current } => Err(SessionError::new(
                        "STALE_REVISION",
                        format!("Ревизия файла изменилась: ожидалась {expected}, в файле {current}."),
                    )),
                    SaveOutcome::IoError(message) => Err(SessionError::new("IO_ERROR", message)),
                }
            }
            SaveTarget::SaveAs(requested) => {
                let exists = requested.exists();
                let path = unique_path(&requested);
                let options = SaveOptions {
                    expected_revision: 0,
                    expected_hash: None,
                    expected_len: None,
                    owner: OWNER.into(),
                    allow_replace: false,
                };
                match din_storage::save(&path, &bytes, &options) {
                    SaveOutcome::Saved { path, .. } => {
                        let warning = exists.then(|| {
                            format!(
                                "Файл {} уже существует; записана новая копия {}.",
                                requested.display(),
                                path.display()
                            )
                        });
                        self.commit(&path, guard_after, false, None, true, warning, confirmation)
                    }
                    SaveOutcome::Conflict(message) => Err(SessionError::new("CONFLICT", message)),
                    SaveOutcome::IoError(message) => Err(SessionError::new("IO_ERROR", message)),
                    other => Err(SessionError::new(
                        "IO_ERROR",
                        format!("Сохранение копии не выполнено: {other:?}."),
                    )),
                }
            }
        }
    }

    fn merge_content(&self, project: Value, electrical: Option<Value>) -> Result<Value, SessionError> {
        let mut content = self.snapshot()?;
        let object = content
            .as_object_mut()
            .ok_or_else(|| SessionError::new("invalid-content", "Документ щита не является объектом."))?;
        object.insert("project".into(), project);
        if let Some(electrical) = electrical {
            let extensions = object.entry("extensions").or_insert_with(|| json!({}));
            if let Some(map) = extensions.as_object_mut() {
                map.insert("electrical".into(), electrical);
            }
        }
        Ok(content)
    }

    fn file_has_bytes(&self, path: &Path, bytes: &[u8]) -> bool {
        din_storage::open(path)
            .map(|opened| opened.fingerprint.sha256 == din_storage::sha256_hex(bytes))
            .unwrap_or(false)
    }

    fn write_copy(
        &mut self,
        original: &Path,
        copy: &Path,
        guard: SaveGuard,
        bytes: &[u8],
        reason: &str,
        confirmation: Confirmation,
    ) -> Result<SaveReport, SessionError> {
        let options = SaveOptions {
            expected_revision: 0,
            expected_hash: None,
            expected_len: None,
            owner: OWNER.into(),
            allow_replace: false,
        };
        match din_storage::save(copy, bytes, &options) {
            SaveOutcome::Saved { path, .. } => {
                let warning = format!(
                    "{reason} Сохранена новая копия: {}.",
                    path.display()
                );
                self.commit(&path, guard, false, None, true, Some(warning), confirmation)
            }
            SaveOutcome::IoError(message) => Err(SessionError::new("IO_ERROR", message)),
            other => Err(SessionError::new(
                "CONFLICT",
                format!("Не удалось записать новую копию рядом с {}: {other:?}.", original.display()),
            )),
        }
    }

    fn commit(
        &mut self,
        path: &Path,
        guard: SaveGuard,
        replaced: bool,
        backup: Option<PathBuf>,
        copy: bool,
        warning: Option<String>,
        confirmation: Confirmation,
    ) -> Result<SaveReport, SessionError> {
        let reopened = din_storage::open(path).map_err(SessionError::from_diagnostic)?;
        self.opened = reopened;
        // dirty сбрасывается только если ревизия не ушла дальше записанной (R-03).
        let _ = self.core.mark_saved(guard);
        let state = self.state();
        let report = SaveReport {
            path: state.path,
            name: state.name,
            project_revision: state.project_revision,
            document_revision: state.document_revision,
            replaced,
            copy,
            backup: backup.map(|path| path.to_string_lossy().into_owned()),
            warning,
            dirty: state.dirty,
        };
        self.confirmation = Some(Confirmation {
            written: Some(report.clone()),
            ..confirmation
        });
        Ok(report)
    }

    pub fn close(&mut self) {
        let _ = self.core.execute_void(Command::Close {
            command_id: CommandId::new("core-close").expect("valid constant id"),
        });
    }
}

fn file_name(path: &Path) -> String {
    path.file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default()
}

fn read_ifc(container: &din_storage::Container) -> (Option<String>, Option<String>) {
    let Some(record) = container
        .manifest
        .attachments
        .iter()
        .find(|record| record.kind == din_storage::AttachmentKind::Ifc)
    else {
        return (None, None);
    };
    let Some(bytes) = container.entries.get(&record.path) else {
        return (None, None);
    };
    let data = base64::engine::general_purpose::STANDARD.encode(bytes);
    let name = record.original_name.clone().unwrap_or_else(|| "model.ifc".into());
    (Some(data), Some(name))
}

/// Свободное имя рядом с `path`: существующий файл никогда не заменяется.
fn unique_path(path: &Path) -> PathBuf {
    if !path.exists() {
        return path.to_path_buf();
    }
    let parent = path.parent().unwrap_or_else(|| Path::new(""));
    let stem = path
        .file_stem()
        .map(|stem| stem.to_string_lossy().into_owned())
        .unwrap_or_else(|| "project".into());
    let extension = path
        .extension()
        .map(|extension| extension.to_string_lossy().into_owned())
        .unwrap_or_else(|| "dinproj".into());
    for index in 2..1000 {
        let candidate = parent.join(format!("{stem}-{index}.{extension}"));
        if !candidate.exists() {
            return candidate;
        }
    }
    parent.join(format!("{stem}-{}.{extension}", std::process::id()))
}

/// ISO-8601 UTC без внешних зависимостей (только для manifest.createdAt).
pub fn now_iso() -> String {
    let seconds = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64;
    let days = seconds.div_euclid(86_400);
    let rest = seconds.rem_euclid(86_400);
    let (year, month, day) = civil_from_days(days);
    format!(
        "{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}.000Z",
        rest / 3600,
        (rest % 3600) / 60,
        rest % 60
    )
}

fn civil_from_days(days: i64) -> (i64, u32, u32) {
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let year = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let month = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    (if month <= 2 { year + 1 } else { year }, month, day)
}

/// Стабильный ID проекта для миграции: префикс + время в миллисекундах.
pub fn generated_project_id() -> String {
    let millis = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64;
    format!("proj-{millis:012x}")
}

// ---------------------------------------------------------------------------
// Тесты: headless-сценарий транспорта без Tauri и диалогов
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;
    use din_storage::{migrate_json, MigrateOptions};
    use serde_json::json;

    fn editor_project(title: &str) -> Value {
        json!({
            "format": "panel-workbench",
            "version": 4,
            "title": title,
            "devices": [{
                "id": "dev-1", "model": "m1", "x": 1, "y": 2,
                "label": "", "notes": ""
            }],
            "wires": [],
            "customFigures": [],
            "layers": [],
            "guides": [],
        })
    }

    fn fixture() -> (tempfile::TempDir, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("project.dinproj");
        let seed = serde_json::to_vec(&editor_project("Черновик")).unwrap();
        let (bytes, _) = migrate_json(
            &seed,
            &MigrateOptions {
                project_id: "proj-transport".into(),
                board_id: "board-1".into(),
                ..MigrateOptions::default()
            },
        )
        .unwrap();
        let outcome = din_storage::save(
            &target,
            &bytes,
            &SaveOptions {
                allow_replace: true,
                ..SaveOptions::default()
            },
        );
        let SaveOutcome::Saved { path, .. } = outcome else {
            panic!("{outcome:?}")
        };
        (dir, path)
    }

    fn open(path: &Path) -> (CoreSession, OpenedV2) {
        CoreSession::open(path, 1).unwrap()
    }

    #[test]
    fn open_exposes_board_document_and_unknown_data() {
        let (_dir, path) = fixture();
        let (session, opened) = open(&path);
        assert_eq!(opened.state.format, FORMAT_V2);
        assert_eq!(opened.state.project_revision, 1);
        assert_eq!(opened.document["schema"], "dinproj.board");
        assert_eq!(opened.document["project"]["title"], "Черновик");
        assert_eq!(opened.document["extensions"], json!({}));
        assert!(!session.state().dirty);
    }

    #[test]
    fn confirm_and_save_replaces_own_file_and_keeps_unknown_data() {
        let (_dir, path) = fixture();
        let (mut session, opened) = open(&path);
        // Неизвестные данные из открытого документа остаются в Core: редактор
        // присылает только проект, остальное содержимое не пересобирается.
        let mut payload = opened.document["project"].clone();
        payload["title"] = json!("Изменено");
        let report = session
            .save(payload, None, "cmd-1", SaveTarget::InPlace)
            .unwrap();
        assert!(report.replaced);
        assert!(!report.copy);
        assert!(!report.dirty);
        assert_eq!(report.project_revision, 2);

        let reopened = din_storage::open(&path).unwrap();
        assert_eq!(reopened.container.manifest.project_revision, 2);
        let content: Value = serde_json::from_slice(
            &reopened.container.entries["boards/board-1/document.json"],
        )
        .unwrap();
        assert_eq!(content["project"]["title"], "Изменено");
        assert_eq!(content["project"]["devices"][0]["id"], "dev-1");
        assert_eq!(content["documentId"], "board-1");
        assert_eq!(content["extensions"], json!({}));
    }

    #[test]
    fn duplicate_delivery_of_same_command_is_idempotent() {
        let (_dir, path) = fixture();
        let (mut session, opened) = open(&path);
        let project = opened.document["project"].clone();
        let first = session
            .save(project.clone(), None, "cmd-dup", SaveTarget::InPlace)
            .unwrap();
        // Повторная доставка той же команды и того же содержимого.
        let second = session
            .save(project, None, "cmd-dup", SaveTarget::InPlace)
            .unwrap();
        assert_eq!(first.project_revision, 2);
        assert_eq!(second.project_revision, 2);
        assert!(!second.dirty);
        assert_eq!(din_storage::open(&path).unwrap().container.manifest.project_revision, 2);
    }

    #[test]
    fn same_command_id_with_new_content_is_a_conflict() {
        let (_dir, path) = fixture();
        let (mut session, opened) = open(&path);
        let mut changed = opened.document["project"].clone();
        changed["title"] = json!("A");
        session.save(changed, None, "cmd-reuse", SaveTarget::InPlace).unwrap();
        let mut other = opened.document["project"].clone();
        other["title"] = json!("B");
        let error = session.save(other, None, "cmd-reuse", SaveTarget::InPlace).unwrap_err();
        assert_eq!(error.code, "command-id-reused");
    }

    #[test]
    fn save_as_never_overwrites_an_existing_file() {
        let (dir, path) = fixture();
        let (mut session, opened) = open(&path);
        let occupied = dir.path().join("target.dinproj");
        let seeded = din_storage::save(
            &occupied,
            &std::fs::read(&path).unwrap(),
            &SaveOptions {
                allow_replace: true,
                ..SaveOptions::default()
            },
        );
        assert!(matches!(seeded, SaveOutcome::Saved { .. }), "копия открытого файла: {seeded:?}");
        let before = std::fs::read(&occupied).unwrap();
        let report = session
            .save(opened.document["project"].clone(), None, "cmd-as", SaveTarget::SaveAs(occupied.clone()))
            .unwrap();
        assert!(report.copy);
        assert_ne!(Path::new(&report.path), occupied.as_path());
        assert_eq!(std::fs::read(&occupied).unwrap(), before, "исходный файл не изменён");
        assert!(report.warning.as_deref().unwrap_or_default().contains("уже существует"));
    }

    #[test]
    fn external_change_writes_a_new_copy_instead_of_overwriting() {
        let (_dir, path) = fixture();
        let (mut session, opened) = open(&path);
        // Другой писатель заменил файл после открытия — с другим содержимым.
        let external = din_storage::open(&path).unwrap();
        let mut changed = opened.document.clone();
        changed["project"]["title"] = json!("Внешняя правка");
        let replacement = din_storage::rebase(
            &external.container,
            1,
            &BTreeMap::from([("board-1".to_string(), serde_json::to_vec(&changed).unwrap())]),
        )
        .unwrap();
        let saved = din_storage::save(
            &path,
            &replacement,
            &SaveOptions {
                expected_revision: 1,
                expected_hash: Some(external.fingerprint.sha256.clone()),
                expected_len: Some(external.fingerprint.len),
                owner: "other-writer".into(),
                allow_replace: true,
            },
        );
        assert!(matches!(saved, SaveOutcome::Saved { .. }), "{saved:?}");

        let report = session
            .save(opened.document["project"].clone(), None, "cmd-ext", SaveTarget::InPlace)
            .unwrap();
        assert!(report.copy, "внешнее изменение должно приводить к новой копии");
        assert!(report.warning.is_some());
        assert_ne!(Path::new(&report.path), path.as_path());
        assert_eq!(din_storage::open(&path).unwrap().container.manifest.project_revision, 2);
    }

    #[test]
    fn corrupted_archive_is_rejected_before_core_open() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("broken.dinproj");
        std::fs::write(&path, b"PK\x03\x04broken").unwrap();
        let error = CoreSession::open(&path, 1).unwrap_err();
        assert_eq!(error.code, "ARCHIVE_INVALID");
    }

    #[test]
    fn container_without_board_document_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("building-only.dinproj");
        let building = json!({
            "schema": "dinproj.building",
            "schemaVersion": 1,
            "documentId": "building-1",
            "projectId": "proj-transport",
            "storeys": [],
        });
        let bytes = serde_json::to_vec(&building).unwrap();
        // Собираем контейнер вручную тем же ZIP-писателем, что и хранилище.
        let manifest = json!({
            "schema": "dinproj.manifest",
            "format": din_storage::FORMAT_ID,
            "manifestVersion": din_storage::MANIFEST_VERSION,
            "version": din_storage::CONTAINER_VERSION,
            "projectId": "proj-transport",
            "projectRevision": 1,
            "createdAt": "2026-12-16T00:00:00.000Z",
            "generator": "test",
            "catalog": {"id": "fixture-catalog", "version": 1},
            "features": {"required": ["core/documents-v2", "core/relations-v1", "core/attachments-sha256-v1", "catalog/external-reference-v1", "documents.building-v1"], "optional": []},
            "documents": [{
                "id": "building-1",
                "kind": "building",
                "schemaVersion": 1,
                "path": "buildings/building-1/document.json",
                "sha256": din_storage::sha256_hex(&bytes),
                "size": bytes.len(),
            }],
            "attachments": [],
            "relations": {
                "path": "relations.json",
                "schemaVersion": 1,
                "sha256": din_storage::sha256_hex(br#"{"schema":"dinproj.relations","schemaVersion":1,"relations":[]}"#),
                "size": br#"{"schema":"dinproj.relations","schemaVersion":1,"relations":[]}"#.len(),
            },
        });
        let manifest_bytes = serde_json::to_vec(&manifest).unwrap();
        let relations = br#"{"schema":"dinproj.relations","schemaVersion":1,"relations":[]}"#.to_vec();
        let entries: Vec<(&str, Vec<u8>)> = vec![
            ("manifest.json", manifest_bytes),
            ("relations.json", relations),
            ("buildings/building-1/document.json", bytes),
        ];
        let archive = din_storage::zip::write_zip(&entries).unwrap();
        std::fs::write(&path, archive).unwrap();
        let error = CoreSession::open(&path, 1).unwrap_err();
        assert_eq!(error.code, "NO_BOARD_DOCUMENT");
    }

    #[test]
    fn migration_from_v1_container_preserves_electrical_and_ifc() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("migrated.dinproj");
        let ifc = b"ISO-10303-21;".to_vec();
        let entries: Vec<(&str, Vec<u8>)> = vec![
            ("project.json", serde_json::to_vec(&editor_project("v1")).unwrap()),
            ("electrical/electrical.json", br#"{"format":"din-studio-electrical","version":1,"points":[],"cables":[]}"#.to_vec()),
            ("architecture/model.ifc", ifc),
            ("architecture/model.ifc-name", "Дом.ifc".as_bytes().to_vec()),
        ];
        let v1 = din_storage::zip::write_zip(&entries).unwrap();
        let (bytes, report) = din_storage::migrate_v1(
            &v1,
            &MigrateOptions {
                project_id: generated_project_id(),
                board_id: "board-1".into(),
                ..MigrateOptions::default()
            },
        )
        .unwrap();
        assert!(report.preserved);
        let saved = din_storage::save(
            &target,
            &bytes,
            &SaveOptions {
                allow_replace: true,
                ..SaveOptions::default()
            },
        );
        let SaveOutcome::Saved { path: saved_path, .. } = saved else {
            panic!("{saved:?}")
        };
        let (_, opened) = open(&saved_path);
        assert_eq!(opened.ifc_name.as_deref(), Some("Дом.ifc"));
        assert!(opened.ifc.is_some());
        assert_eq!(opened.document["extensions"]["electrical"]["version"], 1);
    }

    #[test]
    fn unique_path_never_returns_an_existing_file() {
        let dir = tempfile::tempdir().unwrap();
        let base = dir.path().join("a.dinproj");
        std::fs::write(&base, b"x").unwrap();
        let next = unique_path(&base);
        assert_ne!(next, base);
        assert!(!next.exists());
    }

    #[test]
    fn now_iso_has_iso_shape() {
        let stamp = now_iso();
        assert_eq!(stamp.len(), 24, "{stamp}");
        assert!(stamp.ends_with(".000Z"));
        assert_eq!(&stamp[4..5], "-");
        assert_eq!(&stamp[10..11], "T");
    }
}
