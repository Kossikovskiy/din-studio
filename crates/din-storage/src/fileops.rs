//! Надёжные файловые операции. Контракт из `docs/specs/DINPROJ-v2.md` §6:
//! без обещания атомарного compare-and-swap на Windows; temp рядом с целью,
//! проверка перед фиксацией, .bak, lock, сверка ревизии и внешнего изменения,
//! новая копия при отсутствии платформенной гарантии замены.

use crate::verify::verify;
use crate::{sha256_hex, Container, Diagnostic};
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

const MAX_READ: u64 = 201 * 1024 * 1024;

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
    let mut data = Vec::new();
    file.take(MAX_READ)
        .read_to_end(&mut data)
        .map_err(|e| io_error(format!("Не удалось прочитать {}: {e}", path.display())))?;
    if data.len() as u64 >= MAX_READ {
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
            let body = format!("{owner}\n{}\n", now_secs());
            file.write_all(body.as_bytes())
                .map_err(|e| io_error(format!("Не удалось записать lock: {e}")))?;
            file.sync_all().map_err(|e| io_error(format!("Не удалось синхронизировать lock: {e}")))?;
            Ok(LockGuard { path: lock })
        }
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
            let state = fs::read_to_string(&lock).unwrap_or_default();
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

/// Записать проверенный неизменяемый снимок конкретной ревизии.
pub fn save(path: &Path, bytes: &[u8], options: &SaveOptions) -> SaveOutcome {
    // 1. Никогда не писать непроверенный контейнер.
    let container = match verify(bytes) {
        Ok(container) => container,
        Err(diagnostic) => return SaveOutcome::IoError(diagnostic.to_string()),
    };
    let new_revision = container.manifest.project_revision;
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
    if exists {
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
            Err(_) => return SaveOutcome::Conflict("Текущий файл не является контейнером DINPROJ v2.".into()),
        };
        let current_revision = current_container.manifest.project_revision;
        if options.expected_revision != current_revision || new_revision <= current_revision {
            return SaveOutcome::StaleRevision {
                expected: options.expected_revision,
                current: current_revision,
            };
        }
    } else if options.expected_revision != 0 {
        // Новый файл не должен нести ожидаемую ревизию существующего проекта.
        return SaveOutcome::StaleRevision {
            expected: options.expected_revision,
            current: 0,
        };
    }

    // 4. Временный файл рядом с назначением, полная запись и sync_all.
    let mut temp = match tempfile::Builder::new()
        .prefix(".dinproj-")
        .suffix(".tmp")
        .tempfile_in(parent)
    {
        Ok(file) => file,
        Err(e) => return SaveOutcome::IoError(format!("Не удалось создать temp: {e}")),
    };
    if let Err(e) = temp.write_all(bytes).and_then(|_| temp.as_file().sync_all()) {
        return SaveOutcome::IoError(format!("Не удалось записать temp: {e}"));
    }

    // 5. Перечитать temp и повторить полную проверку до фиксации.
    let readback = match fs::read(temp.path()) {
        Ok(data) => data,
        Err(e) => return SaveOutcome::IoError(format!("Не удалось перечитать temp: {e}")),
    };
    if readback.len() != bytes.len()
        || sha256_hex(&readback) != sha256_hex(bytes)
        || verify(&readback).is_err()
    {
        return SaveOutcome::IoError("Проверка записанного контейнера не прошла.".into());
    }

    let mut backup = None;
    if options.allow_replace && exists {
        let name = path.file_name().unwrap_or_default().to_string_lossy();
        let candidate = parent.join(format!("{name}.bak-{}", now_secs()));
        let target = if candidate.exists() {
            parent.join(format!("{name}.bak-{}-{}", now_secs(), std::process::id()))
        } else {
            candidate
        };
        if let Err(e) = fs::copy(path, &target) {
            return SaveOutcome::IoError(format!("Не удалось создать резервную копию: {e}"));
        }
        let original = fs::read(path).unwrap_or_default();
        if sha256_hex(&fs::read(&target).unwrap_or_default()) != sha256_hex(&original) {
            let _ = fs::remove_file(&target);
            return SaveOutcome::IoError("Резервная копия не совпадает с исходником.".into());
        }
        backup = Some(target);
    }

    if options.allow_replace {
        match temp.persist(path) {
            Ok(_) => SaveOutcome::Saved {
                path: path.to_path_buf(),
                replaced: true,
                backup,
            },
            Err(e) => {
                if let Some(backup) = backup {
                    let _ = backup;
                }
                SaveOutcome::IoError(format!("Не удалось заменить цель: {e}"))
            }
        }
    } else {
        let stem = path
            .file_stem()
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_else(|| "project".into());
        let extension = path.extension().map(|e| e.to_string_lossy().into_owned()).unwrap_or_else(|| "dinproj".into());
        let mut target = parent.join(format!("{stem}-r{new_revision}-{}.{extension}", now_secs()));
        let mut counter = 2;
        while target.exists() {
            target = parent.join(format!("{stem}-r{new_revision}-{}-{counter}.{extension}", now_secs()));
            counter += 1;
            if counter > 1000 {
                return SaveOutcome::Conflict("Не удалось выбрать имя новой копии.".into());
            }
        }
        match temp.persist(&target) {
            Ok(_) => SaveOutcome::Saved {
                path: target,
                replaced: false,
                backup: None,
            },
            Err(e) => SaveOutcome::IoError(format!("Не удалось записать новую копию: {e}")),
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
        result.lock = Some(fs::read_to_string(&lock).unwrap_or_default());
    }
    let Some(parent) = path.parent().filter(|p| !p.as_os_str().is_empty()) else {
        return result;
    };
    let name = path.file_name().unwrap_or_default().to_string_lossy().into_owned();
    let backup_prefix = format!("{name}.bak-");
    if let Ok(entries) = fs::read_dir(parent) {
        for entry in entries.flatten() {
            let file_name = entry.file_name().to_string_lossy().into_owned();
            if file_name.starts_with(&backup_prefix) {
                result.backups.push(entry.path());
            } else if file_name.starts_with(".dinproj-") && file_name.ends_with(".tmp") {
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
    let bytes = fs::read(backup).map_err(|e| io_error(format!("Нет резервной копии: {e}")))?;
    verify(&bytes)?;
    let parent = path.parent().ok_or_else(|| io_error("Нет каталога назначения."))?;
    let mut temp = tempfile::Builder::new()
        .prefix(".dinproj-restore-")
        .suffix(".tmp")
        .tempfile_in(parent)
        .map_err(|e| io_error(format!("Не удалось создать temp: {e}")))?;
    temp.write_all(&bytes)
        .and_then(|_| temp.as_file().sync_all())
        .map_err(|e| io_error(format!("Не удалось записать temp: {e}")))?;
    temp.persist(path)
        .map_err(|e| io_error(format!("Не удалось восстановить: {e}")))?;
    Ok(())
}
