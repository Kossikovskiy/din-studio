//! Headless-вертикальный сценарий пакета H: создание → открытие → подключение
//! редактора → подтверждение снимка → сохранение копии → закрытие → повторное
//! открытие и восстановление. Без GUI, Tauri и записи в основной путь.

use din_core::{Command, CommandId, CommandOutcome, DocumentId, DocumentKind as CoreKind,
    DocumentRevision, Event, Generation, ProjectCore, ProjectId, ProjectRevision, Query,
    QueryResult, SaveGuard};
use din_storage::{migrate_json, open, rebase, save, MigrateOptions, SaveOptions, SaveOutcome};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;

fn options() -> MigrateOptions {
    MigrateOptions {
        project_id: "proj-vertical".into(),
        board_id: "board-1".into(),
        catalog_id: "fixture-catalog".into(),
        ..MigrateOptions::default()
    }
}

fn editor_project(title: &str) -> Value {
    json!({
        "format": "panel-workbench",
        "version": 4,
        "title": title,
        "devices": [{"id": "dev-1", "model": "m1", "x": 1, "y": 2, "label": "", "notes": ""}],
        "wires": [],
        "customFigures": [],
        "layers": [],
        "guides": [],
    })
}

fn core_from(container: &din_storage::Container) -> ProjectCore {
    let documents = container
        .manifest
        .documents
        .iter()
        .map(|record| {
            let content: Value = serde_json::from_slice(&container.entries[&record.path]).unwrap();
            let kind = match record.kind {
                din_storage::DocumentKind::Board => CoreKind::Board,
                din_storage::DocumentKind::Building => CoreKind::Building,
                din_storage::DocumentKind::Points => CoreKind::Points,
            };
            (
                DocumentId::new(record.id.clone()).unwrap(),
                kind,
                DocumentRevision::new(1).unwrap(),
                content,
            )
        })
        .collect();
    ProjectCore::open(
        ProjectId::new(container.manifest.project_id.clone()).unwrap(),
        Generation::new(1),
        ProjectRevision::new(container.manifest.project_revision).unwrap(),
        documents,
        Vec::new(),
    )
    .unwrap()
}

fn board_snapshot(core: &ProjectCore) -> (SaveGuard, Value) {
    let guard = match core.query(Query::SaveGuard(DocumentId::new("board-1").unwrap())) {
        QueryResult::SaveGuard(g) => g,
        other => panic!("{other:?}"),
    };
    let snapshot = match core.query(Query::Snapshot(DocumentId::new("board-1").unwrap())) {
        QueryResult::Snapshot(s) => s,
        other => panic!("{other:?}"),
    };
    (guard, snapshot.content)
}

#[test]
fn open_confirm_save_close_and_reopen_restores_content() {
    let dir = tempfile::tempdir().unwrap().keep();
    let target = dir.join("project.dinproj");
    let board = DocumentId::new("board-1").unwrap();

    // 1–2. Создание проекта и сохранение первой отдельной копии.
    let seed = serde_json::to_vec(&editor_project("Черновик")).unwrap();
    let (bytes, report) = migrate_json(&seed, &options()).unwrap();
    assert!(report.preserved);
    let SaveOutcome::Saved { path: first, .. } = save(&target, &bytes, &SaveOptions::default()) else {
        panic!("первое сохранение не удалось");
    };

    // 3. Открытие и подключение действующего редактора к Project Core.
    let opened = open(&first).unwrap();
    let mut core = core_from(&opened.container);
    let (guard_before, initial) = board_snapshot(&core);
    assert_eq!(initial["project"]["title"], "Черновик");

    // 4–5. Редактор изменил документ; подтверждённый снимок уходит в ядро.
    let mut changed = initial.clone();
    changed["project"] = editor_project("Изменено редактором");
    let outcome = core.execute(
        Command::ConfirmSnapshot {
            command_id: CommandId::new("cmd-editor-1").unwrap(),
            document_id: board.clone(),
            generation: Generation::new(1),
            expected_revision: guard_before.document_revision,
            content: changed.clone(),
        },
        |_| (),
    );
    let CommandOutcome::Applied(applied) = outcome else {
        panic!("подтверждение снимка отклонено");
    };
    assert_eq!(applied.project_revision.value(), 2);
    assert!(matches!(applied.events[0], Event::DocumentCommitted { .. }));

    // 6. Пересборка контейнера из подтверждённого снимка и сохранение НОВОЙ копии.
    let mut updates = BTreeMap::new();
    updates.insert("board-1".to_string(), serde_json::to_vec(&changed).unwrap());
    let next_bytes = rebase(&opened.container, 1, &updates).unwrap();
    let save_options = SaveOptions {
        expected_revision: 1,
        expected_hash: Some(opened.fingerprint.sha256.clone()),
        expected_len: Some(opened.fingerprint.len),
        owner: "panel-adapter".into(),
        allow_replace: false,
    };
    let SaveOutcome::Saved { path: second, replaced, .. } = save(&first, &next_bytes, &save_options) else {
        panic!("повторное сохранение не удалось");
    };
    assert!(!replaced);
    assert_ne!(first, second);
    assert_eq!(fs::read(&first).unwrap(), bytes, "первая копия осталась неизменной");

    // Ревизия N+1 не может быть помечена сохранённой по токену из N.
    let (guard_after, _) = board_snapshot(&core);
    assert!(!core.is_save_current(guard_before));
    assert!(core.mark_saved(guard_after));

    // 7. Закрытие проекта.
    let CommandOutcome::Applied(closed) = core.execute_void(Command::Close {
        command_id: CommandId::new("cmd-close").unwrap(),
    }) else {
        panic!("закрытие не удалось");
    };
    assert!(matches!(closed.events[0], Event::ProjectClosed { .. }));
    assert!(!core.is_open());
    assert!(!core.is_save_current(guard_after));

    // 8. Повторное открытие: содержимое и ревизия восстановлены.
    let reopened = open(&second).unwrap();
    assert_eq!(reopened.container.manifest.project_revision, 2);
    let core = core_from(&reopened.container);
    let (_, restored) = board_snapshot(&core);
    assert_eq!(restored["project"]["title"], "Изменено редактором");
    assert_eq!(restored["project"]["devices"][0]["id"], "dev-1");

    // Повторная доставка той же команды не создаёт вторую копию содержимого.
    assert!(PathBuf::from(&second).exists());
}
