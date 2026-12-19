//! din-storage — чтение, проверка и запись контейнера DINPROJ v3.
//!
//! Не зависит от Tauri, GUI, предметной модели и Undo. Работает с байтами и
//! путями. Спецификация: `docs/specs/DINPROJ-v3.md` (ALPHA8-J2-B).
//!
//! Контейнер v3 использует manifest v2: кроме документов модулей он объявляет
//! `project.json` (реестр оборудования проекта) и `relations.json`. Чтение v2
//! сохранено только для старых фикстур и не является предметом совместимости
//! релиза (решение владельца, ADR-0010).

mod fileops;
mod migrate;
mod rebase;
mod verify;
pub mod zip;

pub use fileops::{open, recover, recover_from_backup, recover_to_copy, save, FileFingerprint, Opened, Recovery, SaveOptions, SaveOutcome};
pub use migrate::{migrate_json, migrate_v1, MigrateOptions, MigrationReport};
pub use rebase::{rebuild, rebuild_with_project, rebase, RebuildDocument};
pub use verify::{inventory, probe, verify, Inventory, Probe};

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

pub const FORMAT_ID: &str = "din-studio-dinproj";
pub const CONTAINER_VERSION: u64 = 3;
pub const MANIFEST_VERSION: u64 = 2;
/// Прежняя версия контейнера: только чтение старых фикстур.
pub const LEGACY_CONTAINER_VERSION: u64 = 2;
pub const LEGACY_MANIFEST_VERSION: u64 = 1;
pub const MANIFEST_PATH: &str = "manifest.json";
pub const RELATIONS_PATH: &str = "relations.json";
pub const PROJECT_PATH: &str = "project.json";
pub const PROJECT_SCHEMA: &str = "din-studio-project";
pub const PROJECT_SCHEMA_VERSION: u64 = 3;
pub const PROJECT_EQUIPMENT_SCHEMA: &str = "din-studio-project-equipment";

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Severity {
    Fatal,
    Warning,
}

#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Diagnostic {
    pub code: &'static str,
    pub severity: Severity,
    pub path: Option<String>,
    pub message: String,
}

impl Diagnostic {
    pub fn fatal(code: &'static str, message: impl Into<String>) -> Self {
        Self {
            code,
            severity: Severity::Fatal,
            path: None,
            message: message.into(),
        }
    }
    pub fn warning(code: &'static str, message: impl Into<String>) -> Self {
        Self {
            code,
            severity: Severity::Warning,
            path: None,
            message: message.into(),
        }
    }
}

impl std::fmt::Display for Diagnostic {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}: {}", self.code, self.message)
    }
}
impl std::error::Error for Diagnostic {}

// ---------------------------------------------------------------------------
// manifest.json
// ---------------------------------------------------------------------------

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DocumentKind {
    Board,
    Building,
    Points,
}

impl DocumentKind {
    pub fn folder(self) -> &'static str {
        match self {
            DocumentKind::Board => "boards",
            DocumentKind::Building => "buildings",
            DocumentKind::Points => "points",
        }
    }
    pub fn feature(self) -> &'static str {
        match self {
            DocumentKind::Board => "documents.board-v1",
            DocumentKind::Building => "documents.building-v1",
            DocumentKind::Points => "documents.points-v1",
        }
    }
    pub fn schema(self) -> String {
        format!("dinproj.{}", match self {
            DocumentKind::Board => "board",
            DocumentKind::Building => "building",
            DocumentKind::Points => "points",
        })
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Deserialize)]
pub enum AttachmentKind {
    #[serde(rename = "ifc")]
    Ifc,
    #[serde(rename = "figure-svg")]
    FigureSvg,
    #[serde(rename = "other")]
    Other,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogRef {
    pub id: String,
    pub version: u64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Features {
    pub required: Vec<String>,
    pub optional: Vec<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentRecord {
    pub id: String,
    pub kind: DocumentKind,
    pub schema_version: u64,
    pub path: String,
    pub sha256: String,
    pub size: u64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AttachmentRecord {
    pub path: String,
    pub kind: AttachmentKind,
    pub sha256: String,
    pub size: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub document_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub original_name: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RelationsRef {
    pub path: String,
    pub schema_version: u64,
    pub sha256: String,
    pub size: u64,
}

/// Ссылка на проектную запись `project.json` (v3).
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectRef {
    pub path: String,
    pub schema_version: u64,
    pub sha256: String,
    pub size: u64,
}

/// Справочная ссылка на общую библиотеку оборудования (v3). Не копия каталога.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryRef {
    pub format: String,
    pub version: u64,
    pub revision: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Manifest {
    pub schema: String,
    pub format: String,
    pub manifest_version: u64,
    pub version: u64,
    pub project_id: String,
    pub project_revision: u64,
    pub created_at: String,
    pub generator: String,
    /// v2: ссылка на каталог. В v3 отсутствует.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub catalog: Option<CatalogRef>,
    /// v3: справочная ссылка на общую библиотеку.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub library: Option<LibraryRef>,
    /// v3: проектный файл с реестром оборудования.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub project: Option<ProjectRef>,
    pub features: Features,
    pub documents: Vec<DocumentRecord>,
    pub attachments: Vec<AttachmentRecord>,
    pub relations: RelationsRef,
}

impl Manifest {
    /// Путь документа в контейнере v2 (историческое чтение фикстур).
    pub fn expected_document_path(kind: DocumentKind, id: &str) -> String {
        format!("{}/{id}/document.json", kind.folder())
    }

    /// Путь документа в контейнере v3: общий корень `documents/`.
    pub fn expected_document_path_v3(kind: DocumentKind, id: &str) -> String {
        format!("documents/{}/{id}/document.json", kind.folder())
    }

    /// Путь документа по версии контейнера.
    pub fn document_path_for(version: u64, kind: DocumentKind, id: &str) -> String {
        if version >= 3 {
            Self::expected_document_path_v3(kind, id)
        } else {
            Self::expected_document_path(kind, id)
        }
    }
}

pub(crate) const MANIFEST_BYTES: usize = 1024 * 1024;
pub(crate) const DOCUMENT_BYTES: usize = 64 * 1024 * 1024;
pub(crate) const PROJECT_BYTES: usize = 150 * 1024 * 1024;
pub(crate) const IFC_BYTES: usize = 64 * 1024 * 1024;
/// `relations.json` — производный индекс: тот же лимит, что в TS (16 МиБ).
pub(crate) const RELATIONS_BYTES: usize = 16 * 1024 * 1024;

pub(crate) fn is_id(value: &str) -> bool {
    let mut chars = value.chars();
    if !matches!(chars.next(), Some(c) if c.is_ascii_alphanumeric()) {
        return false;
    }
    value.len() <= 64 && chars.all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

pub(crate) fn is_hex_sha(value: &str) -> bool {
    value.len() == 64 && value.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

pub fn sha256_hex(bytes: &[u8]) -> String {
    use sha2::{Digest, Sha256};
    let digest = Sha256::digest(bytes);
    digest.iter().map(|b| format!("{b:02x}")).collect()
}

// ---------------------------------------------------------------------------
// Детерминированная ревизия содержимого (совместима с TS `contentRevision`)
// ---------------------------------------------------------------------------

fn fnv32_utf16(text: &str, seed: u32) -> u32 {
    let mut hash = seed;
    for unit in text.encode_utf16() {
        hash ^= u32::from(unit);
        hash = hash.wrapping_mul(0x0100_0193);
    }
    hash
}

/// Канонический JSON: ключи объектов отсортированы, массивы сохраняют порядок.
/// Числа с плавающей точкой сериализуются как в `serde_json`; для графики
/// (строки) это не влияет на совпадение с TypeScript.
pub fn stable_stringify(value: &serde_json::Value) -> String {
    match value {
        serde_json::Value::Null => "null".into(),
        serde_json::Value::Bool(flag) => flag.to_string(),
        serde_json::Value::Number(number) => number.to_string(),
        serde_json::Value::String(text) => {
            serde_json::to_string(text).unwrap_or_else(|_| "\"\"".into())
        }
        serde_json::Value::Array(items) => {
            let mut out = String::from("[");
            for (index, item) in items.iter().enumerate() {
                if index > 0 {
                    out.push(',');
                }
                out.push_str(&stable_stringify(item));
            }
            out.push(']');
            out
        }
        serde_json::Value::Object(map) => {
            let mut keys: Vec<&String> = map.keys().collect();
            keys.sort();
            let mut out = String::from("{");
            for (index, key) in keys.into_iter().enumerate() {
                if index > 0 {
                    out.push(',');
                }
                out.push_str(&serde_json::to_string(key).unwrap_or_default());
                out.push(':');
                out.push_str(&stable_stringify(&map[key]));
            }
            out.push('}');
            out
        }
    }
}

/// 16 hex-символов: два независимых FNV-1a по канонической форме.
pub fn content_revision(value: &serde_json::Value) -> String {
    let text = stable_stringify(value);
    format!(
        "{:08x}{:08x}",
        fnv32_utf16(&text, 0x811c_9dc5),
        fnv32_utf16(&text, 0x9e37_79b9)
    )
}

/// Ревизия графического ресурса: тот же алгоритм, что `graphicsHash` в TS.
pub fn graphics_revision(data: &str) -> String {
    content_revision(&serde_json::Value::String(data.to_string()))
}

/// Проверенный контейнер: манифест и распакованные байты объявленных записей.
/// Не содержит предметной модели — только данные контейнера.
#[derive(Clone, Debug)]
pub struct Container {
    pub manifest: Manifest,
    pub entries: BTreeMap<String, Vec<u8>>,
    pub warnings: Vec<Diagnostic>,
}
