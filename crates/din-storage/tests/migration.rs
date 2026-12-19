use din_storage::zip::write_zip;
use din_storage::{migrate_json, migrate_v1, sha256_hex, verify, AttachmentKind, MigrateOptions};
use serde_json::{json, Value};

fn options() -> MigrateOptions {
    MigrateOptions {
        project_id: "proj-migrated".into(),
        board_id: "board-1".into(),
        building_id: "building-1".into(),
        catalog_id: "fixture-catalog".into(),
        ..MigrateOptions::default()
    }
}

#[test]
fn json_migration_is_lossless_and_read_only() {
    let source = serde_json::to_vec(&json!({
        "format": "panel-workbench",
        "version": 4,
        "title": "Щит",
        "devices": [{"id": "dev-1", "model": "x"}, {"id": "dev-2", "model": "y"}],
        "wires": [{"id": "wire-1", "from": {"device": "dev-1"}, "to": {"device": "dev-2"}}],
        "customFigures": [{"id": "fig-1"}],
        "unknownFutureField": {"nested": [1, 2, 3]},
        "layers": [],
        "guides": [],
    }))
    .unwrap();
    let source_hash = sha256_hex(&source);

    let (bytes, report) = migrate_json(&source, &options()).unwrap();
    assert!(report.preserved);
    assert_eq!(report.source_sha256, source_hash);
    assert_eq!(sha256_hex(&source), source_hash, "исходник не изменён");

    let container = verify(&bytes).unwrap();
    assert_eq!(container.manifest.project_id, "proj-migrated");
    assert_eq!(container.manifest.documents.len(), 1);
    let path = &container.manifest.documents[0].path;
    let document: Value = serde_json::from_slice(&container.entries[path]).unwrap();
    assert_eq!(document["schema"], "dinproj.board");
    let project = &document["project"];
    assert_eq!(project["title"], "Щит");
    assert_eq!(project["devices"].as_array().unwrap().len(), 2);
    assert_eq!(project["wires"].as_array().unwrap().len(), 1);
    assert_eq!(project["customFigures"].as_array().unwrap().len(), 1);
    assert_eq!(project["unknownFutureField"]["nested"], json!([1, 2, 3]));
}

#[test]
fn json_migration_rejects_a_non_panel_document() {
    assert!(migrate_json(b"{\"devices\":{}}", &options()).is_err());
}

#[test]
fn v1_migration_preserves_ifc_bytes_electrical_and_custom_figures() {
    let project = json!({
        "format": "panel-workbench",
        "version": 4,
        "devices": [{"id": "dev-1", "model": "x"}],
        "wires": [],
        "customFigures": [{"id": "fig-1"}],
    });
    let electrical = json!({"points": [{"id": "p-1"}], "cables": []});
    let ifc: Vec<u8> = b"ISO-10303-21;\nHEADER;\n\x00\xffbinary tail".to_vec();
    let files: Vec<(&str, Vec<u8>)> = vec![
        ("project.json", serde_json::to_vec(&project).unwrap()),
        ("electrical/electrical.json", serde_json::to_vec(&electrical).unwrap()),
        ("architecture/model.ifc", ifc.clone()),
        ("architecture/model.ifc-name", b"Original model.ifc".to_vec()),
    ];
    let source = write_zip(&files).unwrap();
    let source_hash = sha256_hex(&source);

    let (bytes, report) = migrate_v1(&source, &options()).unwrap();
    assert!(report.preserved);
    assert_eq!(sha256_hex(&source), source_hash, "исходный DINPROJ v1 не изменён");
    assert_eq!(report.attachment_hashes.len(), 1);

    let container = verify(&bytes).unwrap();
    assert_eq!(container.manifest.documents.len(), 2);
    let attachment = &container.manifest.attachments[0];
    assert!(matches!(attachment.kind, AttachmentKind::Ifc));
    assert_eq!(attachment.original_name.as_deref(), Some("Original model.ifc"));
    assert_eq!(container.entries[&attachment.path], ifc, "байты IFC не изменены");
    assert_eq!(attachment.sha256, sha256_hex(&ifc));

    let board_path = &container.manifest.documents[0].path;
    let board: Value = serde_json::from_slice(&container.entries[board_path]).unwrap();
    assert_eq!(board["extensions"]["electrical"], electrical);
    assert!(board["extensions"]["electrical"].is_object());
}

#[test]
fn migration_output_is_a_fresh_copy_with_revision_one() {
    let source = serde_json::to_vec(&json!({"devices": [], "wires": []})).unwrap();
    let (bytes, _) = migrate_json(&source, &options()).unwrap();
    let container = verify(&bytes).unwrap();
    assert_eq!(container.manifest.project_revision, 1);
    assert_eq!(container.manifest.format, "din-studio-dinproj");
    assert_eq!(container.manifest.version, din_storage::CONTAINER_VERSION);
    assert_eq!(container.manifest.manifest_version, din_storage::MANIFEST_VERSION);
    assert!(container.manifest.project.is_some());
}
