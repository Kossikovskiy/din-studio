use din_storage::zip::write_zip;
use din_storage::{
    migrate_json, open, recover, recover_from_backup, save, verify, Container, MigrateOptions,
    SaveOptions, SaveOutcome,
};
use serde_json::json;
use std::fs;
use std::path::PathBuf;

fn options() -> MigrateOptions {
    MigrateOptions {
        project_id: "proj-h-test".into(),
        board_id: "board-1".into(),
        catalog_id: "fixture-catalog".into(),
        ..MigrateOptions::default()
    }
}

fn source() -> Vec<u8> {
    serde_json::to_vec(&json!({
        "format": "panel-workbench",
        "version": 4,
        "title": "Тестовый щит",
        "devices": [{"id": "dev-1", "model": "m1", "x": 1, "y": 2, "label": "", "notes": ""}],
        "wires": [],
        "customFigures": [],
        "layers": [],
        "guides": [],
    }))
    .unwrap()
}

fn v2(revision: u64) -> Vec<u8> {
    let bytes = migrate_json(&source(), &options()).unwrap().0;
    if revision == 1 {
        return bytes;
    }
    let container = verify(&bytes).unwrap();
    let mut manifest = container.manifest.clone();
    manifest.project_revision = revision;
    let manifest_bytes = serde_json::to_vec(&manifest).unwrap();
    let mut files: Vec<(String, Vec<u8>)> = vec![("manifest.json".into(), manifest_bytes)];
    for (name, data) in &container.entries {
        if name != "manifest.json" {
            files.push((name.clone(), data.clone()));
        }
    }
    let borrowed: Vec<(&str, Vec<u8>)> = files.iter().map(|(n, d)| (n.as_str(), d.clone())).collect();
    write_zip(&borrowed).unwrap()
}

fn workdir() -> PathBuf {
    tempfile::tempdir().unwrap().keep()
}

fn board_content(container: &Container) -> serde_json::Value {
    let path = &container.manifest.documents[0].path;
    serde_json::from_slice(&container.entries[path]).unwrap()
}

#[test]
fn save_new_copy_open_and_restore_content() {
    let dir = workdir();
    let target = dir.join("project.dinproj");
    let bytes = v2(1);
    let outcome = save(&target, &bytes, &SaveOptions::default());
    let SaveOutcome::Saved { path, replaced, backup } = outcome else {
        panic!("{outcome:?}");
    };
    assert!(!replaced);
    assert!(backup.is_none());
    assert_ne!(path, target);
    assert!(!target.exists(), "новый путь не должен перезаписывать исходный");

    let opened = open(&path).unwrap();
    assert_eq!(opened.container.manifest.project_revision, 1);
    assert_eq!(board_content(&opened.container)["project"]["title"], "Тестовый щит");
    assert_eq!(opened.fingerprint.sha256, din_storage::sha256_hex(&bytes));
}

#[test]
fn overwrite_requires_an_explicit_open() {
    let dir = workdir();
    let target = dir.join("project.dinproj");
    fs::write(&target, v2(1)).unwrap();
    let before = fs::read(&target).unwrap();
    // G-01: новый/пустой проект не должен automatically ложиться поверх чужого файла.
    assert!(matches!(
        save(&target, &v2(1), &SaveOptions::default()),
        SaveOutcome::Conflict(_)
    ));
    assert_eq!(fs::read(&target).unwrap(), before);
}

#[test]
fn external_change_blocks_the_write() {
    let dir = workdir();
    let target = dir.join("project.dinproj");
    fs::write(&target, v2(1)).unwrap();
    let opened = open(&target).unwrap();
    fs::write(&target, b"externally changed").unwrap();

    let options = SaveOptions {
        expected_revision: opened.container.manifest.project_revision,
        expected_hash: Some(opened.fingerprint.sha256.clone()),
        expected_len: Some(opened.fingerprint.len),
        owner: "test".into(),
        allow_replace: true,
    };
    assert_eq!(save(&target, &v2(2), &options), SaveOutcome::ExternalChange);
    assert_eq!(fs::read(&target).unwrap(), b"externally changed");
}

#[test]
fn stale_revision_is_rejected() {
    let dir = workdir();
    let target = dir.join("project.dinproj");
    fs::write(&target, v2(1)).unwrap();
    let opened = open(&target).unwrap();
    let fingerprint = opened.fingerprint.clone();

    let base = SaveOptions {
        expected_revision: 1,
        expected_hash: Some(fingerprint.sha256),
        expected_len: Some(fingerprint.len),
        owner: "test".into(),
        allow_replace: true,
    };
    // Попытка записать ту же ревизию поверх открытой.
    assert!(matches!(
        save(&target, &v2(1), &base),
        SaveOutcome::StaleRevision { .. }
    ));
    // Завышенная ожидаемая ревизия тоже не проходит.
    let mut wrong = base.clone();
    wrong.expected_revision = 99;
    assert!(matches!(
        save(&target, &v2(2), &wrong),
        SaveOutcome::StaleRevision { .. }
    ));
    assert_eq!(fs::read(&target).unwrap(), v2(1));
}

#[test]
fn lock_conflict_is_explicit_and_needs_manual_recovery() {
    let dir = workdir();
    let target = dir.join("project.dinproj");
    let lock = target.with_file_name("project.dinproj.lock");
    fs::write(&lock, "other-owner\n123\n").unwrap();

    assert!(matches!(
        save(&target, &v2(1), &SaveOptions::default()),
        SaveOutcome::Conflict(_)
    ));
    assert!(lock.exists(), "чужой lock не удаляется молча");
    let recovery = recover(&target);
    assert!(recovery.lock.as_ref().is_some_and(|s| s.contains("other-owner")));
    fs::remove_file(&lock).unwrap();
    assert!(matches!(
        save(&target, &v2(1), &SaveOptions::default()),
        SaveOutcome::Saved { .. }
    ));
}

#[test]
fn replace_creates_backup_and_recovery_restores_it() {
    let dir = workdir();
    let target = dir.join("project.dinproj");
    fs::write(&target, v2(1)).unwrap();
    let opened = open(&target).unwrap();
    let options = SaveOptions {
        expected_revision: 1,
        expected_hash: Some(opened.fingerprint.sha256),
        expected_len: Some(opened.fingerprint.len),
        owner: "test".into(),
        allow_replace: true,
    };
    let SaveOutcome::Saved { replaced, backup: Some(backup), .. } = save(&target, &v2(2), &options) else {
        panic!("replace failed");
    };
    assert!(replaced);
    assert_eq!(fs::read(&backup).unwrap(), v2(1));
    assert_eq!(open(&target).unwrap().container.manifest.project_revision, 2);

    // Повреждённый результат восстанавливается только явным действием.
    fs::write(&target, b"broken").unwrap();
    recover_from_backup(&target, &backup).unwrap();
    assert_eq!(fs::read(&target).unwrap(), v2(1));
    assert!(backup.exists(), "восстановление не удаляет резервную копию");
}

#[test]
fn writing_revision_n_keeps_a_distinct_copy_for_n_plus_one() {
    let dir = workdir();
    let first = save(&dir.join("p.dinproj"), &v2(1), &SaveOptions::default());
    let second = save(&dir.join("p.dinproj"), &v2(2), &SaveOptions::default());
    let (SaveOutcome::Saved { path: a, .. }, SaveOutcome::Saved { path: b, .. }) = (first, second) else {
        panic!("save failed");
    };
    assert_ne!(a, b);
    assert_eq!(open(&a).unwrap().container.manifest.project_revision, 1);
    assert_eq!(open(&b).unwrap().container.manifest.project_revision, 2);
}

#[test]
fn unverified_container_is_never_written() {
    let dir = workdir();
    let target = dir.join("project.dinproj");
    assert!(matches!(
        save(&target, b"not a zip", &SaveOptions::default()),
        SaveOutcome::IoError(_)
    ));
    assert!(!target.exists());
}
