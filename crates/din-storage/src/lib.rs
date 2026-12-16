//! din-storage — чтение, проверка и запись контейнера DINPROJ v2.
//!
//! Не зависит от Tauri, GUI, предметной модели и Undo. Работает с байтами и
//! путями. Спецификация: `docs/specs/DINPROJ-v2.md` (пакет F).

mod fileops;
mod migrate;
mod rebase;
mod verify;
pub mod zip;

pub use fileops::{open, recover, recover_from_backup, save, FileFingerprint, Opened, Recovery, SaveOptions, SaveOutcome};
pub use migrate::{migrate_json, migrate_v1, MigrateOptions, MigrationReport};
pub use rebase::{rebuild, rebase, RebuildDocument};
pub use verify::{inventory, probe, verify, Inventory, Probe};

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

pub const FORMAT_ID: &str = "din-studio-dinproj";
pub const CONTAINER_VERSION: u64 = 2;
pub const MANIFEST_VERSION: u64 = 1;
pub const MANIFEST_PATH: &str = "manifest.json";
pub const RELATIONS_PATH: &str = "relations.json";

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
    pub catalog: CatalogRef,
    pub features: Features,
    pub documents: Vec<DocumentRecord>,
    pub attachments: Vec<AttachmentRecord>,
    pub relations: RelationsRef,
}

impl Manifest {
    pub fn expected_document_path(kind: DocumentKind, id: &str) -> String {
        format!("{}/{id}/document.json", kind.folder())
    }
}

pub(crate) const MANIFEST_BYTES: usize = 1024 * 1024;
pub(crate) const DOCUMENT_BYTES: usize = 64 * 1024 * 1024;
pub(crate) const IFC_BYTES: usize = 64 * 1024 * 1024;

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

/// Проверенный контейнер: манифест и распакованные байты объявленных записей.
/// Не содержит предметной модели — только данные контейнера.
#[derive(Clone, Debug)]
pub struct Container {
    pub manifest: Manifest,
    pub entries: BTreeMap<String, Vec<u8>>,
    pub warnings: Vec<Diagnostic>,
}
