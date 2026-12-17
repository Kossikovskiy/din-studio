//! Пересборка контейнера новой ревизии из проверенного снимка.
//!
//! Domain-команды живут в `din-core`; сюда приходят уже подтверждённые
//! неизменяемые байты документов. Хранилище не знает о предметной модели.

use crate::zip::write_zip;
use crate::{
    sha256_hex, Container, Diagnostic, DocumentKind, DocumentRecord, Manifest, RelationsRef,
    MANIFEST_PATH, PROJECT_PATH, RELATIONS_PATH,
};
use std::collections::BTreeMap;

fn err(message: impl Into<String>) -> Diagnostic {
    Diagnostic::fatal("STALE_REVISION", message)
}

/// Собрать v2-контейнер ревизии `expected + 1`, заменив байты указанных документов.
/// Параметр `updates` — `documentId -> байты`. Неизвестный ID или расхождение
/// ревизии блокируют пересборку; результат проходит полную проверку.
pub fn rebase(
    container: &Container,
    expected_revision: u64,
    updates: &BTreeMap<String, Vec<u8>>,
) -> Result<Vec<u8>, Diagnostic> {
    if container.manifest.project_revision != expected_revision {
        return Err(err("Ревизия контейнера не совпадает с ожидаемой."));
    }
    for id in updates.keys() {
        if !container.manifest.documents.iter().any(|d| &d.id == id) {
            return Err(err(format!("Неизвестный documentId: {id}.")));
        }
    }
    let mut manifest = container.manifest.clone();
    manifest.project_revision = expected_revision + 1;
    for record in &mut manifest.documents {
        if let Some(data) = updates.get(&record.id) {
            record.sha256 = sha256_hex(data);
            record.size = data.len() as u64;
        }
    }
    let manifest_bytes = serde_json::to_vec(&manifest)
        .map_err(|_| err("Не удалось сериализовать manifest."))?;
    let relations = container
        .entries
        .get(RELATIONS_PATH)
        .ok_or_else(|| err("Нет записи relations.json."))?;

    let mut files: Vec<(String, Vec<u8>)> = vec![
        (MANIFEST_PATH.into(), manifest_bytes),
        (RELATIONS_PATH.into(), relations.clone()),
    ];
    // v3: project.json переносится без изменений, если он есть.
    if let Some(project) = container.entries.get(PROJECT_PATH) {
        files.push((PROJECT_PATH.into(), project.clone()));
    }
    for record in &manifest.documents {
        let data = updates
            .get(&record.id)
            .cloned()
            .or_else(|| container.entries.get(&record.path).cloned())
            .ok_or_else(|| err(format!("Нет байт документа: {}.", record.path)))?;
        files.push((record.path.clone(), data));
    }
    for record in &manifest.attachments {
        let data = container
            .entries
            .get(&record.path)
            .cloned()
            .ok_or_else(|| err(format!("Нет байт вложения: {}.", record.path)))?;
        files.push((record.path.clone(), data));
    }
    let borrowed: Vec<(&str, Vec<u8>)> = files
        .iter()
        .map(|(name, data)| (name.as_str(), data.clone()))
        .collect();
    let bytes = write_zip(&borrowed)?;
    crate::verify::verify(&bytes)?;
    Ok(bytes)
}

/// Полный документ для пересборки: реестр и байты приходят от владельца
/// контейнера. Хранилище проверяет пути/уникальность и собирает новую ревизию.
#[derive(Clone, Debug)]
pub struct RebuildDocument {
    pub id: String,
    pub kind: DocumentKind,
    pub schema_version: u64,
    pub bytes: Vec<u8>,
}

/// Пересобрать контейнер по полному реестру документов и связям.
///
/// В отличие от `rebase`, позволяет добавлять и удалять документы и обновлять
/// `relations.json`. Ревизия проекта повышается ровно на единицу; результат
/// проходит полную проверку.
pub fn rebuild(
    container: &Container,
    expected_revision: u64,
    documents: &[RebuildDocument],
    relations: &[u8],
) -> Result<Vec<u8>, Diagnostic> {
    let existing_project = container.entries.get(PROJECT_PATH).map(Vec::as_slice);
    rebuild_with_project(container, expected_revision, documents, relations, existing_project)
}

/// То же, что `rebuild`, но с новыми байтами `project.json` (v3). Реестр
/// оборудования — авторитетный источник привязок, поэтому при изменении
/// документов вызывающий обязан передать согласованный `project.json`.
pub fn rebuild_with_project(
    container: &Container,
    expected_revision: u64,
    documents: &[RebuildDocument],
    relations: &[u8],
    project: Option<&[u8]>,
) -> Result<Vec<u8>, Diagnostic> {
    if container.manifest.project_revision != expected_revision {
        return Err(err("Ревизия контейнера не совпадает с ожидаемой."));
    }
    let mut seen = std::collections::HashSet::new();
    let mut records = Vec::with_capacity(documents.len());
    for document in documents {
        let path = Manifest::document_path_for(container.manifest.version, document.kind, &document.id);
        if !seen.insert(document.id.clone()) || !seen.insert(path.clone()) {
            return Err(err(format!("Повтор документа: {}.", document.id)));
        }
        records.push(DocumentRecord {
            id: document.id.clone(),
            kind: document.kind,
            schema_version: document.schema_version,
            path,
            sha256: sha256_hex(&document.bytes),
            size: document.bytes.len() as u64,
        });
    }
    let mut manifest = container.manifest.clone();
    manifest.project_revision = expected_revision + 1;
    manifest.documents = records;
    manifest.relations = RelationsRef {
        path: RELATIONS_PATH.into(),
        schema_version: 1,
        sha256: sha256_hex(relations),
        size: relations.len() as u64,
    };
    let project_bytes = match (project, &manifest.project) {
        (Some(bytes), Some(_)) => Some(bytes.to_vec()),
        (None, Some(_)) => {
            return Err(err("Нет байт project.json для контейнера v3."));
        }
        (Some(_), None) => {
            return Err(err("project.json передан для контейнера без проектной записи."));
        }
        (None, None) => None,
    };
    if let (Some(bytes), Some(record)) = (&project_bytes, &mut manifest.project) {
        record.sha256 = sha256_hex(bytes);
        record.size = bytes.len() as u64;
    }
    let manifest_bytes = serde_json::to_vec(&manifest)
        .map_err(|_| err("Не удалось сериализовать manifest."))?;

    let mut files: Vec<(String, Vec<u8>)> = vec![
        (MANIFEST_PATH.into(), manifest_bytes),
        (RELATIONS_PATH.into(), relations.to_vec()),
    ];
    if let Some(project) = project_bytes {
        files.push((PROJECT_PATH.into(), project));
    }
    for (record, document) in manifest.documents.iter().zip(documents) {
        files.push((record.path.clone(), document.bytes.clone()));
    }
    for record in &manifest.attachments {
        let data = container
            .entries
            .get(&record.path)
            .cloned()
            .ok_or_else(|| err(format!("Нет байт вложения: {}.", record.path)))?;
        files.push((record.path.clone(), data));
    }
    let borrowed: Vec<(&str, Vec<u8>)> = files
        .iter()
        .map(|(name, data)| (name.as_str(), data.clone()))
        .collect();
    let bytes = write_zip(&borrowed)?;
    crate::verify::verify(&bytes)?;
    Ok(bytes)
}
