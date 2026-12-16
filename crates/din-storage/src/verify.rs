//! Проверка DINPROJ v2. Порядок проверок и коды диагностики повторяют
//! референсный `tools/dinproj-v2-verify.mjs` и `docs/specs/DINPROJ-v2.md` §4.

use crate::zip::{decompress, read_zip, validate_entry_name};
use crate::{
    is_hex_sha, is_id, sha256_hex, AttachmentKind, Container, Diagnostic, DocumentKind, Manifest,
    DOCUMENT_BYTES, IFC_BYTES, MANIFEST_BYTES, MANIFEST_PATH, RELATIONS_PATH,
};
use serde_json::Value;
use std::collections::{BTreeMap, HashSet};

const SUPPORTED_FEATURES: [&str; 9] = [
    "core/documents-v2",
    "core/relations-v1",
    "core/attachments-sha256-v1",
    "catalog/external-reference-v1",
    "documents.board-v1",
    "documents.building-v1",
    "documents.points-v1",
    "attachments.ifc-v1",
    "figures/embedded-v1",
];
const KNOWN_CATALOGS: [&str; 1] = ["fixture-catalog"];

fn parse_json(bytes: &[u8], code: &'static str, label: &str) -> Result<Value, Diagnostic> {
    serde_json::from_slice(bytes)
        .map_err(|_| Diagnostic::fatal(code, format!("Некорректный JSON: {label}.")))
}

fn as_record(value: &Value) -> Option<&serde_json::Map<String, Value>> {
    value.as_object()
}

fn string_field<'a>(map: &'a serde_json::Map<String, Value>, key: &str) -> Option<&'a str> {
    map.get(key).and_then(Value::as_str)
}

fn u64_field(map: &serde_json::Map<String, Value>, key: &str) -> Option<u64> {
    map.get(key).and_then(Value::as_u64)
}

fn check_digest(record: &Value, data: &[u8], label: &str) -> Result<(), Diagnostic> {
    let Some(record) = as_record(record) else {
        return Err(Diagnostic::fatal("MANIFEST_INVALID", format!("Некорректная контрольная сумма: {label}.")));
    };
    let Some(hash) = string_field(record, "sha256") else {
        return Err(Diagnostic::fatal("MANIFEST_INVALID", format!("Нет SHA-256: {label}.")));
    };
    if !is_hex_sha(hash) {
        return Err(Diagnostic::fatal("MANIFEST_INVALID", format!("Некорректный SHA-256: {label}.")));
    }
    let Some(size) = u64_field(record, "size") else {
        return Err(Diagnostic::fatal("MANIFEST_INVALID", format!("Нет размера: {label}.")));
    };
    if size != data.len() as u64 || sha256_hex(data) != hash {
        return Err(Diagnostic::fatal("SHA256_MISMATCH", format!("SHA-256/размер не совпадает: {label}.")));
    }
    Ok(())
}

fn document_kind(raw: &str) -> Option<DocumentKind> {
    match raw {
        "board" => Some(DocumentKind::Board),
        "building" => Some(DocumentKind::Building),
        "points" => Some(DocumentKind::Points),
        _ => None,
    }
}

fn attachment_kind(raw: &str) -> Option<AttachmentKind> {
    match raw {
        "ifc" => Some(AttachmentKind::Ifc),
        "figure-svg" => Some(AttachmentKind::FigureSvg),
        "other" => Some(AttachmentKind::Other),
        _ => None,
    }
}

/// Проверить контейнер и вернуть проверенные данные. Любая фатальная ошибка
/// останавливает чтение; документы не распаковываются до проверки манифеста.
pub fn verify(bytes: &[u8]) -> Result<Container, Diagnostic> {
    let entries = read_zip(bytes, true)?;
    let by_name: BTreeMap<&str, &crate::zip::ZipEntry> = entries
        .iter()
        .map(|entry| (entry.name.as_str(), entry))
        .collect();

    let manifest_entry = by_name.get(MANIFEST_PATH).ok_or_else(|| {
        Diagnostic::fatal("MANIFEST_INVALID", "Нет записи manifest.json.")
    })?;
    let manifest_bytes = decompress(manifest_entry, MANIFEST_BYTES, "MANIFEST_INVALID")?;
    let manifest_value = parse_json(&manifest_bytes, "MANIFEST_INVALID", MANIFEST_PATH)?;
    let manifest = as_record(&manifest_value).ok_or_else(|| {
        Diagnostic::fatal("MANIFEST_INVALID", "manifest.json не объект.")
    })?;

    if string_field(manifest, "schema") != Some("dinproj.manifest")
        || string_field(manifest, "format") != Some(crate::FORMAT_ID)
    {
        return Err(Diagnostic::fatal("MANIFEST_INVALID", "Это не manifest DINPROJ."));
    }
    match u64_field(manifest, "version") {
        Some(v) if v == crate::CONTAINER_VERSION => {}
        other => {
            return Err(Diagnostic::fatal(
                "VERSION_UNSUPPORTED",
                format!("Неподдерживаемая версия контейнера: {other:?}"),
            ))
        }
    }
    if u64_field(manifest, "manifestVersion") != Some(crate::MANIFEST_VERSION)
        || string_field(manifest, "projectId").is_none_or(|id| !is_id(id))
        || u64_field(manifest, "projectRevision").is_none_or(|r| r == 0)
        || string_field(manifest, "createdAt").is_none()
    {
        return Err(Diagnostic::fatal("MANIFEST_INVALID", "Некорректные поля manifest."));
    }

    let features = manifest.get("features").and_then(as_record).ok_or_else(|| {
        Diagnostic::fatal("MANIFEST_INVALID", "Некорректный список возможностей.")
    })?;
    let required = features.get("required").and_then(Value::as_array).ok_or_else(|| {
        Diagnostic::fatal("MANIFEST_INVALID", "Некорректный список возможностей.")
    })?;
    let optional = features.get("optional").and_then(Value::as_array).ok_or_else(|| {
        Diagnostic::fatal("MANIFEST_INVALID", "Некорректный список возможностей.")
    })?;
    if !required.iter().all(Value::is_string) || !optional.iter().all(Value::is_string) {
        return Err(Diagnostic::fatal("MANIFEST_INVALID", "Некорректный список возможностей."));
    }
    for feature in required.iter().filter_map(Value::as_str) {
        if !SUPPORTED_FEATURES.contains(&feature) {
            return Err(Diagnostic::fatal(
                "CAPABILITY_UNSUPPORTED",
                format!("Неизвестная обязательная возможность: {feature}"),
            ));
        }
    }
    let catalog = manifest.get("catalog").and_then(as_record).ok_or_else(|| {
        Diagnostic::fatal("MANIFEST_INVALID", "Некорректная ссылка на общую библиотеку.")
    })?;
    if string_field(catalog, "id").is_none() || u64_field(catalog, "version").is_none() {
        return Err(Diagnostic::fatal("MANIFEST_INVALID", "Некорректная ссылка на общую библиотеку."));
    }

    let documents_raw = manifest.get("documents").and_then(Value::as_array).ok_or_else(|| {
        Diagnostic::fatal("DOCUMENT_REGISTRY_INVALID", "Некорректный реестр документов.")
    })?;
    let attachments_raw = manifest.get("attachments").and_then(Value::as_array).ok_or_else(|| {
        Diagnostic::fatal("DOCUMENT_REGISTRY_INVALID", "Некорректный реестр документов.")
    })?;
    let relations = manifest.get("relations").and_then(as_record).ok_or_else(|| {
        Diagnostic::fatal("DOCUMENT_REGISTRY_INVALID", "Некорректный реестр документов.")
    })?;

    let mut identifiers = HashSet::new();
    let mut document_meta = Vec::new();
    for record in documents_raw {
        let Some(record) = as_record(record) else {
            return Err(Diagnostic::fatal("DOCUMENT_REGISTRY_INVALID", "Некорректная запись реестра документов."));
        };
        let (Some(id), Some(kind_raw)) = (
            string_field(record, "id"),
            string_field(record, "kind"),
        ) else {
            return Err(Diagnostic::fatal("DOCUMENT_REGISTRY_INVALID", "Некорректная запись реестра документов."));
        };
        let Some(kind) = document_kind(kind_raw) else {
            return Err(Diagnostic::fatal("DOCUMENT_REGISTRY_INVALID", "Некорректный тип документа."));
        };
        if !is_id(id) || u64_field(record, "schemaVersion") != Some(1) {
            return Err(Diagnostic::fatal("DOCUMENT_REGISTRY_INVALID", "Некорректная запись реестра документов."));
        }
        if !identifiers.insert(id.to_string()) {
            return Err(Diagnostic::fatal("DOCUMENT_ID_DUPLICATE", format!("Повтор documentId: {id}.")));
        }
        let path = string_field(record, "path").unwrap_or_default();
        if path != Manifest::expected_document_path(kind, id) {
            return Err(Diagnostic::fatal("DOCUMENT_PATH_INVALID", format!("Путь документа не соответствует ID: {path}.")));
        }
        document_meta.push((id.to_string(), kind, path.to_string()));
    }
    if string_field(relations, "path") != Some(RELATIONS_PATH)
        || u64_field(relations, "schemaVersion") != Some(1)
    {
        return Err(Diagnostic::fatal("MANIFEST_INVALID", "Некорректное описание relations.json."));
    }

    let mut declared: HashSet<String> = [MANIFEST_PATH.to_string(), RELATIONS_PATH.to_string()].into();
    for (_, _, path) in &document_meta {
        if !declared.insert(path.clone()) {
            return Err(Diagnostic::fatal("PATH_CONFLICT", format!("Повтор пути в манифесте: {path}.")));
        }
    }
    for record in attachments_raw {
        let Some(record) = as_record(record) else {
            return Err(Diagnostic::fatal("ATTACHMENT_INVALID", "Некорректная запись вложения."));
        };
        let Some(path) = string_field(record, "path") else {
            return Err(Diagnostic::fatal("ATTACHMENT_INVALID", "Некорректная запись вложения."));
        };
        if !declared.insert(path.to_string()) {
            return Err(Diagnostic::fatal("PATH_CONFLICT", format!("Повтор пути в манифесте: {path}.")));
        }
    }
    for entry in &entries {
        if !declared.contains(&entry.name) {
            return Err(Diagnostic::fatal("UNDECLARED_ENTRY", format!("Необъявленная запись архива: {}.", entry.name)));
        }
    }

    let mut extracted: BTreeMap<String, Vec<u8>> = BTreeMap::new();
    let mut local_ids: BTreeMap<String, HashSet<String>> = BTreeMap::new();
    extracted.insert(MANIFEST_PATH.to_string(), manifest_bytes);
    let project_id = string_field(manifest, "projectId").unwrap();

    for (id, kind, path) in &document_meta {
        let entry = by_name.get(path.as_str()).unwrap();
        let data = decompress(entry, DOCUMENT_BYTES, "CRC_MISMATCH")?;
        let record = documents_raw
            .iter()
            .find(|r| r.get("id").and_then(Value::as_str) == Some(id.as_str()))
            .unwrap();
        check_digest(record, &data, path)?;
        let doc = parse_json(&data, "DOCUMENT_SCHEMA_INVALID", path)?;
        let Some(doc) = as_record(&doc) else {
            return Err(Diagnostic::fatal("DOCUMENT_SCHEMA_INVALID", format!("Некорректная схема документа {id}.")));
        };
        if string_field(doc, "schema") != Some(kind.schema().as_str())
            || u64_field(doc, "schemaVersion") != Some(1)
            || string_field(doc, "documentId") != Some(id.as_str())
            || string_field(doc, "projectId") != Some(project_id)
        {
            return Err(Diagnostic::fatal("DOCUMENT_SCHEMA_INVALID", format!("Идентификаторы документа {id} не совпадают.")));
        }
        let mut ids = HashSet::new();
        match kind {
            DocumentKind::Board => {
                let project = doc.get("project").and_then(as_record).ok_or_else(|| {
                    Diagnostic::fatal("DOCUMENT_SCHEMA_INVALID", format!("Некорректный документ щита {id}."))
                })?;
                for key in ["devices", "wires"] {
                    let list = project.get(key).and_then(Value::as_array).ok_or_else(|| {
                        Diagnostic::fatal("DOCUMENT_SCHEMA_INVALID", format!("Некорректный документ щита {id}."))
                    })?;
                    for item in list {
                        let Some(item) = as_record(item) else {
                            return Err(Diagnostic::fatal("DOCUMENT_SCHEMA_INVALID", format!("Некорректный объект в {id}.")));
                        };
                        let Some(local) = string_field(item, "id").filter(|s| !s.is_empty()) else {
                            return Err(Diagnostic::fatal("DOCUMENT_SCHEMA_INVALID", format!("Некорректный объект в {id}.")));
                        };
                        if !ids.insert(local.to_string()) {
                            return Err(Diagnostic::fatal("LOCAL_ID_DUPLICATE", format!("Повтор локального ID {local} в {id}.")));
                        }
                    }
                }
            }
            DocumentKind::Points => {
                if string_field(doc, "buildingDocumentId").is_none()
                    || string_field(doc, "units") != Some("mm")
                    || doc.get("points").and_then(Value::as_array).is_none()
                {
                    return Err(Diagnostic::fatal("DOCUMENT_SCHEMA_INVALID", format!("Некорректный документ точек {id}.")));
                }
                for point in doc["points"].as_array().unwrap() {
                    let Some(point) = as_record(point) else {
                        return Err(Diagnostic::fatal("DOCUMENT_SCHEMA_INVALID", format!("Некорректная точка в {id}.")));
                    };
                    let Some(local) = string_field(point, "id").filter(|s| !s.is_empty()) else {
                        return Err(Diagnostic::fatal("DOCUMENT_SCHEMA_INVALID", format!("Некорректная точка в {id}.")));
                    };
                    if !ids.insert(local.to_string()) {
                        return Err(Diagnostic::fatal("LOCAL_ID_DUPLICATE", format!("Повтор локального ID {local} в {id}.")));
                    }
                }
            }
            DocumentKind::Building => {
                if doc.get("storeys").and_then(Value::as_array).is_none() {
                    return Err(Diagnostic::fatal("DOCUMENT_SCHEMA_INVALID", format!("Некорректный документ здания {id}.")));
                }
            }
        }
        local_ids.insert(id.clone(), ids);
        extracted.insert(path.clone(), data);
    }

    let relations_entry = by_name.get(RELATIONS_PATH).unwrap();
    let relations_bytes = decompress(relations_entry, DOCUMENT_BYTES, "CRC_MISMATCH")?;
    check_digest(&Value::Object(relations.clone()), &relations_bytes, RELATIONS_PATH)?;
    let relations_doc = parse_json(&relations_bytes, "DOCUMENT_SCHEMA_INVALID", RELATIONS_PATH)?;
    let Some(relations_doc) = as_record(&relations_doc) else {
        return Err(Diagnostic::fatal("DOCUMENT_SCHEMA_INVALID", "Некорректная схема relations.json."));
    };
    if string_field(relations_doc, "schema") != Some("dinproj.relations")
        || u64_field(relations_doc, "schemaVersion") != Some(1)
        || relations_doc.get("relations").and_then(Value::as_array).is_none()
    {
        return Err(Diagnostic::fatal("DOCUMENT_SCHEMA_INVALID", "Некорректная схема relations.json."));
    }
    let mut relation_ids = HashSet::new();
    for relation in relations_doc["relations"].as_array().unwrap() {
        let Some(relation) = as_record(relation) else {
            return Err(Diagnostic::fatal("RELATION_INVALID", "Некорректная междокументная связь."));
        };
        let Some(id) = string_field(relation, "id") else {
            return Err(Diagnostic::fatal("RELATION_INVALID", "Некорректная междокументная связь."));
        };
        if !relation_ids.insert(id.to_string()) {
            return Err(Diagnostic::fatal("RELATION_INVALID", format!("Повтор ID связи: {id}.")));
        }
        if string_field(relation, "kind").is_none() {
            return Err(Diagnostic::fatal("RELATION_INVALID", "Некорректная междокументная связь."));
        }
        for side_key in ["from", "to"] {
            let Some(side) = relation.get(side_key).and_then(as_record) else {
                return Err(Diagnostic::fatal("RELATION_INVALID", "Ссылка на неизвестный документ."));
            };
            let Some(document_id) = string_field(side, "documentId") else {
                return Err(Diagnostic::fatal("RELATION_INVALID", "Ссылка на неизвестный документ."));
            };
            if !identifiers.contains(document_id) {
                return Err(Diagnostic::fatal("RELATION_INVALID", format!("Ссылка на неизвестный документ: {document_id}.")));
            }
            if let Some(local) = string_field(side, "localId") {
                if !local_ids.get(document_id).is_some_and(|set| set.contains(local)) {
                    return Err(Diagnostic::fatal("RELATION_INVALID", format!("Ссылка на неизвестный локальный ID: {local}.")));
                }
            }
        }
    }
    extracted.insert(RELATIONS_PATH.to_string(), relations_bytes);

    for record in attachments_raw {
        let Some(record) = as_record(record) else {
            return Err(Diagnostic::fatal("ATTACHMENT_INVALID", "Некорректная запись вложения."));
        };
        let Some(path) = string_field(record, "path") else {
            return Err(Diagnostic::fatal("ATTACHMENT_INVALID", "Некорректная запись вложения."));
        };
        let Some(kind_raw) = string_field(record, "kind") else {
            return Err(Diagnostic::fatal("ATTACHMENT_INVALID", "Некорректная запись вложения."));
        };
        let Some(kind) = attachment_kind(kind_raw) else {
            return Err(Diagnostic::fatal("ATTACHMENT_INVALID", "Некорректная запись вложения."));
        };
        validate_entry_name(path)?;
        if let Some(document_id) = string_field(record, "documentId") {
            if !identifiers.contains(document_id) {
                return Err(Diagnostic::fatal("ATTACHMENT_INVALID", format!("Вложение ссылается на неизвестный документ: {document_id}.")));
            }
        }
        if let Some(original) = string_field(record, "originalName") {
            if original.is_empty()
                || original.len() > 200
                || original.contains(['\\', '/'])
                || original.chars().any(|c| c.is_control())
            {
                return Err(Diagnostic::fatal("ATTACHMENT_INVALID", "Недопустимое исходное имя вложения."));
            }
        }
        let limit = match kind {
            AttachmentKind::Ifc => IFC_BYTES,
            _ => DOCUMENT_BYTES,
        };
        let entry = by_name.get(path).ok_or_else(|| {
            Diagnostic::fatal("MANIFEST_INVALID", format!("Нет записи {path}."))
        })?;
        let data = decompress(entry, limit, "SHA256_MISMATCH")?;
        check_digest(&Value::Object(record.clone()), &data, path)?;
        if matches!(kind, AttachmentKind::Ifc) {
            let expected = format!(
                "buildings/{}/model.ifc",
                string_field(record, "documentId").unwrap_or_default()
            );
            if path != expected {
                return Err(Diagnostic::fatal("ATTACHMENT_INVALID", "Некорректный путь IFC-вложения."));
            }
        }
        extracted.insert(path.to_string(), data);
    }

    let manifest_typed: Manifest = serde_json::from_value(manifest_value)
        .map_err(|_| Diagnostic::fatal("MANIFEST_INVALID", "Не удалось разобрать manifest."))?;
    let mut warnings = Vec::new();
    if !KNOWN_CATALOGS.contains(&manifest_typed.catalog.id.as_str()) {
        warnings.push(Diagnostic::warning(
            "CATALOG_MODEL_MISSING",
            format!(
                "Модель оборудования {} недоступна; подмена SKU запрещена.",
                manifest_typed.catalog.id
            ),
        ));
    }

    Ok(Container {
        manifest: manifest_typed,
        entries: extracted,
        warnings,
    })
}

/// Сводка контейнера без распаковки документов. Доступна при неизвестной версии
/// или возможности: проект не открывается и не мигрируется.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Probe {
    pub names: Vec<String>,
    pub format: Option<String>,
    pub version: Option<u64>,
    pub project_id: Option<String>,
}

pub fn probe(bytes: &[u8]) -> Result<Probe, Diagnostic> {
    let entries = read_zip(bytes, true)?;
    let names: Vec<String> = entries.iter().map(|e| e.name.clone()).collect();
    let mut result = Probe {
        names,
        format: None,
        version: None,
        project_id: None,
    };
    let Some(entry) = entries.iter().find(|e| e.name == MANIFEST_PATH) else {
        return Ok(result);
    };
    let Ok(data) = decompress(entry, MANIFEST_BYTES, "MANIFEST_INVALID") else {
        return Ok(result);
    };
    if let Ok(value) = serde_json::from_slice::<Value>(&data) {
        if let Some(record) = as_record(&value) {
            result.format = string_field(record, "format").map(str::to_string);
            result.version = u64_field(record, "version");
            result.project_id = string_field(record, "projectId").map(str::to_string);
        }
    }
    Ok(result)
}

/// Инвентарь контейнера: ID, счётчики и хеши вложений для сравнения при миграции.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Inventory {
    pub project_id: String,
    pub project_revision: u64,
    pub document_ids: Vec<String>,
    pub document_count: usize,
    pub attachment_count: usize,
    pub attachment_hashes: Vec<(String, String)>,
}

pub fn inventory(container: &Container) -> Inventory {
    Inventory {
        project_id: container.manifest.project_id.clone(),
        project_revision: container.manifest.project_revision,
        document_ids: container.manifest.documents.iter().map(|d| d.id.clone()).collect(),
        document_count: container.manifest.documents.len(),
        attachment_count: container.manifest.attachments.len(),
        attachment_hashes: container
            .manifest
            .attachments
            .iter()
            .map(|a| (a.path.clone(), a.sha256.clone()))
            .collect(),
    }
}
