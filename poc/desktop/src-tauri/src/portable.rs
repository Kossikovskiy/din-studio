//! Portable data storage for the DIN Studio desktop application.
//!
//! ## Mode resolution
//!
//! Portable mode is the primary distribution format and is **not** recorded in
//! AppData:
//!   - `portable.flag` next to the EXE declares the intent (it ships inside the
//!     portable ZIP, and the `portable_enable` command can create it);
//!   - a store that already contains DIN Studio data beside the EXE is treated
//!     as portable (backward compatibility with builds that created
//!     `DINStudioPortable` implicitly);
//!   - a legacy `mode-state.json` pin is **diagnostic only**: it never enables
//!     Portable by itself. Without a flag or a store, an installed copy always
//!     starts in Standard mode, even if an old pin says `portable`.
//!
//! The mode is decided once, before the Tauri builder is created. All IPC
//! commands read the same resolved [`DataRoot`] from Tauri managed state; they
//! never re-decide the mode. If a portable root is unwritable, startup returns
//! an actionable error, shows a dialog and exits — there is no silent fallback
//! to AppData and no silent failure.
//!
//! Standard mode uses the Windows app-data directory and is the default for an
//! installed copy (no flag beside the EXE).
//!
//! Portable layout (all relative to the application folder):
//!
//! ```text
//! DIN Studio/
//!   DIN Studio.exe
//!   portable.flag
//!   DINStudioPortable/
//!     settings.json
//!     recent-projects.json
//!     backups/
//!     libraries/
//!     cache/
//!     logs/startup.log
//!     temp/
//!     webview2/          <- WebView2 user data folder (profile + cache)
//! ```
//!
//! A previous desktop build used the WebView2 default UDF `<exe>.WebView2`.
//! On portable startup it is only detected and reported (warning in
//! `startup.log` and in `data_info`); it is never deleted or moved. Recovery is
//! an explicit, documented user action.
//!
//! ## Data safety
//!
//! - Writes are atomic: temp file in the destination directory, `sync_all`,
//!   SHA-256 re-read verification, then `persist` (replace).
//! - Every file target is containment-checked: the resolved parent must stay
//!   inside the data root, symlinks/reparse points are rejected, and names are
//!   validated against Windows rules (reserved device names, trailing dots and
//!   spaces, length, extension preserved).
//! - Migration is copy-only: sources are never deleted or modified, sizes and
//!   SHA-256 are verified, identical destinations are skipped, differing
//!   destinations are reported as `conflict` and left untouched.
//!
//! Pure logic + `std::fs`, so it is unit testable without a Tauri runtime.

use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

pub const PORTABLE_DIR: &str = "DINStudioPortable";
pub const PORTABLE_FLAG: &str = "portable.flag";
pub const MODE_STATE_FILE: &str = "mode-state.json";
pub const SETTINGS_FILE: &str = "settings.json";
pub const RECENT_FILE: &str = "recent-projects.json";
pub const BACKUPS_DIR: &str = "backups";
pub const LIBRARIES_DIR: &str = "libraries";
pub const CACHE_DIR: &str = "cache";
pub const LOGS_DIR: &str = "logs";
pub const TEMP_DIR: &str = "temp";
pub const WEBVIEW2_DIR: &str = "webview2";
pub const STARTUP_LOG: &str = "startup.log";
/// Optional fixed WebView2 runtime shipped beside the EXE for offline use.
pub const WEBVIEW2_RUNTIME_DIR: &str = "WebView2Runtime";
/// Default WebView2 UDF of older desktop builds: `<exe>.WebView2`.
pub const LEGACY_WEBVIEW2_SUFFIX: &str = ".WebView2";

/// Directories created inside `DINStudioPortable` on every portable start.
pub const PORTABLE_LAYOUT: [&str; 6] = [
    BACKUPS_DIR,
    LIBRARIES_DIR,
    CACHE_DIR,
    LOGS_DIR,
    TEMP_DIR,
    WEBVIEW2_DIR,
];

pub const SETTINGS_LIMIT: usize = 5_000_000;
pub const BACKUP_LIMIT: usize = 150_000_000;
pub const LIBRARY_LIMIT: usize = 50_000_000;

/// Longest accepted file name in bytes (Windows MAX_PATH headroom).
const MAX_NAME_BYTES: usize = 200;

type Res<T> = Result<T, String>;
fn err(e: impl std::fmt::Display) -> String { e.to_string() }

/// Map an OS error to an actionable message: permission and disk-space errors
/// are the two failures a portable build hits in practice.
pub fn io_message(e: &std::io::Error) -> String {
    match e.raw_os_error() {
        Some(5) => format!("Нет прав на запись: {e}"),
        Some(112) => format!("Недостаточно свободного места на диске: {e}"),
        _ if e.kind() == std::io::ErrorKind::PermissionDenied => format!("Нет прав на запись: {e}"),
        _ => e.to_string(),
    }
}

fn ioerr(e: std::io::Error) -> String { io_message(&e) }

#[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Mode { Portable, Standard }

#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct ModeState { pub mode: Mode }

/// Resolved data root plus the operational flags the UI needs to explain it.
#[derive(Serialize, Deserialize, Debug, Clone, Default)]
pub struct DataRoot {
    pub root: PathBuf,
    pub portable: bool,
    /// `flag` | `legacy-store` | `pinned` | `default` | `portable-unwritable`
    pub reason: String,
    /// True when the intended portable root was unavailable. The app never
    /// falls back to AppData for a portable package; startup reports this.
    pub degraded: bool,
    /// Writability probed once at startup, not on every IPC call.
    #[serde(default)]
    pub writable: bool,
    /// Old WebView2 profile left by a previous desktop build. Never touched.
    #[serde(default)]
    pub legacy_webview2: Option<PathBuf>,
    /// WebView2 user data folder (profile, cookies, HTTP cache).
    #[serde(default)]
    pub webview2_dir: PathBuf,
    /// Application cache, kept out of the WebView2 profile.
    #[serde(default)]
    pub cache_dir: PathBuf,
    /// Diagnostic logs (`startup.log`).
    #[serde(default)]
    pub logs_dir: PathBuf,
    /// Temporary files and WebView2 scratch data.
    #[serde(default)]
    pub temp_dir: PathBuf,
}

impl DataRoot {
    pub fn with_layout(
        root: PathBuf,
        portable: bool,
        reason: impl Into<String>,
        degraded: bool,
        writable: bool,
    ) -> Self {
        Self {
            webview2_dir: root.join(WEBVIEW2_DIR),
            cache_dir: root.join(CACHE_DIR),
            logs_dir: root.join(LOGS_DIR),
            temp_dir: root.join(TEMP_DIR),
            root,
            portable,
            reason: reason.into(),
            degraded,
            writable,
            legacy_webview2: None,
        }
    }
}

// ------------------------------------------------------------------ naming

/// Windows device names are reserved with any extension (`CON.json` is still
/// the console device), so the base name is compared before the first dot.
fn is_reserved_windows_name(base: &str) -> bool {
    let upper = base.trim_end_matches('.').to_ascii_uppercase();
    let stem = upper.split('.').next().unwrap_or("");
    if stem.is_empty() { return false; }
    const FIXED: [&str; 4] = ["CON", "PRN", "AUX", "NUL"];
    if FIXED.contains(&stem) { return true; }
    let digits = stem.strip_prefix("COM").or_else(|| stem.strip_prefix("LPT"));
    matches!(digits, Some(d) if d.len() == 1 && d.as_bytes()[0].is_ascii_digit() && d.as_bytes()[0] != b'0')
}

/// Reject names that Windows would silently rewrite (trailing dot/space) or
/// resolve to a device.
fn validate_windows_base(base: &str) -> Res<()> {
    if base.is_empty() { return Err("Empty file name".into()); }
    if base.ends_with('.') || base.ends_with(' ') { return Err("Name may not end with a dot or space".into()); }
    if is_reserved_windows_name(base) { return Err("Reserved Windows device name".into()); }
    Ok(())
}

/// Truncate on a UTF-8 boundary so a byte budget never produces invalid text.
fn truncate_bytes(s: &str, max: usize) -> String {
    if s.len() <= max { return s.to_string(); }
    let mut end = max;
    while end > 0 && !s.is_char_boundary(end) { end -= 1; }
    s[..end].to_string()
}

/// Normalise a caller-supplied name to a plain `*.json` file name that Windows
/// will store verbatim. The `.json` suffix is re-appended after truncation so a
/// long name can never lose its extension; the length budget is in bytes because
/// that is what the filesystem enforces.
fn safe_name(name: &str) -> Res<String> {
    let trimmed = name.trim();
    if trimmed.is_empty() { return Err("Empty file name".into()); }
    if trimmed.contains(|c: char| c.is_control()) { return Err("Control character in name".into()); }
    if trimmed.contains(|c: char| c == '/' || c == '\\' || c == ':' || "<>\"|?*".contains(c)) {
        return Err("Path separator or reserved character in name".into());
    }
    let chars: Vec<char> = trimmed.chars().collect();
    if !ends_ignore_ascii_case(&chars, ".json") { return Err("Name must end with .json".into()); }
    let base_chars = &chars[..chars.len() - ".json".len()];
    let base_src: String = base_chars.iter().collect();
    let base_src = base_src.trim_end_matches(['.', ' ']);
    // Reserve room for the extension *before* truncating, and truncate on a
    // character boundary of the byte budget.
    let base = truncate_bytes(base_src, MAX_NAME_BYTES - ".json".len());
    let base = base.trim_end_matches(['.', ' ']).to_string();
    validate_windows_base(&base)?;
    let safe = format!("{base}.json");
    if safe.len() > MAX_NAME_BYTES { return Err("File name too long".into()); }
    Ok(safe)
}

fn ends_ignore_ascii_case(chars: &[char], suffix: &str) -> bool {
    if chars.len() < suffix.len() { return false; }
    let tail: String = chars[chars.len() - suffix.len()..].iter().collect();
    tail.eq_ignore_ascii_case(suffix)
}

fn is_json_name(n: &str) -> bool { n.to_ascii_lowercase().ends_with(".json") }

// ------------------------------------------------------------ containment

/// Canonicalise `p` (which must exist) or return a readable error.
fn canon(p: &Path) -> Res<PathBuf> {
    fs::canonicalize(p).map_err(|e| format!("Cannot resolve {}: {}", p.display(), io_message(&e)))
}

/// Verify that `target` is a direct file inside `root` and is not a symlink,
/// after resolving junctions/reparse points via `canonicalize`. This blocks
/// both `..` escapes and a symlinked/junctioned data directory.
pub fn verify_within(root: &Path, target: &Path) -> Res<()> {
    let root_c = canon(root)?;
    let parent = target.parent().ok_or("Target has no parent directory")?;
    let parent_c = canon(parent)?;
    if !parent_c.starts_with(&root_c) { return Err("Path escapes the data root".into()); }
    // Reject a linked final component even when it resolves inside the root:
    // portable data must not alias another file.
    if let Ok(md) = fs::symlink_metadata(target) {
        if md.file_type().is_symlink() { return Err("Symbolic link targets are rejected".into()); }
    }
    Ok(())
}

/// Join `name` under `dir` only if it stays a plain file directly inside it.
pub fn safe_join(dir: &Path, name: &str) -> Res<PathBuf> {
    let safe = safe_name(name)?;
    let out = dir.join(&safe);
    if out.file_name().map(|s| s.to_string_lossy().into_owned()).as_deref() != Some(&safe) {
        return Err("Resolved name differs".into());
    }
    if out.parent() != Some(dir) { return Err("Escapes target directory".into()); }
    Ok(out)
}

// -------------------------------------------------------------- hashing

pub fn sha256_hex(bytes: &[u8]) -> String {
    use sha2::{Digest, Sha256};
    let mut h = Sha256::new();
    h.update(bytes);
    let out = h.finalize();
    let mut s = String::with_capacity(out.len() * 2);
    for b in out.iter() { s.push_str(&format!("{b:02x}")); }
    s
}

fn sha256_file(path: &Path, limit: usize) -> Res<(u64, String)> {
    let mut data = Vec::new();
    fs::File::open(path).map_err(ioerr)?.take((limit + 1) as u64).read_to_end(&mut data).map_err(ioerr)?;
    if data.len() > limit { return Err("File exceeds limit".into()); }
    Ok((data.len() as u64, sha256_hex(&data)))
}

// ------------------------------------------------------------- mode logic

pub fn portable_root(exe_dir: &Path) -> PathBuf { exe_dir.join(PORTABLE_DIR) }
pub fn portable_flag_path(exe_dir: &Path) -> PathBuf { exe_dir.join(PORTABLE_FLAG) }
pub fn settings_path(root: &Path) -> PathBuf { root.join(SETTINGS_FILE) }
pub fn backups_dir(root: &Path) -> PathBuf { root.join(BACKUPS_DIR) }
pub fn libraries_dir(root: &Path) -> PathBuf { root.join(LIBRARIES_DIR) }
pub fn mode_state_path(app_data: &Path) -> PathBuf { app_data.join(MODE_STATE_FILE) }

pub fn has_portable_flag(exe_dir: &Path) -> bool { portable_flag_path(exe_dir).is_file() }

/// Write the opt-in marker beside the EXE. Fails when the directory is not
/// writable, which is exactly the case where portable mode is impossible.
pub fn create_portable_flag(exe_dir: &Path) -> Res<()> {
    if !exe_dir.is_dir() { return Err("Application directory is not available".into()); }
    let body = b"{\"portable\":true,\"format\":1}\n";
    write_verified(&portable_flag_path(exe_dir), body).map_err(|e| format!("Cannot create {PORTABLE_FLAG}: {e}"))
}

/// True when a directory already holds DIN Studio stores. Used to keep builds
/// that created `DINStudioPortable` implicitly on portable mode.
pub fn looks_like_portable_store(dir: &Path) -> bool {
    if !dir.is_dir() { return false; }
    dir.join(SETTINGS_FILE).is_file()
        || dir.join(RECENT_FILE).is_file()
        || dir.join(BACKUPS_DIR).is_dir()
        || dir.join(LIBRARIES_DIR).is_dir()
}

pub fn read_mode_state(app_data: &Path) -> Option<Mode> {
    let text = fs::read_to_string(mode_state_path(app_data)).ok()?;
    if text.len() > 4096 { return None; }
    serde_json::from_str::<ModeState>(text.trim_start_matches('\u{feff}')).ok().map(|s| s.mode)
}

/// Mode resolved once before the Tauri builder. Every IPC command reads the
/// resulting [`DataRoot`] from managed state instead of deciding again.
#[derive(Debug, Clone)]
pub struct Startup {
    pub portable: bool,
    pub flag: bool,
    pub legacy_store: bool,
    pub reason: String,
    pub degraded: bool,
    /// Portable root; empty for a standard install (resolved in Tauri `setup`).
    pub root: PathBuf,
    /// One-time writability result, reused by `data_info`.
    pub writable: bool,
    /// Old WebView2 profile detected next to the EXE (read-only).
    pub legacy_webview2: Option<PathBuf>,
}

/// Default UDF used by older desktop builds: `<exe>.WebView2`. Detection is
/// read-only: the old profile is never deleted or moved automatically.
pub fn legacy_webview2_profile(exe_path: &Path) -> Option<PathBuf> {
    let mut name = exe_path.as_os_str().to_os_string();
    name.push(LEGACY_WEBVIEW2_SUFFIX);
    let path = PathBuf::from(name);
    if path.is_dir() { Some(path) } else { None }
}

/// Pure mode decision: no filesystem access, fully unit tested.
///
/// Portable intent comes only from explicit, local evidence — `portable.flag`
/// or an existing store beside the EXE. A legacy AppData pin is diagnostic: it
/// never enables Portable on its own. An unwritable portable root is reported
/// as degraded, but startup converts it into an explicit error and exits.
pub fn decide_mode(flag: bool, legacy: bool, pinned: Option<Mode>, portable_writable: bool) -> (Mode, &'static str, bool) {
    let wants_portable = flag || legacy;
    if wants_portable {
        if portable_writable {
            let reason = if flag { "flag" } else { "legacy-store" };
            (Mode::Portable, reason, false)
        } else {
            (Mode::Portable, "portable-unwritable", true)
        }
    } else if pinned == Some(Mode::Portable) {
        (Mode::Standard, "pin-ignored", false)
    } else if pinned == Some(Mode::Standard) {
        (Mode::Standard, "pinned", false)
    } else {
        (Mode::Standard, "default", false)
    }
}

/// Decide the mode once, before creating the Tauri builder. No AppData is
/// written: a portable package can move to another computer. The probe runs at
/// most once; a failed probe is an error, not a switch to the standard store.
pub fn resolve_startup(exe_path: Option<&Path>) -> Res<Startup> {
    let exe_dir = exe_path.and_then(|p| p.parent());
    let flag = exe_dir.map(has_portable_flag).unwrap_or(false);
    let legacy = exe_dir.map(|d| looks_like_portable_store(&portable_root(d))).unwrap_or(false);
    let wants_portable = flag || legacy;
    let mut writable = false;
    if wants_portable {
        if let Some(dir) = exe_dir {
            writable = ensure_dir_writable(&portable_root(dir));
        }
        if !writable {
            let root = exe_dir.map(portable_root).unwrap_or_default();
            return Err(format!(
                "Не удалось открыть Portable-хранилище для записи:\n{}\n\n\
                 Распакуйте приложение в папку, доступную для записи (например, на рабочий стол \
                 или в личную папку), и запустите снова. Данные не были перемещены в AppData.",
                root.display()
            ));
        }
    }
    let (mode, reason, degraded) = decide_mode(flag, legacy, None, writable);
    let root = if mode == Mode::Portable {
        exe_dir.map(portable_root).unwrap_or_default()
    } else {
        PathBuf::new()
    };
    Ok(Startup {
        portable: mode == Mode::Portable,
        flag,
        legacy_store: legacy,
        reason: reason.to_string(),
        degraded,
        root,
        writable,
        legacy_webview2: exe_path.and_then(legacy_webview2_profile),
    })
}

/// Prepare the decided mode before the webview is created. Returns the same
/// decision that is later stored in Tauri managed state.
pub fn prepare_portable_startup() -> Res<Startup> {
    let exe = std::env::current_exe().ok();
    let startup = resolve_startup(exe.as_deref())?;
    if startup.portable {
        prepare_portable_layout(&startup.root)?;
        apply_portable_environment(&startup.root);
        if let Some(exe_dir) = exe.as_deref().and_then(|p| p.parent()) {
            if let Some(runtime) = fixed_runtime_dir(exe_dir) {
                std::env::set_var("WEBVIEW2_BROWSER_EXECUTABLE_FOLDER", &runtime);
                append_startup_log(&startup.root, &format!("WebView2 fixed runtime: {}", runtime.display()));
            }
        }
        append_startup_log(&startup.root, &format!("Portable root: {}", startup.root.display()));
        if let Some(old) = &startup.legacy_webview2 {
            append_startup_log(
                &startup.root,
                &format!("Внимание: старый профиль WebView2 {} не удалён и не используется. См. docs/portable-mode.md", old.display()),
            );
        }
    }
    Ok(startup)
}

/// Create every directory the portable store needs. Idempotent.
pub fn prepare_portable_layout(root: &Path) -> Res<()> {
    fs::create_dir_all(root).map_err(|e| format!("Cannot create {}: {e}", root.display()))?;
    for name in PORTABLE_LAYOUT {
        let dir = root.join(name);
        fs::create_dir_all(&dir).map_err(|e| format!("Cannot create {}: {e}", dir.display()))?;
    }
    Ok(())
}

/// Environment variables that keep WebView2 profile, HTTP cache and temp files
/// inside the application folder. Set before the webview is created.
pub fn apply_portable_environment(root: &Path) {
    std::env::set_var("WEBVIEW2_USER_DATA_FOLDER", root.join(WEBVIEW2_DIR));
    std::env::set_var("TEMP", root.join(TEMP_DIR));
    std::env::set_var("TMP", root.join(TEMP_DIR));
}

/// Optional fixed WebView2 runtime shipped beside the EXE
/// (`WebView2Runtime\msedgewebview2.exe`) for fully offline portable runs.
pub fn fixed_runtime_dir(exe_dir: &Path) -> Option<PathBuf> {
    let dir = exe_dir.join(WEBVIEW2_RUNTIME_DIR);
    if dir.join("msedgewebview2.exe").is_file() { Some(dir) } else { None }
}

/// Append a bounded diagnostic line to `DINStudioPortable/logs/startup.log`.
pub fn append_startup_log(root: &Path, message: &str) {
    let dir = root.join(LOGS_DIR);
    if fs::create_dir_all(&dir).is_err() { return; }
    let path = dir.join(STARTUP_LOG);
    if fs::metadata(&path).map(|m| m.len() > 256 * 1024).unwrap_or(false) {
        let _ = fs::write(&path, b"");
    }
    if let Ok(mut f) = fs::OpenOptions::new().create(true).append(true).open(&path) {
        let _ = writeln!(f, "{} {message}", timestamp());
    }
}

/// Native error dialog usable before Tauri starts (e.g. missing WebView2).
pub fn show_fatal(message: &str) {
    eprintln!("{message}");
    let _ = rfd::MessageDialog::new()
        .set_title("DIN Studio")
        .set_description(message)
        .set_level(rfd::MessageLevel::Error)
        .show();
}

/// True when `dir` can be created and written to. Uses a random temporary file
/// name, so two processes (or a stale file) cannot collide; the file is removed
/// on drop and no persistent probe is left behind.
pub fn ensure_dir_writable(dir: &Path) -> bool {
    if fs::create_dir_all(dir).is_err() { return false; }
    let mut probe = match tempfile::NamedTempFile::new_in(dir) {
        Ok(f) => f,
        Err(_) => return false,
    };
    if probe.write_all(b"din-studio-portable-check").is_err() { return false; }
    if probe.as_file().sync_all().is_err() { return false; }
    true
}

// ------------------------------------------------------------------ files

/// Atomic, verified write: temp file in the same directory, fsync, re-read and
/// SHA-256 compare (catches torn writes), then rename over the target.
fn write_verified(path: &Path, bytes: &[u8]) -> Res<()> {
    let parent = path.parent().ok_or("Missing parent directory")?;
    fs::create_dir_all(parent).map_err(ioerr)?;
    let mut tmp = tempfile::NamedTempFile::new_in(parent).map_err(ioerr)?;
    tmp.write_all(bytes).map_err(ioerr)?;
    tmp.as_file().sync_all().map_err(ioerr)?;
    // Verify what actually reached the disk before replacing the target.
    let readback = fs::read(tmp.path()).map_err(ioerr)?;
    if sha256_hex(&readback) != sha256_hex(bytes) {
        return Err("Write verification failed (content mismatch)".into());
    }
    tmp.persist(path).map_err(|e| ioerr(e.error))?;
    // Best effort: flush the directory entry so the rename survives a crash.
    #[cfg(unix)]
    {
        if let Ok(d) = fs::File::open(parent) { let _ = d.sync_all(); }
    }
    Ok(())
}

fn read_text(path: &Path, limit: usize) -> Res<String> {
    let mut data = Vec::new();
    fs::File::open(path).map_err(ioerr)?.take((limit + 1) as u64).read_to_end(&mut data).map_err(ioerr)?;
    if data.len() > limit { return Err("File exceeds limit".into()); }
    String::from_utf8(data).map_err(err)
}

fn read_json_text(path: &Path, limit: usize) -> Res<String> { read_text(path, limit) }

fn read_json_value(path: &Path, limit: usize) -> Res<serde_json::Value> {
    let text = read_text(path, limit)?;
    serde_json::from_str(text.trim_start_matches('\u{feff}')).map_err(err)
}

// --------------------------------------------------------------- settings

pub fn read_settings(root: &Path) -> Res<serde_json::Value> {
    let p = settings_path(root);
    if !p.exists() { return Ok(serde_json::Value::Object(serde_json::Map::new())); }
    verify_within(root, &p)?;
    // A corrupt settings file must surface as an error: silently returning `{}`
    // would let the next write wipe the user's configuration.
    read_json_value(&p, SETTINGS_LIMIT)
}

pub fn write_settings(root: &Path, value: &serde_json::Value) -> Res<()> {
    if let Some(obj) = value.as_object() {
        if obj.len() > 10_000 { return Err("Too many settings keys".into()); }
    }
    let bytes = serde_json::to_vec(value).map_err(err)?;
    if bytes.len() > SETTINGS_LIMIT { return Err("Settings exceed 5 MB".into()); }
    fs::create_dir_all(root).map_err(ioerr)?;
    let p = settings_path(root);
    verify_within(root, &p)?;
    write_verified(&p, &bytes)
}

// ---------------------------------------------------------------- backups

/// Timestamped backup name; the base is sanitised and Windows-validated so the
/// stored name is exactly the requested one.
pub fn backup_file_name(suggested: &str) -> String {
    let filtered: String = suggested
        .chars()
        .filter(|c| !c.is_control() && !"<>:\"/\\|?*".contains(*c))
        .take(60)
        .collect();
    let mut base = filtered.trim().trim_end_matches(['.', ' ']).to_string();
    if base.is_empty() || is_reserved_windows_name(&base) { base = "backup".into(); }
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

fn list_json(dir: &Path, newest_first: bool) -> Res<Vec<String>> {
    if !dir.exists() { return Ok(Vec::new()); }
    let mut names: Vec<String> = fs::read_dir(dir)
        .map_err(ioerr)?
        .filter_map(|e| e.ok())
        .filter(|e| e.file_type().map(|t| t.is_file()).unwrap_or(false))
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .filter(|n| is_json_name(n))
        .collect();
    if newest_first { names.sort_by(|a, b| b.cmp(a)); } else { names.sort(); }
    Ok(names)
}

pub fn backup_list(root: &Path) -> Res<Vec<String>> { list_json(&backups_dir(root), true) }

pub fn backup_create(root: &Path, text: &str, suggested: &str) -> Res<String> {
    validate_project(text)?;
    let dir = backups_dir(root);
    fs::create_dir_all(&dir).map_err(ioerr)?;
    let base = backup_file_name(suggested);
    let mut target = safe_join(&dir, &base)?;
    // Two backups in the same second must not overwrite each other.
    if target.exists() {
        let stem = base.trim_end_matches(".json").to_string();
        let mut found = None;
        for n in 2..1000u32 {
            let candidate = safe_join(&dir, &format!("{stem}-{n}.json"))?;
            if !candidate.exists() { found = Some(candidate); break; }
        }
        target = found.ok_or("Too many backups in the same second")?;
    }
    verify_within(root, &target)?;
    write_verified(&target, text.as_bytes())?;
    Ok(target.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or(base))
}

pub fn backup_read(root: &Path, name: &str) -> Res<String> {
    let p = safe_join(&backups_dir(root), name)?;
    if !p.exists() { return Err(format!("Backup not found: {name}")); }
    verify_within(root, &p)?;
    read_json_text(&p, BACKUP_LIMIT)
}

// -------------------------------------------------------------- libraries

pub fn library_list(root: &Path) -> Res<Vec<String>> { list_json(&libraries_dir(root), false) }

/// Import a library manifest. An existing library is only replaced when
/// `overwrite` is set; otherwise differing content is reported as a conflict so
/// user data is never lost silently.
pub fn library_import(root: &Path, name: &str, text: &str, overwrite: bool) -> Res<()> {
    let value: serde_json::Value = serde_json::from_str(text.trim_start_matches('\u{feff}')).map_err(err)?;
    if !value.is_object() { return Err("Library manifest must be a JSON object".into()); }
    if text.len() > LIBRARY_LIMIT { return Err("Library exceeds 50 MB".into()); }
    let dir = libraries_dir(root);
    fs::create_dir_all(&dir).map_err(ioerr)?;
    let p = safe_join(&dir, name)?;
    verify_within(root, &p)?;
    if p.exists() && !overwrite {
        let existing = read_text(&p, LIBRARY_LIMIT)?;
        if sha256_hex(existing.as_bytes()) != sha256_hex(text.as_bytes()) {
            return Err(format!("Library {} already exists with different content; pass overwrite to replace it", p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()));
        }
        return Ok(());
    }
    write_verified(&p, text.as_bytes())
}

pub fn library_read(root: &Path, name: &str) -> Res<String> {
    let p = safe_join(&libraries_dir(root), name)?;
    if !p.exists() { return Err(format!("Library not found: {name}")); }
    verify_within(root, &p)?;
    read_text(&p, LIBRARY_LIMIT)
}

// -------------------------------------------------------------- migration

#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct MigrateItem {
    pub file: String,
    /// `copied` | `skipped-identical` | `conflict` | `too-large` | `error:*`
    pub status: String,
    pub bytes: Option<u64>,
    pub sha256: Option<String>,
}

#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct MigrateReport {
    pub mode: String,
    pub source: String,
    pub dest: String,
    pub items: Vec<MigrateItem>,
    /// Always false: migration never deletes or moves user data.
    pub deleted: bool,
}

fn same_or_nested(a: &Path, b: &Path) -> bool {
    match (canon(a), canon(b)) {
        (Ok(a), Ok(b)) => a == b || a.starts_with(&b) || b.starts_with(&a),
        _ => a == b,
    }
}

/// Copy-only migration from the standard store to the resolved root.
///
/// * sources are read, hashed and never modified;
/// * destinations are written atomically, so an interrupted run leaves no
///   half-written target and simply re-runs;
/// * an existing destination with identical content is `skipped-identical`;
///   different content is a `conflict` and is left untouched.
pub fn migrate(src: &Path, dest: &Path) -> MigrateReport {
    let base = MigrateReport {
        mode: "none".into(),
        source: src.to_string_lossy().into_owned(),
        dest: dest.to_string_lossy().into_owned(),
        items: Vec::new(),
        deleted: false,
    };
    if !src.exists() || dest.as_os_str().is_empty() || same_or_nested(src, dest) { return base; }
    let mut items = Vec::new();
    for fname in [SETTINGS_FILE, RECENT_FILE] {
        let s = src.join(fname);
        if s.is_file() { items.push(copy_verified(dest, &s, &dest.join(fname), SETTINGS_LIMIT)); }
    }
    for (label, limit) in [(BACKUPS_DIR, BACKUP_LIMIT), (LIBRARIES_DIR, LIBRARY_LIMIT)] {
        let sdir = src.join(label);
        if !sdir.exists() { continue; }
        let ddir = dest.join(label);
        if let Err(e) = fs::create_dir_all(&ddir) {
            items.push(MigrateItem { file: label.into(), status: format!("error:{}", io_message(&e)), bytes: None, sha256: None });
            continue;
        }
        match fs::read_dir(&sdir) {
            Ok(entries) => {
                for e in entries.flatten() {
                    if !e.file_type().map(|t| t.is_file()).unwrap_or(false) { continue; }
                    let n = e.file_name().to_string_lossy().into_owned();
                    if !is_json_name(&n) { continue; }
                    items.push(copy_verified(dest, &e.path(), &ddir.join(&n), limit));
                }
            }
            Err(e) => items.push(MigrateItem { file: label.into(), status: format!("error:{}", io_message(&e)), bytes: None, sha256: None }),
        }
    }
    MigrateReport { mode: "migrated".into(), items, ..base }
}

fn copy_verified(root: &Path, src: &Path, dst: &Path, limit: usize) -> MigrateItem {
    let file = src.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let read = fs::File::open(src).map_err(ioerr).and_then(|f| {
        let mut buf = Vec::new();
        f.take((limit + 1) as u64).read_to_end(&mut buf).map_err(ioerr).map(|_| buf)
    });
    let data = match read {
        Ok(d) => d,
        Err(e) => return MigrateItem { file, status: format!("error:{e}"), bytes: None, sha256: None },
    };
    if data.len() > limit {
        return MigrateItem { file, status: "too-large".into(), bytes: Some(data.len() as u64), sha256: None };
    }
    // Never write through a junction/symlink that leaves the data root.
    if let Err(e) = verify_within(root, dst) {
        return MigrateItem { file, status: format!("error:{e}"), bytes: Some(data.len() as u64), sha256: None };
    }
    let digest = sha256_hex(&data);
    let bytes = Some(data.len() as u64);
    if dst.exists() {
        // Compare content, not just size: a previous interrupted run or a newer
        // local edit must never be overwritten from the other store.
        return match sha256_file(dst, limit) {
            Ok((_, existing)) if existing == digest => MigrateItem { file, status: "skipped-identical".into(), bytes, sha256: Some(digest) },
            Ok((_, existing)) => MigrateItem { file, status: "conflict".into(), bytes, sha256: Some(existing) },
            Err(e) => MigrateItem { file, status: format!("error:{e}"), bytes, sha256: Some(digest) },
        };
    }
    match write_verified(dst, &data) {
        Ok(()) => MigrateItem { file, status: "copied".into(), bytes, sha256: Some(digest) },
        Err(e) => MigrateItem { file, status: format!("error:{e}"), bytes, sha256: Some(digest) },
    }
}

// ---------------------------------------------------------------- helpers

pub fn validate_project(text: &str) -> Res<()> {
    if text.len() > BACKUP_LIMIT { return Err("Project exceeds 150 MB".into()); }
    let value: serde_json::Value = serde_json::from_str(text.trim_start_matches('\u{feff}')).map_err(err)?;
    if !value.is_object() || !value["devices"].is_array() || !value["wires"].is_array() {
        return Err("Not a DIN Studio project".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp_root() -> PathBuf { tempfile::tempdir().unwrap().keep() }

    fn exe_dir_with_flag() -> (tempfile::TempDir, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let exe = dir.path().join("din-studio-desktop-poc.exe");
        fs::write(&exe, b"exe").unwrap();
        fs::write(dir.path().join(PORTABLE_FLAG), b"{}").unwrap();
        (dir, exe)
    }

    // ---------------------------------------------------------- mode rules

    fn write_test_pin(app_data: &Path, mode: Mode) {
        fs::write(mode_state_path(app_data), serde_json::to_vec(&ModeState { mode }).unwrap()).unwrap();
    }

    #[test]
    fn flag_enables_portable_mode_and_touches_no_appdata_pin() {
        let (dir, exe) = exe_dir_with_flag();
        let r = resolve_startup(Some(&exe)).unwrap();
        assert!(r.portable);
        assert_eq!(r.reason, "flag");
        assert!(!r.degraded);
        assert!(r.writable);
        assert_eq!(r.root, portable_root(dir.path()));
        // The resolver never writes a pin beside the EXE or into AppData.
        assert!(!mode_state_path(dir.path()).exists());
        assert!(!mode_state_path(&portable_root(dir.path())).exists());
    }

    #[test]
    fn fresh_install_without_flag_stays_standard_and_creates_no_folder() {
        let dir = tempfile::tempdir().unwrap();
        let exe = dir.path().join("din-studio-desktop-poc.exe");
        fs::write(&exe, b"exe").unwrap();
        let r = resolve_startup(Some(&exe)).unwrap();
        assert!(!r.portable);
        assert_eq!(r.reason, "default");
        assert!(r.root.as_os_str().is_empty());
        // Regression: no empty store folder and no pin are created.
        assert!(!portable_root(dir.path()).exists());
        assert!(!mode_state_path(dir.path()).exists());
    }

    #[test]
    fn legacy_store_keeps_portable_mode_without_flag() {
        let dir = tempfile::tempdir().unwrap();
        let exe = dir.path().join("din-studio-desktop-poc.exe");
        fs::write(&exe, b"exe").unwrap();
        let proot = portable_root(dir.path());
        fs::create_dir_all(&proot).unwrap();
        fs::write(proot.join(SETTINGS_FILE), b"{}").unwrap();
        let r = resolve_startup(Some(&exe)).unwrap();
        assert!(r.portable);
        assert_eq!(r.reason, "legacy-store");
    }

    #[test]
    fn old_portable_pin_does_not_enable_portable() {
        // R4/R1: an installed copy with a stale `{"mode":"portable"}` pin and
        // no flag/store must stay Standard. The pin is only diagnostic.
        let dir = tempfile::tempdir().unwrap();
        let exe = dir.path().join("din-studio-desktop-poc.exe");
        fs::write(&exe, b"exe").unwrap();
        let app_data = tmp_root();
        write_test_pin(&app_data, Mode::Portable);
        let r = resolve_startup(Some(&exe)).unwrap();
        assert!(!r.portable);
        assert!(r.root.as_os_str().is_empty());
        let (mode, reason, _) = decide_mode(r.flag, r.legacy_store, read_mode_state(&app_data), r.writable);
        assert_eq!(mode, Mode::Standard);
        assert_eq!(reason, "pin-ignored");
        assert_eq!(read_mode_state(&app_data), Some(Mode::Portable));
        assert!(!portable_root(dir.path()).exists());
    }

    #[test]
    fn flag_wins_over_an_old_standard_pin() {
        let (dir, exe) = exe_dir_with_flag();
        let app_data = tmp_root();
        write_test_pin(&app_data, Mode::Standard);
        let r = resolve_startup(Some(&exe)).unwrap();
        assert!(r.portable);
        assert_eq!(r.reason, "flag");
        assert_eq!(r.root, portable_root(dir.path()));
        assert_eq!(read_mode_state(&app_data), Some(Mode::Standard));
    }

    #[test]
    fn unwritable_portable_root_is_an_explicit_error() {
        // R1: no silent fallback to AppData and no silent failure.
        let (dir, exe) = exe_dir_with_flag();
        fs::write(portable_root(dir.path()), b"occupied").unwrap();
        let err = resolve_startup(Some(&exe)).unwrap_err();
        assert!(err.contains("Portable"));
        assert!(err.contains("Не удалось"));
    }

    #[test]
    fn removing_the_flag_keeps_portable_through_the_store() {
        let dir = tempfile::tempdir().unwrap();
        let exe = dir.path().join("din-studio-desktop-poc.exe");
        fs::write(&exe, b"exe").unwrap();
        fs::write(dir.path().join(PORTABLE_FLAG), b"{}").unwrap();
        let first = resolve_startup(Some(&exe)).unwrap();
        assert!(first.portable);
        prepare_portable_layout(&first.root).unwrap();
        assert!(first.root.join(BACKUPS_DIR).is_dir());
        fs::remove_file(dir.path().join(PORTABLE_FLAG)).unwrap();
        let second = resolve_startup(Some(&exe)).unwrap();
        assert!(second.portable);
        assert_eq!(second.reason, "legacy-store");
        assert_eq!(second.root, first.root);
    }

    #[test]
    fn decide_mode_table() {
        assert_eq!(decide_mode(true, false, None, true), (Mode::Portable, "flag", false));
        assert_eq!(decide_mode(false, true, None, true), (Mode::Portable, "legacy-store", false));
        assert_eq!(decide_mode(false, false, None, true), (Mode::Standard, "default", false));
        assert_eq!(decide_mode(false, false, Some(Mode::Standard), true), (Mode::Standard, "pinned", false));
        // A legacy portable pin is never sufficient for portable mode.
        assert_eq!(decide_mode(false, false, Some(Mode::Portable), true), (Mode::Standard, "pin-ignored", false));
        assert_eq!(decide_mode(true, false, None, false), (Mode::Portable, "portable-unwritable", true));
        assert_eq!(decide_mode(true, false, Some(Mode::Standard), true), (Mode::Portable, "flag", false));
        assert_eq!(decide_mode(false, false, Some(Mode::Portable), false), (Mode::Standard, "pin-ignored", false));
    }

    #[test]
    fn prepare_portable_layout_creates_every_directory() {
        let root = tmp_root();
        prepare_portable_layout(&root).unwrap();
        for name in PORTABLE_LAYOUT {
            assert!(root.join(name).is_dir(), "missing {name}");
        }
    }

    #[test]
    fn fixed_runtime_is_detected_beside_the_exe() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(fixed_runtime_dir(dir.path()), None);
        let runtime = dir.path().join(WEBVIEW2_RUNTIME_DIR);
        fs::create_dir_all(&runtime).unwrap();
        fs::write(runtime.join("msedgewebview2.exe"), b"exe").unwrap();
        assert_eq!(fixed_runtime_dir(dir.path()), Some(runtime));
    }

    #[test]
    fn legacy_webview2_profile_is_detected_and_not_deleted() {
        // R2: the old profile is reported but never removed or migrated.
        let dir = tempfile::tempdir().unwrap();
        let exe = dir.path().join("din-studio-desktop-poc.exe");
        fs::write(&exe, b"exe").unwrap();
        assert_eq!(legacy_webview2_profile(&exe), None);
        let old = dir.path().join("din-studio-desktop-poc.exe.WebView2");
        fs::create_dir_all(&old).unwrap();
        fs::write(old.join("Local State"), b"old-profile").unwrap();
        assert_eq!(legacy_webview2_profile(&exe), Some(old.clone()));
        prepare_portable_layout(&portable_root(dir.path())).unwrap();
        assert_eq!(fs::read(old.join("Local State")).unwrap(), b"old-profile");
    }

    #[test]
    fn create_portable_flag_needs_a_writable_directory() {
        let dir = tempfile::tempdir().unwrap();
        create_portable_flag(dir.path()).unwrap();
        assert!(has_portable_flag(dir.path()));
        let missing = dir.path().join("nope");
        assert!(create_portable_flag(&missing).is_err());
    }

    #[test]
    fn ensure_dir_writable_leaves_no_junk() {
        let root = tmp_root();
        let d = root.join(PORTABLE_DIR);
        assert!(ensure_dir_writable(&d));
        assert_eq!(fs::read_dir(&d).unwrap().count(), 0);
    }

    #[test]
    fn ensure_dir_writable_does_not_clobber_a_stale_probe() {
        // R5: random temp names must not collide with a leftover PID-named file.
        let root = tmp_root();
        let stale = root.join(format!("din-studio-portable-check-{}.tmp", std::process::id()));
        fs::write(&stale, b"user-data").unwrap();
        assert!(ensure_dir_writable(&root));
        assert_eq!(fs::read(&stale).unwrap(), b"user-data");
        assert_eq!(fs::read_dir(&root).unwrap().count(), 1);
    }

    #[test]
    fn mode_state_roundtrip_and_corrupt_tolerance() {
        let app_data = tmp_root();
        write_test_pin(&app_data, Mode::Portable);
        assert_eq!(read_mode_state(&app_data), Some(Mode::Portable));
        fs::write(mode_state_path(&app_data), b"{not json").unwrap();
        assert_eq!(read_mode_state(&app_data), None);
    }

    // ------------------------------------------------------ Windows names

    #[test]
    fn safe_name_keeps_the_extension_when_truncating() {
        // Regression: the length budget used to be counted in chars while the
        // filesystem limit is bytes, so a Cyrillic name was rejected outright.
        let long = format!("{}.json", "я".repeat(300));
        let safe = safe_name(&long).unwrap();
        assert!(safe.ends_with(".json"), "truncation must keep .json: {safe}");
        assert!(safe.len() <= MAX_NAME_BYTES);
        assert_eq!(safe, format!("{}.json", "я".repeat((MAX_NAME_BYTES - 5) / 2)));
        assert!(safe_name(&format!("{}.json", "a".repeat(500))).is_ok());
        // The extension is normalised to lower case so listings are stable on a
        // case-insensitive filesystem.
        assert_eq!(safe_name("Report.JSON").unwrap(), "Report.json");
    }

    #[test]
    fn safe_name_rejects_windows_reserved_and_rewritten_names() {
        for bad in ["CON.json", "con.json", "NUL.json", "COM1.json", "lpt9.json", "PRN.json", "aux.json"] {
            assert!(safe_name(bad).is_err(), "{bad} must be rejected");
        }
        // Trailing dot/space would be silently stripped by Windows.
        assert!(safe_name("name .json").is_ok(), "inner space is legal");
        assert!(safe_name("name..json").is_ok());
        assert_eq!(safe_name("  spaced  .json").unwrap(), "spaced.json");
        assert!(safe_name("a/b.json").is_err());
        assert!(safe_name("..json").is_err());
        assert!(safe_name("noext").is_err());
        assert!(safe_name("tab\t.json").is_err());
        assert!(safe_name("COM0.json").is_ok(), "COM0 is not reserved");
    }

    #[test]
    fn safe_join_traps_escapes() {
        let dir = tmp_root();
        assert!(safe_join(&dir, "a/b.json").is_err());
        assert!(safe_join(&dir, "../x.json").is_err());
        assert!(safe_join(&dir, "x").is_err());
        assert_eq!(safe_join(&dir, "nice.json").unwrap(), dir.join("nice.json"));
    }

    #[test]
    fn verify_within_rejects_escape_and_symlinked_targets() {
        let root = tmp_root();
        let sub = root.join(BACKUPS_DIR);
        fs::create_dir_all(&sub).unwrap();
        assert!(verify_within(&root, &sub.join("ok.json")).is_ok());
        let outside = tmp_root();
        assert!(verify_within(&root, &outside.join("evil.json")).is_err());
        // A symlinked file inside the root must be rejected even though the
        // link itself sits in a legal directory. Creating a symlink needs
        // Developer Mode/admin on Windows, so the check is skipped there when
        // the environment refuses (see the junction test for the unprivileged
        // equivalent).
        let target = outside.join("real.json");
        fs::write(&target, b"{}").unwrap();
        let link = sub.join("link.json");
        #[cfg(windows)]
        let created = std::os::windows::fs::symlink_file(&target, &link).is_ok();
        #[cfg(unix)]
        let created = std::os::unix::fs::symlink(&target, &link).is_ok();
        if created {
            assert!(verify_within(&root, &link).is_err(), "symlinked file must be rejected");
        } else {
            eprintln!("note: symlink creation unavailable in this environment; junction test covers the Windows path");
        }
    }

    #[cfg(windows)]
    fn make_junction(link: &Path, target: &Path) -> bool {
        std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(link)
            .arg(target)
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false)
    }

    /// A junction needs no privileges on Windows, so it is the realistic way a
    /// data sub-directory can be redirected outside the root.
    #[cfg(windows)]
    #[test]
    fn verify_within_rejects_junction_escape() {
        let root = tmp_root();
        let outside = tmp_root();
        fs::create_dir_all(&outside).unwrap();
        fs::write(outside.join("secret.json"), b"{}").unwrap();
        let link = root.join(LIBRARIES_DIR);
        if !make_junction(&link, &outside) {
            eprintln!("note: junction creation unavailable; containment check not exercised");
            return;
        }
        let escaped = link.join("secret.json");
        assert!(escaped.exists(), "junction target should be reachable through the link");
        assert!(verify_within(&root, &escaped).is_err(), "junction escape must be rejected");
        // Reads through the junction are refused as well.
        assert!(library_read(&root, "secret.json").is_err());
    }

    #[cfg(windows)]
    #[test]
    fn migration_refuses_to_write_through_a_junction() {
        let src = tmp_root();
        let dst = tmp_root();
        let outside = tmp_root();
        fs::write(dst.join(SETTINGS_FILE), b"{}").unwrap();
        let ldir = src.join(LIBRARIES_DIR);
        fs::create_dir_all(&ldir).unwrap();
        fs::write(ldir.join("fig.json"), b"{}\n").unwrap();
        fs::create_dir_all(&outside).unwrap();
        if !make_junction(&dst.join(LIBRARIES_DIR), &outside) {
            eprintln!("note: junction creation unavailable; migration containment not exercised");
            return;
        }
        // Keep dest root otherwise valid by removing the blocking junction from
        // the write path only after the check: write into the junction dir.
        let rep = migrate(&src, &dst);
        let item = rep.items.iter().find(|i| i.file == "fig.json").unwrap();
        assert!(item.status.starts_with("error:"), "got {} ({})", item.status, item.sha256.clone().unwrap_or_default());
        assert!(!outside.join("fig.json").exists(), "nothing may be written outside the data root");
    }

    // ------------------------------------------------------------ writes

    #[test]
    fn settings_roundtrip_and_corruption_is_reported() {
        let root = tmp_root();
        assert!(read_settings(&root).unwrap().is_object());
        let v = serde_json::json!({ "theme": "light", "zoom": 1.25 });
        write_settings(&root, &v).unwrap();
        assert_eq!(read_settings(&root).unwrap(), v);
        // Regression: corrupt settings must not be silently replaced by `{}`.
        fs::write(settings_path(&root), b"{ broken").unwrap();
        assert!(read_settings(&root).is_err());
    }

    #[test]
    fn write_verified_detects_and_keeps_previous_content_on_failure() {
        let root = tmp_root();
        let p = root.join("a.json");
        write_verified(&p, b"first").unwrap();
        assert_eq!(fs::read(&p).unwrap(), b"first");
        // Persisting over a directory must fail and leave the file untouched.
        let dir_target = root.join("dir.json");
        fs::create_dir(&dir_target).unwrap();
        assert!(write_verified(&dir_target, b"x").is_err());
        assert_eq!(fs::read(&p).unwrap(), b"first");
        assert_eq!(fs::read_dir(&root).unwrap().filter(|e| e.as_ref().map(|e| e.file_name().to_string_lossy().starts_with(".tmp")).unwrap_or(false)).count(), 0, "no temp files left behind");
    }

    #[test]
    fn settings_rejects_huge_value() {
        let root = tmp_root();
        let big = serde_json::Value::String("x".repeat(SETTINGS_LIMIT + 1));
        assert!(write_settings(&root, &big).is_err());
    }

    #[test]
    fn sha256_is_stable_and_distinguishes_content() {
        assert_eq!(sha256_hex(b"abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
        assert_ne!(sha256_hex(b"a"), sha256_hex(b"b"));
    }

    // ----------------------------------------------------------- backups

    #[test]
    fn backup_create_list_read_roundtrip() {
        let root = tmp_root();
        let text = r#"{"version":4,"devices":[],"wires":[]}"#;
        let name = backup_create(&root, text, "Skandi").unwrap();
        assert!(name.ends_with(".json"));
        assert_eq!(backup_list(&root).unwrap(), vec![name.clone()]);
        assert_eq!(backup_read(&root, &name).unwrap(), text);
    }

    #[test]
    fn two_backups_in_the_same_second_do_not_overwrite() {
        let root = tmp_root();
        let a = backup_create(&root, r#"{"devices":[],"wires":[],"n":1}"#, "same").unwrap();
        let b = backup_create(&root, r#"{"devices":[],"wires":[],"n":2}"#, "same").unwrap();
        assert_ne!(a, b);
        assert_eq!(backup_list(&root).unwrap().len(), 2);
        assert!(backup_read(&root, &a).unwrap().contains("\"n\":1"));
        assert!(backup_read(&root, &b).unwrap().contains("\"n\":2"));
    }

    #[test]
    fn backup_rejects_non_project_and_reserved_names() {
        let root = tmp_root();
        assert!(backup_create(&root, "not json", "x").is_err());
        assert!(backup_create(&root, r#"{"devices":[]}"#, "x").is_err());
        assert!(backup_read(&root, "missing.json").is_err());
        let name = backup_create(&root, r#"{"devices":[],"wires":[]}"#, "CON").unwrap();
        assert!(!name.to_ascii_lowercase().starts_with("con_"), "reserved base replaced: {name}");
    }

    // --------------------------------------------------------- libraries

    #[test]
    fn library_import_requires_overwrite_for_different_content() {
        let root = tmp_root();
        library_import(&root, "lib.json", r#"{"v":1}"#, false).unwrap();
        // Same content is idempotent.
        library_import(&root, "lib.json", r#"{"v":1}"#, false).unwrap();
        // Different content without overwrite is a conflict.
        let conflict = library_import(&root, "lib.json", r#"{"v":2}"#, false);
        assert!(conflict.is_err());
        assert_eq!(library_read(&root, "lib.json").unwrap(), r#"{"v":1}"#);
        // Explicit overwrite wins.
        library_import(&root, "lib.json", r#"{"v":2}"#, true).unwrap();
        assert_eq!(library_read(&root, "lib.json").unwrap(), r#"{"v":2}"#);
    }

    #[test]
    fn library_rejects_unsafe_names_and_non_objects() {
        let root = tmp_root();
        assert!(library_import(&root, "evil/../../secret.json", r#"{"a":1}"#, false).is_err());
        assert!(library_import(&root, "noext", r#"{"a":1}"#, false).is_err());
        assert!(library_import(&root, "control\u{0001}.json", r#"{"a":1}"#, false).is_err());
        assert!(library_import(&root, "a.json", r#"[]"#, false).is_err());
        assert!(library_import(&root, "NUL.json", r#"{"a":1}"#, false).is_err());
    }

    #[test]
    fn library_list_is_sorted_and_case_insensitive() {
        let root = tmp_root();
        library_import(&root, "b.json", r#"{"k":"b"}"#, false).unwrap();
        // Upper-case extension is accepted and normalised to lower case.
        library_import(&root, "A.JSON", r#"{"k":"a"}"#, false).unwrap();
        assert_eq!(library_list(&root).unwrap(), vec!["A.json", "b.json"]);
    }

    // --------------------------------------------------------- migration

    #[test]
    fn migrate_copies_verifies_hash_and_never_touches_the_source() {
        let src = tmp_root();
        let dst = tmp_root();
        fs::write(src.join(SETTINGS_FILE), b"{}").unwrap();
        fs::write(src.join(RECENT_FILE), r#"{"paths":[]}"#).unwrap();
        let bdir = src.join(BACKUPS_DIR);
        fs::create_dir_all(&bdir).unwrap();
        fs::write(bdir.join("old_backup.json"), b"backup-body").unwrap();
        let ldir = src.join(LIBRARIES_DIR);
        fs::create_dir_all(&ldir).unwrap();
        fs::write(ldir.join("fig.json"), b"fig-body").unwrap();
        fs::write(ldir.join("ignore.txt"), b"not-json").unwrap();

        let rep = migrate(&src, &dst);
        assert!(!rep.deleted);
        assert_eq!(rep.mode, "migrated");
        for f in [SETTINGS_FILE, RECENT_FILE, "old_backup.json", "fig.json"] {
            let item = rep.items.iter().find(|i| i.file == f).unwrap_or_else(|| panic!("{f} missing"));
            assert_eq!(item.status, "copied", "{f}");
            assert!(item.sha256.is_some());
        }
        assert!(!rep.items.iter().any(|i| i.file == "ignore.txt"));
        // Sources intact.
        assert!(src.join(SETTINGS_FILE).is_file());
        assert!(bdir.join("old_backup.json").is_file());
        // Dest content identical.
        assert_eq!(fs::read(dst.join(BACKUPS_DIR).join("old_backup.json")).unwrap(), b"backup-body");
    }

    #[test]
    fn migrate_reports_identical_and_conflicting_destinations_without_overwriting() {
        let src = tmp_root();
        let dst = tmp_root();
        fs::write(src.join(SETTINGS_FILE), b"{\"v\":2}").unwrap();
        fs::write(src.join(RECENT_FILE), r#"{"paths":[1]}"#).unwrap();
        fs::write(dst.join(SETTINGS_FILE), b"{\"v\":2}").unwrap();
        fs::write(dst.join(RECENT_FILE), r#"{"paths":[9]}"#).unwrap();

        let rep = migrate(&src, &dst);
        let settings = rep.items.iter().find(|i| i.file == SETTINGS_FILE).unwrap();
        assert_eq!(settings.status, "skipped-identical");
        let recent = rep.items.iter().find(|i| i.file == RECENT_FILE).unwrap();
        assert_eq!(recent.status, "conflict");
        // The conflicting destination keeps the user's local version.
        assert_eq!(fs::read_to_string(dst.join(RECENT_FILE)).unwrap(), r#"{"paths":[9]}"#);
    }

    #[test]
    fn migrate_detects_same_size_but_different_content() {
        // Regression: the old implementation compared lengths only, so a
        // truncated/different file of equal size was silently treated as equal.
        let src = tmp_root();
        let dst = tmp_root();
        fs::write(src.join(SETTINGS_FILE), b"AAAA").unwrap();
        fs::write(dst.join(SETTINGS_FILE), b"BBBB").unwrap();
        let rep = migrate(&src, &dst);
        assert_eq!(rep.items.iter().find(|i| i.file == SETTINGS_FILE).unwrap().status, "conflict");
    }

    #[test]
    fn migrate_is_idempotent_and_retries_after_a_failed_run() {
        let src = tmp_root();
        let dst = tmp_root();
        fs::write(src.join(SETTINGS_FILE), b"{\"a\":1}").unwrap();
        // Simulate a destination directory that blocked the first attempt.
        fs::create_dir_all(dst.join(SETTINGS_FILE)).unwrap();
        let first = migrate(&src, &dst);
        let item = first.items.iter().find(|i| i.file == SETTINGS_FILE).unwrap();
        assert!(item.status.starts_with("error:"), "got {}", item.status);
        // Clearing the obstacle allows a clean retry: no half-written file, so
        // the copy is attempted again instead of being skipped forever.
        fs::remove_dir_all(dst.join(SETTINGS_FILE)).unwrap();
        let second = migrate(&src, &dst);
        assert_eq!(second.items.iter().find(|i| i.file == SETTINGS_FILE).unwrap().status, "copied");
        // Third run is a no-op success.
        let third = migrate(&src, &dst);
        assert_eq!(third.items.iter().find(|i| i.file == SETTINGS_FILE).unwrap().status, "skipped-identical");
        assert_eq!(fs::read(dst.join(SETTINGS_FILE)).unwrap(), b"{\"a\":1}");
    }

    #[test]
    fn migrate_rejects_too_large_source_files() {
        let src = tmp_root();
        let dst = tmp_root();
        let ldir = src.join(LIBRARIES_DIR);
        fs::create_dir_all(&ldir).unwrap();
        fs::write(ldir.join("big.json"), vec![b'x'; LIBRARY_LIMIT + 1]).unwrap();
        let rep = migrate(&src, &dst);
        assert_eq!(rep.items.iter().find(|i| i.file == "big.json").unwrap().status, "too-large");
        assert!(!dst.join(LIBRARIES_DIR).join("big.json").exists());
    }

    #[test]
    fn migrate_no_op_for_missing_same_or_nested_roots() {
        let dst = tmp_root();
        assert_eq!(migrate(&PathBuf::from(r"C:\NoSuchData"), &dst).mode, "none");
        assert_eq!(migrate(&dst, &dst).mode, "none");
        let nested = dst.join("inner");
        fs::create_dir_all(&nested).unwrap();
        assert_eq!(migrate(&dst, &nested).mode, "none");
        assert_eq!(migrate(&nested, &dst).mode, "none");
    }

    #[test]
    fn migrate_leaves_no_temp_files_behind() {
        let src = tmp_root();
        let dst = tmp_root();
        fs::write(src.join(SETTINGS_FILE), b"{}").unwrap();
        migrate(&src, &dst);
        let strays: Vec<_> = fs::read_dir(&dst).unwrap()
            .filter_map(|e| e.ok())
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .filter(|n| n.starts_with(".tmp") || n.ends_with(".tmp"))
            .collect();
        assert!(strays.is_empty(), "temp files left: {strays:?}");
    }

    #[test]
    fn io_message_explains_permission_and_disk_full() {
        let denied = std::io::Error::from_raw_os_error(5);
        assert!(io_message(&denied).contains("прав"), "{}", io_message(&denied));
        let full = std::io::Error::from_raw_os_error(112);
        assert!(io_message(&full).contains("места"), "{}", io_message(&full));
    }
}