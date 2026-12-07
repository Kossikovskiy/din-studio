//! Portable data storage for the DIN Studio desktop PoC.
//!
//! Data root resolution:
//!   - when the directory that holds the running EXE is writable, a folder
//!     `DINStudioPortable` beside the EXE becomes the data root (portable mode);
//!   - otherwise the standard Windows app-data directory (`app_data_dir()`) is
//!     used (standard mode) — the same place recent projects were stored before.
//!
//! Nothing is ever deleted or moved automatically. A voluntary, copy-only,
//! size-verifying migration can copy existing app-data files into the portable
//! root; the source is always kept.
//!
//! This module is pure logic + `std::fs` so it can be unit tested without a
//! Tauri runtime.

use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

pub const PORTABLE_DIR: &str = "DINStudioPortable";
pub const SETTINGS_FILE: &str = "settings.json";
pub const RECENT_FILE: &str = "recent-projects.json";
pub const BACKUPS_DIR: &str = "backups";
pub const LIBRARIES_DIR: &str = "libraries";

pub const SETTINGS_LIMIT: usize = 5_000_000;
pub const BACKUP_LIMIT: usize = 150_000_000;
pub const LIBRARY_LIMIT: usize = 50_000_000;

type Res<T> = Result<T, String>;
fn err(e: impl std::fmt::Display) -> String { e.to_string() }

#[derive(Serialize, Deserialize, Debug, Clone, Default)]
pub struct DataRoot { pub root: PathBuf, pub portable: bool }

/// `DINStudioPortable` beside the given directory (normally the EXE dir).
pub fn portable_root(exe_dir: &Path) -> PathBuf { exe_dir.join(PORTABLE_DIR) }

/// True when `dir` can be created and written to. Leaves no persistent file:
/// the check writes a probe file and removes it afterwards.
pub fn ensure_dir_writable(dir: &Path) -> bool {
    if fs::create_dir_all(dir).is_err() { return false; }
    let probe = dir.join(format!("din-studio-portable-check-{}.tmp", std::process::id()));
    let mut f = match fs::File::create(&probe) { Ok(f) => f, Err(_) => return false };
    if f.write_all(b"din-studio-portable-check").is_err() { let _ = fs::remove_file(&probe); return false; }
    if f.sync_all().is_err() { let _ = fs::remove_file(&probe); return false; }
    drop(f);
    fs::remove_file(&probe).is_ok()
}

/// Resolve the data root. Portable wins only when the EXE directory actually
/// exists and its `DINStudioPortable` folder can be created and written to.
pub fn resolve_data_root(exe_dir: Option<&Path>, app_data: Option<&Path>) -> DataRoot {
    if let Some(dir) = exe_dir {
        if dir.exists() {
            let root = portable_root(dir);
            if ensure_dir_writable(&root) { return DataRoot { root, portable: true }; }
        }
    }
    match app_data {
        Some(d) => DataRoot { root: d.to_path_buf(), portable: false },
        None => DataRoot { root: PathBuf::new(), portable: false },
    }
}

/// Reject a name that is not a plain file name (no path components, control or
/// reserved characters, non-empty, ends with `.json`).
fn safe_name(name: &str) -> Res<String> {
    let trimmed = name.trim();
    if trimmed.is_empty() { return Err("Empty file name".into()); }
    if trimmed.contains(|c: char| c.is_control()) { return Err("Control character in name".into()); }
    if trimmed.contains(|c: char| c == '/' || c == '\\' || c == ':' || "<>\"|?*".contains(c)) {
        return Err("Path separator or reserved character in name".into());
    }
    let chars: Vec<char> = trimmed.chars().collect();
    if !ends_ignore_ascii_case(&chars, ".json") { return Err("Name must end with .json".into()); }
    let safe: String = chars.iter().take(120).collect();
    if safe.is_empty() || safe == ".json" { return Err("Invalid file name".into()); }
    Ok(safe)
}

fn ends_ignore_ascii_case(chars: &[char], suffix: &str) -> bool {
    if chars.len() < suffix.len() { return false; }
    let tail: String = chars[chars.len() - suffix.len()..].iter().collect();
    tail.eq_ignore_ascii_case(suffix)
}

/// Join `name` under `dir` only if it resolves strictly inside `dir`.
pub fn safe_join(dir: &Path, name: &str) -> Res<PathBuf> {
    let safe = safe_name(name)?;
    let out = dir.join(&safe);
    let out_name = out.file_name().map(|s| s.to_string_lossy().into_owned());
    if out_name.as_deref() != Some(&safe) { return Err("Resolved name differs".into()); }
    if out.parent() != Some(dir) { return Err("Escapes target directory".into()); }
    Ok(out)
}

// ---------------------------------------------------------------- settings

pub fn settings_path(root: &Path) -> PathBuf { root.join(SETTINGS_FILE) }

pub fn read_settings(root: &Path) -> Res<serde_json::Value> {
    let p = settings_path(root);
    if !p.exists() { return Ok(serde_json::Value::Object(serde_json::Map::new())); }
    read_json_value(&p, SETTINGS_LIMIT)
}

pub fn write_settings(root: &Path, value: &serde_json::Value) -> Res<()> {
    if let Some(obj) = value.as_object() { if obj.len() > 10_000 { return Err("Too many settings keys".into()); } }
    let bytes = serde_json::to_vec(value).map_err(err)?;
    if bytes.len() > SETTINGS_LIMIT { return Err("Settings exceed 5 MB".into()); }
    let p = settings_path(root);
    if let Some(dir) = p.parent() { if fs::create_dir_all(dir).is_err() { return Err("Cannot create settings dir".into()); } }
    atomic_write(&p, &bytes)
}

// ---------------------------------------------------------------- backups

pub fn backups_dir(root: &Path) -> PathBuf { root.join(BACKUPS_DIR) }

pub fn backup_file_name(suggested: &str) -> String {
    let safe: String = suggested.chars().filter(|c| !c.is_control() && !"<>:\"/\\|?*".contains(*c)).take(80).collect();
    let base = if safe.trim().is_empty() { "backup".into() } else { safe.trim().to_string() };
    format!("{base}_{}.json", timestamp())
}

fn timestamp() -> String {
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default();
    let secs = now.as_secs();
    let (y, mo, d) = civil_from_days((secs / 86400) as i64);
    let sod = secs % 86400;
    format!("{:04}{:02}{:02}_{:02}{:02}{:02}", y, mo, d, sod / 3600, (sod % 3600) / 60, sod % 60)
}

// Howard Hinnant's civil_from_days, days since 1970-01-01.
fn civil_from_days(mut z: i64) -> (i32, u8, u8) {
    z += 719468;
    let era = if z >= 0 { z } else { z - 146096 } / 146097;
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let mut y = (yoe as i32) + (era as i32) * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u8;
    let mo = (mp + if mp < 10 { 3 } else { -9 }) as u8;
    if mo <= 2 { y += 1; }
    (y, mo, d)
}

pub fn backup_list(root: &Path) -> Res<Vec<String>> {
    let dir = backups_dir(root);
    if !dir.exists() { return Ok(Vec::new()); }
    let mut names: Vec<String> = fs::read_dir(&dir)
        .map_err(err)?
        .filter_map(|e| e.ok())
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .filter(|n| n.ends_with(".json"))
        .collect();
    names.sort_by(|a, b| b.cmp(a));
    Ok(names)
}

pub fn backup_create(root: &Path, text: &str, suggested: &str) -> Res<String> {
    validate_project(text)?;
    let dir = backups_dir(root);
    if fs::create_dir_all(&dir).is_err() { return Err("Cannot create backups dir".into()); }
    let name = backup_file_name(suggested);
    let p = safe_join(&dir, &name)?;
    atomic_write(&p, text.as_bytes())?;
    Ok(name)
}

pub fn backup_read(root: &Path, name: &str) -> Res<String> {
    read_json_text(&safe_join(&backups_dir(root), name)?, BACKUP_LIMIT)
}

// -------------------------------------------------------------- libraries

pub fn libraries_dir(root: &Path) -> PathBuf { root.join(LIBRARIES_DIR) }

pub fn library_list(root: &Path) -> Res<Vec<String>> {
    let dir = libraries_dir(root);
    if !dir.exists() { return Ok(Vec::new()); }
    let mut names: Vec<String> = fs::read_dir(&dir)
        .map_err(err)?
        .filter_map(|e| e.ok())
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .filter(|n| n.ends_with(".json"))
        .collect();
    names.sort();
    Ok(names)
}

pub fn library_import(root: &Path, name: &str, text: &str) -> Res<()> {
    let value: serde_json::Value = serde_json::from_str(text.trim_start_matches('\u{feff}')).map_err(err)?;
    if !value.is_object() { return Err("Library manifest must be a JSON object".into()); }
    if text.as_bytes().len() > LIBRARY_LIMIT { return Err("Library exceeds 50 MB".into()); }
    let dir = libraries_dir(root);
    if fs::create_dir_all(&dir).is_err() { return Err("Cannot create libraries dir".into()); }
    let p = safe_join(&dir, name)?;
    atomic_write(&p, text.as_bytes())
}

pub fn library_read(root: &Path, name: &str) -> Res<String> {
    read_text(&safe_join(&libraries_dir(root), name)?, LIBRARY_LIMIT)
}

// -------------------------------------------------------------- migration

#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct MigrateItem { pub file: String, pub status: String, pub bytes: Option<u64> }

#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct MigrateReport {
    pub mode: String,
    pub source: String,
    pub dest: String,
    pub items: Vec<MigrateItem>,
    pub deleted: bool,
}

/// Copy-only, never-deleting, voluntary migration from the standard app-data
/// dir to the resolved data root. Files already present in `dest` are skipped
/// (not overwritten). Each copied file is size-verified; a mismatched copy is
/// removed (only the copy) and reported as `size-mismatch`. The source is
/// never touched.
pub fn migrate(src: &Path, dest: &Path) -> MigrateReport {
    let mut items = Vec::new();
    if src == dest || !src.exists() {
        return MigrateReport { mode: "none".into(), source: src.to_string_lossy().into_owned(), dest: dest.to_string_lossy().into_owned(), items, deleted: false };
    }
    for fname in [SETTINGS_FILE, RECENT_FILE] {
        let s = src.join(fname);
        if s.is_file() { items.push(copy_item(&s, &dest.join(fname))); }
    }
    for label in [BACKUPS_DIR, LIBRARIES_DIR] {
        let sdir = src.join(label);
        if !sdir.exists() { continue; }
        let ddir = dest.join(label);
        let _ = fs::create_dir_all(&ddir);
        if let Ok(entries) = fs::read_dir(&sdir) {
            for e in entries.flatten() {
                if !e.file_type().map(|t| t.is_file()).unwrap_or(false) { continue; }
                let n = e.file_name().to_string_lossy().into_owned();
                if !n.ends_with(".json") { continue; }
                items.push(copy_item(&sdir.join(&n), &ddir.join(&n)));
            }
        }
    }
    MigrateReport { mode: "migrated".into(), source: src.to_string_lossy().into_owned(), dest: dest.to_string_lossy().into_owned(), items, deleted: false }
}

fn copy_item(src: &Path, dst: &Path) -> MigrateItem {
    let file = src.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    if dst.exists() { return MigrateItem { file, status: "skipped-existing".into(), bytes: None }; }
    if let Some(dir) = dst.parent() { let _ = fs::create_dir_all(dir); }
    match fs::copy(src, dst) {
        Ok(n) => {
            let ok = dst.metadata().ok().map(|m| m.len()) == Some(n);
            let status = if ok { "copied" } else { "size-mismatch" };
            if !ok { let _ = fs::remove_file(dst); }
            MigrateItem { file, status: status.into(), bytes: Some(n) }
        }
        Err(e) => MigrateItem { file, status: format!("error:{e}"), bytes: None },
    }
}

// ---------------------------------------------------------------- helpers

pub fn validate_project(text: &str) -> Res<()> {
    if text.len() > BACKUP_LIMIT { return Err("Project exceeds 150 MB".into()); }
    let value: serde_json::Value = serde_json::from_str(text.trim_start_matches('\u{feff}')).map_err(err)?;
    if !value.is_object() || !value["devices"].is_array() || !value["wires"].is_array() { return Err("Not a DIN Studio project".into()); }
    Ok(())
}

fn read_json_value(path: &Path, limit: usize) -> Res<serde_json::Value> {
    let text = read_text(path, limit)?;
    serde_json::from_str(text.trim_start_matches('\u{feff}')).map_err(err)
}

fn read_json_text(path: &Path, limit: usize) -> Res<String> { read_text(path, limit) }

fn read_text(path: &Path, limit: usize) -> Res<String> {
    let mut data = Vec::new();
    fs::File::open(path).map_err(err)?.take((limit + 1) as u64).read_to_end(&mut data).map_err(err)?;
    if data.len() > limit { return Err("File exceeds limit".into()); }
    String::from_utf8(data).map_err(err)
}

fn atomic_write(path: &Path, bytes: &[u8]) -> Res<()> {
    let parent = path.parent().ok_or("Missing parent directory")?;
    let mut tmp = tempfile::NamedTempFile::new_in(parent).map_err(err)?;
    tmp.write_all(bytes).map_err(err)?;
    tmp.as_file().sync_all().map_err(err)?;
    tmp.persist(path).map_err(err)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp_root() -> PathBuf { tempfile::tempdir().unwrap().keep() }

    fn writable_exe_dir() -> (tempfile::TempDir, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let exe = dir.path().join("din-studio-desktop-poc.exe");
        let _ = fs::write(&exe, b"exe");
        (dir, exe)
    }

    fn nonexistent_exe_dir() -> PathBuf { tmp_root().join("does-not-exist") }

    #[test]
    fn portable_root_is_beside_exe() {
        let exe_dir = Path::new(r"C:\Apps\DIN Studio");
        assert_eq!(portable_root(exe_dir), PathBuf::from(r"C:\Apps\DIN Studio\DINStudioPortable"));
    }

    #[test]
    fn resolve_prefers_writable_exe_dir() {
        let (dir, _exe) = writable_exe_dir();
        let app_data = tmp_root();
        let r = resolve_data_root(Some(dir.path()), Some(app_data.as_path()));
        assert!(r.portable);
        assert!(r.root.ends_with(PORTABLE_DIR));
        assert!(r.root.starts_with(dir.path()));
    }

    #[test]
    fn resolve_falls_back_when_exe_dir_missing_or_unwritable() {
        let app_data = tmp_root();
        // missing exe dir: portable root must not be fabricated -> standard mode
        let r = resolve_data_root(Some(nonexistent_exe_dir().as_path()), Some(app_data.as_path()));
        assert_eq!(r.root, app_data);
        assert!(!r.portable);
        // an exe dir that is actually a file (not a directory): parent is not a
        // writable directory -> portable creation fails -> standard mode
        let (_dir, exe) = writable_exe_dir();
        let _ = fs::write(&exe, b"exe");
        let r2 = resolve_data_root(Some(exe.as_path()), Some(app_data.as_path()));
        assert_eq!(r2.root, app_data);
        assert!(!r2.portable);
        // no exe dir at all: always standard
        let r3 = resolve_data_root(None, Some(app_data.as_path()));
        assert_eq!(r3.root, app_data);
        assert!(!r3.portable);
    }

    #[test]
    fn ensure_dir_writable_creates_and_leaves_no_junk() {
        let root = tmp_root();
        let d = root.join("DINStudioPortable");
        assert!(!d.exists());
        assert!(ensure_dir_writable(&d));
        assert!(d.is_dir());
        let entries: Vec<_> = fs::read_dir(&d).unwrap().collect();
        assert!(entries.is_empty(), "writable check must leave no persistent file");
    }

    #[test]
    fn settings_roundtrip_and_defaults() {
        let root = tmp_root();
        assert!(read_settings(&root).unwrap().is_object());
        let v = serde_json::json!({ "theme": "light", "zoom": 1.25 });
        write_settings(&root, &v).unwrap();
        assert_eq!(read_settings(&root).unwrap(), v);
    }

    #[test]
    fn settings_rejects_huge_value() {
        let root = tmp_root();
        let big = serde_json::Value::String("x".repeat(SETTINGS_LIMIT + 1));
        assert!(write_settings(&root, &big).is_err());
    }

    #[test]
    fn backup_create_list_read_roundtrip() {
        let root = tmp_root();
        let text = r#"{"version":4,"devices":[],"wires":[]}"#;
        let name = backup_create(&root, text, "Skandi").unwrap();
        assert!(name.ends_with(".json"));
        let list = backup_list(&root).unwrap();
        assert_eq!(list, vec![name.clone()]);
        assert_eq!(backup_read(&root, &name).unwrap(), text);
    }

    #[test]
    fn backup_rejects_non_project() {
        let root = tmp_root();
        assert!(backup_create(&root, "not json", "x").is_err());
        assert!(backup_create(&root, r#"{"devices":[]}"#, "x").is_err());
        assert!(backup_read(&root, "missing.json").is_err());
    }

    #[test]
    fn library_import_rejects_unsafe_names_and_non_objects() {
        let root = tmp_root();
        assert!(library_import(&root, "my-figures.json", r#"{"name":"ok"}"#).is_ok());
        assert!(library_import(&root, "evil/../../secret.json", r#"{"name":"x"}"#).is_err());
        assert!(library_import(&root, "noext", r#"{"name":"x"}"#).is_err());
        assert!(library_import(&root, "control\u{0001}.json", r#"{"name":"x"}"#).is_err());
        assert!(library_import(&root, "a.json", r#"[]"#).is_err());
        assert!(library_import(&root, "b.json", r#"{"name":"ok"}"#).is_ok());
    }

    #[test]
    fn library_roundtrip_and_sorted_list() {
        let root = tmp_root();
        library_import(&root, "b.json", r#"{"k":"b"}"#).unwrap();
        library_import(&root, "a.json", r#"{"k":"a"}"#).unwrap();
        assert_eq!(library_list(&root).unwrap(), vec!["a.json", "b.json"]);
        assert_eq!(library_read(&root, "a.json").unwrap(), r#"{"k":"a"}"#);
        assert!(library_read(&root, "missing.json").is_err());
    }

    #[test]
    fn migrate_copies_never_deletes_and_verifies_sizes() {
        let src = tmp_root();
        let dst = tmp_root();
        fs::write(src.join(SETTINGS_FILE), b"{}").unwrap();
        fs::write(src.join(RECENT_FILE), r#"{"paths":[]}"#).unwrap();
        let bdir = src.join(BACKUPS_DIR); fs::create_dir_all(&bdir).unwrap();
        fs::write(bdir.join("old_backup.json"), b"backup-body").unwrap();
        let ldir = src.join(LIBRARIES_DIR); fs::create_dir_all(&ldir).unwrap();
        fs::write(ldir.join("fig.json"), b"fig-body").unwrap();
        fs::write(ldir.join("ignore.txt"), b"not-json").unwrap();
        let rep = migrate(&src, &dst);
        assert!(!rep.deleted);
        assert_eq!(rep.mode, "migrated");
        assert!(rep.items.iter().any(|i| i.file == SETTINGS_FILE && i.status == "copied"));
        assert!(rep.items.iter().any(|i| i.file == RECENT_FILE && i.status == "copied"));
        assert!(rep.items.iter().any(|i| i.file == "old_backup.json" && i.status == "copied"));
        assert!(rep.items.iter().any(|i| i.file == "fig.json" && i.status == "copied"));
        assert!(!rep.items.iter().any(|i| i.file == "ignore.txt"));
        // source untouched
        assert!(src.join(SETTINGS_FILE).is_file());
        assert!(src.join(RECENT_FILE).is_file());
        assert!(bdir.join("old_backup.json").is_file());
        assert!(ldir.join("fig.json").is_file());
        // dest copies equal size (single-pass copy of known content)
        assert_eq!(fs::metadata(dst.join(SETTINGS_FILE)).unwrap().len(), 2);
        assert_eq!(fs::metadata(dst.join(RECENT_FILE)).unwrap().len(), 12);
        assert_eq!(fs::metadata(dst.join(BACKUPS_DIR).join("old_backup.json")).unwrap().len(), 11);
        assert_eq!(fs::metadata(dst.join(LIBRARIES_DIR).join("fig.json")).unwrap().len(), 8);
    }

    #[test]
    fn migrate_skips_existing_dest_files_and_does_not_overwrite() {
        let src = tmp_root();
        let dst = tmp_root();
        fs::write(src.join(SETTINGS_FILE), b"new").unwrap();
        fs::write(dst.join(SETTINGS_FILE), b"old").unwrap();
        let rep = migrate(&src, &dst);
        assert!(rep.items.iter().any(|i| i.file == SETTINGS_FILE && i.status == "skipped-existing"));
        assert_eq!(fs::read_to_string(dst.join(SETTINGS_FILE)).unwrap(), "old");
        assert!(src.join(SETTINGS_FILE).is_file());
    }

    #[test]
    fn migrate_no_op_when_source_missing_or_same_as_dest() {
        let dst = tmp_root();
        let rep = migrate(&PathBuf::from(r"C:\NoSuchData"), &dst);
        assert_eq!(rep.mode, "none");
        let rep2 = migrate(&dst, &dst);
        assert_eq!(rep2.mode, "none");
        assert!(rep2.items.is_empty());
        assert!(!rep2.deleted);
    }

    #[test]
    fn safe_join_rejects_escape_and_non_json() {
        let dir = tmp_root();
        assert!(safe_join(&dir, "a/b.json").is_err());
        assert!(safe_join(&dir, "../x.json").is_err());
        assert!(safe_join(&dir, "x").is_err());
        let ok = safe_join(&dir, "nice.json").unwrap();
        assert_eq!(ok, dir.join("nice.json"));
    }
}