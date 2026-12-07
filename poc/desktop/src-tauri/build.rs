fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&["project_open", "project_accept", "project_save", "project_recent", "project_clear"])
    )).expect("Tauri build metadata");
}
