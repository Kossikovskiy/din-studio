use din_storage::{inventory, probe, verify, Severity};
use std::path::PathBuf;

fn fixture(name: &str) -> Vec<u8> {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../docs/fixtures/dinproj-v2")
        .join(name);
    std::fs::read(path).expect("fixture must exist")
}

fn code_of(name: &str) -> &'static str {
    match verify(&fixture(name)) {
        Ok(_) => "OK",
        Err(error) => error.code,
    }
}

#[test]
fn valid_fixtures_are_accepted() {
    for (name, documents) in [
        ("empty.dinproj", 0),
        ("board-single.dinproj", 1),
        ("boards-shared-local-id.dinproj", 2),
        ("buildings-two.dinproj", 4),
        ("with-ifc.dinproj", 1),
        ("missing-catalog-model.dinproj", 1),
    ] {
        let container = verify(&fixture(name)).unwrap_or_else(|e| panic!("{name}: {e}"));
        assert_eq!(container.manifest.documents.len(), documents, "{name}");
        assert_eq!(container.manifest.version, 2);
        assert_eq!(container.entries.len(), 2 + documents + container.manifest.attachments.len());
    }
}

#[test]
fn shared_local_ids_across_documents_are_normal() {
    let container = verify(&fixture("boards-shared-local-id.dinproj")).unwrap();
    assert_eq!(container.manifest.documents.len(), 2);
    let relations: serde_json::Value = serde_json::from_slice(&container.entries["relations.json"]).unwrap();
    assert!(!relations["relations"].as_array().unwrap().is_empty());
}

#[test]
fn custom_figures_and_extensions_survive_verification() {
    let container = verify(&fixture("board-single.dinproj")).unwrap();
    let path = &container.manifest.documents[0].path;
    let document: serde_json::Value = serde_json::from_slice(&container.entries[path]).unwrap();
    let project = &document["project"];
    assert!(!project["customFigures"].as_array().unwrap().is_empty());
    assert!(!document["extensions"].as_object().unwrap().is_empty());
}

#[test]
fn ifc_attachment_bytes_and_name_are_preserved() {
    let container = verify(&fixture("with-ifc.dinproj")).unwrap();
    let attachment = &container.manifest.attachments[0];
    let bytes = &container.entries[&attachment.path];
    assert_eq!(bytes.len() as u64, attachment.size);
    assert_eq!(din_storage::sha256_hex(bytes), attachment.sha256);
    assert!(attachment.original_name.as_ref().is_some_and(|n| n.ends_with(".ifc")));
}

#[test]
fn missing_catalog_is_a_warning_not_a_failure() {
    let container = verify(&fixture("missing-catalog-model.dinproj")).unwrap();
    assert_eq!(container.warnings.len(), 1);
    assert_eq!(container.warnings[0].code, "CATALOG_MODEL_MISSING");
    assert_eq!(container.warnings[0].severity, Severity::Warning);
}

#[test]
fn rejected_fixtures_report_the_documented_codes() {
    assert_eq!(code_of("unknown-version.dinproj"), "VERSION_UNSUPPORTED");
    assert_eq!(code_of("unknown-capability.dinproj"), "CAPABILITY_UNSUPPORTED");
    assert_eq!(code_of("corrupt-archive.dinproj"), "ARCHIVE_INVALID");
    assert_eq!(code_of("conflicting-paths.dinproj"), "PATH_CONFLICT");
    assert_eq!(code_of("duplicate-ids.dinproj"), "DOCUMENT_ID_DUPLICATE");
    assert_eq!(code_of("decoy-project-json.dinproj"), "UNDECLARED_ENTRY");
}

#[test]
fn probe_summarises_unknown_versions_without_opening() {
    for name in ["unknown-version.dinproj", "unknown-capability.dinproj"] {
        let summary = probe(&fixture(name)).unwrap();
        assert_eq!(summary.format.as_deref(), Some("din-studio-dinproj"));
        assert!(summary.version.is_some());
        assert!(summary.project_id.is_some());
        assert!(summary.names.contains(&"manifest.json".to_string()));
    }
}

#[test]
fn inventory_captures_ids_and_attachment_hashes() {
    let container = verify(&fixture("with-ifc.dinproj")).unwrap();
    let inventory = inventory(&container);
    assert_eq!(inventory.document_ids, container.manifest.documents.iter().map(|d| d.id.clone()).collect::<Vec<_>>());
    assert_eq!(inventory.attachment_hashes.len(), 1);
    assert_eq!(inventory.attachment_hashes[0].1, container.manifest.attachments[0].sha256);
}
