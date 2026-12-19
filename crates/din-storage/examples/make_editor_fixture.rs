//! Синтетический DINPROJ v2 для ручной проверки: собрать контейнер с
//! документом Щитовой и записать рядом с репозиторием.
//!
//! Запуск: `cargo run -p din-storage --example make_editor_fixture -- <путь.dinproj>`.
//! Проект намеренно пустой: он проходит `parseProject` редактора и не содержит
//! вымышленных SKU. Файл создаётся заново; существующий не перезаписывается.

use din_storage::{migrate_json, MigrateOptions};

const PROJECT: &str = r#"{
  "format": "panel-workbench",
  "version": 4,
  "layout": "free",
  "title": "Тестовый щит DINPROJ v2",
  "devices": [],
  "wires": [],
  "customFigures": [],
  "layers": [
    {"id": "base", "name": "Базовый", "hidden": false, "locked": false, "exclude": false}
  ],
  "guides": []
}"#;

fn main() {
    let target = std::env::args().nth(1).unwrap_or_else(|| {
        "docs/fixtures/dinproj-v2/editor-sample.dinproj".to_string()
    });
    let path = std::path::PathBuf::from(&target);
    if path.exists() {
        eprintln!("Файл уже существует: {} (не перезаписан).", path.display());
        std::process::exit(1);
    }
    let (bytes, report) = migrate_json(
        PROJECT.as_bytes(),
        &MigrateOptions {
            project_id: "proj-editor-sample".into(),
            board_id: "board-1".into(),
            building_id: "building-1".into(),
            created_at: "2026-12-16T00:00:00.000Z".into(),
            ..MigrateOptions::default()
        },
    )
    .expect("миграция синтетического проекта");
    assert!(report.preserved, "инвентарь миграции должен совпасть");
    // Байты уже собраны и проверяются ещё раз перед записью: имя фикстуры
    // должно быть предсказуемым, поэтому atomic-save с переименованием не нужен.
    din_storage::verify(&bytes).expect("контейнер проходит проверку");
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).expect("каталог фикстуры");
    }
    std::fs::write(&path, &bytes).expect("запись фикстуры");
    println!("Записан {}", path.display());
}
