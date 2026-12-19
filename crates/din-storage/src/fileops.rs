//! Надёжные файловые операции. Контракт из `docs/specs/DINPROJ-v2.md` §6:
//! без обещания атомарного compare-and-swap на Windows; temp рядом с целью,
//! проверка перед фиксацией, .bak, lock, сверка ревизии и внешнего изменения,
//! новая копия при отсутствии платформенной гарантии замены.

use crate::verify::verify;
use crate::{sha256_hex, Container, Diagnostic};
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Seek, Write};
use std::path::{Path, PathBuf};

const MAX_READ: u64 = crate::zip::MAX_ARCHIVE_BYTES as u64;
const MAX_LOCK_BYTES: u64 = 4096;

#[derive(Clone, PartialEq, Eq, Debug)]
pub struct FileFingerprint {
    pub sha256: String,
    pub len: u64,
    pub mtime_ms: Option<u64>,
}

#[derive(Clone, Debug)]
pub struct Opened {
    pub path: PathBuf,
    pub bytes: Vec<u8>,
    pub container: Container,
    pub fingerprint: FileFingerprint,
}

fn io_error(message: impl Into<String>) -> Diagnostic {
    Diagnostic::fatal("IO_ERROR", message)
}

fn fingerprint(bytes: &[u8], path: &Path) -> FileFingerprint {
    FileFingerprint {
        sha256: sha256_hex(bytes),
        len: bytes.len() as u64,
        mtime_ms: fs::metadata(path)
            .ok()
            .and_then(|m| m.modified().ok())
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64),
    }
}

fn read_bounded(path: &Path) -> Result<Vec<u8>, Diagnostic> {
    let file = File::open(path).map_err(|e| io_error(format!("Не удалось открыть {}: {e}", path.display())))?;
    let meta = file.metadata().map_err(|e| io_error(e.to_string()))?;
    if !meta.is_file() || meta.len() > MAX_READ {
        return Err(io_error("Файл превышает лимит архива или не является обычным файлом."));
    }
    let mut data = Vec::with_capacity(meta.len() as usize);
    file.take(MAX_READ + 1)
        .read_to_end(&mut data)
        .map_err(|e| io_error(format!("Не удалось прочитать {}: {e}", path.display())))?;
    if data.len() as u64 > MAX_READ {
        return Err(io_error("Файл превышает лимит архива."));
    }
    Ok(data)
}

/// Открыть только после полной проверки контейнера.
pub fn open(path: &Path) -> Result<Opened, Diagnostic> {
    let bytes = read_bounded(path)?;
    let container = verify(&bytes)?;
    Ok(Opened {
        path: path.to_path_buf(),
        fingerprint: fingerprint(&bytes, path),
        bytes,
        container,
    })
}

fn lock_path(path: &Path) -> PathBuf {
    let mut name = path.file_name().unwrap_or_default().to_os_string();
    name.push(".lock");
    path.with_file_name(name)
}

fn read_lock(path: &Path) -> String {
    let mut body = Vec::new();
    if fs::symlink_metadata(path).is_ok_and(|info| info.is_file()) {
        if let Ok(file) = File::open(path) {
            let _ = file.take(MAX_LOCK_BYTES).read_to_end(&mut body);
        }
    }
    String::from_utf8_lossy(&body).into_owned()
}

struct LockGuard {
    path: PathBuf,
}

impl Drop for LockGuard {
    fn drop(&mut self) {
        // Оставшийся lock после сбоя процесса не удаляется: его разбирает
        // явный `recover`. Здесь снимается только наш собственный lock.
        let _ = fs::remove_file(&self.path);
    }
}

fn acquire_lock(path: &Path, owner: &str) -> Result<LockGuard, Diagnostic> {
    let lock = lock_path(path);
    match OpenOptions::new().write(true).create_new(true).open(&lock) {
        Ok(mut file) => {
            let guard = LockGuard { path: lock };
            let body = format!("{owner}\n{}\n", now_secs());
            file.write_all(body.as_bytes())
                .map_err(|e| io_error(format!("Не удалось записать lock: {e}")))?;
            file.sync_all().map_err(|e| io_error(format!("Не удалось синхронизировать lock: {e}")))?;
            Ok(guard)
        }
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
            let state = read_lock(&lock);
            Err(Diagnostic::fatal(
                "CONFLICT",
                format!("Параллельная запись или оставшийся lock {}: {}", lock.display(), state.trim()),
            ))
        }
        Err(e) => Err(io_error(format!("Не удалось создать lock: {e}"))),
    }
}

fn now_secs() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

#[derive(Clone, Debug)]
pub struct SaveOptions {
    /// Ревизия проекта на момент старта сохранения.
    pub expected_revision: u64,
    /// SHA-256 файла, который был открыт. Обязателен, если цель уже существует.
    pub expected_hash: Option<String>,
    /// Длина открытого файла (дополнительная проверка внешнего изменения).
    pub expected_len: Option<u64>,
    pub owner: String,
    /// true — заменить цель через persist (MoveFileExW REPLACE_EXISTING).
    /// false (по умолчанию) — записать новую копию рядом.
    pub allow_replace: bool,
}

impl Default for SaveOptions {
    fn default() -> Self {
        Self {
            expected_revision: 0,
            expected_hash: None,
            expected_len: None,
            owner: "din-storage".into(),
            allow_replace: false,
        }
    }
}

#[derive(Clone, PartialEq, Eq, Debug)]
pub enum SaveOutcome {
    Saved {
        path: PathBuf,
        replaced: bool,
        backup: Option<PathBuf>,
    },
    StaleRevision {
        expected: u64,
        current: u64,
    },
    ExternalChange,
    Conflict(String),
    IoError(String),
}

fn temp_prefix(path: &Path) -> String {
    let name = path.file_name().unwrap_or_default().as_encoded_bytes();
    format!(".dinproj-{}-", &sha256_hex(name)[..24])
}

fn matches_snapshot(reader: &mut File, bytes: &[u8]) -> std::io::Result<bool> {
    if reader.metadata()?.len() != bytes.len() as u64 {
        return Ok(false);
    }
    let mut buffer = [0; 16 * 1024];
    for expected in bytes.chunks(buffer.len()) {
        let chunk = &mut buffer[..expected.len()];
        reader.read_exact(chunk)?;
        if chunk != expected {
            return Ok(false);
        }
    }
    Ok(reader.read(&mut buffer[..1])? == 0)
}

/// Перечитываемые байты должны совпадать с уже проверенными байтами снимка.
fn stage(path: &Path, bytes: &[u8]) -> Result<tempfile::NamedTempFile, Diagnostic> {
    let parent = path.parent().ok_or_else(|| io_error("Нет каталога назначения."))?;
    let mut temp = tempfile::Builder::new()
        .prefix(&temp_prefix(path))
        .suffix(".tmp")
        .tempfile_in(parent)
        .map_err(|e| io_error(format!("Не удалось создать temp: {e}")))?;
    temp.write_all(bytes).and_then(|_| temp.as_file().sync_all())
        .map_err(|e| io_error(format!("Не удалось записать temp: {e}")))?;
    let reader = temp.as_file_mut();
    let matches = reader.rewind()
        .and_then(|_| matches_snapshot(reader, bytes))
        .map_err(|e| io_error(format!("Не удалось перечитать temp: {e}")))?;
    if !matches {
        return Err(io_error("Проверка записанного контейнера не прошла."));
    }
    Ok(temp)
}

fn publish_copy(
    mut temp: tempfile::NamedTempFile,
    mut candidate: impl FnMut(u32) -> PathBuf,
) -> Result<PathBuf, Diagnostic> {
    for index in 1..=1000 {
        let target = candidate(index);
        match temp.persist_noclobber(&target) {
            Ok(_) => return Ok(target),
            Err(e) if e.error.kind() == std::io::ErrorKind::AlreadyExists => temp = e.file,
            Err(e) => return Err(io_error(format!("Не удалось записать копию: {e}"))),
        }
    }
    Err(io_error("Не удалось выбрать имя новой копии."))
}

/// Записать проверенный неизменяемый снимок конкретной ревизии.
pub fn save(path: &Path, bytes: &[u8], options: &SaveOptions) -> SaveOutcome {
    // 1. Никогда не писать непроверенный контейнер.
    let new_revision = match verify(bytes) {
        Ok(container) => container.manifest.project_revision,
        Err(diagnostic) => return SaveOutcome::IoError(diagnostic.to_string()),
    };
    let parent = match path.parent().filter(|p| !p.as_os_str().is_empty()) {
        Some(parent) => parent,
        None => return SaveOutcome::IoError("Нет каталога назначения.".into()),
    };
    if let Err(e) = fs::create_dir_all(parent) {
        return SaveOutcome::IoError(format!("Не удалось создать каталог: {e}"));
    }

    // 2. Эксклюзивный lock; оставшийся lock не удаляется молча.
    let _lock = match acquire_lock(path, &options.owner) {
        Ok(guard) => guard,
        Err(diagnostic) => return SaveOutcome::Conflict(diagnostic.message),
    };

    // 3. Защита от G-01: существующую цель можно перезаписать только после
    //    явного открытия с известным хешем.
    let exists = path.exists();
    let original = if exists {
        let Some(expected_hash) = options.expected_hash.as_ref() else {
            return SaveOutcome::Conflict("Нет подтверждённого открытия файла; запись поверх запрещена.".into());
        };
        let current = match read_bounded(path) {
            Ok(bytes) => bytes,
            Err(e) => return SaveOutcome::IoError(e.to_string()),
        };
        let print = fingerprint(&current, path);
        if print.sha256 != *expected_hash || options.expected_len.is_some_and(|len| len != print.len) {
            return SaveOutcome::ExternalChange;
        }
        let current_container = match verify(&current) {
            Ok(container) => container,
            Err(_) => return SaveOutcome::Conflict("Текущий файл не является контейнером DINPROJ.".into()),
        };
        let current_revision = current_container.manifest.project_revision;
        if options.expected_revision != current_revision || new_revision <= current_revision {
            return SaveOutcome::StaleRevision {
                expected: options.expected_revision,
                current: current_revision,
            };
        }
        Some(current)
    } else {
        if options.expected_revision != 0 {
            return SaveOutcome::StaleRevision {
                expected: options.expected_revision,
                current: 0,
            };
        }
        None
    };

    let temp = match stage(path, bytes) {
        Ok(temp) => temp,
        Err(error) => return SaveOutcome::IoError(error.to_string()),
    };
    let stamp = now_secs();
    if options.allow_replace {
        let Some(original) = original else {
            return match temp.persist_noclobber(path) {
                Ok(_) => SaveOutcome::Saved { path: path.to_path_buf(), replaced: false, backup: None },
                Err(e) if e.error.kind() == std::io::ErrorKind::AlreadyExists => SaveOutcome::ExternalChange,
                Err(e) => SaveOutcome::IoError(format!("Не удалось создать файл: {e}")),
            };
        };

        let backup_temp = match stage(path, &original) {
            Ok(temp) => temp,
            Err(error) => return SaveOutcome::IoError(error.to_string()),
        };
        let backup = match publish_copy(backup_temp, |index| {
            let mut name = path.file_name().unwrap_or_default().to_os_string();
            name.push(format!(".bak-{stamp}-{index}"));
            parent.join(name)
        }) {
            Ok(path) => path,
            Err(error) => return SaveOutcome::IoError(error.to_string()),
        };
        // Повторная проверка сужает окно между проверкой и заменой. Внешние
        // редакторы не пользуются lock, поэтому атомарного CAS здесь нет.
        match File::open(path).and_then(|mut file| matches_snapshot(&mut file, &original)) {
            Ok(true) => {}
            _ => return SaveOutcome::ExternalChange,
        }
        match temp.persist(path) {
            Ok(_) => SaveOutcome::Saved {
                path: path.to_path_buf(),
                replaced: true,
                backup: Some(backup),
            },
            Err(e) => SaveOutcome::IoError(format!("Не удалось заменить цель: {e}")),
        }
    } else {
        let stem = path.file_stem().unwrap_or(std::ffi::OsStr::new("project"));
        let extension = path.extension().unwrap_or(std::ffi::OsStr::new("dinproj"));
        match publish_copy(temp, |index| {
            let mut name = stem.to_os_string();
            name.push(format!("-r{new_revision}-{stamp}"));
            if index > 1 {
                name.push(format!("-{index}"));
            }
            name.push(".");
            name.push(extension);
            parent.join(name)
        }) {
            Ok(path) => SaveOutcome::Saved { path, replaced: false, backup: None },
            Err(error) => SaveOutcome::IoError(error.to_string()),
        }
    }
}

/// Явное восстановление: перечисляет lock, temp и резервные копии рядом с файлом.
#[derive(Clone, Debug, Default)]
pub struct Recovery {
    pub lock: Option<String>,
    pub backups: Vec<PathBuf>,
    pub temps: Vec<PathBuf>,
}

pub fn recover(path: &Path) -> Recovery {
    let mut result = Recovery::default();
    let lock = lock_path(path);
    if lock.exists() {
        result.lock = Some(read_lock(&lock));
    }
    let Some(parent) = path.parent().filter(|p| !p.as_os_str().is_empty()) else {
        return result;
    };
    let name = path.file_name().unwrap_or_default().to_string_lossy().into_owned();
    let backup_prefix = format!("{name}.bak-");
    let temp_prefix = temp_prefix(path);
    if let Ok(entries) = fs::read_dir(parent) {
        for entry in entries.flatten() {
            let file_name = entry.file_name().to_string_lossy().into_owned();
            if !entry.file_type().is_ok_and(|kind| kind.is_file()) {
                continue;
            }
            if file_name.starts_with(&backup_prefix) {
                result.backups.push(entry.path());
            } else if file_name.starts_with(&temp_prefix) && file_name.ends_with(".tmp") {
                result.temps.push(entry.path());
            }
        }
    }
    result.backups.sort();
    result.temps.sort();
    result
}

/// Явное восстановление из резервной копии. Ничего не удаляет автоматически.
pub fn recover_from_backup(path: &Path, backup: &Path) -> Result<(), Diagnostic> {
    let bytes = read_bounded(backup)?;
    verify(&bytes)?;
    let _lock = acquire_lock(path, "din-storage-recovery")?;
    stage(path, &bytes)?.persist(path)
        .map_err(|e| io_error(format!("Не удалось восстановить: {e}")))?;
    Ok(())
}

/// Восстановить проверенный temp или backup в отдельную копию даже при
/// оставшемся lock. Исходный проект, артефакт и lock сохраняются.
pub fn recover_to_copy(path: &Path, source: &Path) -> Result<PathBuf, Diagnostic> {
    let bytes = read_bounded(source)?;
    let revision = verify(&bytes)?.manifest.project_revision;
    let parent = path.parent().ok_or_else(|| io_error("Нет каталога назначения."))?;
    publish_copy(stage(path, &bytes)?, |index| {
        let mut name = path.file_stem().unwrap_or(std::ffi::OsStr::new("project")).to_os_string();
        name.push(format!("-recovered-r{revision}-{index}.dinproj"));
        parent.join(name)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::{Command, Stdio};
    use std::time::{Duration, Instant};

    const FIXTURE: &[u8] = include_bytes!("../../../docs/fixtures/dinproj-v3/ts-built.dinproj");
    const INTERRUPT_TEST_FILE: &str = "DIN_STORAGE_INTERRUPT_TEST_FILE";

    #[test]
    fn interrupted_write_child() {
        let Some(path) = std::env::var_os(INTERRUPT_TEST_FILE).map(PathBuf::from) else {
            return;
        };
        let container = verify(FIXTURE).unwrap();
        let next = crate::rebase(&container, container.manifest.project_revision, &Default::default()).unwrap();
        let _lock = acquire_lock(&path, "crash-test").unwrap();
        let _complete = stage(&path, &next).unwrap();
        let _partial = tempfile::Builder::new()
            .prefix(&temp_prefix(&path))
            .suffix(".tmp")
            .tempfile_in(path.parent().unwrap())
            .unwrap();
        fs::write(_partial.path(), &next[..16]).unwrap();
        fs::write(path.with_extension("ready"), []).unwrap();
        // The parent kills this process while its lock and temp files exist.
        std::thread::sleep(Duration::from_secs(25));
    }

    #[test]
    fn process_exit_keeps_original_and_only_complete_snapshot_can_be_recovered() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("panel.dinproj");
        let other_panel = directory.path().join("other-panel.dinproj");
        fs::write(&path, FIXTURE).unwrap();
        let _unrelated = stage(&other_panel, FIXTURE).unwrap();
        let mut child = Command::new(std::env::current_exe().unwrap())
            .args(["--exact", "fileops::tests::interrupted_write_child"])
            .env(INTERRUPT_TEST_FILE, &path)
            .stdout(Stdio::null())
            .spawn()
            .unwrap();
        let deadline = Instant::now() + Duration::from_secs(10);
        let ready = path.with_extension("ready");
        while !ready.exists() && Instant::now() < deadline && child.try_wait().unwrap().is_none() {
            std::thread::sleep(Duration::from_millis(20));
        }
        let killed = child.kill();
        let status = child.wait().unwrap();
        assert!(ready.exists(), "child did not finish staging before deadline");
        assert!(killed.is_ok() && !status.success(), "expected a forced process exit");

        let candidates = recover(&path);
        assert_eq!(candidates.temps.len(), 2);
        assert!(candidates.lock.is_some());
        assert_eq!(fs::read(&path).unwrap(), FIXTURE);
        let (complete, partial): (Vec<_>, Vec<_>) =
            candidates.temps.iter().partition(|candidate| open(candidate).is_ok());
        assert_eq!(complete.len(), 1);
        assert_eq!(partial.len(), 1);
        assert!(recover_to_copy(&path, partial[0]).is_err());
        let first = recover_to_copy(&path, complete[0]).unwrap();
        let second = recover_to_copy(&path, complete[0]).unwrap();
        assert_ne!(first, second);
        assert_eq!(fs::read(first).unwrap(), fs::read(second).unwrap());
        assert_eq!(
            open(complete[0]).unwrap().container.manifest.project_revision,
            open(&path).unwrap().container.manifest.project_revision + 1,
        );
        assert_eq!(fs::read(&path).unwrap(), FIXTURE);
        assert!(lock_path(&path).exists());
    }
}
