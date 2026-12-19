fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "project_open", "project_accept", "project_save", "project_recent", "project_clear",
            "project_save_dinproj", "dinproj_v2_inspect",
            "core_open", "core_save", "core_checkpoint", "core_create_v2", "core_close", "core_state",
            "core_select_document", "core_create_building", "core_create_board", "core_delete_document",
            "data_info", "portable_enable", "settings_get", "settings_set",
            "backup_list", "backup_create", "backup_restore",
            "library_list", "library_import", "library_export",
            "portable_migrate"
        ])))
    .expect("Tauri build metadata");
}
