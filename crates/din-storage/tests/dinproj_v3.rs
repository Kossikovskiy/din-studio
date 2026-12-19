//! ALPHA8-J2-B: контейнер DINPROJ v3, manifest v2 и проектный реестр.
//!
//! Проверяется не только факт распаковки, но и отказ на повреждённых ссылках:
//! ревизия модели, графика, привязки устройств, концы проводов и связи зданий.

use din_storage::{
    content_revision, graphics_revision, rebuild_with_project, sha256_hex, verify, DocumentKind,
    RebuildDocument,
};
use serde_json::{json, Value};

const PROJECT_ID: &str = "project-v3";
const BOARD_ID: &str = "board-1";
const SVG: &str = "<svg/>";

fn board_document(devices: Value) -> Vec<u8> {
    serde_json::to_vec(&json!({
        "schema": "dinproj.board",
        "schemaVersion": 1,
        "documentId": BOARD_ID,
        "projectId": PROJECT_ID,
        "project": {
            "format": "panel-workbench",
            "version": 4,
            "title": "Щит 1",
            "devices": devices,
            "wires": [],
            "customFigures": [],
        },
        "extensions": {},
    }))
    .unwrap()
}

fn project_json(_devices: Value, model_revision: &str, instances: Value) -> Vec<u8> {
    let hash = graphics_revision(SVG);
    let mut model = json!({
        "modelId": "visio-1-808",
        "revision": hash,
        "libraryVersion": 3,
        "status": "active",
        "name": "Реле",
        "code": "K5B1A-32",
        "category": "Защита",
        "manufacturer": "innel",
        "series": "K5",
        "type": "K5B1A",
        "width": 36,
        "height": 89.25,
        "prefix": "QF",
        "graphic": true,
        "din": true,
        "contacts": [],
        "artwork": { "x": 0, "y": 0, "width": 36, "height": 90, "graphicsHash": hash },
    });
    model["revision"] = json!(model_revision);
    serde_json::to_vec(&json!({
        "schema": "din-studio-project",
        "schemaVersion": 3,
        "projectId": PROJECT_ID,
        "units": "mm",
        "name": "Проект",
        "modules": [{ "documentId": BOARD_ID, "kind": "board", "name": "Щит 1", "buildingId": null }],
        "library": null,
        "equipment": {
            "schema": "din-studio-project-equipment",
            "schemaVersion": 3,
            "models": [model],
            "graphics": [{ "hash": hash, "mime": "image/svg+xml", "data": SVG }],
            "instances": instances,
        },
        "metadata": {},
        "extensions": {},
    }))
    .unwrap()
}

fn binding(revision: &str) -> Value {
    json!([{
        "instanceId": "dev-1",
        "documentId": BOARD_ID,
        "modelId": "visio-1-808",
        "modelRevision": revision,
        "libraryVersion": 3,
    }])
}

fn relations() -> Vec<u8> {
    serde_json::to_vec(&json!({
        "schema": "dinproj.relations",
        "schemaVersion": 1,
        "relations": [],
    }))
    .unwrap()
}

fn manifest_for(project: &[u8], document: &[u8], relations: &[u8]) -> Value {
    let document_path = "documents/boards/board-1/document.json";
    json!({
        "schema": "dinproj.manifest",
        "format": "din-studio-dinproj",
        "version": din_storage::CONTAINER_VERSION,
        "manifestVersion": din_storage::MANIFEST_VERSION,
        "projectId": PROJECT_ID,
        "projectRevision": 1,
        "createdAt": "2026-12-17T00:00:00.000Z",
        "generator": "din-storage-test",
        "library": null,
        "project": {
            "path": "project.json",
            "schemaVersion": din_storage::PROJECT_SCHEMA_VERSION,
            "sha256": sha256_hex(project),
            "size": project.len(),
        },
        "features": {
            "required": [
                "core/documents-v3",
                "core/project-equipment-v1",
                "core/relations-v1",
                "core/attachments-sha256-v1",
                "documents.board-v1",
            ],
            "optional": [],
        },
        "documents": [{
            "id": BOARD_ID,
            "kind": "board",
            "schemaVersion": 1,
            "path": document_path,
            "sha256": sha256_hex(document),
            "size": document.len(),
        }],
        "attachments": [],
        "relations": {
            "path": "relations.json",
            "schemaVersion": 1,
            "sha256": sha256_hex(relations),
            "size": relations.len(),
        },
    })
}

fn container_bytes(project: Vec<u8>, document: Vec<u8>, relations: Vec<u8>) -> Vec<u8> {
    let document_path = "documents/boards/board-1/document.json";
    let manifest = manifest_for(&project, &document, &relations);
    din_storage::zip::write_zip(&[
        ("manifest.json", serde_json::to_vec(&manifest).unwrap()),
        ("project.json", project),
        ("relations.json", relations),
        (document_path, document),
    ])
    .unwrap()
}

fn container_bytes_omitting(
    project: Vec<u8>,
    document: Vec<u8>,
    relations: Vec<u8>,
    omit: &str,
) -> Vec<u8> {
    let document_path = "documents/boards/board-1/document.json";
    let manifest = manifest_for(&project, &document, &relations);
    let mut files: Vec<(&str, Vec<u8>)> = vec![
        ("manifest.json", serde_json::to_vec(&manifest).unwrap()),
        ("project.json", project),
        ("relations.json", relations),
        (document_path, document),
    ];
    files.retain(|(name, _)| *name != omit);
    din_storage::zip::write_zip(&files).unwrap()
}

fn valid_container() -> Vec<u8> {
    let hash = graphics_revision(SVG);
    let devices = json!([{ "id": "dev-1", "model": "visio-1-808", "x": 20, "y": 100 }]);
    container_bytes(
        project_json(devices.clone(), &hash, binding(&hash)),
        board_document(devices),
        relations(),
    )
}

fn code_of(bytes: &[u8]) -> &'static str {
    match verify(bytes) {
        Ok(_) => "OK",
        Err(error) => error.code,
    }
}

#[test]
fn content_revision_matches_typescript_vectors() {
    // Эталонные значения получены из `src/shared/canonical.ts`.
    for (text, expected) in [
        ("<svg/>", "57184a00af7c100c"),
        ("Привет", "6fe36adb7235edff"),
        ("<svg xmlns=\"http://www.w3.org/2000/svg\"/>", "93e3f09ac2a0614e"),
        ("line\nbreak", "d37e5d1660dd4a22"),
    ] {
        assert_eq!(content_revision(&Value::String(text.into())), expected, "{text:?}");
        assert_eq!(graphics_revision(text), expected, "{text:?}");
    }
}

#[test]
fn valid_v3_container_exposes_project_level_data() {
    let container = verify(&valid_container()).unwrap();
    assert_eq!(container.manifest.version, 3);
    assert_eq!(container.manifest.manifest_version, 2);
    let project = container.manifest.project.expect("project record");
    assert_eq!(project.path, "project.json");
    let project: Value = serde_json::from_slice(&container.entries["project.json"]).unwrap();
    assert_eq!(project["equipment"]["instances"][0]["instanceId"], "dev-1");
    assert_eq!(project["modules"][0]["documentId"], BOARD_ID);
    assert!(container.warnings.is_empty());
}

#[test]
fn tampered_project_digest_is_rejected() {
    let hash = graphics_revision(SVG);
    let devices = json!([{ "id": "dev-1", "model": "visio-1-808" }]);
    let project = project_json(devices.clone(), &hash, binding(&hash));
    let document = board_document(devices);
    let relations = relations();
    let broken = container_bytes_with_digest(project, document, relations, "0".repeat(64));
    assert_eq!(code_of(&broken), "SHA256_MISMATCH");
    // Контрольный контейнер с корректным дайджестом открывается.
    assert_eq!(code_of(&valid_container()), "OK");
}

fn container_bytes_with_digest(
    project: Vec<u8>,
    document: Vec<u8>,
    relations: Vec<u8>,
    digest: String,
) -> Vec<u8> {
    let document_path = "documents/boards/board-1/document.json";
    let manifest = json!({
        "schema": "dinproj.manifest",
        "format": "din-studio-dinproj",
        "version": din_storage::CONTAINER_VERSION,
        "manifestVersion": din_storage::MANIFEST_VERSION,
        "projectId": PROJECT_ID,
        "projectRevision": 1,
        "createdAt": "2026-12-17T00:00:00.000Z",
        "generator": "din-storage-test",
        "library": null,
        "project": {
            "path": "project.json",
            "schemaVersion": din_storage::PROJECT_SCHEMA_VERSION,
            "sha256": digest,
            "size": project.len(),
        },
        "features": {
            "required": [
                "core/documents-v3",
                "core/project-equipment-v1",
                "core/relations-v1",
                "core/attachments-sha256-v1",
                "documents.board-v1",
            ],
            "optional": [],
        },
        "documents": [{
            "id": BOARD_ID,
            "kind": "board",
            "schemaVersion": 1,
            "path": document_path,
            "sha256": sha256_hex(&document),
            "size": document.len(),
        }],
        "attachments": [],
        "relations": {
            "path": "relations.json",
            "schemaVersion": 1,
            "sha256": sha256_hex(&relations),
            "size": relations.len(),
        },
    });
    din_storage::zip::write_zip(&[
        ("manifest.json", serde_json::to_vec(&manifest).unwrap()),
        ("project.json", project),
        ("relations.json", relations),
        (document_path, document),
    ])
    .unwrap()
}

#[test]
fn dangling_model_revision_is_rejected() {
    let hash = graphics_revision(SVG);
    let devices = json!([{ "id": "dev-1", "model": "visio-1-808" }]);
    // Снимок модели остаётся на реальной ревизии, привязка ссылается на другую.
    let mut project: Value = serde_json::from_slice(&project_json(
        devices.clone(),
        &hash,
        binding("1111111111111111"),
    ))
    .unwrap();
    project["equipment"]["models"][0]["revision"] = json!(hash);
    let bytes = container_bytes(
        serde_json::to_vec(&project).unwrap(),
        board_document(devices),
        relations(),
    );
    assert_eq!(code_of(&bytes), "DANGLING_MODEL_REF");
}

#[test]
fn device_without_binding_is_rejected() {
    let hash = graphics_revision(SVG);
    let devices = json!([
        { "id": "dev-1", "model": "visio-1-808" },
        { "id": "dev-2", "model": "visio-1-808" },
    ]);
    let bytes = container_bytes(
        project_json(devices.clone(), &hash, binding(&hash)),
        board_document(devices),
        relations(),
    );
    assert_eq!(code_of(&bytes), "MISSING_INSTANCE_BINDING");
}

#[test]
fn relations_must_match_modules() {
    let hash = graphics_revision(SVG);
    let devices = json!([{ "id": "dev-1", "model": "visio-1-808" }]);
    let wrong = serde_json::to_vec(&json!({
        "schema": "dinproj.relations",
        "schemaVersion": 1,
        "relations": [{
            "id": "building-board:board-1:board-1",
            "kind": "building-board",
            "from": { "documentId": BOARD_ID },
            "to": { "documentId": BOARD_ID },
        }],
    }))
    .unwrap();
    let bytes = container_bytes(
        project_json(devices.clone(), &hash, binding(&hash)),
        board_document(devices),
        wrong,
    );
    assert_eq!(code_of(&bytes), "RELATIONS_INVALID");
}

#[test]
fn unreferenced_graphics_is_rejected() {
    let hash = graphics_revision(SVG);
    let devices = json!([{ "id": "dev-1", "model": "visio-1-808" }]);
    let mut project: Value = serde_json::from_slice(&project_json(
        devices.clone(),
        &hash,
        binding(&hash),
    ))
    .unwrap();
    project["equipment"]["graphics"]
        .as_array_mut()
        .unwrap()
        .push(json!({ "hash": graphics_revision("<svg id=\"x\"/>"), "mime": "image/svg+xml", "data": "<svg id=\"x\"/>" }));
    let bytes = container_bytes(
        serde_json::to_vec(&project).unwrap(),
        board_document(devices),
        relations(),
    );
    assert_eq!(code_of(&bytes), "UNREFERENCED_GRAPHICS");
}

#[test]
fn rebuild_with_project_updates_digest_and_revision() {
    let bytes = valid_container();
    let container = verify(&bytes).unwrap();
    let hash = graphics_revision(SVG);
    let devices = json!([{ "id": "dev-1", "model": "visio-1-808" }]);
    let mut project: Value = serde_json::from_slice(
        &project_json(devices.clone(), &hash, binding(&hash)),
    )
    .unwrap();
    project["name"] = json!("Проект после правки");
    let project_bytes = serde_json::to_vec(&project).unwrap();
    let documents = [RebuildDocument {
        id: BOARD_ID.into(),
        kind: DocumentKind::Board,
        schema_version: 1,
        bytes: board_document(devices),
    }];
    let rebuilt = rebuild_with_project(
        &container,
        1,
        &documents,
        &relations(),
        Some(&project_bytes),
    )
    .unwrap();
    let next = verify(&rebuilt).unwrap();
    assert_eq!(next.manifest.project_revision, 2);
    let record = next.manifest.project.unwrap();
    assert_eq!(record.sha256, sha256_hex(&project_bytes));
    assert_eq!(record.size, project_bytes.len() as u64);
    let reopened: Value = serde_json::from_slice(&next.entries["project.json"]).unwrap();
    assert_eq!(reopened["name"], "Проект после правки");
}

#[test]
fn undeclared_entry_is_rejected() {
    let hash = graphics_revision(SVG);
    let devices = json!([{ "id": "dev-1", "model": "visio-1-808" }]);
    let project = project_json(devices.clone(), &hash, binding(&hash));
    let document = board_document(devices);
    let relations = relations();
    let document_path = "documents/boards/board-1/document.json";
    let manifest = json!({
        "schema": "dinproj.manifest",
        "format": "din-studio-dinproj",
        "version": din_storage::CONTAINER_VERSION,
        "manifestVersion": din_storage::MANIFEST_VERSION,
        "projectId": PROJECT_ID,
        "projectRevision": 1,
        "createdAt": "2026-12-17T00:00:00.000Z",
        "generator": "din-storage-test",
        "library": null,
        "project": {
            "path": "project.json",
            "schemaVersion": din_storage::PROJECT_SCHEMA_VERSION,
            "sha256": sha256_hex(&project),
            "size": project.len(),
        },
        "features": { "required": ["core/documents-v3", "core/project-equipment-v1"], "optional": [] },
        "documents": [{
            "id": BOARD_ID, "kind": "board", "schemaVersion": 1, "path": document_path,
            "sha256": sha256_hex(&document), "size": document.len(),
        }],
        "attachments": [],
        "relations": {
            "path": "relations.json", "schemaVersion": 1,
            "sha256": sha256_hex(&relations), "size": relations.len(),
        },
    });
    let bytes = din_storage::zip::write_zip(&[
        ("manifest.json", serde_json::to_vec(&manifest).unwrap()),
        ("project.json", project),
        ("relations.json", relations),
        (document_path, document),
        ("assets/extra.bin", vec![1, 2, 3]),
    ])
    .unwrap();
    assert_eq!(code_of(&bytes), "UNDECLARED_ENTRY");
}

#[test]
fn missing_declared_document_is_rejected_without_panic() {
    let hash = graphics_revision(SVG);
    let devices = json!([{ "id": "dev-1", "model": "visio-1-808" }]);
    let bytes = container_bytes_omitting(
        project_json(devices.clone(), &hash, binding(&hash)),
        board_document(devices),
        relations(),
        "documents/boards/board-1/document.json",
    );
    assert_eq!(code_of(&bytes), "DOCUMENT_REGISTRY_INVALID");
}

#[test]
fn missing_relations_entry_is_rejected_without_panic() {
    let hash = graphics_revision(SVG);
    let devices = json!([{ "id": "dev-1", "model": "visio-1-808" }]);
    let bytes = container_bytes_omitting(
        project_json(devices.clone(), &hash, binding(&hash)),
        board_document(devices),
        relations(),
        "relations.json",
    );
    assert_eq!(code_of(&bytes), "MANIFEST_INVALID");
}

#[test]
fn multiple_ifc_attachments_are_rejected() {
    // Portable и TS выбирают единственный IFC: два вложения делают выбор
    // неоднозначным, поэтому контейнер отвергается, а не «побеждает последнее».
    let hash = graphics_revision(SVG);
    let devices = json!([{ "id": "dev-1", "model": "visio-1-808" }]);
    let project = project_json(devices.clone(), &hash, binding(&hash));
    let document = board_document(devices);
    let relations = relations();
    let document_path = "documents/boards/board-1/document.json";
    let ifc = b"ISO-10303-21;".to_vec();
    let mut manifest = manifest_for(&project, &document, &relations);
    manifest["attachments"] = json!([
        { "path": "architecture/model.ifc", "kind": "ifc",
          "sha256": sha256_hex(&ifc), "size": ifc.len() },
        { "path": "buildings/board-1/model.ifc", "kind": "ifc", "documentId": BOARD_ID,
          "sha256": sha256_hex(&ifc), "size": ifc.len() },
    ]);
    let bytes = din_storage::zip::write_zip(&[
        ("manifest.json", serde_json::to_vec(&manifest).unwrap()),
        ("project.json", project),
        ("relations.json", relations),
        (document_path, document),
        ("architecture/model.ifc", ifc.clone()),
        ("buildings/board-1/model.ifc", ifc),
    ])
    .unwrap();
    assert_eq!(code_of(&bytes), "ATTACHMENT_INVALID");
}

#[test]
fn open_corrupted_container_returns_diagnostic() {
    let hash = graphics_revision(SVG);
    let devices = json!([{ "id": "dev-1", "model": "visio-1-808" }]);
    let bytes = container_bytes_omitting(
        project_json(devices.clone(), &hash, binding(&hash)),
        board_document(devices),
        relations(),
        "documents/boards/board-1/document.json",
    );
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("broken.dinproj");
    std::fs::write(&path, bytes).unwrap();
    match din_storage::open(&path) {
        Err(error) => assert_eq!(error.code, "DOCUMENT_REGISTRY_INVALID"),
        Ok(_) => panic!("повреждённый контейнер не должен открываться"),
    }
}

#[test]
fn empty_model_revision_with_snapshot_is_rejected() {
    let hash = graphics_revision(SVG);
    let devices = json!([{ "id": "dev-1", "model": "visio-1-808" }]);
    let bytes = container_bytes(
        project_json(devices.clone(), &hash, binding("")),
        board_document(devices),
        relations(),
    );
    assert_eq!(code_of(&bytes), "DANGLING_MODEL_REF");
}

#[test]
fn empty_revision_without_snapshot_is_accepted_for_legacy_import() {
    // Импорт v1 не знает каталога: снимков нет, ревизия пустая. Это явный
    // маркер, а не обход проверки — при появлении снимка он недопустим.
    let hash = graphics_revision(SVG);
    let devices = json!([{ "id": "dev-1", "model": "visio-1-808" }]);
    let mut project: Value = serde_json::from_slice(
        &project_json(devices.clone(), &hash, binding("")),
    )
    .unwrap();
    project["equipment"]["models"] = json!([]);
    project["equipment"]["graphics"] = json!([]);
    let bytes = container_bytes(
        serde_json::to_vec(&project).unwrap(),
        board_document(devices),
        relations(),
    );
    assert_eq!(code_of(&bytes), "OK");
}

fn building_document() -> Vec<u8> {
    serde_json::to_vec(&json!({
        "schema": "dinproj.building",
        "schemaVersion": 1,
        "documentId": "building-1",
        "projectId": PROJECT_ID,
        "storeys": [],
        "extensions": {},
    }))
    .unwrap()
}

fn two_module_project(devices: Value, hash: &str, instances: Value) -> Vec<u8> {
    let mut project: Value = serde_json::from_slice(&project_json(devices, hash, instances)).unwrap();
    project["modules"] = json!([
        { "documentId": "building-1", "kind": "building", "name": "Здание", "buildingId": null },
        { "documentId": BOARD_ID, "kind": "board", "name": "Щит 1", "buildingId": "building-1" },
    ]);
    serde_json::to_vec(&project).unwrap()
}

fn two_module_container(project: Vec<u8>, board: Vec<u8>, building: Vec<u8>, relations: Vec<u8>) -> Vec<u8> {
    let board_path = "documents/boards/board-1/document.json";
    let building_path = "documents/buildings/building-1/document.json";
    let mut manifest = manifest_for(&project, &board, &relations);
    manifest["documents"].as_array_mut().unwrap().push(json!({
        "id": "building-1",
        "kind": "building",
        "schemaVersion": 1,
        "path": building_path,
        "sha256": sha256_hex(&building),
        "size": building.len(),
    }));
    din_storage::zip::write_zip(&[
        ("manifest.json", serde_json::to_vec(&manifest).unwrap()),
        ("project.json", project),
        ("relations.json", relations),
        (board_path, board),
        (building_path, building),
    ])
    .unwrap()
}

fn building_relation(from: &str, to: &str) -> Value {
    json!({
        "id": "building-board:building-1:board-1",
        "kind": "building-board",
        "from": { "documentId": from },
        "to": { "documentId": to },
    })
}

fn relations_bytes(relations: Value) -> Vec<u8> {
    serde_json::to_vec(&json!({
        "schema": "dinproj.relations",
        "schemaVersion": 1,
        "relations": relations,
    }))
    .unwrap()
}

fn two_module_container_with(relations: Value) -> Vec<u8> {
    let hash = graphics_revision(SVG);
    let devices = json!([{ "id": "dev-1", "model": "visio-1-808" }]);
    two_module_container(
        two_module_project(devices.clone(), &hash, binding(&hash)),
        board_document(devices),
        building_document(),
        relations_bytes(relations),
    )
}

#[test]
fn matching_building_relations_are_accepted() {
    let bytes = two_module_container_with(json!([building_relation("building-1", "board-1")]));
    assert_eq!(code_of(&bytes), "OK");
}

#[test]
fn duplicate_relation_id_is_rejected() {
    let relation = building_relation("building-1", "board-1");
    let bytes = two_module_container_with(json!([relation.clone(), relation]));
    assert_eq!(code_of(&bytes), "RELATION_INVALID");
}

#[test]
fn swapped_relation_ends_are_rejected() {
    let bytes = two_module_container_with(json!([building_relation("board-1", "building-1")]));
    assert_eq!(code_of(&bytes), "RELATIONS_INVALID");
}

#[test]
fn missing_building_relation_is_rejected() {
    let bytes = two_module_container_with(json!([]));
    assert_eq!(code_of(&bytes), "RELATIONS_INVALID");
}

#[test]
fn empty_catalog_code_survives_rebuild() {
    let revision = "model-revision";
    let devices = json!([{ "id": "dev-1", "model": "visio-1-808", "x": 40, "y": 15 }]);
    let mut project: Value = serde_json::from_slice(
        &project_json(devices.clone(), revision, binding(revision))
    ).unwrap();
    project["equipment"]["models"][0]["code"] = json!("");
    let project_bytes = serde_json::to_vec(&project).unwrap();
    let original = container_bytes(project_bytes, board_document(devices), relations());
    let container = verify(&original).unwrap();
    let rebuilt = din_storage::rebase(&container, 1, &Default::default()).unwrap();
    let reopened = verify(&rebuilt).unwrap();
    let saved: Value = serde_json::from_slice(&reopened.entries["project.json"]).unwrap();
    assert_eq!(saved["equipment"]["models"][0]["code"], "");
    assert_eq!(saved["equipment"]["models"][0]["revision"], revision);
    assert_eq!(reopened.manifest.project_revision, 2);
}
