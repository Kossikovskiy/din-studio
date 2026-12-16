//! Пересборка контейнера новой ревизии из проверенного снимка.
//!
//! Domain-команды живут в `din-core`; сюда приходят уже подтверждённые
//! неизменяемые байты документов. Хранилище не знает о предметной модели.

use crate::zip::write_zip;
use crate::{sha256_hex, Container, Diagnostic, MANIFEST_PATH, RELATIONS_PATH};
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
