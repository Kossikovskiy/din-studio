//! din-core — Project Core DIN Studio (пакет H).
//!
//! Автономная библиотека: не зависит от Tauri, React, DOM, WebView и файловой
//! системы. Владеет реестром документов, междокументными ссылками, ревизиями и
//! жизненным циклом проекта. **Не** хранит изменяемую предметную модель Щитовой
//! и не содержит второго Undo/Redo: accepts только подтверждённые неизменяемые
//! снимки от действующего редактора через PanelAdapter.
//!
//! Семантика идентификаторов, ревизий, дедупликации commandId и результатов
//! операций сохраняет согласованный контракт пакета B (`src/adapter/contract.ts`).

use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet};

// ---------------------------------------------------------------------------
// Идентификаторы и ревизии
// ---------------------------------------------------------------------------

/// Стабильный ID из проверенного алфавита (совпадает с правилом путей DINPROJ v2).
fn valid_id(value: &str) -> bool {
    let mut chars = value.chars();
    match chars.next() {
        Some(first) if first.is_ascii_alphanumeric() => {}
        _ => return false,
    }
    let len = value.len();
    len <= 64 && chars.all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

macro_rules! string_id {
    ($name:ident) => {
        #[derive(Clone, PartialEq, Eq, Hash, PartialOrd, Ord, Debug, Serialize, Deserialize)]
        #[serde(try_from = "String", into = "String")]
        pub struct $name(String);

        impl $name {
            pub fn new(value: impl Into<String>) -> Result<Self, CoreError> {
                let value = value.into();
                if !valid_id(&value) {
                    return Err(CoreError::InvalidId(value));
                }
                Ok(Self(value))
            }
            pub fn as_str(&self) -> &str {
                &self.0
            }
        }
        impl TryFrom<String> for $name {
            type Error = CoreError;
            fn try_from(value: String) -> Result<Self, Self::Error> {
                Self::new(value)
            }
        }
        impl From<$name> for String {
            fn from(value: $name) -> Self {
                value.0
            }
        }
        impl std::fmt::Display for $name {
            fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
                f.write_str(&self.0)
            }
        }
    };
}

string_id!(ProjectId);
string_id!(DocumentId);
string_id!(CommandId);

/// Локальный ID объекта внутри документа. Дубли в разных документах допустимы.
#[derive(Clone, PartialEq, Eq, Hash, PartialOrd, Ord, Debug, Serialize, Deserialize)]
#[serde(try_from = "String", into = "String")]
pub struct LocalId(String);

impl LocalId {
    pub fn new(value: impl Into<String>) -> Result<Self, CoreError> {
        let value = value.into();
        if value.is_empty() || value.len() > 100 {
            return Err(CoreError::InvalidId(value));
        }
        Ok(Self(value))
    }
    pub fn as_str(&self) -> &str {
        &self.0
    }
}
impl TryFrom<String> for LocalId {
    type Error = CoreError;
    fn try_from(value: String) -> Result<Self, Self::Error> {
        Self::new(value)
    }
}
impl From<LocalId> for String {
    fn from(value: LocalId) -> Self {
        value.0
    }
}
impl std::fmt::Display for LocalId {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

macro_rules! revision_type {
    ($name:ident) => {
        #[derive(Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Debug, Serialize, Deserialize)]
        #[serde(transparent)]
        pub struct $name(u64);

        impl $name {
            /// Ревизия начинается с 1 (0 — некорректна).
            pub fn new(value: u64) -> Result<Self, CoreError> {
                if value == 0 {
                    Err(CoreError::InvalidRevision(value))
                } else {
                    Ok(Self(value))
                }
            }
            pub fn value(self) -> u64 {
                self.0
            }
            pub fn next(self) -> Self {
                Self(self.0 + 1)
            }
        }
        impl TryFrom<u64> for $name {
            type Error = CoreError;
            fn try_from(value: u64) -> Result<Self, Self::Error> {
                Self::new(value)
            }
        }
        impl std::fmt::Display for $name {
            fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
                write!(f, "{}", self.0)
            }
        }
    };
}

revision_type!(ProjectRevision);
revision_type!(DocumentRevision);

/// Поколение загрузки проекта (`src/session.ts`): растёт при смене проекта.
/// Нулевое значение корректно — initial generation в сессии.
#[derive(Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Debug, Serialize, Deserialize)]
#[serde(transparent)]
pub struct Generation(u64);

impl Generation {
    pub fn new(value: u64) -> Self {
        Self(value)
    }
    pub fn value(self) -> u64 {
        self.0
    }
    pub fn next(self) -> Self {
        Self(self.0 + 1)
    }
}

// ---------------------------------------------------------------------------
// Реестр документов, ссылки, объекты
// ---------------------------------------------------------------------------

/// `Board` соответствует документу Щитовой (`panel` в контракте пакета B).
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DocumentKind {
    Board,
    Building,
    Points,
}

#[derive(Clone, PartialEq, Eq, Hash, Debug, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ObjectKind {
    Device,
    Wire,
    Mount,
}

/// Ключ объекта: projectId + documentId + kind + localId. Глобальные коллизии
/// локальных ID исключены составным ключом (семантика контракта B).
#[derive(Clone, PartialEq, Eq, Hash, Debug, Serialize, Deserialize)]
pub struct ObjectRef {
    pub project_id: ProjectId,
    pub document_id: DocumentId,
    pub kind: ObjectKind,
    pub local_id: LocalId,
}

/// Конец ссылки: документ целиком или конкретный объект внутри документа.
#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RefTarget {
    Document(DocumentId),
    Object(ObjectRef),
    /// Ссылка на объект без kind: формат `relations.json` хранит только
    /// `documentId` + `localId` (+ версию). Kind не выдумывается.
    Local {
        document_id: DocumentId,
        local_id: LocalId,
        version: Option<u64>,
    },
}

impl RefTarget {
    fn document_id(&self) -> &DocumentId {
        match self {
            RefTarget::Document(id) => id,
            RefTarget::Object(reference) => &reference.document_id,
            RefTarget::Local { document_id, .. } => document_id,
        }
    }
}

/// Междокументная ссылка, загруженная из `relations.json`.
#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
pub struct Link {
    pub id: String,
    pub kind: String,
    pub from: RefTarget,
    pub to: RefTarget,
}

#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
pub struct DocumentMeta {
    pub document_id: DocumentId,
    pub kind: DocumentKind,
    pub document_revision: DocumentRevision,
}

// ---------------------------------------------------------------------------
// Ошибки и результаты
// ---------------------------------------------------------------------------

#[derive(Clone, PartialEq, Eq, Debug)]
pub enum CoreError {
    InvalidId(String),
    InvalidRevision(u64),
    NotOpen,
    AlreadyOpen,
    DocumentNotFound(DocumentId),
    StaleRevision {
        expected: u64,
        current: u64,
    },
    StaleGeneration {
        expected: u64,
        current: u64,
    },
    WrongDocument,
    CrossDocumentForbidden,
    CommandIdReused,
    DedupWindowExhausted,
    InvalidContent,
    InvalidTransition,
}

impl CoreError {
    /// Стабильный код, совместимый с `AdapterErrorCode` контракта B.
    pub fn code(&self) -> &'static str {
        match self {
            CoreError::InvalidId(_) | CoreError::InvalidContent => "invalid-arguments",
            CoreError::InvalidRevision(_) => "invalid-arguments",
            CoreError::NotOpen | CoreError::DocumentNotFound(_) => "not-available",
            CoreError::AlreadyOpen | CoreError::InvalidTransition => "forbidden",
            CoreError::StaleRevision { .. } => "stale-revision",
            CoreError::StaleGeneration { .. } => "stale-generation",
            CoreError::WrongDocument => "wrong-document",
            CoreError::CrossDocumentForbidden => "forbidden",
            CoreError::CommandIdReused => "command-id-reused",
            CoreError::DedupWindowExhausted => "dedup-window-exhausted",
        }
    }
    pub fn retryable(&self) -> bool {
        matches!(
            self,
            CoreError::StaleRevision { .. }
                | CoreError::StaleGeneration { .. }
                | CoreError::NotOpen
                | CoreError::DocumentNotFound(_)
        )
    }
}

impl std::fmt::Display for CoreError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}: {:?}", self.code(), self)
    }
}

impl std::error::Error for CoreError {}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum RejectStatus {
    Unavailable,
    Forbidden,
    Cancelled,
    Conflict,
}

#[derive(Clone, Debug)]
pub struct Applied<T> {
    pub value: T,
    pub project_revision: ProjectRevision,
    pub document_revision: DocumentRevision,
    /// События публикуются только после фактической фиксации изменений.
    pub events: Vec<Event>,
}

#[derive(Clone, Debug)]
pub enum CommandOutcome<T> {
    Applied(Applied<T>),
    Rejected {
        status: RejectStatus,
        error: CoreError,
        current_revision: Option<ProjectRevision>,
    },
}

impl<T> CommandOutcome<T> {
    fn reject(status: RejectStatus, error: CoreError, current: Option<ProjectRevision>) -> Self {
        CommandOutcome::Rejected {
            status,
            error,
            current_revision: current,
        }
    }
}

/// Событие после фиксации. Повторная доставка команды событий не порождает.
#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Event {
    ProjectOpened {
        project_id: ProjectId,
        generation: Generation,
        project_revision: ProjectRevision,
    },
    DocumentCommitted {
        document_id: DocumentId,
        command_id: CommandId,
        document_revision: DocumentRevision,
        project_revision: ProjectRevision,
    },
    GenerationSwitched {
        generation: Generation,
    },
    ProjectClosed {
        project_id: ProjectId,
    },
}

// ---------------------------------------------------------------------------
// Состояние открытого проекта
// ---------------------------------------------------------------------------

#[derive(Clone, Debug)]
struct DocumentState {
    kind: DocumentKind,
    revision: DocumentRevision,
    /// Последняя подтверждённая неизменяемая редакция документа. Не является
    /// второй изменяемой моделью: владелец содержимого — действующий редактор.
    content: serde_json::Value,
}

#[derive(Clone, Debug)]
struct OpenProject {
    project_id: ProjectId,
    generation: Generation,
    project_revision: ProjectRevision,
    documents: BTreeMap<DocumentId, DocumentState>,
    links: Vec<Link>,
    /// Ревизия, подтверждённая как сохранённая. Отличается от текущей, если
    /// после старта сохранения пришла новая ревизия (защита от R-03).
    last_saved_revision: ProjectRevision,
    /// Реестр/связи изменены, но ещё не записаны в контейнер. Не повышает
    /// ревизию: одна запись файла соответствует ровно одному шагу ревизии.
    structure_dirty: bool,
}

#[derive(Clone, Debug)]
struct CommandRecord {
    fingerprint: String,
    document_revision: DocumentRevision,
    project_revision: ProjectRevision,
}

const DEDUP_LIMIT: usize = 100_000;

/// Project Core: владелец реестра, ссылок и глобальных ревизий.
#[derive(Clone, Debug)]
pub struct ProjectCore {
    open: Option<OpenProject>,
    commands: HashMap<CommandId, CommandRecord>,
}

/// Снимок документа для передачи обратно в редактор/хранилище.
#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
pub struct DocumentSnapshot {
    pub project_id: ProjectId,
    pub document_id: DocumentId,
    pub kind: DocumentKind,
    pub generation: Generation,
    pub project_revision: ProjectRevision,
    pub document_revision: DocumentRevision,
    /// Независимая копия неизменяемых данных (глубокая — через serde_json).
    pub content: serde_json::Value,
}

/// Токен для проверки актуальности сохранения (R-03 / G-01).
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct SaveGuard {
    pub project_revision: ProjectRevision,
    pub document_revision: DocumentRevision,
    /// На момент выдачи токена в реестре были несохранённые структурные
    /// изменения. Токен перестаёт быть актуальным, если это состояние изменилось.
    pub structure_dirty: bool,
}

#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
pub struct ProjectDescription {
    pub project_id: ProjectId,
    pub generation: Generation,
    pub project_revision: ProjectRevision,
    pub documents: Vec<DocumentMeta>,
    pub link_count: usize,
    pub dirty: bool,
    pub structure_dirty: bool,
}

// ---------------------------------------------------------------------------
// Типизированные запросы и команды
// ---------------------------------------------------------------------------

#[derive(Clone, Debug)]
pub enum Query {
    Describe,
    ListDocuments,
    Snapshot(DocumentId),
    Links,
    SaveGuard(DocumentId),
}

#[derive(Clone, Debug)]
pub enum QueryResult {
    Description(ProjectDescription),
    Documents(Vec<DocumentMeta>),
    Snapshot(DocumentSnapshot),
    Links(Vec<Link>),
    SaveGuard(SaveGuard),
    Unavailable(CoreError),
}

#[derive(Clone, Debug)]
pub enum Command {
    /// Подтвердить неизменяемый снимок, доставленный существующим редактором.
    ConfirmSnapshot {
        command_id: CommandId,
        document_id: DocumentId,
        generation: Generation,
        expected_revision: DocumentRevision,
        content: serde_json::Value,
    },
    /// Подтвердить несколько документов одной транзакцией: одна ревизия
    /// проекта на всю пачку, все проверки до мутации.
    ConfirmBatch {
        command_id: CommandId,
        generation: Generation,
        documents: Vec<(DocumentId, DocumentRevision, serde_json::Value)>,
    },
    /// Зарегистрировать новый документ (здание или щит) без записи файла.
    CreateDocument {
        command_id: CommandId,
        document_id: DocumentId,
        kind: DocumentKind,
        content: serde_json::Value,
    },
    /// Удалить документы и все ссылки на них. Ревизия не меняется до записи.
    DeleteDocuments {
        command_id: CommandId,
        document_ids: Vec<DocumentId>,
    },
    /// Вставить или обновить междокументную связь по её ID.
    MutateLink {
        command_id: CommandId,
        link: Link,
    },
    /// Удалить связь по ID (идемпотентно).
    RemoveLink {
        command_id: CommandId,
        link_id: String,
    },
    /// Смена поколения при переключении проекта в сессии.
    SwitchGeneration {
        command_id: CommandId,
        generation: Generation,
    },
    /// Закрыть проект.
    Close {
        command_id: CommandId,
    },
}

// ---------------------------------------------------------------------------
// Реализация
// ---------------------------------------------------------------------------

impl ProjectCore {
    /// Открыть проект. Реестр, ссылки и ревизии приходят из проверенного v2-контейнера.
    pub fn open(
        project_id: ProjectId,
        generation: Generation,
        project_revision: ProjectRevision,
        documents: Vec<(DocumentId, DocumentKind, DocumentRevision, serde_json::Value)>,
        links: Vec<Link>,
    ) -> Result<Self, CoreError> {
        let mut map = BTreeMap::new();
        for (id, kind, revision, content) in documents {
            if map.contains_key(&id) {
                return Err(CoreError::InvalidId(id.to_string()));
            }
            map.insert(
                id,
                DocumentState {
                    kind,
                    revision,
                    content,
                },
            );
        }
        for link in &links {
            if !map.contains_key(link.from.document_id()) || !map.contains_key(link.to.document_id()) {
                return Err(CoreError::InvalidContent);
            }
        }
        Ok(Self {
            open: Some(OpenProject {
                last_saved_revision: project_revision,
                project_id,
                generation,
                project_revision,
                documents: map,
                links,
                structure_dirty: false,
            }),
            commands: HashMap::new(),
        })
    }

    pub fn is_open(&self) -> bool {
        self.open.is_some()
    }

    pub fn project_id(&self) -> Option<&ProjectId> {
        self.open.as_ref().map(|s| &s.project_id)
    }

    pub fn query(&self, query: Query) -> QueryResult {
        let Some(state) = &self.open else {
            return QueryResult::Unavailable(CoreError::NotOpen);
        };
        match query {
            Query::Describe => QueryResult::Description(ProjectDescription {
                project_id: state.project_id.clone(),
                generation: state.generation,
                project_revision: state.project_revision,
                documents: state
                    .documents
                    .iter()
                    .map(|(id, doc)| DocumentMeta {
                        document_id: id.clone(),
                        kind: doc.kind,
                        document_revision: doc.revision,
                    })
                    .collect(),
                link_count: state.links.len(),
                dirty: state.project_revision != state.last_saved_revision
                    || state.structure_dirty,
                structure_dirty: state.structure_dirty,
            }),
            Query::ListDocuments => QueryResult::Documents(
                state
                    .documents
                    .iter()
                    .map(|(id, doc)| DocumentMeta {
                        document_id: id.clone(),
                        kind: doc.kind,
                        document_revision: doc.revision,
                    })
                    .collect(),
            ),
            Query::Snapshot(id) => match state.documents.get(&id) {
                Some(doc) => QueryResult::Snapshot(DocumentSnapshot {
                    project_id: state.project_id.clone(),
                    document_id: id,
                    kind: doc.kind,
                    generation: state.generation,
                    project_revision: state.project_revision,
                    document_revision: doc.revision,
                    content: doc.content.clone(),
                }),
                None => QueryResult::Unavailable(CoreError::DocumentNotFound(id)),
            },
            Query::Links => QueryResult::Links(state.links.clone()),
            Query::SaveGuard(id) => match state.documents.get(&id) {
                Some(doc) => QueryResult::SaveGuard(SaveGuard {
                    project_revision: state.project_revision,
                    document_revision: doc.revision,
                    structure_dirty: state.structure_dirty,
                }),
                None => QueryResult::Unavailable(CoreError::DocumentNotFound(id)),
            },
        }
    }

    /// Выполнить типизированную команду. Все проверки выполняются до мутации;
    /// при отказе состояние остаётся прежним (откат без частичных изменений).
    pub fn execute<T>(&mut self, command: Command, apply: impl FnOnce(Command) -> T) -> CommandOutcome<T> {
        let current = self.open.as_ref().map(|s| s.project_revision);
        if self.open.is_none() {
            return CommandOutcome::reject(RejectStatus::Unavailable, CoreError::NotOpen, None);
        }

        // Дедупликация: повтор с тем же commandId и тем же содержимым возвращает
        // сохранённый результат без повторной мутации и без новых событий.
        let replay_id = command_id_of(&command).clone();
        if let Some(record) = self.commands.get(&replay_id) {
            if record.fingerprint != command_fingerprint(&command) {
                return CommandOutcome::reject(
                    RejectStatus::Conflict,
                    CoreError::CommandIdReused,
                    current,
                );
            }
            return CommandOutcome::Applied(Applied {
                value: apply(command),
                project_revision: record.project_revision,
                document_revision: record.document_revision,
                events: Vec::new(),
            });
        }
        if self.commands.len() >= DEDUP_LIMIT {
            return CommandOutcome::reject(
                RejectStatus::Forbidden,
                CoreError::DedupWindowExhausted,
                current,
            );
        }

        match command {
            Command::ConfirmSnapshot {
                command_id,
                document_id,
                generation,
                expected_revision,
                content,
            } => {
                let state = self.open.as_ref().unwrap();
                if generation != state.generation {
                    return CommandOutcome::reject(
                        RejectStatus::Conflict,
                        CoreError::StaleGeneration {
                            expected: generation.value(),
                            current: state.generation.value(),
                        },
                        current,
                    );
                }
                let Some(doc) = state.documents.get(&document_id) else {
                    return CommandOutcome::reject(
                        RejectStatus::Forbidden,
                        CoreError::DocumentNotFound(document_id.clone()),
                        current,
                    );
                };
                if expected_revision != doc.revision {
                    return CommandOutcome::reject(
                        RejectStatus::Conflict,
                        CoreError::StaleRevision {
                            expected: expected_revision.value(),
                            current: doc.revision.value(),
                        },
                        current,
                    );
                }
                let fingerprint = confirm_fingerprint(&document_id, generation, expected_revision, &content);

                // Копируем состояние и мутируем копию: при любой ошибке ниже
                // оригинал остаётся нетронутым.
                let mut next = self.open.clone().unwrap();
                let new_doc_revision = doc.revision.next();
                let new_project_revision = next.project_revision.next();
                {
                    let target = next.documents.get_mut(&document_id).unwrap();
                    target.content = content.clone();
                    target.revision = new_doc_revision;
                }
                next.project_revision = new_project_revision;
                let value = apply(Command::ConfirmSnapshot {
                    command_id: command_id.clone(),
                    document_id: document_id.clone(),
                    generation,
                    expected_revision,
                    content,
                });
                let event = Event::DocumentCommitted {
                    document_id: document_id.clone(),
                    command_id: command_id.clone(),
                    document_revision: new_doc_revision,
                    project_revision: new_project_revision,
                };
                self.commands.insert(
                    command_id,
                    CommandRecord {
                        fingerprint,
                        document_revision: new_doc_revision,
                        project_revision: new_project_revision,
                    },
                );
                self.open = Some(next);
                CommandOutcome::Applied(Applied {
                    value,
                    project_revision: new_project_revision,
                    document_revision: new_doc_revision,
                    events: vec![event],
                })
            }
            Command::ConfirmBatch {
                command_id,
                generation,
                documents,
            } => {
                let state = self.open.as_ref().unwrap();
                if generation != state.generation {
                    return CommandOutcome::reject(
                        RejectStatus::Conflict,
                        CoreError::StaleGeneration {
                            expected: generation.value(),
                            current: state.generation.value(),
                        },
                        current,
                    );
                }
                let mut seen = HashSet::new();
                for (id, revision, _) in &documents {
                    if !seen.insert(id) {
                        return CommandOutcome::reject(
                            RejectStatus::Forbidden,
                            CoreError::InvalidContent,
                            current,
                        );
                    }
                    let Some(doc) = state.documents.get(id) else {
                        return CommandOutcome::reject(
                            RejectStatus::Forbidden,
                            CoreError::DocumentNotFound(id.clone()),
                            current,
                        );
                    };
                    if revision != &doc.revision {
                        return CommandOutcome::reject(
                            RejectStatus::Conflict,
                            CoreError::StaleRevision {
                                expected: revision.value(),
                                current: doc.revision.value(),
                            },
                            current,
                        );
                    }
                }

                let fingerprint = batch_fingerprint(generation, &documents);
                let mut next = self.open.clone().unwrap();
                let new_project_revision = next.project_revision.next();
                let mut events = Vec::with_capacity(documents.len());
                let mut max_document_revision = max_document_revision(&next);
                for (id, _, content) in &documents {
                    let target = next.documents.get_mut(id).unwrap();
                    target.content = content.clone();
                    target.revision = target.revision.next();
                    max_document_revision = max_document_revision.max(target.revision);
                    events.push(Event::DocumentCommitted {
                        document_id: id.clone(),
                        command_id: command_id.clone(),
                        document_revision: target.revision,
                        project_revision: new_project_revision,
                    });
                }
                next.project_revision = new_project_revision;
                // Запись файла фиксирует и реестр, и содержимое: структурный
                // признак сбрасывается только вместе с ревизией.
                next.structure_dirty = false;
                let value = apply(Command::ConfirmBatch {
                    command_id: command_id.clone(),
                    generation,
                    documents,
                });
                self.commands.insert(
                    command_id,
                    CommandRecord {
                        fingerprint,
                        document_revision: max_document_revision,
                        project_revision: new_project_revision,
                    },
                );
                self.open = Some(next);
                CommandOutcome::Applied(Applied {
                    value,
                    project_revision: new_project_revision,
                    document_revision: max_document_revision,
                    events,
                })
            }
            Command::CreateDocument {
                command_id,
                document_id,
                kind,
                content,
            } => {
                if !content.is_object() {
                    return CommandOutcome::reject(
                        RejectStatus::Forbidden,
                        CoreError::InvalidContent,
                        current,
                    );
                }
                let state = self.open.as_ref().unwrap();
                if state.documents.contains_key(&document_id) {
                    return CommandOutcome::reject(
                        RejectStatus::Forbidden,
                        CoreError::InvalidId(document_id.to_string()),
                        current,
                    );
                }
                let fingerprint = format!(
                    "create|{}|{:?}|{}",
                    document_id,
                    kind,
                    serde_json::to_string(&content).unwrap_or_default()
                );
                let mut next = self.open.clone().unwrap();
                next.documents.insert(
                    document_id.clone(),
                    DocumentState {
                        kind,
                        revision: DocumentRevision::new(1).unwrap(),
                        content: content.clone(),
                    },
                );
                next.structure_dirty = true;
                let value = apply(Command::CreateDocument {
                    command_id: command_id.clone(),
                    document_id,
                    kind,
                    content,
                });
                let revision = max_document_revision(&next);
                self.commands.insert(
                    command_id,
                    CommandRecord {
                        fingerprint,
                        document_revision: revision,
                        project_revision: current.unwrap(),
                    },
                );
                self.open = Some(next);
                CommandOutcome::Applied(Applied {
                    value,
                    project_revision: current.unwrap(),
                    document_revision: revision,
                    events: Vec::new(),
                })
            }
            Command::DeleteDocuments {
                command_id,
                document_ids,
            } => {
                if document_ids.is_empty() {
                    return CommandOutcome::reject(
                        RejectStatus::Forbidden,
                        CoreError::InvalidContent,
                        current,
                    );
                }
                let state = self.open.as_ref().unwrap();
                let mut unique = HashSet::new();
                for id in &document_ids {
                    if !unique.insert(id) || !state.documents.contains_key(id) {
                        return CommandOutcome::reject(
                            RejectStatus::Forbidden,
                            CoreError::DocumentNotFound(id.clone()),
                            current,
                        );
                    }
                }
                let fingerprint = format!(
                    "delete|{}",
                    document_ids.iter().map(ToString::to_string).collect::<Vec<_>>().join("|")
                );
                let mut next = self.open.clone().unwrap();
                for id in &document_ids {
                    next.documents.remove(id);
                }
                // Ссылки на удалённые документы не остаются висячими.
                next.links.retain(|link| {
                    !document_ids.iter().any(|id| {
                        link.from.document_id() == id || link.to.document_id() == id
                    })
                });
                next.structure_dirty = true;
                let value = apply(Command::DeleteDocuments {
                    command_id: command_id.clone(),
                    document_ids,
                });
                let revision = max_document_revision(&next);
                self.commands.insert(
                    command_id,
                    CommandRecord {
                        fingerprint,
                        document_revision: revision,
                        project_revision: current.unwrap(),
                    },
                );
                self.open = Some(next);
                CommandOutcome::Applied(Applied {
                    value,
                    project_revision: current.unwrap(),
                    document_revision: revision,
                    events: Vec::new(),
                })
            }
            Command::MutateLink { command_id, link } => {
                if link.id.is_empty() {
                    return CommandOutcome::reject(
                        RejectStatus::Forbidden,
                        CoreError::InvalidContent,
                        current,
                    );
                }
                let state = self.open.as_ref().unwrap();
                if !state.documents.contains_key(link.from.document_id())
                    || !state.documents.contains_key(link.to.document_id())
                {
                    return CommandOutcome::reject(
                        RejectStatus::Forbidden,
                        CoreError::InvalidContent,
                        current,
                    );
                }
                let fingerprint = format!("link|{link:?}");
                let mut next = self.open.clone().unwrap();
                next.links.retain(|existing| existing.id != link.id);
                next.links.push(link.clone());
                next.structure_dirty = true;
                let value = apply(Command::MutateLink {
                    command_id: command_id.clone(),
                    link,
                });
                let revision = max_document_revision(&next);
                self.commands.insert(
                    command_id,
                    CommandRecord {
                        fingerprint,
                        document_revision: revision,
                        project_revision: current.unwrap(),
                    },
                );
                self.open = Some(next);
                CommandOutcome::Applied(Applied {
                    value,
                    project_revision: current.unwrap(),
                    document_revision: revision,
                    events: Vec::new(),
                })
            }
            Command::RemoveLink { command_id, link_id } => {
                let fingerprint = format!("unlink|{link_id}");
                let mut next = self.open.clone().unwrap();
                next.links.retain(|existing| existing.id != link_id);
                next.structure_dirty = true;
                let value = apply(Command::RemoveLink {
                    command_id: command_id.clone(),
                    link_id,
                });
                let revision = max_document_revision(&next);
                self.commands.insert(
                    command_id,
                    CommandRecord {
                        fingerprint,
                        document_revision: revision,
                        project_revision: current.unwrap(),
                    },
                );
                self.open = Some(next);
                CommandOutcome::Applied(Applied {
                    value,
                    project_revision: current.unwrap(),
                    document_revision: revision,
                    events: Vec::new(),
                })
            }
            Command::SwitchGeneration {
                command_id,
                generation,
            } => {
                let state = self.open.as_ref().unwrap();
                if generation <= state.generation {
                    return CommandOutcome::reject(
                        RejectStatus::Conflict,
                        CoreError::StaleGeneration {
                            expected: generation.value(),
                            current: state.generation.value(),
                        },
                        current,
                    );
                }
                let fingerprint = format!("generation|{}", generation.value());
                let mut next = self.open.clone().unwrap();
                next.generation = generation;
                let value = apply(Command::SwitchGeneration {
                    command_id: command_id.clone(),
                    generation,
                });
                let revision = max_document_revision(&next);
                self.commands.insert(
                    command_id,
                    CommandRecord {
                        fingerprint,
                        document_revision: revision,
                        project_revision: current.unwrap(),
                    },
                );
                self.open = Some(next);
                CommandOutcome::Applied(Applied {
                    value,
                    project_revision: current.unwrap(),
                    document_revision: revision,
                    events: vec![Event::GenerationSwitched { generation }],
                })
            }
            Command::Close { command_id } => {
                let state = self.open.clone().unwrap();
                let value = apply(Command::Close {
                    command_id: command_id.clone(),
                });
                let revision = max_document_revision(&state);
                self.commands.insert(
                    command_id,
                    CommandRecord {
                        fingerprint: "close".into(),
                        document_revision: revision,
                        project_revision: state.project_revision,
                    },
                );
                self.open = None;
                CommandOutcome::Applied(Applied {
                    value,
                    project_revision: state.project_revision,
                    document_revision: revision,
                    events: vec![Event::ProjectClosed {
                        project_id: state.project_id,
                    }],
                })
            }
        }
    }

    /// Удобный вариант `execute` для команд, не возвращающих значение.
    pub fn execute_void(&mut self, command: Command) -> CommandOutcome<()> {
        self.execute(command, |_| ())
    }

    /// True, пока токен сохранения описывает ту же ревизию, что и сейчас в ядре.
    pub fn is_save_current(&self, guard: SaveGuard) -> bool {
        match &self.open {
            Some(state) => {
                state.project_revision == guard.project_revision
                    && state.structure_dirty == guard.structure_dirty
                    && state
                        .documents
                        .values()
                        .all(|d| d.revision <= guard.document_revision)
            }
            None => false,
        }
    }

    /// Пометить ревизию сохранённой. При появлении N+1 dirty не сбрасывается.
    pub fn mark_saved(&mut self, guard: SaveGuard) -> bool {
        if !self.is_save_current(guard) {
            return false;
        }
        if let Some(state) = &mut self.open {
            state.last_saved_revision = guard.project_revision;
            state.structure_dirty = false;
            return true;
        }
        false
    }

    /// Восстановить признак «реестр не записан в файл».
    ///
    /// Нужен транспорту при откате после неудачной записи: подтверждённая пачка
    /// возвращается к состоянию файла, а незаписанные структурные изменения
    /// снова должны считаться несохранёнными. Ревизии и содержимое при этом
    /// задаёт `ProjectCore::open`, а не этот флаг.
    pub fn set_structure_dirty(&mut self, dirty: bool) {
        if let Some(state) = &mut self.open {
            state.structure_dirty = dirty;
        }
    }
}

fn command_id_of(command: &Command) -> &CommandId {
    match command {
        Command::ConfirmSnapshot { command_id, .. }
        | Command::ConfirmBatch { command_id, .. }
        | Command::CreateDocument { command_id, .. }
        | Command::DeleteDocuments { command_id, .. }
        | Command::MutateLink { command_id, .. }
        | Command::RemoveLink { command_id, .. }
        | Command::SwitchGeneration { command_id, .. }
        | Command::Close { command_id } => command_id,
    }
}

fn command_fingerprint(command: &Command) -> String {
    match command {
        Command::ConfirmSnapshot {
            document_id,
            generation,
            expected_revision,
            content,
            ..
        } => confirm_fingerprint(document_id, *generation, *expected_revision, content),
        Command::ConfirmBatch {
            generation,
            documents,
            ..
        } => batch_fingerprint(*generation, documents),
        Command::CreateDocument {
            document_id,
            kind,
            content,
            ..
        } => format!(
            "create|{}|{:?}|{}",
            document_id,
            kind,
            serde_json::to_string(content).unwrap_or_default()
        ),
        Command::DeleteDocuments { document_ids, .. } => format!(
            "delete|{}",
            document_ids.iter().map(ToString::to_string).collect::<Vec<_>>().join("|")
        ),
        Command::MutateLink { link, .. } => format!("link|{link:?}"),
        Command::RemoveLink { link_id, .. } => format!("unlink|{link_id}"),
        Command::SwitchGeneration { generation, .. } => {
            format!("generation|{}", generation.value())
        }
        Command::Close { .. } => "close".into(),
    }
}

fn batch_fingerprint(
    generation: Generation,
    documents: &[(DocumentId, DocumentRevision, serde_json::Value)],
) -> String {
    let parts: Vec<String> = documents
        .iter()
        .map(|(id, revision, content)| {
            format!(
                "{}:{}:{}",
                id,
                revision.value(),
                serde_json::to_string(content).unwrap_or_default()
            )
        })
        .collect();
    format!("batch|{}|{}", generation.value(), parts.join("|"))
}

fn max_document_revision(state: &OpenProject) -> DocumentRevision {
    state
        .documents
        .values()
        .map(|document| document.revision)
        .max()
        .unwrap_or(DocumentRevision::new(1).unwrap())
}

fn confirm_fingerprint(
    document_id: &DocumentId,
    generation: Generation,
    expected_revision: DocumentRevision,
    content: &serde_json::Value,
) -> String {
    format!(
        "{}|{}|{}|{}",
        document_id,
        generation.value(),
        expected_revision.value(),
        serde_json::to_string(content).unwrap_or_default()
    )
}

// ---------------------------------------------------------------------------
// Тесты (headless, без GUI и ФС)
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn core() -> ProjectCore {
        ProjectCore::open(
            ProjectId::new("proj-fixture-a").unwrap(),
            Generation::new(1),
            ProjectRevision::new(1).unwrap(),
            vec![(
                DocumentId::new("board-a").unwrap(),
                DocumentKind::Board,
                DocumentRevision::new(1).unwrap(),
                json!({"devices": [], "wires": []}),
            )],
            vec![],
        )
        .unwrap()
    }

    fn snapshot(core: &ProjectCore) -> DocumentSnapshot {
        match core.query(Query::Snapshot(DocumentId::new("board-a").unwrap())) {
            QueryResult::Snapshot(s) => s,
            other => panic!("unexpected: {other:?}"),
        }
    }

    #[test]
    fn identifiers_and_revisions_are_validated() {
        assert!(ProjectId::new("proj-fixture-a").is_ok());
        assert!(ProjectId::new("../bad").is_err());
        assert!(ProjectId::new("").is_err());
        assert!(ProjectId::new("я").is_err());
        assert!(CommandId::new("cmd-1").is_ok());
        assert!(ProjectRevision::new(0).is_err());
        assert_eq!(ProjectRevision::new(3).unwrap().next().value(), 4);
    }

    #[test]
    fn object_ref_scopes_local_id_by_document() {
        let a = ObjectRef {
            project_id: ProjectId::new("p1").unwrap(),
            document_id: DocumentId::new("board-a").unwrap(),
            kind: ObjectKind::Device,
            local_id: LocalId::new("dev-1").unwrap(),
        };
        let b = ObjectRef {
            document_id: DocumentId::new("board-b").unwrap(),
            local_id: LocalId::new("dev-1").unwrap(),
            ..a.clone()
        };
        assert_ne!(a, b);
    }

    #[test]
    fn lifecycle_open_close_and_reopen() {
        let mut core = core();
        assert!(core.is_open());
        let outcome = core.execute_void(Command::Close {
            command_id: CommandId::new("close").unwrap(),
        });
        let CommandOutcome::Applied(applied) = outcome else {
            panic!("close failed");
        };
        assert_eq!(applied.events, vec![Event::ProjectClosed {
            project_id: ProjectId::new("proj-fixture-a").unwrap()
        }]);
        assert!(!core.is_open());
        assert!(matches!(
            core.execute_void(Command::Close {
                command_id: CommandId::new("close2").unwrap(),
            }),
            CommandOutcome::Rejected { .. }
        ));
    }

    #[test]
    fn confirm_commits_revisions_and_publishes_event() {
        let mut core = core();
        let doc = DocumentId::new("board-a").unwrap();
        let gen = Generation::new(1);
        let outcome = core.execute(
            Command::ConfirmSnapshot {
                command_id: CommandId::new("cmd-1").unwrap(),
                document_id: doc.clone(),
                generation: gen,
                expected_revision: DocumentRevision::new(1).unwrap(),
                content: json!({"devices": [{"id": "dev-1"}], "wires": []}),
            },
            |_| 42u32,
        );
        let CommandOutcome::Applied(applied) = outcome else {
            panic!("confirm failed");
        };
        assert_eq!(applied.value, 42);
        assert_eq!(applied.project_revision.value(), 2);
        assert_eq!(applied.document_revision.value(), 2);
        assert_eq!(applied.events.len(), 1);
        assert!(matches!(applied.events[0], Event::DocumentCommitted { .. }));
        let snap = snapshot(&core);
        assert_eq!(snap.document_revision.value(), 2);
        assert_eq!(snap.content["devices"][0]["id"], "dev-1");
    }

    #[test]
    fn duplicate_delivery_returns_stored_result_without_new_events() {
        let mut core = core();
        let cmd = || Command::ConfirmSnapshot {
            command_id: CommandId::new("cmd-dup").unwrap(),
            document_id: DocumentId::new("board-a").unwrap(),
            generation: Generation::new(1),
            expected_revision: DocumentRevision::new(1).unwrap(),
            content: json!({"devices": [], "wires": [], "title": "x"}),
        };
        let first = core.execute(cmd(), |_| "ok");
        let second = core.execute(cmd(), |_| "ok");
        let (CommandOutcome::Applied(a), CommandOutcome::Applied(b)) = (first, second) else {
            panic!("dedup failed");
        };
        assert_eq!(a.project_revision.value(), 2);
        assert_eq!(b.project_revision.value(), 2);
        assert!(b.events.is_empty());
        assert_eq!(snapshot(&core).document_revision.value(), 2);
    }

    #[test]
    fn same_command_id_with_different_payload_is_conflict() {
        let mut core = core();
        let base = |content| Command::ConfirmSnapshot {
            command_id: CommandId::new("cmd-reuse").unwrap(),
            document_id: DocumentId::new("board-a").unwrap(),
            generation: Generation::new(1),
            expected_revision: DocumentRevision::new(1).unwrap(),
            content,
        };
        assert!(matches!(
            core.execute(base(json!({"v": 1})), |_| ()),
            CommandOutcome::Applied(_)
        ));
        assert!(matches!(
            core.execute(base(json!({"v": 2})), |_| ()),
            CommandOutcome::Rejected {
                status: RejectStatus::Conflict,
                error: CoreError::CommandIdReused,
                ..
            }
        ));
    }

    #[test]
    fn stale_revision_is_rejected_without_partial_mutation() {
        let mut core = core();
        let outcome = core.execute_void(Command::ConfirmSnapshot {
            command_id: CommandId::new("stale").unwrap(),
            document_id: DocumentId::new("board-a").unwrap(),
            generation: Generation::new(1),
            expected_revision: DocumentRevision::new(9).unwrap(),
            content: json!({"devices": [{"id": "bad"}]}),
        });
        assert!(matches!(
            outcome,
            CommandOutcome::Rejected {
                status: RejectStatus::Conflict,
                error: CoreError::StaleRevision { .. },
                ..
            }
        ));
        let snap = snapshot(&core);
        assert_eq!(snap.document_revision.value(), 1);
        assert_eq!(snap.content, json!({"devices": [], "wires": []}));
    }

    #[test]
    fn generation_switch_rejects_stale_confirm() {
        let mut core = core();
        assert!(matches!(
            core.execute_void(Command::SwitchGeneration {
                command_id: CommandId::new("sw").unwrap(),
                generation: Generation::new(2),
            }),
            CommandOutcome::Applied(_)
        ));
        let outcome = core.execute_void(Command::ConfirmSnapshot {
            command_id: CommandId::new("stale-gen").unwrap(),
            document_id: DocumentId::new("board-a").unwrap(),
            generation: Generation::new(1),
            expected_revision: DocumentRevision::new(1).unwrap(),
            content: json!({}),
        });
        assert!(matches!(
            outcome,
            CommandOutcome::Rejected {
                error: CoreError::StaleGeneration { .. },
                ..
            }
        ));
    }

    #[test]
    fn snapshot_is_an_independent_immutable_copy() {
        let core = core();
        let mut snap = snapshot(&core);
        snap.content["devices"] = json!([{"id": "injected"}]);
        assert_eq!(snapshot(&core).content["devices"], json!([]));
    }

    #[test]
    fn links_are_transactional_and_removed_with_documents() {
        let mut core = core();
        let board_b = DocumentId::new("board-b").unwrap();
        // Новый документ регистрируется без повышения ревизии проекта.
        assert!(matches!(
            core.execute_void(Command::CreateDocument {
                command_id: CommandId::new("create-b").unwrap(),
                document_id: board_b.clone(),
                kind: DocumentKind::Board,
                content: json!({"devices": [], "wires": []}),
            }),
            CommandOutcome::Applied(_)
        ));
        let link = Link {
            id: "link-1".into(),
            kind: "connection".into(),
            from: RefTarget::Document(DocumentId::new("board-a").unwrap()),
            to: RefTarget::Document(board_b.clone()),
        };
        assert!(matches!(
            core.execute_void(Command::MutateLink {
                command_id: CommandId::new("link").unwrap(),
                link: link.clone(),
            }),
            CommandOutcome::Applied(_)
        ));
        let QueryResult::Links(links) = core.query(Query::Links) else {
            panic!("links unavailable")
        };
        assert_eq!(links, vec![link]);
        // Реестр изменён, но файл ещё не записан: проект грязный.
        let QueryResult::Description(description) = core.query(Query::Describe) else {
            panic!()
        };
        assert!(description.dirty);
        assert_eq!(description.project_revision.value(), 1);

        // Удаление документа убирает и ссылку на него: висячих ссылок нет.
        assert!(matches!(
            core.execute_void(Command::DeleteDocuments {
                command_id: CommandId::new("delete-b").unwrap(),
                document_ids: vec![board_b],
            }),
            CommandOutcome::Applied(_)
        ));
        let QueryResult::Links(links) = core.query(Query::Links) else {
            panic!("links unavailable")
        };
        assert!(links.is_empty());
    }

    #[test]
    fn batch_confirmation_bumps_project_revision_once() {
        let mut core = core();
        let board_b = DocumentId::new("board-b").unwrap();
        assert!(matches!(
            core.execute_void(Command::CreateDocument {
                command_id: CommandId::new("create-b2").unwrap(),
                document_id: board_b.clone(),
                kind: DocumentKind::Board,
                content: json!({"devices": [], "wires": []}),
            }),
            CommandOutcome::Applied(_)
        ));
        let outcome = core.execute_void(Command::ConfirmBatch {
            command_id: CommandId::new("batch-1").unwrap(),
            generation: Generation::new(1),
            documents: vec![
                (
                    DocumentId::new("board-a").unwrap(),
                    DocumentRevision::new(1).unwrap(),
                    json!({"devices": [], "wires": [], "title": "A"}),
                ),
                (
                    board_b.clone(),
                    DocumentRevision::new(1).unwrap(),
                    json!({"devices": [], "wires": [], "title": "B"}),
                ),
            ],
        });
        let CommandOutcome::Applied(applied) = outcome else {
            panic!("batch failed: {outcome:?}")
        };
        assert_eq!(applied.project_revision.value(), 2);
        assert_eq!(applied.document_revision.value(), 2);
        assert_eq!(applied.events.len(), 2);
        let QueryResult::Description(description) = core.query(Query::Describe) else {
            panic!()
        };
        assert!(description.dirty, "подтверждение пачки ещё не является записью файла");
        assert_eq!(description.project_revision.value(), 2);
        assert_eq!(snapshot(&core).document_revision.value(), 2);
        let guard = match core.query(Query::SaveGuard(DocumentId::new("board-a").unwrap())) {
            QueryResult::SaveGuard(guard) => guard,
            other => panic!("{other:?}"),
        };
        assert!(core.mark_saved(guard));
        let QueryResult::Description(description) = core.query(Query::Describe) else {
            panic!()
        };
        assert!(!description.dirty, "после записи реестр и содержимое чистые");
    }

    #[test]
    fn saving_n_does_not_clear_dirty_for_n_plus_one() {
        let mut core = core();
        let guard = match core.query(Query::SaveGuard(DocumentId::new("board-a").unwrap())) {
            QueryResult::SaveGuard(g) => g,
            other => panic!("{other:?}"),
        };
        assert!(core.is_save_current(guard));
        assert!(core.mark_saved(guard));
        let QueryResult::Description(description) = core.query(Query::Describe) else {
            panic!()
        };
        assert!(!description.dirty);

        // Пока шла запись N, пришла ревизия N+1.
        assert!(matches!(
            core.execute_void(Command::ConfirmSnapshot {
                command_id: CommandId::new("cmd-n1").unwrap(),
                document_id: DocumentId::new("board-a").unwrap(),
                generation: Generation::new(1),
                expected_revision: DocumentRevision::new(1).unwrap(),
                content: json!({"devices": [], "wires": [], "n": 2}),
            }),
            CommandOutcome::Applied(_)
        ));
        assert!(!core.is_save_current(guard));
        assert!(!core.mark_saved(guard));
        let QueryResult::Description(description) = core.query(Query::Describe) else {
            panic!()
        };
        assert!(description.dirty, "dirty для N+1 не должен сбрасываться");
    }
}
