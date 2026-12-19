//! Минимальный типизированный мост между действующим TS-редактором и
//! Rust Project Core (`din-core`) + хранилищем DINPROJ v3 (`din-storage`).
//!
//! Модуль не владеет предметной моделью Щитовой: редактор присылает проект как
//! неизменяемые данные, Core подтверждает снимок и повышает ревизию, хранилище
//! пересобирает контейнер и пишет новую ревизию файла. Undo/Redo остаётся в TS.
//!
//! Контракт передачи: `docs/alpha8/project-core-contract.md` §3.

use base64::Engine as _;
use din_core::{
    Command, CommandId, CommandOutcome, DocumentId, DocumentKind as CoreKind, DocumentRevision,
    Generation, Link, LocalId, ProjectCore, ProjectId, ProjectRevision, Query, QueryResult,
    RefTarget, SaveGuard,
};
use din_storage::{Diagnostic, SaveOptions, SaveOutcome};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};

pub const FORMAT_V3: &str = "dinproj-v3";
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
    pub active_document_id: Option<String>,
    pub documents: Vec<DocumentInfo>,
    pub generation: u64,
    pub dirty: bool,
    pub warnings: Vec<String>,
}

/// Описание документа в реестре (без содержимого).
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentInfo {
    pub document_id: String,
    pub kind: String,
    pub name: String,
    pub building_id: Option<String>,
    pub document_revision: u64,
}

/// Документ, отданный редактору при открытии. Содержимое сохраняет неизвестные
/// поля и не является второй предметной моделью.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenedDocument {
    pub document_id: String,
    pub kind: String,
    pub name: String,
    pub building_id: Option<String>,
    pub content: Value,
}

/// Результат открытия v2: активный документ, полный реестр и вложение IFC.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenedV2 {
    pub document: Value,
    pub documents: Vec<OpenedDocument>,
    pub ifc: Option<String>,
    pub ifc_name: Option<String>,
    /// Реестр оборудования `project.json`: снимки моделей, графика и привязки.
    /// Без него редактор не мог бы использовать проектные ревизии.
    pub equipment: Value,
    pub document_id: String,
    pub project_id: String,
    pub state: SessionState,
}

/// Изменяемый документ для сохранения: содержимое целиком принадлежит
/// TS-редактору, Core подтверждает ревизию и пишет контейнер.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveDocument {
    pub document_id: String,
    pub content: Value,
}

/// Результат структурной операции: новый реестр, ID и содержимое созданного
/// документа (чтобы редактор мог его переименовать до сохранения).
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StructureResult {
    pub document_id: Option<String>,
    pub document: Option<OpenedDocument>,
    pub state: SessionState,
}

/// Куда писать: в тот же файл (безопасная условная замена) или в выбранный.
#[derive(Serialize)]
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
    pub state: SessionState,
}

/// Последнее подтверждение: позволяет повторить доставку той же команды без
/// новой ревизии и без второй копии файла.
#[derive(Clone, Debug)]
struct Confirmation {
    command_id: String,
    content: String,
    written: Option<(SaveReport, String)>,
}

/// Состояние Core до попытки записи: откат после сбоя записи возвращает ядро
/// ровно к состоянию файла, поэтому повторная попытка не блокируется.
#[derive(Debug)]
struct PendingSave {
    container_revision: u64,
    structure_dirty: bool,
    documents: Vec<(DocumentId, CoreKind, DocumentRevision, Value)>,
    links: Vec<Link>,
    names: BTreeMap<String, String>,
}

/// Открытая v2-сессия. Реестр и ревизии принадлежат Core, путь и отпечаток
/// открытого файла — хранилищу; второй изменяемой модели здесь нет.
#[derive(Debug)]
pub struct CoreSession {
    core: ProjectCore,
    active: Option<DocumentId>,
    generation: Generation,
    opened: din_storage::Opened,
    warnings: Vec<String>,
    /// Отображаемые имена документов (title/project.title), чтобы `state()`
    /// не клонировал содержимое всех документов.
    names: BTreeMap<String, String>,
    confirmation: Option<Confirmation>,
    /// Пространство имён новых ID и монотонный счётчик сессии: уникальность
    /// обеспечивает проверка реестра, а не метка времени.
    id_namespace: String,
    id_sequence: u64,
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
        let mut contents: BTreeMap<String, Value> = BTreeMap::new();
        let mut kinds: BTreeMap<String, CoreKind> = BTreeMap::new();
        let mut names: BTreeMap<String, String> = BTreeMap::new();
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
            names.insert(record.id.clone(), document_name(&content, &record.id));
            contents.insert(record.id.clone(), content.clone());
            kinds.insert(record.id.clone(), kind);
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
        let active = DocumentId::new(board.id.clone())
            .map_err(|error| SessionError::new(error.code(), error.to_string()))?;

        let links = match container.entries.get(din_storage::RELATIONS_PATH) {
            Some(bytes) => links_from_json(bytes, &project_id)?,
            None => Vec::new(),
        };
        let building_of = building_membership(&links);
        let generation = Generation::new(generation);
        let core = ProjectCore::open(
            project_id.clone(),
            generation,
            project_revision,
            documents,
            links,
        )
        .map_err(|error| SessionError::new(error.code(), error.to_string()))?;

        let mut warnings: Vec<String> = container.warnings.iter().map(|warning| warning.message.clone()).collect();
        let points = container
            .manifest
            .documents
            .iter()
            .filter(|record| record.kind == din_storage::DocumentKind::Points)
            .count();
        if points > 0 {
            warnings.push(format!(
                "Документы точек ({points}) не редактируются этой версией и сохраняются без изменений."
            ));
        }

        let (ifc, ifc_name) = read_ifc(&container);
        // Реестр оборудования проекта передаётся редактору как авторитетный
        // источник снимков моделей. Без него Portable опирался бы на каталог.
        let equipment = container
            .entries
            .get(din_storage::PROJECT_PATH)
            .and_then(|bytes| serde_json::from_slice::<Value>(bytes).ok())
            .and_then(|project| project.get("equipment").cloned())
            .ok_or_else(|| {
                SessionError::new(
                    "PROJECT_SCHEMA_INVALID",
                    "project.json не содержит реестр оборудования.",
                )
            })?;
        let session = Self {
            core,
            active: Some(active),
            generation,
            opened,
            warnings,
            names,
            confirmation: None,
            id_namespace: document_id_namespace(),
            id_sequence: 0,
        };
        let state = session.state();
        let document_content = contents
            .get(&state.document_id)
            .cloned()
            .unwrap_or(Value::Null);
        let opened_documents = contents
            .iter()
            .map(|(id, content)| OpenedDocument {
                document_id: id.clone(),
                kind: kinds
                    .get(id)
                    .map(|kind| kind_name(*kind))
                    .unwrap_or("board")
                    .to_string(),
                name: session
                    .names
                    .get(id)
                    .cloned()
                    .unwrap_or_else(|| id.clone()),
                building_id: building_of.get(id).cloned(),
                content: content.clone(),
            })
            .collect();
        Ok((
            session,
            OpenedV2 {
                document: document_content,
                documents: opened_documents,
                ifc,
                ifc_name,
                equipment,
                document_id: state.document_id.clone(),
                project_id: state.project_id.clone(),
                state,
            },
        ))
    }

    fn describe(&self) -> Result<din_core::ProjectDescription, SessionError> {
        match self.core.query(Query::Describe) {
            QueryResult::Description(description) => Ok(description),
            QueryResult::Unavailable(error) => {
                Err(SessionError::new(error.code(), error.to_string()))
            }
            _ => Err(SessionError::new("not-available", "Описание проекта недоступно.")),
        }
    }

    fn snapshot_of(&self, document: &DocumentId) -> Result<Value, SessionError> {
        match self.core.query(Query::Snapshot(document.clone())) {
            QueryResult::Snapshot(snapshot) => Ok(snapshot.content),
            QueryResult::Unavailable(error) => {
                Err(SessionError::new(error.code(), error.to_string()))
            }
            _ => Err(SessionError::new("not-available", "Снимок документа недоступен.")),
        }
    }

    fn links(&self) -> Vec<Link> {
        match self.core.query(Query::Links) {
            QueryResult::Links(links) => links,
            _ => Vec::new(),
        }
    }

    pub fn state(&self) -> SessionState {
        let description = self.describe().ok();
        let project_revision = description
            .as_ref()
            .map(|description| description.project_revision.value())
            .unwrap_or(0);
        let dirty = description.as_ref().map(|description| description.dirty).unwrap_or(true);
        let links = self.links();
        let building_of = building_membership(&links);
        let documents: Vec<DocumentInfo> = description
            .as_ref()
            .map(|description| {
                description
                    .documents
                    .iter()
                    .map(|meta| {
                        let id = meta.document_id.to_string();
                        DocumentInfo {
                            document_id: id.clone(),
                            kind: kind_name(meta.kind).to_string(),
                            name: self
                                .names
                                .get(&id)
                                .cloned()
                                .unwrap_or_else(|| id.clone()),
                            building_id: building_of.get(&id).cloned(),
                            document_revision: meta.document_revision.value(),
                        }
                    })
                    .collect()
            })
            .unwrap_or_default();
        let active = self.active.as_ref().map(ToString::to_string);
        let document_revision = documents
            .iter()
            .find(|document| Some(&document.document_id) == active.as_ref())
            .map(|document| document.document_revision)
            .unwrap_or(1);
        SessionState {
            format: FORMAT_V3,
            path: self.opened.path.to_string_lossy().into_owned(),
            name: file_name(&self.opened.path),
            project_id: self.opened.container.manifest.project_id.clone(),
            project_revision,
            document_id: active.clone().unwrap_or_default(),
            document_revision,
            active_document_id: active,
            documents,
            generation: self.generation.value(),
            dirty,
            warnings: self.warnings.clone(),
        }
    }

    /// Подтвердить снимки изменённых документов и записать новую ревизию.
    ///
    /// Порядок: одна транзакция Core → пересборка контейнера (реестр, связи,
    /// байты документов) → запись → повторное открытие → `mark_saved`.
    /// Проект не считается сохранённым, пока запись не подтверждена.
    pub fn save(
        &mut self,
        documents: Vec<SaveDocument>,
        equipment: Option<Value>,
        command_id: &str,
        target: SaveTarget,
    ) -> Result<SaveReport, SessionError> {
        let description_before = self.describe()?;
        let container_revision = self.opened.container.manifest.project_revision;
        if description_before.project_revision.value() != container_revision {
            return Err(SessionError::new(
                "STALE_REVISION",
                format!(
                    "Ревизия ядра {} не совпадает с файлом {}.",
                    description_before.project_revision.value(),
                    container_revision
                ),
            ));
        }
        // Контейнер без щита потом не открывается: не записываем такой файл.
        if !description_before
            .documents
            .iter()
            .any(|meta| meta.kind == CoreKind::Board)
        {
            return Err(SessionError::new(
                "NO_BOARD_DOCUMENT",
                "В проекте нет ни одного щита: сохранение остановлено, файл не изменён.",
            ));
        }
        let mut batch = Vec::with_capacity(documents.len());
        let mut content_by_id: BTreeMap<String, Value> = BTreeMap::new();
        for document in &documents {
            if !document.content.is_object() {
                return Err(SessionError::new(
                    "invalid-arguments",
                    format!("Документ {} должен быть объектом.", document.document_id),
                ));
            }
            let id = DocumentId::new(document.document_id.clone())
                .map_err(|error| SessionError::new(error.code(), error.to_string()))?;
            let meta = description_before
                .documents
                .iter()
                .find(|meta| meta.document_id == id)
                .ok_or_else(|| {
                    SessionError::new(
                        "not-available",
                        format!("Документ {} не найден.", document.document_id),
                    )
                })?;
            batch.push((id, meta.document_revision, document.content.clone()));
            content_by_id.insert(document.document_id.clone(), document.content.clone());
        }

        let payload = serde_json::to_vec(&(&documents, &equipment, &target))
            .map_err(|error| SessionError::new("invalid-content", error.to_string()))?;
        let content_fingerprint = din_storage::sha256_hex(&payload);
        let retry = self
            .confirmation
            .as_ref()
            .filter(|previous| previous.command_id == command_id);
        if retry.is_some_and(|previous| previous.content != content_fingerprint) {
            return Err(SessionError::new("command-id-reused", "Команда уже использована для другого снимка или пути."));
        }
        // Повторная доставка уже записанной команды не пишет второй файл.
        if let Some((report, fingerprint)) = retry.and_then(|previous| previous.written.as_ref()) {
            let still_there = din_storage::open(Path::new(&report.path))
                .map(|opened| &opened.fingerprint.sha256 == fingerprint)
                .unwrap_or(false);
            if still_there {
                return Ok(report.clone());
            }
            return Err(SessionError::new("EXTERNAL_CHANGE", "Файл повторённой команды уже изменён."));
        }
        let confirmation = Confirmation {
            command_id: command_id.to_string(),
            content: content_fingerprint,
            written: None,
        };
        // Снимок до подтверждения: при сбое записи ядро возвращается к файлу.
        let pending = self.capture(&description_before)?;
        let command_id = CommandId::new(command_id)
            .map_err(|error| SessionError::new(error.code(), error.to_string()))?;
        let outcome = self.core.execute_void(Command::ConfirmBatch {
            command_id,
            generation: self.generation,
            documents: batch,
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
        // Всё, что идёт после подтверждения, включая пересборку: любая ошибка
        // ниже означает, что файл не получил подтверждённую ревизию.
        let written = (|| -> Result<SaveReport, SessionError> {
            let description_after = self.describe()?;
            let guard_after = SaveGuard {
                project_revision: description_after.project_revision,
                document_revision: description_after
                    .documents
                    .iter()
                    .map(|meta| meta.document_revision)
                    .max()
                    .unwrap_or_else(|| DocumentRevision::new(1).unwrap()),
                structure_dirty: description_after.structure_dirty,
            };

            // Имена обновляются до state(): переименование входит в содержимое.
            for (id, content) in &content_by_id {
                self.names.insert(id.clone(), document_name(content, id));
            }

            let bytes = self.rebuild_snapshot(&description_after, &content_by_id, &self.names, equipment.as_ref())?;
            self.persist(target, container_revision, &bytes, guard_after, confirmation)
        })();

        match written {
            Ok(report) => Ok(report),
            Err(error) => {
                // Запись не состоялась: ядро возвращается к состоянию файла,
                // иначе следующая попытка получила бы STALE_REVISION.
                if let Err(restore) = self.restore(pending) {
                    return Err(SessionError::new(
                        error.code.clone(),
                        format!(
                            "{} Состояние ядра не восстановлено: {}",
                            error.message, restore.message
                        ),
                    ));
                }
                Err(error)
            }
        }
    }

    /// Собрать аварийную копию без подтверждения команд и изменения открытого файла.
    pub fn checkpoint(
        &self,
        documents: Vec<SaveDocument>,
        equipment: Option<Value>,
    ) -> Result<Vec<u8>, SessionError> {
        let description = self.describe()?;
        let mut names = self.names.clone();
        let mut updates = BTreeMap::new();
        for document in documents {
            let id = document.document_id;
            if !description.documents.iter().any(|meta| meta.document_id.to_string() == id) {
                return Err(SessionError::new("not-available", format!("Документ {id} не найден.")));
            }
            names.insert(id.clone(), document_name(&document.content, &id));
            if updates.insert(id, document.content).is_some() {
                return Err(SessionError::new("invalid-arguments", "Повтор документа в локальной копии."));
            }
        }
        self.rebuild_snapshot(&description, &updates, &names, equipment.as_ref())
    }

    fn rebuild_snapshot(
        &self,
        description: &din_core::ProjectDescription,
        content_by_id: &BTreeMap<String, Value>,
        names: &BTreeMap<String, String>,
        equipment: Option<&Value>,
    ) -> Result<Vec<u8>, SessionError> {
        let building_of = building_membership(&self.links());
        // v3: relations.json — производный индекс принадлежности зданий,
        // он обязан совпадать с modules, а не со всеми связями Core.
        let relations = building_relations(&building_of)?;
        let mut records = Vec::with_capacity(description.documents.len());
        for meta in &description.documents {
            let id = meta.document_id.to_string();
            let bytes = if let Some(content) = content_by_id.get(&id) {
                serde_json::to_vec(content)
                    .map_err(|error| SessionError::new("invalid-content", error.to_string()))?
            } else if let Some(record) = self
                .opened
                .container
                .manifest
                .documents
                .iter()
                .find(|record| record.id == id)
            {
                self.opened
                    .container
                    .entries
                    .get(&record.path)
                    .cloned()
                    .ok_or_else(|| {
                        SessionError::new("MANIFEST_INVALID", format!("Нет данных документа {id}."))
                    })?
            } else {
                let content = self.snapshot_of(&meta.document_id)?;
                serde_json::to_vec(&content)
                    .map_err(|error| SessionError::new("invalid-content", error.to_string()))?
            };
            records.push(din_storage::RebuildDocument {
                id,
                kind: storage_kind(meta.kind),
                schema_version: 1,
                bytes,
            });
        }
        let project = reconcile_project_json(
            &self.opened.container,
            &records,
            names,
            &building_of,
            equipment,
        )?;
        din_storage::rebuild_with_project(
            &self.opened.container,
            self.opened.container.manifest.project_revision,
            &records,
            &relations,
            project.as_deref(),
        )
        .map_err(SessionError::from_diagnostic)
    }

    /// Записать подтверждённую ревизию в файл по выбранной цели сохранения.
    fn persist(
        &mut self,
        target: SaveTarget,
        container_revision: u64,
        bytes: &[u8],
        guard_after: SaveGuard,
        confirmation: Confirmation,
    ) -> Result<SaveReport, SessionError> {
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
                match din_storage::save(&path, bytes, &options) {
                    SaveOutcome::Saved { path, replaced, backup } => {
                        self.commit(&path, guard_after, replaced, backup, false, None, confirmation)
                    }
                    SaveOutcome::ExternalChange => {
                        // Повторная доставка уже выполненной записи: файл уже
                        // содержит ровно эти байты — второй копии не создаём.
                        if self.file_has_bytes(&path, bytes) {
                            return self.commit(&path, guard_after, true, None, false, None, confirmation);
                        }
                        let copy = unique_path(&path);
                        self.write_copy(&path, &copy, guard_after, bytes, "Файл изменён извне; исходный файл не перезаписан.", confirmation)
                    }
                    SaveOutcome::Conflict(message) => {
                        let copy = unique_path(&path);
                        self.write_copy(&path, &copy, guard_after, bytes, &format!("Файл занят или защищён ({message}); исходный файл не перезаписан."), confirmation)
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
                match din_storage::save(&path, bytes, &options) {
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

    /// Снимок состояния Core до попытки записи.
    fn capture(&self, description: &din_core::ProjectDescription) -> Result<PendingSave, SessionError> {
        let mut documents = Vec::with_capacity(description.documents.len());
        for meta in &description.documents {
            documents.push((
                meta.document_id.clone(),
                meta.kind,
                meta.document_revision,
                self.snapshot_of(&meta.document_id)?,
            ));
        }
        Ok(PendingSave {
            container_revision: self.opened.container.manifest.project_revision,
            structure_dirty: description.structure_dirty,
            documents,
            links: self.links(),
            names: self.names.clone(),
        })
    }

    /// Откатить подтверждённую, но не записанную пачку к состоянию файла.
    ///
    /// Файл при сбое не меняется, поэтому ревизия ядра должна вернуться к
    /// ревизии контейнера; иначе следующая попытка получит `STALE_REVISION`.
    /// Если `commit` уже переоткрыл записанный файл, откат не выполняется.
    fn restore(&mut self, pending: PendingSave) -> Result<(), SessionError> {
        if self.opened.container.manifest.project_revision != pending.container_revision {
            return Ok(());
        }
        let project_id = ProjectId::new(self.opened.container.manifest.project_id.clone())
            .map_err(|error| SessionError::new(error.code(), error.to_string()))?;
        let project_revision = ProjectRevision::new(pending.container_revision)
            .map_err(|error| SessionError::new(error.code(), error.to_string()))?;
        self.core = ProjectCore::open(
            project_id,
            self.generation,
            project_revision,
            pending.documents,
            pending.links,
        )
        .map_err(|error| SessionError::new(error.code(), error.to_string()))?;
        self.core.set_structure_dirty(pending.structure_dirty);
        self.names = pending.names;
        Ok(())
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
            path: state.path.clone(),
            name: state.name.clone(),
            project_revision: state.project_revision,
            document_revision: state.document_revision,
            replaced,
            copy,
            backup: backup.map(|path| path.to_string_lossy().into_owned()),
            warning,
            dirty: state.dirty,
            state: state.clone(),
        };
        self.confirmation = Some(Confirmation {
            written: Some((report.clone(), self.opened.fingerprint.sha256.clone())),
            ..confirmation
        });
        Ok(report)
    }

    /// Свободный ID документа.
    ///
    /// Уникальность обеспечивает проверка реестра Core (включая документы,
    /// ещё не записанные в контейнер) и монотонный счётчик сессии, а не метка
    /// времени: коллизия приводит к следующей попытке, а не к потере действия.
    fn unique_document_id(&mut self, kind: CoreKind) -> Result<String, SessionError> {
        let prefix = if kind == CoreKind::Building { "building" } else { "board" };
        let registry: BTreeSet<String> = self
            .describe()?
            .documents
            .iter()
            .map(|meta| meta.document_id.to_string())
            .collect();
        loop {
            self.id_sequence += 1;
            let candidate = format!("{prefix}-{}-{}", self.id_namespace, self.id_sequence);
            let in_file = self
                .opened
                .container
                .manifest
                .documents
                .iter()
                .any(|record| record.id == candidate);
            if !in_file && !registry.contains(&candidate) {
                return Ok(candidate);
            }
            if self.id_sequence >= u32::MAX as u64 {
                return Err(SessionError::new(
                    "invalid-arguments",
                    "Не удалось подобрать свободный идентификатор документа.",
                ));
            }
        }
    }

    /// Переключить активный документ. Редактируются только щиты.
    pub fn select_document(&mut self, document_id: &str) -> Result<SessionState, SessionError> {
        let id = DocumentId::new(document_id.to_string())
            .map_err(|error| SessionError::new(error.code(), error.to_string()))?;
        let description = self.describe()?;
        let meta = description
            .documents
            .iter()
            .find(|meta| meta.document_id == id)
            .ok_or_else(|| SessionError::new("not-available", "Документ не найден."))?;
        if meta.kind != CoreKind::Board {
            return Err(SessionError::new(
                "invalid-arguments",
                "Редактируется только документ щита.",
            ));
        }
        self.active = Some(id);
        Ok(self.state())
    }

    /// Создать здание или щит. ID стабилен и генерируется один раз.
    pub fn create_document(
        &mut self,
        kind: CoreKind,
        title: &str,
        building_id: Option<&str>,
        project: Option<Value>,
        command_id: &str,
    ) -> Result<StructureResult, SessionError> {
        if !matches!(kind, CoreKind::Board | CoreKind::Building) {
            return Err(SessionError::new(
                "invalid-arguments",
                "Создаются только здания и щиты.",
            ));
        }
        let project_id = self.opened.container.manifest.project_id.clone();
        if let Some(building_id) = building_id {
            let building = DocumentId::new(building_id.to_string())
                .map_err(|error| SessionError::new(error.code(), error.to_string()))?;
            let description = self.describe()?;
            if !description
                .documents
                .iter()
                .any(|meta| meta.document_id == building && meta.kind == CoreKind::Building)
            {
                return Err(SessionError::new("not-available", "Здание не найдено."));
            }
        }
        let id = self.unique_document_id(kind)?;
        let document_id = DocumentId::new(id.clone())
            .map_err(|error| SessionError::new(error.code(), error.to_string()))?;
        let content = match kind {
            CoreKind::Building => json!({
                "schema": "dinproj.building",
                "schemaVersion": 1,
                "documentId": id,
                "projectId": project_id,
                "title": title,
                "storeys": [],
            }),
            CoreKind::Board => {
                let project = project.ok_or_else(|| {
                    SessionError::new("invalid-arguments", "Не передано содержимое щита.")
                })?;
                json!({
                    "schema": "dinproj.board",
                    "schemaVersion": 1,
                    "documentId": id,
                    "projectId": project_id,
                    "project": project,
                    "extensions": {},
                })
            }
            CoreKind::Points => unreachable!(),
        };
        let command = CommandId::new(command_id.to_string())
            .map_err(|error| SessionError::new(error.code(), error.to_string()))?;
        match self.core.execute_void(Command::CreateDocument {
            command_id: command,
            document_id: document_id.clone(),
            kind,
            content: content.clone(),
        }) {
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
        if kind == CoreKind::Board {
            if let Some(building_id) = building_id {
                let link = Link {
                    id: format!("building-{building_id}-{id}"),
                    kind: BUILDING_BOARD_LINK.into(),
                    from: RefTarget::Document(
                        DocumentId::new(building_id.to_string()).map_err(|error| {
                            SessionError::new(error.code(), error.to_string())
                        })?,
                    ),
                    to: RefTarget::Document(document_id.clone()),
                };
                let link_command = CommandId::new(format!("{command_id}-link"))
                    .map_err(|error| SessionError::new(error.code(), error.to_string()))?;
                match self.core.execute_void(Command::MutateLink {
                    command_id: link_command,
                    link,
                }) {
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
            }
        }
        self.names
            .insert(id.clone(), document_name(&content, &id));
        let name = document_name(&content, &id);
        let building_of = building_membership(&self.links());
        Ok(StructureResult {
            document_id: Some(id.clone()),
            document: Some(OpenedDocument {
                document_id: id.clone(),
                kind: kind_name(kind).to_string(),
                name,
                building_id: building_of.get(&id).cloned(),
                content,
            }),
            state: self.state(),
        })
    }

    /// Удалить документы и все ссылки на них. Если активный документ удалён,
    /// выбирается первый оставшийся щит.
    pub fn delete_documents(
        &mut self,
        document_ids: &[String],
        command_id: &str,
    ) -> Result<SessionState, SessionError> {
        if document_ids.is_empty() {
            return Err(SessionError::new(
                "invalid-arguments",
                "Не выбран документ для удаления.",
            ));
        }
        let ids: Vec<DocumentId> = document_ids
            .iter()
            .map(|id| {
                DocumentId::new(id.clone())
                    .map_err(|error| SessionError::new(error.code(), error.to_string()))
            })
            .collect::<Result<_, _>>()?;
        // Alpha 8: проект Щитовой не может остаться без щита. Проверка на
        // уровне операции покрывает и одиночное, и каскадное удаление списка.
        let description = self.describe()?;
        let remaining_boards = description
            .documents
            .iter()
            .filter(|meta| meta.kind == CoreKind::Board)
            .filter(|meta| !ids.iter().any(|id| id == &meta.document_id))
            .count();
        if remaining_boards == 0 {
            return Err(SessionError::new(
                "LAST_BOARD_DOCUMENT",
                "Нельзя удалить последний щит: в проекте должен остаться хотя бы один щит.",
            ));
        }
        let deleting_active = self
            .active
            .as_ref()
            .is_some_and(|active| ids.iter().any(|id| id == active));
        let command = CommandId::new(command_id.to_string())
            .map_err(|error| SessionError::new(error.code(), error.to_string()))?;
        match self.core.execute_void(Command::DeleteDocuments {
            command_id: command,
            document_ids: ids.clone(),
        }) {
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
        for id in &ids {
            self.names.remove(&id.to_string());
        }
        if deleting_active {
            let description = self.describe()?;
            self.active = description
                .documents
                .iter()
                .find(|meta| meta.kind == CoreKind::Board)
                .map(|meta| meta.document_id.clone());
        }
        Ok(self.state())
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

const BUILDING_BOARD_LINK: &str = "building-board";

fn kind_name(kind: CoreKind) -> &'static str {
    match kind {
        CoreKind::Board => "board",
        CoreKind::Building => "building",
        CoreKind::Points => "points",
    }
}

fn storage_kind(kind: CoreKind) -> din_storage::DocumentKind {
    match kind {
        CoreKind::Board => din_storage::DocumentKind::Board,
        CoreKind::Building => din_storage::DocumentKind::Building,
        CoreKind::Points => din_storage::DocumentKind::Points,
    }
}

fn document_name(content: &Value, fallback: &str) -> String {
    content
        .get("title")
        .and_then(Value::as_str)
        .or_else(|| {
            content
                .get("project")
                .and_then(|project| project.get("title"))
                .and_then(Value::as_str)
        })
        .map(str::trim)
        .filter(|name| !name.is_empty())
        .unwrap_or(fallback)
        .to_string()
}

/// Принадлежность щитов зданиям выводится из связей, а не дублируется в
/// содержимом документа.
fn building_membership(links: &[Link]) -> BTreeMap<String, String> {
    links
        .iter()
        .filter(|link| link.kind == BUILDING_BOARD_LINK)
        .filter_map(|link| match (&link.from, &link.to) {
            (RefTarget::Document(building), RefTarget::Document(board)) => {
                Some((board.to_string(), building.to_string()))
            }
            _ => None,
        })
        .collect()
}

fn links_from_json(bytes: &[u8], project_id: &ProjectId) -> Result<Vec<Link>, SessionError> {
    let value: Value = serde_json::from_slice(bytes)
        .map_err(|_| SessionError::new("DOCUMENT_SCHEMA_INVALID", "relations.json повреждён."))?;
    let relations = value
        .get("relations")
        .and_then(Value::as_array)
        .ok_or_else(|| SessionError::new("DOCUMENT_SCHEMA_INVALID", "Некорректная схема relations.json."))?;
    let mut links = Vec::with_capacity(relations.len());
    for relation in relations {
        let id = relation
            .get("id")
            .and_then(Value::as_str)
            .ok_or_else(|| SessionError::new("RELATION_INVALID", "Некорректная связь."))?;
        let kind = relation
            .get("kind")
            .and_then(Value::as_str)
            .ok_or_else(|| SessionError::new("RELATION_INVALID", "Некорректная связь."))?;
        links.push(Link {
            id: id.to_string(),
            kind: kind.to_string(),
            from: relation_target(relation.get("from"), project_id)?,
            to: relation_target(relation.get("to"), project_id)?,
        });
    }
    Ok(links)
}

fn relation_target(
    value: Option<&Value>,
    project_id: &ProjectId,
) -> Result<RefTarget, SessionError> {
    let object = value
        .and_then(Value::as_object)
        .ok_or_else(|| SessionError::new("RELATION_INVALID", "Ссылка на неизвестный документ."))?;
    let document = object
        .get("documentId")
        .and_then(Value::as_str)
        .ok_or_else(|| SessionError::new("RELATION_INVALID", "Ссылка на неизвестный документ."))?;
    let document_id = DocumentId::new(document.to_string())
        .map_err(|error| SessionError::new(error.code(), error.to_string()))?;
    let _ = project_id;
    match object.get("localId").and_then(Value::as_str) {
        Some(local) => {
            let local_id = LocalId::new(local.to_string())
                .map_err(|error| SessionError::new(error.code(), error.to_string()))?;
            Ok(RefTarget::Local {
                document_id,
                local_id,
                version: object.get("version").and_then(Value::as_u64),
            })
        }
        None => Ok(RefTarget::Document(document_id)),
    }
}

/// `relations.json` контейнера v3: только принадлежность щитов зданиям,
/// выведенная из `project.json`. Другие связи Core здесь не сохраняются.
fn building_relations(building_of: &BTreeMap<String, String>) -> Result<Vec<u8>, SessionError> {
    let relations: Vec<Value> = building_of
        .iter()
        .map(|(board, building)| {
            json!({
                "id": format!("{BUILDING_BOARD_LINK}:{building}:{board}"),
                "kind": BUILDING_BOARD_LINK,
                "from": { "documentId": building },
                "to": { "documentId": board },
            })
        })
        .collect();
    serde_json::to_vec(&json!({
        "schema": "dinproj.relations",
        "schemaVersion": 1,
        "relations": relations,
    }))
    .map_err(|error| SessionError::new("invalid-content", error.to_string()))
}

/// Пересобрать `project.json` перед записью (DINPROJ v3).
///
/// Состав документов и привязки экземпляров выводятся из записываемых
/// документов; снимки моделей, графика и ссылка на библиотеку сохраняются
/// без автоматического обновления (J2-B §10). Сохранённая привязка остаётся
/// на своей ревизии, если модель не изменилась. Отсутствующая проектная
/// запись означает контейнер v2 — он пишется без изменений.
fn reconcile_project_json(
    container: &din_storage::Container,
    documents: &[din_storage::RebuildDocument],
    names: &BTreeMap<String, String>,
    building_of: &BTreeMap<String, String>,
    provided_equipment: Option<&Value>,
) -> Result<Option<Vec<u8>>, SessionError> {
    let Some(current) = container.entries.get(din_storage::PROJECT_PATH) else {
        return Ok(None);
    };
    let mut project: Value = serde_json::from_slice(current)
        .map_err(|_| SessionError::new("PROJECT_JSON_INVALID", "project.json повреждён."))?;
    let root = project
        .as_object_mut()
        .ok_or_else(|| SessionError::new("PROJECT_SCHEMA_INVALID", "project.json не объект."))?;
    // TS строит снимки из общего каталога и передаёт реестр при сохранении:
    // новые модели получают снимок сразу, а не остаются ссылкой на каталог.
    let existing_equipment = root.get("equipment").and_then(Value::as_object).cloned();
    let supplied_equipment = provided_equipment.and_then(Value::as_object).cloned();
    let mut equipment = supplied_equipment
        .or(existing_equipment)
        .ok_or_else(|| {
            SessionError::new(
                "PROJECT_SCHEMA_INVALID",
                "Некорректный реестр оборудования проекта.",
            )
        })?;

    let mut previous: BTreeMap<String, (String, String)> = BTreeMap::new();
    if let Some(list) = equipment.get("instances").and_then(Value::as_array) {
        for binding in list {
            let (Some(document), Some(instance), Some(model), Some(revision)) = (
                binding.get("documentId").and_then(Value::as_str),
                binding.get("instanceId").and_then(Value::as_str),
                binding.get("modelId").and_then(Value::as_str),
                binding.get("modelRevision").and_then(Value::as_str),
            ) else {
                continue;
            };
            previous.insert(
                format!("{document}/{instance}"),
                (model.to_string(), revision.to_string()),
            );
        }
    }

    let previous_modules: BTreeMap<_, _> = root.get("modules").and_then(Value::as_array)
        .into_iter().flatten()
        .filter_map(|module| Some((module.get("documentId")?.as_str()?, module.as_object()?)))
        .collect();
    let previous_documents: BTreeMap<_, _> = container.manifest.documents.iter()
        .map(|document| (document.id.as_str(), document.path.as_str()))
        .collect();
    let mut modules = Vec::with_capacity(documents.len());
    let mut instances = Vec::new();
    for record in documents {
        let id = record.id.as_str();
        let kind = match record.kind {
            din_storage::DocumentKind::Board => "board",
            din_storage::DocumentKind::Building => "building",
            din_storage::DocumentKind::Points => "points",
        };
        let mut module = previous_modules.get(id).map(|previous| (*previous).clone()).unwrap_or_default();
        let name = names.get(id).map_or(id, String::as_str);
        // Старый label реестра может отличаться от title в документе.
        // Переименование обновляет label, обычное сохранение его сохраняет.
        let previous_name = module.get("name").and_then(Value::as_str);
        let keep_name = previous_name.is_some_and(|previous_name| {
            previous_name == name || previous_documents.get(id)
                .and_then(|path| container.entries.get(*path))
                .and_then(|bytes| serde_json::from_slice::<Value>(bytes).ok())
                .is_some_and(|old| document_name(&old, id) == name)
        });
        if !keep_name {
            module.insert("name".into(), json!(name));
        }
        module.insert("documentId".into(), json!(id));
        module.insert("kind".into(), json!(kind));
        module.insert("buildingId".into(), json!(building_of.get(id)));
        modules.push(Value::Object(module));
        if record.kind != din_storage::DocumentKind::Board {
            continue;
        }
        let content: Value = serde_json::from_slice(&record.bytes)
            .map_err(|_| SessionError::new("DOCUMENT_SCHEMA_INVALID", format!("Документ {id} повреждён.")))?;
        let devices = content
            .get("project")
            .and_then(|project| project.get("devices"))
            .and_then(Value::as_array)
            .ok_or_else(|| {
                SessionError::new(
                    "DOCUMENT_SCHEMA_INVALID",
                    format!("Документ щита {id} не содержит список устройств."),
                )
            })?;
        for device in devices {
            let Some(instance) = device.get("id").and_then(Value::as_str).filter(|value| !value.is_empty()) else {
                return Err(SessionError::new(
                    "DOCUMENT_SCHEMA_INVALID",
                    format!("Устройство без ID в {id}."),
                ));
            };
            let model = device.get("model").and_then(Value::as_str).filter(|value| !value.is_empty());
            let model = model.map(|model| {
                model
                    .strip_prefix("glaydino-")
                    .map(|rest| format!("visio-{rest}"))
                    .unwrap_or_else(|| model.to_string())
            });
            let Some(model) = model else {
                return Err(SessionError::new(
                    "DOCUMENT_SCHEMA_INVALID",
                    format!("Устройство {instance} без модели в {id}."),
                ));
            };
            let key = format!("{id}/{instance}");
            let revision = previous
                .get(&key)
                .filter(|(previous_model, _)| previous_model == &model)
                .map(|(_, revision)| revision.clone())
                .unwrap_or_default();
            instances.push(json!({
                "instanceId": instance,
                "documentId": id,
                "modelId": model,
                "modelRevision": revision,
                "libraryVersion": 3,
            }));
        }
    }

    root.insert("modules".into(), Value::Array(modules));
    equipment.insert("instances".into(), Value::Array(instances));
    root.insert("equipment".into(), Value::Object(equipment));
    serde_json::to_vec(&project)
        .map(Some)
        .map_err(|error| SessionError::new("invalid-content", error.to_string()))
}

/// Пространство имён новых ID в пределах сессии. Само по себе уникальность не
/// обеспечивает: коллизии отсекает проверка реестра в `CoreSession::unique_document_id`.
fn document_id_namespace() -> String {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .subsec_nanos() as u64;
    format!("{:x}{:04x}", std::process::id(), nanos & 0xffff)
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
        assert_eq!(opened.state.format, FORMAT_V3);
        assert_eq!(opened.state.project_revision, 1);
        assert_eq!(opened.document["schema"], "dinproj.board");
        assert_eq!(opened.document["project"]["title"], "Черновик");
        assert_eq!(opened.document["extensions"], json!({}));
        assert!(!session.state().dirty);
    }

    #[test]
    fn checkpoint_preserves_structure_and_leaves_live_revisions_and_source_untouched() {
        let (_dir, path) = fixture();
        let source = std::fs::read(&path).unwrap();
        let (mut session, opened) = open(&path);
        let created = session
            .create_document(CoreKind::Building, "Здание A", None, None, "checkpoint-building")
            .unwrap();
        let before = session.state();
        let mut content = opened.document;
        content["project"]["title"] = json!("Аварийная копия");
        let checkpoint = session
            .checkpoint(vec![SaveDocument { document_id: opened.document_id, content }], None)
            .unwrap();
        let verified = din_storage::verify(&checkpoint).unwrap();
        assert_eq!(verified.manifest.project_revision, before.project_revision + 1);
        assert!(verified.manifest.documents.iter().any(|record|
            Some(&record.id) == created.document_id.as_ref()));
        assert_eq!(session.state().project_revision, before.project_revision);
        assert_eq!(session.state().dirty, before.dirty);
        assert_eq!(std::fs::read(&path).unwrap(), source);
    }

    #[test]
    fn clean_save_copy_then_save_keeps_core_and_disk_in_step() {
        let (dir, path) = fixture();
        let (mut session, _) = open(&path);
        let first = session.save(vec![], None, "clean-save", SaveTarget::InPlace).unwrap();
        let destination = dir.path().join("copy.dinproj");
        let error = session.save(vec![], None, "clean-save", SaveTarget::SaveAs(destination.clone())).unwrap_err();
        assert_eq!(error.code, "command-id-reused");
        assert!(!destination.exists());
        let copy = session.save(vec![], None, "clean-copy", SaveTarget::SaveAs(destination)).unwrap();
        let latest = session.save(vec![], None, "clean-copy-save", SaveTarget::InPlace).unwrap();
        assert_eq!(copy.project_revision, first.project_revision + 1);
        assert_eq!(latest.project_revision, copy.project_revision + 1);
        assert_eq!(din_storage::open(Path::new(&latest.path)).unwrap().container.manifest.project_revision,
            session.state().project_revision);
    }

    // ALPHA8-J2-C-FIX · FIX-002: реестр оборудования проекта должен доходить до
    // редактора, а присланный TS-реестр — записываться в новую ревизию.
    #[test]
    fn open_and_save_expose_project_equipment_registry() {
        let (_dir, path) = fixture();
        let (mut session, opened) = open(&path);
        assert_eq!(opened.equipment["schema"], "din-studio-project-equipment");
        assert!(opened.equipment["models"].is_array());

        let mut content = opened.document.clone();
        content["project"]["devices"] = json!([{
            "id": "dev-1", "model": "visio-ekf-1", "x": 10, "y": 20,
            "label": "", "notes": ""
        }]);
        let registry = json!({
            "schema": "din-studio-project-equipment",
            "schemaVersion": din_storage::PROJECT_SCHEMA_VERSION,
            "models": [{
                "modelId": "visio-ekf-1",
                "revision": "0123456789abcdef",
                "article": "EKF-1",
                "name": "Автомат",
                "code": "EKF-1",
                "category": "automatic",
                "width": 17.5,
                "height": 80.0,
                "mounting": {"width": 17.5, "height": 80.0, "depth": 0.0},
                "contacts": [],
                "artwork": null
            }],
            "graphics": [],
            "instances": [{
                "instanceId": "dev-1",
                "documentId": "board-1",
                "modelId": "visio-ekf-1",
                "modelRevision": "0123456789abcdef",
            }]
        });
        let report = session
            .save(
                vec![SaveDocument { document_id: "board-1".into(), content }],
                Some(registry),
                "cmd-equipment",
                SaveTarget::InPlace,
            )
            .unwrap();
        assert_eq!(report.project_revision, 2);

        let reopened = din_storage::open(&path).unwrap();
        let project: Value = serde_json::from_slice(
            &reopened.container.entries[din_storage::PROJECT_PATH],
        )
        .unwrap();
        assert_eq!(project["equipment"]["models"][0]["modelId"], "visio-ekf-1");
        assert_eq!(
            project["equipment"]["instances"][0]["modelRevision"],
            "0123456789abcdef",
            "привязка экземпляра сохраняет ревизию из присланного реестра"
        );
    }

    #[test]
    fn multi_document_structure_round_trip() {
        let (_dir, path) = fixture();
        let (mut session, _opened) = open(&path);
        let building = session
            .create_document(CoreKind::Building, "Здание A", None, None, "cmd-building")
            .unwrap();
        let building_id = building.document_id.clone().unwrap();
        assert!(building.document.is_some(), "созданный документ возвращается редактору");
        let board = session
            .create_document(
                CoreKind::Board,
                "Щит B",
                Some(&building_id),
                Some(editor_project("Щит B")),
                "cmd-board",
            )
            .unwrap();
        let board_id = board.document_id.clone().unwrap();
        assert_eq!(session.state().documents.len(), 3);

        // Активным может быть только щит; здание — контейнер структуры.
        let state = session.select_document(&board_id).unwrap();
        assert_eq!(state.active_document_id.as_deref(), Some(board_id.as_str()));
        assert_eq!(
            session.select_document(&building_id).unwrap_err().code,
            "invalid-arguments"
        );

        // Реестр и содержимое пишутся одной ревизией проекта.
        let report = session
            .save(Vec::new(), None, "cmd-save-structure", SaveTarget::InPlace)
            .unwrap();
        assert_eq!(report.project_revision, 2);
        assert!(!report.dirty);
        assert_eq!(report.state.documents.len(), 3);

        // Повторное открытие восстанавливает документы и связи.
        let (mut session, opened) = open(&path);
        assert_eq!(opened.documents.len(), 3);
        assert_eq!(opened.state.documents.len(), 3);
        let board_doc = opened
            .documents
            .iter()
            .find(|document| document.document_id == board_id)
            .unwrap();
        assert_eq!(board_doc.building_id.as_deref(), Some(building_id.as_str()));
        assert_eq!(board_doc.content["project"]["title"], "Щит B");

        // Удаление здания сохраняет щиты и не оставляет висячих ссылок.
        let state = session
            .delete_documents(&[building_id.clone()], "cmd-delete-building")
            .unwrap();
        assert!(state.documents.iter().all(|document| document.building_id.is_none()));
        session
            .save(Vec::new(), None, "cmd-save-delete", SaveTarget::InPlace)
            .unwrap();
        let reopened = din_storage::open(&path).unwrap();
        assert_eq!(reopened.container.manifest.documents.len(), 2);
        let relations: Value = serde_json::from_slice(
            &reopened.container.entries[din_storage::RELATIONS_PATH],
        )
        .unwrap();
        assert_eq!(relations["relations"], json!([]));
    }

    /// I-01 + H-2: сбой записи не блокирует повторную попытку.
    ///
    /// «Сохранить как» в недоступный каталог даёт IO_ERROR уже после
    /// `ConfirmBatch`. Откат обязан вернуть ревизию к файлу и сохранить
    /// признак незаписанного реестра, иначе следующая попытка получила бы
    /// `STALE_REVISION` и несохранённые правки стали бы недоступны.
    #[test]
    fn failed_write_rolls_back_and_allows_retry() {
        let (_dir, path) = fixture();
        let (mut session, opened) = open(&path);
        session
            .create_document(CoreKind::Building, "Здание B", None, None, "cmd-fail-building")
            .unwrap();
        assert!(session.describe().unwrap().structure_dirty, "реестр не записан");
        let mut content = opened.document.clone();
        content["project"]["title"] = json!("После сбоя");
        let documents = || vec![SaveDocument {
            document_id: "board-1".into(),
            content: content.clone(),
        }];
        let broken = path.join("nested.dinproj");
        let error = session
            .save(documents(), None, "cmd-fail", SaveTarget::SaveAs(broken))
            .unwrap_err();
        assert_eq!(error.code, "IO_ERROR");

        let description = session.describe().unwrap();
        assert_eq!(description.project_revision.value(), 1, "ревизия вернулась к файлу");
        assert!(description.structure_dirty, "признак незаписанного реестра сохранён");
        assert_eq!(description.documents.len(), 2, "подтверждённая пачка отменена");
        assert_eq!(
            din_storage::open(&path).unwrap().container.manifest.project_revision,
            1,
            "файл при сбое не изменён"
        );

        // Повтор с тем же commandId проходит и записывает и содержимое, и реестр.
        let report = session
            .save(documents(), None, "cmd-fail", SaveTarget::InPlace)
            .unwrap();
        assert_eq!(report.project_revision, 2);
        assert!(!report.dirty);
        let reopened = din_storage::open(&path).unwrap();
        assert_eq!(reopened.container.manifest.project_revision, 2);
        assert_eq!(reopened.container.manifest.documents.len(), 2);
    }

    /// I-01: после сбоя записи «Сохранить как» остаётся доступным.
    #[test]
    fn failed_write_keeps_save_as_available() {
        let (dir, path) = fixture();
        let (mut session, opened) = open(&path);
        let mut content = opened.document.clone();
        content["project"]["title"] = json!("Копия после сбоя");
        let documents = |content: &Value| {
            vec![SaveDocument {
                document_id: "board-1".into(),
                content: content.clone(),
            }]
        };
        let broken = path.join("nested.dinproj");
        let error = session
            .save(documents(&content), None, "cmd-fail-as", SaveTarget::SaveAs(broken))
            .unwrap_err();
        assert_eq!(error.code, "IO_ERROR");

        let target = dir.path().join("copy.dinproj");
        let report = session
            .save(documents(&content), None, "cmd-fail-as", SaveTarget::SaveAs(target))
            .unwrap();
        assert!(report.copy);
        assert_eq!(report.project_revision, 2);
        let reopened = din_storage::open(Path::new(&report.path)).unwrap();
        assert_eq!(reopened.container.manifest.project_revision, 2);
    }

    /// I-02: удаление единственного щита отклоняется без частичных изменений.
    #[test]
    fn deleting_the_last_board_is_refused() {
        let (_dir, path) = fixture();
        let before = std::fs::read(&path).unwrap();
        let (mut session, _opened) = open(&path);
        let error = session
            .delete_documents(&["board-1".to_string()], "cmd-delete-last")
            .unwrap_err();
        assert_eq!(error.code, "LAST_BOARD_DOCUMENT");
        let description = session.describe().unwrap();
        assert_eq!(description.project_revision.value(), 1, "отказ без роста ревизии");
        assert!(description
            .documents
            .iter()
            .any(|meta| meta.document_id.to_string() == "board-1"));
        assert_eq!(std::fs::read(&path).unwrap(), before, "файл не изменён");
        // Правки после отказа сохраняются: щит на месте.
        let report = session
            .save(Vec::new(), None, "cmd-save-after-refusal", SaveTarget::InPlace)
            .unwrap();
        assert_eq!(report.state.documents.len(), 1);
    }

    /// I-02: каскадный набор (здание + единственный щит) отклоняется целиком.
    #[test]
    fn cascade_deletion_cannot_leave_the_project_without_board() {
        let (_dir, path) = fixture();
        let (mut session, _opened) = open(&path);
        let building = session
            .create_document(CoreKind::Building, "Здание C", None, None, "cmd-cascade-building")
            .unwrap()
            .document_id
            .unwrap();
        let error = session
            .delete_documents(&[building.clone(), "board-1".to_string()], "cmd-cascade-delete")
            .unwrap_err();
        assert_eq!(error.code, "LAST_BOARD_DOCUMENT");
        let description = session.describe().unwrap();
        assert_eq!(description.project_revision.value(), 1);
        let ids: BTreeSet<String> = description
            .documents
            .iter()
            .map(|meta| meta.document_id.to_string())
            .collect();
        assert!(ids.contains(&building), "нет частичного удаления здания");
        assert!(ids.contains("board-1"), "нет частичного удаления щита");

        // Со вторым щитом каскадный набор уже не оставляет проект без щита.
        let second = session
            .create_document(
                CoreKind::Board,
                "Щит D",
                None,
                Some(editor_project("Щит D")),
                "cmd-second-board",
            )
            .unwrap()
            .document_id
            .unwrap();
        let state = session
            .delete_documents(&[building.clone(), "board-1".to_string()], "cmd-cascade-delete-2")
            .unwrap();
        assert_eq!(state.documents.len(), 1);
        assert_eq!(state.documents[0].document_id, second);
    }

    /// I-04: быстрые создания получают разные ID без опоры на manifest.
    #[test]
    fn rapid_document_creation_gets_unique_ids() {
        let (_dir, path) = fixture();
        let (mut session, _opened) = open(&path);
        let first = session
            .create_document(
                CoreKind::Board,
                "Щит 1",
                None,
                Some(editor_project("Щит 1")),
                "cmd-rapid-1",
            )
            .unwrap()
            .document_id
            .unwrap();
        let second = session
            .create_document(
                CoreKind::Board,
                "Щит 2",
                None,
                Some(editor_project("Щит 2")),
                "cmd-rapid-2",
            )
            .unwrap()
            .document_id
            .unwrap();
        assert_ne!(first, second, "счётчик сессии различает документы");
        assert_ne!(first, "board-1");
        assert_ne!(second, "board-1");
        // Оба документа ещё не записаны: реестр Core видит их, manifest — нет.
        let manifest = din_storage::open(&path).unwrap().container.manifest;
        assert!(manifest
            .documents
            .iter()
            .all(|record| record.id != first && record.id != second));
        assert_eq!(session.state().documents.len(), 3);
    }

    #[test]
    fn confirm_and_save_replaces_own_file_and_keeps_unknown_data() {
        let (_dir, path) = fixture();
        let (mut session, opened) = open(&path);
        // Редактор присылает документ целиком: неизвестные поля сохраняются,
        // меняется только проект Щитовой.
        let mut content = opened.document.clone();
        content["project"]["title"] = json!("Изменено");
        let report = session
            .save(
                vec![SaveDocument { document_id: "board-1".into(), content }],
                None,
                "cmd-1",
                SaveTarget::InPlace,
            )
            .unwrap();
        assert!(report.replaced);
        assert!(!report.copy);
        assert!(!report.dirty);
        assert_eq!(report.project_revision, 2);

        let reopened = din_storage::open(&path).unwrap();
        assert_eq!(reopened.container.manifest.project_revision, 2);
        let content: Value = serde_json::from_slice(
            &reopened.container.entries["documents/boards/board-1/document.json"],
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
        let content = opened.document.clone();
        let documents = || vec![SaveDocument { document_id: "board-1".into(), content: content.clone() }];
        let first = session
            .save(documents(), None, "cmd-dup", SaveTarget::InPlace)
            .unwrap();
        // Повторная доставка той же команды и того же содержимого.
        let second = session
            .save(documents(), None, "cmd-dup", SaveTarget::InPlace)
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
        let mut changed = opened.document.clone();
        changed["project"]["title"] = json!("A");
        session
            .save(vec![SaveDocument { document_id: "board-1".into(), content: changed }], None, "cmd-reuse", SaveTarget::InPlace)
            .unwrap();
        let mut other = opened.document.clone();
        other["project"]["title"] = json!("B");
        let error = session
            .save(vec![SaveDocument { document_id: "board-1".into(), content: other }], None, "cmd-reuse", SaveTarget::InPlace)
            .unwrap_err();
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
            .save(
                vec![SaveDocument { document_id: "board-1".into(), content: opened.document.clone() }],
                None,
                "cmd-as",
                SaveTarget::SaveAs(occupied.clone()),
            )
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
            .save(
                vec![SaveDocument { document_id: "board-1".into(), content: opened.document.clone() }],
                None,
                "cmd-ext",
                SaveTarget::InPlace,
            )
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
        // Собираем контейнер v3 вручную тем же ZIP-писателем, что и хранилище.
        let project = serde_json::to_vec(&json!({
            "schema": "din-studio-project",
            "schemaVersion": din_storage::PROJECT_SCHEMA_VERSION,
            "projectId": "proj-transport",
            "units": "mm",
            "name": "",
            "modules": [{
                "documentId": "building-1",
                "kind": "building",
                "name": "Здание 1",
                "buildingId": null,
            }],
            "library": null,
            "equipment": {
                "schema": "din-studio-project-equipment",
                "schemaVersion": din_storage::PROJECT_SCHEMA_VERSION,
                "models": [],
                "graphics": [],
                "instances": [],
            },
            "metadata": {},
            "extensions": {},
        }))
        .unwrap();
        let relations = br#"{"schema":"dinproj.relations","schemaVersion":1,"relations":[]}"#.to_vec();
        let manifest = json!({
            "schema": "dinproj.manifest",
            "format": din_storage::FORMAT_ID,
            "manifestVersion": din_storage::MANIFEST_VERSION,
            "version": din_storage::CONTAINER_VERSION,
            "projectId": "proj-transport",
            "projectRevision": 1,
            "createdAt": "2026-12-16T00:00:00.000Z",
            "generator": "test",
            "library": null,
            "project": {
                "path": "project.json",
                "schemaVersion": din_storage::PROJECT_SCHEMA_VERSION,
                "sha256": din_storage::sha256_hex(&project),
                "size": project.len(),
            },
            "features": {"required": ["core/documents-v3", "core/project-equipment-v1", "core/relations-v1", "core/attachments-sha256-v1", "documents.building-v1"], "optional": []},
            "documents": [{
                "id": "building-1",
                "kind": "building",
                "schemaVersion": 1,
                "path": "documents/buildings/building-1/document.json",
                "sha256": din_storage::sha256_hex(&bytes),
                "size": bytes.len(),
            }],
            "attachments": [],
            "relations": {
                "path": "relations.json",
                "schemaVersion": 1,
                "sha256": din_storage::sha256_hex(&relations),
                "size": relations.len(),
            },
        });
        let manifest_bytes = serde_json::to_vec(&manifest).unwrap();
        let entries: Vec<(&str, Vec<u8>)> = vec![
            ("manifest.json", manifest_bytes),
            ("relations.json", relations),
            ("project.json", project),
            ("documents/buildings/building-1/document.json", bytes),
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
