//! Безопасный импорт прежних форматов. Источник открывается только на чтение;
//! результат — байты **новой** v2-копии, которую вызывающий обязан записать в
//! отдельный файл. Оригинальный JSON/DINPROJ v1 не изменяется.

use crate::verify::verify;
use crate::zip::{decompress, read_zip, write_zip, UnpackBudget};
use crate::{
    is_id, sha256_hex, AttachmentKind, AttachmentRecord, Diagnostic, DocumentKind, DocumentRecord,
    Features, Manifest, ProjectRef, RelationsRef, DOCUMENT_BYTES, FORMAT_ID, IFC_BYTES,
    MANIFEST_PATH, MANIFEST_VERSION, PROJECT_PATH, PROJECT_SCHEMA, PROJECT_SCHEMA_VERSION,
    RELATIONS_PATH,
};
use serde_json::{json, Value};
use std::collections::BTreeMap;

#[derive(Clone, Debug)]
pub struct MigrateOptions {
    pub project_id: String,
    pub board_id: String,
    pub building_id: String,
    pub catalog_id: String,
    pub catalog_version: u64,
    pub created_at: String,
    pub generator: String,
}

impl Default for MigrateOptions {
    fn default() -> Self {
        Self {
            project_id: "project-migrated".into(),
            board_id: "board-1".into(),
            building_id: "building-1".into(),
            catalog_id: "fixture-catalog".into(),
            catalog_version: 1,
            created_at: "2026-12-16T00:00:00.000Z".into(),
            generator: "din-storage/alpha8-h".into(),
        }
    }
}

#[derive(Clone, Debug)]
pub struct MigrationReport {
    pub source_sha256: String,
    pub source_bytes: u64,
    /// Соответствие исходного имени/пути новому стабильному ID или пути ZIP.
    pub mapping: Vec<(String, String)>,
    pub devices: usize,
    pub wires: usize,
    pub figures: usize,
    pub attachment_hashes: Vec<(String, String)>,
    pub preserved: bool,
}

fn err(message: impl Into<String>) -> Diagnostic {
    Diagnostic::fatal("MIGRATION_SOURCE_INVALID", message)
}

fn census(project: &Value) -> Result<(usize, usize, usize), Diagnostic> {
    let Some(object) = project.as_object() else {
        return Err(err("Исходный проект не объект."));
    };
    let devices = object.get("devices").and_then(Value::as_array).ok_or_else(|| err("Нет устройств."))?.len();
    let wires = object.get("wires").and_then(Value::as_array).ok_or_else(|| err("Нет проводов."))?.len();
    let figures = object
        .get("customFigures")
        .and_then(Value::as_array)
        .map_or(0, Vec::len);
    Ok((devices, wires, figures))
}

const CORE_REQUIRED: [&str; 4] = [
    "core/documents-v3",
    "core/project-equipment-v1",
    "core/relations-v1",
    "core/attachments-sha256-v1",
];

/// Синтезировать `project.json` для импортированной копии.
///
/// Каталога при импорте нет, поэтому реестр содержит только привязки с пустой
/// ревизией: библиотека не подменяется, а снимки появятся при первом открытии
/// в приложении. Размещение остаётся в документе щита.
fn project_document(
    options: &MigrateOptions,
    documents: &[(DocumentRecord, Vec<u8>)],
) -> Result<Vec<u8>, Diagnostic> {
    let mut modules = Vec::new();
    let mut instances = Vec::new();
    for (record, data) in documents {
        let document: Value = serde_json::from_slice(data).map_err(|_| err("Документ копии не читается."))?;
        let name = if record.kind == DocumentKind::Board {
            document
                .get("project")
                .and_then(|project| project.get("title"))
                .and_then(Value::as_str)
                .unwrap_or(&record.id)
                .to_string()
        } else {
            record.id.clone()
        };
        modules.push(json!({
            "documentId": record.id,
            "kind": record.kind,
            "name": name,
            "buildingId": Value::Null,
        }));
        if record.kind == DocumentKind::Board {
            if let Some(devices) = document
                .get("project")
                .and_then(|project| project.get("devices"))
                .and_then(Value::as_array)
            {
                for device in devices {
                    let Some(id) = device.get("id").and_then(Value::as_str) else {
                        continue;
                    };
                    let Some(model) = device.get("model").and_then(Value::as_str) else {
                        continue;
                    };
                    let model_id = model
                        .strip_prefix("glaydino-")
                        .map(|rest| format!("visio-{rest}"))
                        .unwrap_or_else(|| model.to_string());
                    instances.push(json!({
                        "instanceId": id,
                        "documentId": record.id,
                        "modelId": model_id,
                        "modelRevision": "",
                        "libraryVersion": 3,
                    }));
                }
            }
        }
    }
    let value = json!({
        "schema": PROJECT_SCHEMA,
        "schemaVersion": PROJECT_SCHEMA_VERSION,
        "projectId": options.project_id,
        "units": "mm",
        "name": "",
        "modules": modules,
        "library": Value::Null,
        "equipment": {
            "schema": crate::PROJECT_EQUIPMENT_SCHEMA,
            "schemaVersion": PROJECT_SCHEMA_VERSION,
            "models": [],
            "graphics": [],
            "instances": instances,
        },
        "metadata": {},
        "extensions": {},
    });
    serde_json::to_vec(&value).map_err(|_| err("Не удалось сериализовать project.json."))
}

#[allow(clippy::too_many_arguments)]
fn assemble(
    options: &MigrateOptions,
    documents: Vec<(DocumentRecord, Vec<u8>)>,
    attachments: Vec<(AttachmentRecord, Vec<u8>)>,
    figures_present: bool,
) -> Result<Vec<u8>, Diagnostic> {
    if !is_id(&options.project_id) || !is_id(&options.board_id) || !is_id(&options.building_id) {
        return Err(err("Некорректный стабильный ID миграции."));
    }
    let relations = json!({
        "schema": "dinproj.relations",
        "schemaVersion": 1,
        "relations": [],
    });
    let relations_bytes = serde_json::to_vec(&relations).map_err(|_| err("Не удалось сериализовать связи."))?;
    let mut required: Vec<String> = CORE_REQUIRED.iter().map(|s| s.to_string()).collect();
    required.push(DocumentKind::Board.feature().to_string());
    if figures_present {
        required.push("figures/embedded-v1".to_string());
    }
    let mut optional = Vec::new();
    for (record, _) in &documents {
        if record.kind != DocumentKind::Board {
            optional.push(record.kind.feature().to_string());
        }
    }
    for (record, _) in &attachments {
        if matches!(record.kind, AttachmentKind::Ifc) {
            optional.push("attachments.ifc-v1".to_string());
        }
    }
    let project_bytes = project_document(options, &documents)?;
    let manifest = Manifest {
        schema: "dinproj.manifest".into(),
        format: FORMAT_ID.into(),
        manifest_version: MANIFEST_VERSION,
        version: crate::CONTAINER_VERSION,
        project_id: options.project_id.clone(),
        project_revision: 1,
        created_at: options.created_at.clone(),
        generator: options.generator.clone(),
        catalog: None,
        library: None,
        project: Some(ProjectRef {
            path: PROJECT_PATH.into(),
            schema_version: PROJECT_SCHEMA_VERSION,
            sha256: sha256_hex(&project_bytes),
            size: project_bytes.len() as u64,
        }),
        features: Features {
            required,
            optional,
        },
        documents: documents.iter().map(|(record, _)| record.clone()).collect(),
        attachments: attachments.iter().map(|(record, _)| record.clone()).collect(),
        relations: RelationsRef {
            path: RELATIONS_PATH.into(),
            schema_version: 1,
            sha256: sha256_hex(&relations_bytes),
            size: relations_bytes.len() as u64,
        },
    };
    let manifest_bytes = serde_json::to_vec(&manifest).map_err(|_| err("Не удалось сериализовать manifest."))?;

    let mut files: Vec<(String, Vec<u8>)> = Vec::new();
    files.push((MANIFEST_PATH.into(), manifest_bytes));
    files.push((PROJECT_PATH.into(), project_bytes));
    files.push((RELATIONS_PATH.into(), relations_bytes));
    for (record, data) in &documents {
        files.push((record.path.clone(), data.clone()));
    }
    for (record, data) in &attachments {
        files.push((record.path.clone(), data.clone()));
    }
    let borrowed: Vec<(&str, Vec<u8>)> = files
        .iter()
        .map(|(name, data)| (name.as_str(), data.clone()))
        .collect();
    let bytes = write_zip(&borrowed)?;
    // Новая копия обязана проходить полную проверку и повторное открытие.
    verify(&bytes)?;
    Ok(bytes)
}

fn board_document(options: &MigrateOptions, project: Value, extensions: Value) -> Result<(DocumentRecord, Vec<u8>), Diagnostic> {
    let document = json!({
        "schema": "dinproj.board",
        "schemaVersion": 1,
        "documentId": options.board_id,
        "projectId": options.project_id,
        "project": project,
        "extensions": extensions,
    });
    let data = serde_json::to_vec(&document).map_err(|_| err("Не удалось сериализовать документ щита."))?;
    Ok((
        DocumentRecord {
            id: options.board_id.clone(),
            kind: DocumentKind::Board,
            schema_version: 1,
            path: Manifest::expected_document_path_v3(DocumentKind::Board, &options.board_id),
            sha256: sha256_hex(&data),
            size: data.len() as u64,
        },
        data,
    ))
}

/// Импорт старого JSON «Щитовой» в отдельную v2-копию.
pub fn migrate_json(source: &[u8], options: &MigrateOptions) -> Result<(Vec<u8>, MigrationReport), Diagnostic> {
    if source.len() > DOCUMENT_BYTES {
        return Err(err("Исходный JSON превышает лимит документа."));
    }
    let project: Value = serde_json::from_slice(source).map_err(|_| err("Исходный JSON повреждён."))?;
    let (devices, wires, figures) = census(&project)?;
    let board = board_document(options, project.clone(), json!({}))?;
    let bytes = assemble(options, vec![board], vec![], figures > 0)?;

    let container = verify(&bytes)?;
    let after_project = &container.entries[&Manifest::expected_document_path_v3(DocumentKind::Board, &options.board_id)];
    let after: Value = serde_json::from_slice(after_project).map_err(|_| err("Копия не читается."))?;
    let after_census = census(after.get("project").unwrap_or(&Value::Null))?;
    let preserved = after_census == (devices, wires, figures);
    if !preserved {
        return Err(err("Инвентарь копии не совпадает с исходником."));
    }
    Ok((
        bytes,
        MigrationReport {
            source_sha256: sha256_hex(source),
            source_bytes: source.len() as u64,
            mapping: vec![("project.json".into(), options.board_id.clone())],
            devices,
            wires,
            figures,
            attachment_hashes: Vec::new(),
            preserved,
        },
    ))
}

fn basename(name: &str) -> String {
    let base = name.split(['\\', '/']).filter(|s| !s.is_empty()).last().unwrap_or("model.ifc");
    let safe: String = base
        .chars()
        .filter(|c| !c.is_control() && !"<>:\"|?*".contains(*c))
        .take(200)
        .collect();
    if safe.is_empty() { "model.ifc".into() } else { safe }
}

/// Импорт DINPROJ v1 в отдельную v2-копию. Байты IFC и исходное имя сохраняются
/// без изменения; electrical.json переносится как данные, каталог не копируется.
pub fn migrate_v1(source: &[u8], options: &MigrateOptions) -> Result<(Vec<u8>, MigrationReport), Diagnostic> {
    let entries = read_zip(source, false)?;
    let by_name: BTreeMap<&str, &crate::zip::ZipEntry> = entries
        .iter()
        .map(|entry| (entry.name.as_str(), entry))
        .collect();
    let project_entry = by_name.get("project.json").ok_or_else(|| err("В v1 нет project.json."))?;
    let mut budget = UnpackBudget::new();
    let project_bytes = decompress(project_entry, DOCUMENT_BYTES, "CRC_MISMATCH")?;
    budget.account(project_bytes.len(), "project.json")?;
    let project: Value = serde_json::from_slice(&project_bytes).map_err(|_| err("project.json повреждён."))?;
    let (devices, wires, figures) = census(&project)?;

    let mut extensions = serde_json::Map::new();
    if let Some(entry) = by_name.get("electrical/electrical.json") {
        let bytes = decompress(entry, DOCUMENT_BYTES, "CRC_MISMATCH")?;
        budget.account(bytes.len(), "electrical/electrical.json")?;
        let value: Value = serde_json::from_slice(&bytes).map_err(|_| err("electrical.json повреждён."))?;
        extensions.insert("electrical".into(), value);
    }

    let mut documents = vec![board_document(options, project, Value::Object(extensions))?];
    let mut attachments = Vec::new();
    let mut attachment_hashes = Vec::new();
    let mut mapping = vec![(
        "project.json".to_string(),
        options.board_id.clone(),
    )];

    if let Some(entry) = by_name.get("architecture/model.ifc") {
        if entry.uncompressed_size as usize > IFC_BYTES {
            return Err(err("IFC-вложение превышает лимит."));
        }
        let ifc = decompress(entry, IFC_BYTES, "CRC_MISMATCH")?;
        budget.account(ifc.len(), "architecture/model.ifc")?;
        let original = match by_name.get("architecture/model.ifc-name") {
            Some(entry) => {
                let bytes = decompress(entry, 1024, "CRC_MISMATCH")?;
                budget.account(bytes.len(), "architecture/model.ifc-name")?;
                String::from_utf8(bytes)
                    .ok()
                    .map(|s| basename(s.trim()))
                    .unwrap_or_else(|| "model.ifc".into())
            }
            None => "model.ifc".into(),
        };

        let building = json!({
            "schema": "dinproj.building",
            "schemaVersion": 1,
            "documentId": options.building_id,
            "projectId": options.project_id,
            "storeys": [],
        });
        let building_bytes = serde_json::to_vec(&building).map_err(|_| err("Не удалось сериализовать здание."))?;
        documents.push((
            DocumentRecord {
                id: options.building_id.clone(),
                kind: DocumentKind::Building,
                schema_version: 1,
                path: Manifest::expected_document_path_v3(DocumentKind::Building, &options.building_id),
                sha256: sha256_hex(&building_bytes),
                size: building_bytes.len() as u64,
            },
            building_bytes,
        ));

        let path = format!("buildings/{}/model.ifc", options.building_id);
        let hash = sha256_hex(&ifc);
        attachments.push((
            AttachmentRecord {
                path: path.clone(),
                kind: AttachmentKind::Ifc,
                sha256: hash.clone(),
                size: ifc.len() as u64,
                document_id: Some(options.building_id.clone()),
                original_name: Some(original),
            },
            ifc,
        ));
        attachment_hashes.push((path.clone(), hash));
        mapping.push(("architecture/model.ifc".into(), path));
    }

    let bytes = assemble(options, documents, attachments, figures > 0)?;
    let container = verify(&bytes)?;
    let board_path = Manifest::expected_document_path_v3(DocumentKind::Board, &options.board_id);
    let after: Value = serde_json::from_slice(&container.entries[&board_path])
        .map_err(|_| err("Копия не читается."))?;
    let after_census = census(after.get("project").unwrap_or(&Value::Null))?;
    let preserved = after_census == (devices, wires, figures)
        && container.manifest.attachments.len() == attachment_hashes.len();
    if !preserved {
        return Err(err("Инвентарь копии не совпадает с исходником."));
    }
    Ok((
        bytes,
        MigrationReport {
            source_sha256: sha256_hex(source),
            source_bytes: source.len() as u64,
            mapping,
            devices,
            wires,
            figures,
            attachment_hashes,
            preserved,
        },
    ))
}
