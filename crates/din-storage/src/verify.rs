//! Проверка DINPROJ v2. Порядок проверок и коды диагностики повторяют
//! референсный `tools/dinproj-v2-verify.mjs` и `docs/specs/DINPROJ-v2.md` §4.

use crate::zip::{decompress, read_zip, validate_entry_name, UnpackBudget};
use crate::{
    is_hex_sha, is_id, sha256_hex, AttachmentKind, Container, Diagnostic, DocumentKind, Manifest,
    DOCUMENT_BYTES, IFC_BYTES, MANIFEST_BYTES, MANIFEST_PATH, PROJECT_BYTES, RELATIONS_BYTES,
    RELATIONS_PATH,
};
use serde_json::Value;
use std::collections::{BTreeMap, HashSet};

const SUPPORTED_FEATURES: [&str; 11] = [
    // v2 (только чтение старых фикстур)
    "core/documents-v2",
    "catalog/external-reference-v1",
    // v3 (ALPHA8-J2-B)
    "core/documents-v3",
    "core/project-equipment-v1",
    "core/relations-v1",
    "core/attachments-sha256-v1",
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
    if size != data.len() as u64 {
        return Err(Diagnostic::fatal("SIZE_MISMATCH", format!("Размер не совпадает: {label}.")));
    }
    if sha256_hex(data) != hash {
        return Err(Diagnostic::fatal("SHA256_MISMATCH", format!("SHA-256 не совпадает: {label}.")));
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

fn graphics_hash_valid(value: &str) -> bool {
    value.len() == 16 && value.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

/// Проверка проектного реестра оборудования и его согласованности с щитами.
/// Реестр — единственный источник привязок; размещение остаётся в документах.
fn validate_equipment(
    project: &serde_json::Map<String, Value>,
    project_id: &str,
    modules: &[(String, Option<String>)],
    boards: &BTreeMap<String, Vec<(String, String)>>,
    wires: &BTreeMap<String, Vec<(String, String)>>,
) -> Result<(), Diagnostic> {
    let _ = project_id;
    let equipment = project.get("equipment").and_then(as_record).ok_or_else(|| {
        Diagnostic::fatal("PROJECT_SCHEMA_INVALID", "Некорректный реестр оборудования проекта.")
    })?;
    if string_field(equipment, "schema") != Some(crate::PROJECT_EQUIPMENT_SCHEMA)
        || u64_field(equipment, "schemaVersion") != Some(crate::PROJECT_SCHEMA_VERSION)
    {
        return Err(Diagnostic::fatal("PROJECT_SCHEMA_INVALID", "Некорректный реестр оборудования проекта."));
    }
    let list = |key: &str| -> Result<&Vec<Value>, Diagnostic> {
        equipment.get(key).and_then(Value::as_array).ok_or_else(|| {
            Diagnostic::fatal("PROJECT_SCHEMA_INVALID", format!("Некорректный список: {key}."))
        })
    };
    let graphics_raw = list("graphics")?;
    let models_raw = list("models")?;
    let instances_raw = list("instances")?;

    let mut graphics: HashSet<String> = HashSet::new();
    for asset in graphics_raw {
        let Some(asset) = as_record(asset) else {
            return Err(Diagnostic::fatal("PROJECT_SCHEMA_INVALID", "Некорректный графический ресурс проекта."));
        };
        let (Some(hash), Some(mime), Some(data)) = (
            string_field(asset, "hash"),
            string_field(asset, "mime"),
            string_field(asset, "data"),
        ) else {
            return Err(Diagnostic::fatal("PROJECT_SCHEMA_INVALID", "Некорректный графический ресурс проекта."));
        };
        if !graphics_hash_valid(hash)
            || (mime != "image/svg+xml" && mime != "image/png")
            || data.is_empty()
        {
            return Err(Diagnostic::fatal("PROJECT_SCHEMA_INVALID", "Некорректный графический ресурс проекта."));
        }
        if crate::graphics_revision(data) != hash {
            return Err(Diagnostic::fatal(
                "GRAPHICS_HASH_MISMATCH",
                "Хеш графического ресурса не совпадает с содержимым.",
            ));
        }
        if !graphics.insert(hash.to_string()) {
            return Err(Diagnostic::fatal("DUPLICATE_GRAPHICS", format!("Повтор графического ресурса: {hash}.")));
        }
    }

    let mut model_keys: HashSet<String> = HashSet::new();
    let mut model_ids: HashSet<String> = HashSet::new();
    let mut used_graphics: HashSet<String> = HashSet::new();
    for model in models_raw {
        let Some(model) = as_record(model) else {
            return Err(Diagnostic::fatal("PROJECT_SCHEMA_INVALID", "Некорректный снимок модели проекта."));
        };
        let (Some(model_id), Some(revision), Some(name), Some(code), Some(category)) = (
            string_field(model, "modelId"),
            string_field(model, "revision"),
            string_field(model, "name"),
            string_field(model, "code"),
            string_field(model, "category"),
        ) else {
            return Err(Diagnostic::fatal("PROJECT_SCHEMA_INVALID", "Некорректный снимок модели проекта."));
        };
        let width = model.get("width").and_then(Value::as_f64);
        let height = model.get("height").and_then(Value::as_f64);
        if model_id.is_empty() || revision.is_empty() || name.is_empty() || code.is_empty() || category.is_empty()
            || width.is_none_or(|v| !v.is_finite())
            || height.is_none_or(|v| !v.is_finite())
            || model.get("contacts").and_then(Value::as_array).is_none()
        {
            return Err(Diagnostic::fatal("PROJECT_SCHEMA_INVALID", "Некорректный снимок модели проекта."));
        }
        if let Some(art) = model.get("artwork").filter(|v| !v.is_null()) {
            let Some(art) = as_record(art) else {
                return Err(Diagnostic::fatal("PROJECT_SCHEMA_INVALID", "Некорректная графика модели проекта."));
            };
            let Some(hash) = string_field(art, "graphicsHash") else {
                return Err(Diagnostic::fatal("PROJECT_SCHEMA_INVALID", "Некорректная графика модели проекта."));
            };
            if !graphics.contains(hash) {
                return Err(Diagnostic::fatal("DANGLING_GRAPHIC_REF", "Снимок модели ссылается на отсутствующую графику."));
            }
            used_graphics.insert(hash.to_string());
        }
        let key = format!("{model_id}@{revision}");
        if !model_keys.insert(key.clone()) {
            return Err(Diagnostic::fatal("DUPLICATE_MODEL_REVISION", format!("Повтор снимка модели: {key}.")));
        }
        model_ids.insert(model_id.to_string());
    }
    for hash in &graphics {
        if !used_graphics.contains(hash) {
            return Err(Diagnostic::fatal(
                "UNREFERENCED_GRAPHICS",
                format!("Графический ресурс не используется моделями: {hash}."),
            ));
        }
    }

    let module_ids: HashSet<&str> = modules.iter().map(|(id, _)| id.as_str()).collect();
    let mut bindings: BTreeMap<String, BTreeMap<String, String>> = BTreeMap::new();
    for binding in instances_raw {
        let Some(binding) = as_record(binding) else {
            return Err(Diagnostic::fatal("PROJECT_SCHEMA_INVALID", "Некорректная привязка экземпляра."));
        };
        let (Some(instance_id), Some(document_id), Some(model_id), Some(revision)) = (
            string_field(binding, "instanceId"),
            string_field(binding, "documentId"),
            string_field(binding, "modelId"),
            string_field(binding, "modelRevision"),
        ) else {
            return Err(Diagnostic::fatal("PROJECT_SCHEMA_INVALID", "Некорректная привязка экземпляра."));
        };
        if instance_id.is_empty() || model_id.is_empty() || !module_ids.contains(document_id) {
            return Err(Diagnostic::fatal("PROJECT_SCHEMA_INVALID", "Некорректная привязка экземпляра."));
        }
        // Пустая ревизия — явный маркер импорта без каталога: снимка ещё нет.
        // Если снимок этой модели в проекте есть, пустая ревизия недопустима.
        if revision.is_empty() {
            if model_ids.contains(model_id) {
                return Err(Diagnostic::fatal(
                    "DANGLING_MODEL_REF",
                    format!("Экземпляр без ревизии при наличии снимка модели: {model_id}."),
                ));
            }
        } else if !model_keys.contains(&format!("{model_id}@{revision}")) {
            return Err(Diagnostic::fatal(
                "DANGLING_MODEL_REF",
                format!("Экземпляр ссылается на отсутствующий снимок модели: {model_id}."),
            ));
        }
        if bindings
            .entry(document_id.to_string())
            .or_default()
            .insert(instance_id.to_string(), model_id.to_string())
            .is_some()
        {
            return Err(Diagnostic::fatal(
                "DUPLICATE_INSTANCE_ID",
                format!("Повтор экземпляра: {document_id}/{instance_id}."),
            ));
        }
    }

    let normalize = |model: &str| -> String {
        model.strip_prefix("glaydino-").map(|rest| format!("visio-{rest}")).unwrap_or_else(|| model.to_string())
    };
    for (document_id, devices) in boards {
        let empty = BTreeMap::new();
        let bound = bindings.get(document_id).unwrap_or(&empty);
        if devices.len() != bound.len() {
            return Err(Diagnostic::fatal(
                "MISSING_INSTANCE_BINDING",
                format!("Устройства и привязки не совпадают в {document_id}."),
            ));
        }
        let device_ids: HashSet<&str> = devices.iter().map(|(id, _)| id.as_str()).collect();
        for (device_id, model) in devices {
            match bound.get(device_id) {
                Some(binding_model) if *binding_model == normalize(model) => {}
                Some(_) => {
                    return Err(Diagnostic::fatal(
                        "INSTANCE_MODEL_MISMATCH",
                        format!("Модель привязки не совпадает с устройством {device_id}."),
                    ))
                }
                None => {
                    return Err(Diagnostic::fatal(
                        "MISSING_INSTANCE_BINDING",
                        format!("Устройство {device_id} не имеет привязки к модели."),
                    ))
                }
            }
        }
        for (instance_id, _) in bound {
            if !device_ids.contains(instance_id.as_str()) {
                return Err(Diagnostic::fatal(
                    "DANGLING_INSTANCE_REF",
                    format!("Привязка ссылается на отсутствующее устройство {instance_id}."),
                ));
            }
        }
    }
    for (document_id, ends) in wires {
        let empty = Vec::new();
        let devices = boards.get(document_id).unwrap_or(&empty);
        let ids: HashSet<&str> = devices.iter().map(|(id, _)| id.as_str()).collect();
        for (from, to) in ends {
            if !ids.contains(from.as_str()) || !ids.contains(to.as_str()) {
                return Err(Diagnostic::fatal(
                    "WIRE_ENDPOINT_DANGLING",
                    format!("Провод ссылается на отсутствующее устройство в {document_id}."),
                ));
            }
        }
    }
    Ok(())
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
    let mut budget = UnpackBudget::new();
    let manifest_bytes = decompress(manifest_entry, MANIFEST_BYTES, "MANIFEST_INVALID")?;
    budget.account(manifest_bytes.len(), MANIFEST_PATH)?;
    let manifest_value = parse_json(&manifest_bytes, "MANIFEST_INVALID", MANIFEST_PATH)?;
    let manifest = as_record(&manifest_value).ok_or_else(|| {
        Diagnostic::fatal("MANIFEST_INVALID", "manifest.json не объект.")
    })?;

    if string_field(manifest, "schema") != Some("dinproj.manifest")
        || string_field(manifest, "format") != Some(crate::FORMAT_ID)
    {
        return Err(Diagnostic::fatal("MANIFEST_INVALID", "Это не manifest DINPROJ."));
    }
    let container_version = match u64_field(manifest, "version") {
        Some(v) if v == crate::CONTAINER_VERSION => v,
        Some(v) if v == crate::LEGACY_CONTAINER_VERSION => v,
        other => {
            return Err(Diagnostic::fatal(
                "VERSION_UNSUPPORTED",
                format!("Неподдерживаемая версия контейнера: {other:?}"),
            ))
        }
    };
    let expected_manifest = if container_version == crate::CONTAINER_VERSION {
        crate::MANIFEST_VERSION
    } else {
        crate::LEGACY_MANIFEST_VERSION
    };
    if u64_field(manifest, "manifestVersion") != Some(expected_manifest)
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
    if container_version == crate::LEGACY_CONTAINER_VERSION {
        let catalog = manifest.get("catalog").and_then(as_record).ok_or_else(|| {
            Diagnostic::fatal("MANIFEST_INVALID", "Некорректная ссылка на общую библиотеку.")
        })?;
        if string_field(catalog, "id").is_none() || u64_field(catalog, "version").is_none() {
            return Err(Diagnostic::fatal("MANIFEST_INVALID", "Некорректная ссылка на общую библиотеку."));
        }
    } else {
        if let Some(library) = manifest.get("library").filter(|v| !v.is_null()) {
            let Some(library) = as_record(library) else {
                return Err(Diagnostic::fatal("MANIFEST_INVALID", "Некорректная ссылка на библиотеку."));
            };
            if string_field(library, "format").is_none()
                || u64_field(library, "version").is_none()
                || string_field(library, "revision").is_none()
            {
                return Err(Diagnostic::fatal("MANIFEST_INVALID", "Некорректная ссылка на библиотеку."));
            }
        }
        let project = manifest.get("project").and_then(as_record).ok_or_else(|| {
            Diagnostic::fatal("MANIFEST_INVALID", "Некорректная запись project.json.")
        })?;
        if string_field(project, "path") != Some(crate::PROJECT_PATH)
            || u64_field(project, "schemaVersion") != Some(crate::PROJECT_SCHEMA_VERSION)
            || string_field(project, "sha256").is_none_or(|hash| !is_hex_sha(hash))
            || u64_field(project, "size").is_none()
        {
            return Err(Diagnostic::fatal("MANIFEST_INVALID", "Некорректная запись project.json."));
        }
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
        if path != Manifest::document_path_for(container_version, kind, id) {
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
    if container_version == crate::CONTAINER_VERSION {
        declared.insert(crate::PROJECT_PATH.to_string());
    }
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
    // Для v3: устройства и концы проводов щитов нужны для сверки ссылок.
    let mut board_devices: BTreeMap<String, Vec<(String, String)>> = BTreeMap::new();
    let mut board_wires: BTreeMap<String, Vec<(String, String)>> = BTreeMap::new();
    extracted.insert(MANIFEST_PATH.to_string(), manifest_bytes);
    let project_id = string_field(manifest, "projectId").ok_or_else(|| {
        Diagnostic::fatal("MANIFEST_INVALID", "Некорректные поля manifest.")
    })?;

    for (id, kind, path) in &document_meta {
        let entry = by_name.get(path.as_str()).ok_or_else(|| {
            Diagnostic::fatal(
                "DOCUMENT_REGISTRY_INVALID",
                format!("Нет объявленной записи документа: {path}."),
            )
        })?;
        let data = decompress(entry, DOCUMENT_BYTES, "CRC_MISMATCH")?;
        budget.account(data.len(), path)?;
        let record = documents_raw
            .iter()
            .find(|r| r.get("id").and_then(Value::as_str) == Some(id.as_str()))
            .ok_or_else(|| {
                Diagnostic::fatal(
                    "DOCUMENT_REGISTRY_INVALID",
                    format!("Нет записи документа в manifest: {id}."),
                )
            })?;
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
                let mut devices = Vec::new();
                let mut wires = Vec::new();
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
                        if key == "devices" {
                            // В v2 поле модели называлось `modelId`; жёсткая
                            // проверка `model` относится только к v3.
                            let model = string_field(item, "model")
                                .or_else(|| string_field(item, "modelId"))
                                .unwrap_or_default();
                            if container_version == crate::CONTAINER_VERSION && model.is_empty() {
                                return Err(Diagnostic::fatal(
                                    "DOCUMENT_SCHEMA_INVALID",
                                    format!("Устройство без модели в {id}."),
                                ));
                            }
                            devices.push((local.to_string(), model.to_string()));
                        } else {
                            let mut ends = Vec::new();
                            for side in ["from", "to"] {
                                let Some(end) = item
                                    .get(side)
                                    .and_then(as_record)
                                    .and_then(|side| string_field(side, "device"))
                                else {
                                    return Err(Diagnostic::fatal(
                                        "WIRE_ENDPOINT_DANGLING",
                                        format!("Провод без конца в {id}."),
                                    ));
                                };
                                ends.push(end.to_string());
                            }
                            wires.push((ends[0].clone(), ends[1].clone()));
                        }
                    }
                }
                board_devices.insert(id.clone(), devices);
                board_wires.insert(id.clone(), wires);
            }
            DocumentKind::Points => {
                let points = doc.get("points").and_then(Value::as_array).ok_or_else(|| {
                    Diagnostic::fatal("DOCUMENT_SCHEMA_INVALID", format!("Некорректный документ точек {id}."))
                })?;
                if string_field(doc, "buildingDocumentId").is_none()
                    || string_field(doc, "units") != Some("mm")
                {
                    return Err(Diagnostic::fatal("DOCUMENT_SCHEMA_INVALID", format!("Некорректный документ точек {id}.")));
                }
                for point in points {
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

    // v3: project.json — авторитетный источник привязок оборудования, ревизий
    // моделей, снимков и графики. Проверяется до relations.json, потому что
    // принадлежность зданий задаётся только `modules`.
    let mut module_buildings: Vec<(String, Option<String>)> = Vec::new();
    if container_version == crate::CONTAINER_VERSION {
        let project_record = manifest.get("project").and_then(as_record).ok_or_else(|| {
            Diagnostic::fatal("MANIFEST_INVALID", "Некорректная запись project.json.")
        })?;
        let entry = by_name.get(crate::PROJECT_PATH).ok_or_else(|| {
            Diagnostic::fatal("MANIFEST_INVALID", "Нет записи project.json.")
        })?;
        let project_bytes = decompress(entry, PROJECT_BYTES, "PROJECT_JSON_INVALID")?;
        budget.account(project_bytes.len(), crate::PROJECT_PATH)?;
        check_digest(&Value::Object(project_record.clone()), &project_bytes, crate::PROJECT_PATH)?;
        let project_value = parse_json(&project_bytes, "PROJECT_JSON_INVALID", crate::PROJECT_PATH)?;
        let project = as_record(&project_value).ok_or_else(|| {
            Diagnostic::fatal("PROJECT_SCHEMA_INVALID", "project.json не объект.")
        })?;
        if string_field(project, "schema") != Some(crate::PROJECT_SCHEMA)
            || u64_field(project, "schemaVersion") != Some(crate::PROJECT_SCHEMA_VERSION)
            || string_field(project, "projectId") != Some(project_id)
            || string_field(project, "units") != Some("mm")
        {
            return Err(Diagnostic::fatal("PROJECT_SCHEMA_INVALID", "Некорректная схема project.json."));
        }
        let modules = project.get("modules").and_then(Value::as_array).ok_or_else(|| {
            Diagnostic::fatal("PROJECT_SCHEMA_INVALID", "Нет списка документов проекта.")
        })?;
        if modules.len() != document_meta.len() {
            return Err(Diagnostic::fatal(
                "DOCUMENT_REGISTRY_INVALID",
                "Список документов project.json не совпадает с manifest.",
            ));
        }
        let mut seen_modules = HashSet::new();
        for module in modules {
            let Some(module) = as_record(module) else {
                return Err(Diagnostic::fatal("PROJECT_SCHEMA_INVALID", "Некорректное описание документа проекта."));
            };
            let (Some(id), Some(kind_raw), Some(name)) = (
                string_field(module, "documentId"),
                string_field(module, "kind"),
                string_field(module, "name"),
            ) else {
                return Err(Diagnostic::fatal("PROJECT_SCHEMA_INVALID", "Некорректное описание документа проекта."));
            };
            let Some(kind) = document_kind(kind_raw) else {
                return Err(Diagnostic::fatal("PROJECT_SCHEMA_INVALID", "Неизвестный тип документа проекта."));
            };
            let expected = document_meta.iter().find(|(doc_id, _, _)| doc_id == id);
            if expected.is_none_or(|(_, expected_kind, _)| *expected_kind != kind) {
                return Err(Diagnostic::fatal(
                    "DOCUMENT_REGISTRY_INVALID",
                    format!("Документ {id} не совпадает с manifest."),
                ));
            }
            if !seen_modules.insert(id.to_string()) || !is_id(id) || name.is_empty() {
                return Err(Diagnostic::fatal("DUPLICATE_MODULE_ID", format!("Повтор документа проекта: {id}.")));
            }
            let building = module.get("buildingId").and_then(Value::as_str).map(str::to_string);
            module_buildings.push((id.to_string(), building));
        }
        for (id, building) in &module_buildings {
            if let Some(building) = building {
                let exists = module_buildings.iter().any(|(other, _)| {
                    other == building
                        && document_meta.iter().any(|(doc_id, kind, _)| doc_id == building && *kind == DocumentKind::Building)
                });
                if !exists {
                    return Err(Diagnostic::fatal(
                        "DANGLING_DOCUMENT_REF",
                        format!("Документ {id} ссылается на отсутствующее здание: {building}."),
                    ));
                }
            }
        }
        validate_equipment(project, &project_id, &module_buildings, &board_devices, &board_wires)?;
        extracted.insert(crate::PROJECT_PATH.to_string(), project_bytes);
    }

    let relations_entry = by_name.get(RELATIONS_PATH).ok_or_else(|| {
        Diagnostic::fatal("MANIFEST_INVALID", "Нет записи relations.json.")
    })?;
    let relations_bytes = decompress(relations_entry, RELATIONS_BYTES, "CRC_MISMATCH")?;
    budget.account(relations_bytes.len(), RELATIONS_PATH)?;
    check_digest(&Value::Object(relations.clone()), &relations_bytes, RELATIONS_PATH)?;
    let relations_value = parse_json(&relations_bytes, "DOCUMENT_SCHEMA_INVALID", RELATIONS_PATH)?;
    let Some(relations_doc) = as_record(&relations_value) else {
        return Err(Diagnostic::fatal("DOCUMENT_SCHEMA_INVALID", "Некорректная схема relations.json."));
    };
    let relations_list = relations_doc.get("relations").and_then(Value::as_array).ok_or_else(|| {
        Diagnostic::fatal("DOCUMENT_SCHEMA_INVALID", "Некорректная схема relations.json.")
    })?;
    if string_field(relations_doc, "schema") != Some("dinproj.relations")
        || u64_field(relations_doc, "schemaVersion") != Some(1)
    {
        return Err(Diagnostic::fatal("DOCUMENT_SCHEMA_INVALID", "Некорректная схема relations.json."));
    }
    // Отношения сравниваются полным набором (id, kind, from, to): повтор id и
    // подмена сторон при тех же id — повреждённый проект, а не допустимый вариант.
    let mut actual_relations: BTreeMap<String, (String, String, String)> = BTreeMap::new();
    for relation in relations_list {
        let Some(relation) = as_record(relation) else {
            return Err(Diagnostic::fatal("RELATION_INVALID", "Некорректная междокументная связь."));
        };
        let Some(id) = string_field(relation, "id") else {
            return Err(Diagnostic::fatal("RELATION_INVALID", "Некорректная междокументная связь."));
        };
        let Some(kind) = string_field(relation, "kind") else {
            return Err(Diagnostic::fatal("RELATION_INVALID", "Некорректная междокументная связь."));
        };
        let mut ends = Vec::new();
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
            ends.push(document_id.to_string());
        }
        if actual_relations
            .insert(id.to_string(), (kind.to_string(), ends[0].clone(), ends[1].clone()))
            .is_some()
        {
            return Err(Diagnostic::fatal("RELATION_INVALID", format!("Повтор ID связи: {id}.")));
        }
    }
    if container_version == crate::CONTAINER_VERSION {
        let expected: BTreeMap<String, (String, String, String)> = module_buildings
            .iter()
            .filter_map(|(document, building)| {
                building.as_ref().map(|building| {
                    let id = format!("building-board:{building}:{document}");
                    (id, ("building-board".to_string(), building.clone(), document.clone()))
                })
            })
            .collect();
        if expected != actual_relations {
            return Err(Diagnostic::fatal(
                "RELATIONS_INVALID",
                "relations.json не совпадает с принадлежностью документов project.json.",
            ));
        }
    }
    extracted.insert(RELATIONS_PATH.to_string(), relations_bytes);

    // В контейнере допустимо не более одного IFC-вложения: Portable и TS-путь
    // выбирают единственный IFC, поэтому «побеждает последнее» недопустимо.
    let ifc_attachments = attachments_raw
        .iter()
        .filter(|record| {
            record
                .as_object()
                .and_then(|record| string_field(record, "kind"))
                == Some("ifc")
        })
        .count();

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
        budget.account(data.len(), path)?;
        check_digest(&Value::Object(record.clone()), &data, path)?;
        if matches!(kind, AttachmentKind::Ifc) {
            // IFC — либо проектное вложение, либо модель конкретного здания.
            if ifc_attachments > 1 {
                return Err(Diagnostic::fatal(
                    "ATTACHMENT_INVALID",
                    "В контейнере больше одного IFC-вложения: выбор неоднозначен.",
                ));
            }
            let document_id = string_field(record, "documentId").unwrap_or_default();
            let accepted = path == "architecture/model.ifc"
                || (!document_id.is_empty() && path == format!("buildings/{document_id}/model.ifc"));
            if !accepted {
                return Err(Diagnostic::fatal("ATTACHMENT_INVALID", "Некорректный путь IFC-вложения."));
            }
        }
        extracted.insert(path.to_string(), data);
    }

    let manifest_typed: Manifest = serde_json::from_value(manifest_value)
        .map_err(|_| Diagnostic::fatal("MANIFEST_INVALID", "Не удалось разобрать manifest."))?;
    let mut warnings = Vec::new();
    if let Some(catalog) = &manifest_typed.catalog {
        if !KNOWN_CATALOGS.contains(&catalog.id.as_str()) {
            warnings.push(Diagnostic::warning(
                "CATALOG_MODEL_MISSING",
                format!(
                    "Модель оборудования {} недоступна; подмена SKU запрещена.",
                    catalog.id
                ),
            ));
        }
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
