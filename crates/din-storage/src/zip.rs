//! Минимальный ZIP-уровень для DINPROJ v2: только(store) запись и чтение
//! store/deflate. Без ZIP64, шифрования, каталогов и внешних файлов.
//! Не является универсальной ZIP-библиотекой — реализует профиль спецификации.

use crate::Diagnostic;
use flate2::{Decompress, FlushDecompress, Status};

pub const MAX_ARCHIVE_BYTES: usize = 200 * 1024 * 1024;
pub const MAX_TOTAL_BYTES: usize = 256 * 1024 * 1024;
pub const MAX_ENTRIES: usize = 2000;
pub const MAX_NAME_BYTES: usize = 512;

/// Суммарный бюджет распакованных байт. Заявленные размеры ZIP-записей
/// принадлежат файлу и не гарантируют фактический объём; бюджет считает
/// реально полученные данные и останавливает обработку при превышении.
#[derive(Clone, Debug, Default)]
pub struct UnpackBudget {
    used: u64,
}

impl UnpackBudget {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn account(&mut self, size: usize, label: &str) -> Result<(), Diagnostic> {
        self.used = self.used.saturating_add(size as u64);
        if self.used > MAX_TOTAL_BYTES as u64 {
            return Err(Diagnostic::fatal(
                "ARCHIVE_INVALID",
                format!("Превышен суммарный объём распакованных данных: {label}."),
            ));
        }
        Ok(())
    }

    pub fn used(&self) -> u64 {
        self.used
    }
}

#[derive(Clone, Debug)]
pub struct ZipEntry {
    pub name: String,
    pub method: u16,
    pub crc: u32,
    pub compressed: Vec<u8>,
    pub uncompressed_size: u32,
}

fn u16at(b: &[u8], at: usize) -> Result<u16, Diagnostic> {
    if at + 2 > b.len() {
        return Err(Diagnostic::fatal("ARCHIVE_INVALID", "Обрезан заголовок ZIP."));
    }
    Ok(u16::from_le_bytes([b[at], b[at + 1]]))
}
fn u32at(b: &[u8], at: usize) -> Result<u32, Diagnostic> {
    if at + 4 > b.len() {
        return Err(Diagnostic::fatal("ARCHIVE_INVALID", "Обрезан заголовок ZIP."));
    }
    Ok(u32::from_le_bytes([b[at], b[at + 1], b[at + 2], b[at + 3]]))
}

pub fn validate_entry_name(name: &str) -> Result<(), Diagnostic> {
    if name.is_empty() || name.len() > MAX_NAME_BYTES {
        return Err(Diagnostic::fatal(
            "ENTRY_NAME_INVALID",
            format!("Недопустимая длина имени записи: {name}."),
        ));
    }
    if name.starts_with('/')
        || (name.len() >= 2 && name.as_bytes()[1] == b':')
        || name.contains('\\')
        || name.chars().any(|c| c.is_control())
    {
        return Err(Diagnostic::fatal(
            "ENTRY_NAME_INVALID",
            format!("Опасное имя записи: {name}."),
        ));
    }
    for segment in name.split('/') {
        if segment.is_empty()
            || segment == "."
            || segment == ".."
            || segment.ends_with('.')
            || segment.ends_with(' ')
        {
            return Err(Diagnostic::fatal(
                "ENTRY_NAME_INVALID",
                format!("Опасный сегмент пути: {name}."),
            ));
        }
    }
    Ok(())
}

fn decode_name(bytes: &[u8]) -> Result<String, Diagnostic> {
    std::str::from_utf8(bytes)
        .map(|s| s.to_string())
        .map_err(|_| Diagnostic::fatal("ENTRY_NAME_INVALID", "Имя записи не в UTF-8."))
}

/// Прочитать центральный каталог. `strict` включает проверку флага UTF-8 и
/// безопасных имён — он обязателен для v2 и выключен для чтенияlegacy v1.
pub fn read_zip(bytes: &[u8], strict: bool) -> Result<Vec<ZipEntry>, Diagnostic> {
    if bytes.len() < 22 || bytes.len() > MAX_ARCHIVE_BYTES {
        return Err(Diagnostic::fatal("ARCHIVE_INVALID", "Некорректный размер архива."));
    }
    let start = bytes.len() - 22;
    let eocd = (start.saturating_sub(u16::MAX as usize)..=start)
        .rev()
        .find(|&index| {
            u32at(bytes, index).ok() == Some(0x06054b50)
                && u16at(bytes, index + 20).ok() == Some((start - index) as u16)
        })
        .ok_or_else(|| Diagnostic::fatal("ARCHIVE_INVALID", "Нет EOCD: архив повреждён или обрезан."))?;
    let disk = u16at(bytes, eocd + 4)?;
    let cd_disk = u16at(bytes, eocd + 6)?;
    let entries_on_disk = u16at(bytes, eocd + 8)?;
    let count = u16at(bytes, eocd + 10)? as usize;
    let cd_size = u32at(bytes, eocd + 12)? as usize;
    let cd_offset = u32at(bytes, eocd + 16)? as usize;

    if disk != 0 || cd_disk != 0 || entries_on_disk as usize != count {
        return Err(Diagnostic::fatal("ARCHIVE_INVALID", "Многотомный архив не поддерживается."));
    }
    let cd_end = cd_offset.saturating_add(cd_size);
    if count == 0 || count > MAX_ENTRIES || cd_end > eocd {
        return Err(Diagnostic::fatal("ARCHIVE_INVALID", "Некорректный центральный каталог."));
    }

    let mut entries = Vec::with_capacity(count);
    let mut records = std::collections::BTreeMap::<usize, usize>::new();
    let mut seen = std::collections::HashSet::new();
    let mut seen_folded = std::collections::HashSet::new();
    let mut total: u64 = 0;
    let mut cursor = cd_offset;

    for _ in 0..count {
        if cursor + 46 > cd_end || u32at(bytes, cursor)? != 0x02014b50 {
            return Err(Diagnostic::fatal("ARCHIVE_INVALID", "Повреждён центральный каталог."));
        }
        let flags = u16at(bytes, cursor + 8)?;
        let method = u16at(bytes, cursor + 10)?;
        let crc = u32at(bytes, cursor + 16)?;
        let compressed_size = u32at(bytes, cursor + 20)? as usize;
        let uncompressed_size = u32at(bytes, cursor + 24)?;
        let name_len = u16at(bytes, cursor + 28)? as usize;
        let extra_len = u16at(bytes, cursor + 30)? as usize;
        let comment_len = u16at(bytes, cursor + 32)? as usize;
        let local_offset = u32at(bytes, cursor + 42)? as usize;

        let name_start = cursor + 46;
        if name_start.saturating_add(name_len + extra_len + comment_len) > cd_end {
            return Err(Diagnostic::fatal("ARCHIVE_INVALID", "Обрезана запись каталога."));
        }
        let name = decode_name(&bytes[name_start..name_start + name_len])?;
        if strict {
            validate_entry_name(&name)?;
            let allowed_flags = if method == 8 { 0x080e } else { 0x0808 };
            if flags & !allowed_flags != 0 || flags & 0x0800 == 0 {
                return Err(Diagnostic::fatal(
                    "ARCHIVE_INVALID",
                    format!("Неподдерживаемые флаги записи: {name}."),
                ));
            }
        }
        if method != 0 && method != 8 {
            return Err(Diagnostic::fatal(
                "ARCHIVE_INVALID",
                format!("Неизвестный метод сжатия: {name}."),
            ));
        }
        let folded = name.to_lowercase();
        if !seen.insert(name.clone()) || !seen_folded.insert(folded) {
            return Err(Diagnostic::fatal("PATH_CONFLICT", format!("Конфликтующие пути: {name}.")));
        }

        if local_offset.saturating_add(30) > cd_offset
            || u32at(bytes, local_offset)? != 0x04034b50
        {
            return Err(Diagnostic::fatal(
                "ARCHIVE_INVALID",
                format!("Повреждён локальный заголовок: {name}."),
            ));
        }
        let local_name_len = u16at(bytes, local_offset + 26)? as usize;
        let local_extra_len = u16at(bytes, local_offset + 28)? as usize;
        let local_name_start = local_offset + 30;
        let data_start = local_name_start + local_name_len + local_extra_len;
        let data_end = data_start.saturating_add(compressed_size);
        if data_end > cd_offset
            || records.range(..=local_offset).next_back().is_some_and(|(_, end)| *end > local_offset)
            || records.range(local_offset..).next().is_some_and(|(start, _)| *start < data_end)
        {
            return Err(Diagnostic::fatal("ARCHIVE_INVALID", format!("Обрезана или перекрыта запись: {name}.")));
        }
        let local_name = decode_name(&bytes[local_name_start..local_name_start + local_name_len])?;
        if local_name != name {
            return Err(Diagnostic::fatal(
                "PATH_CONFLICT",
                format!("Имена локального заголовка и каталога расходятся: {name}."),
            ));
        }
        if strict && (flags != u16at(bytes, local_offset + 6)?
            || method != u16at(bytes, local_offset + 8)?
            || (flags & 8 == 0 && (crc != u32at(bytes, local_offset + 14)?
                || compressed_size != u32at(bytes, local_offset + 18)? as usize
                || uncompressed_size != u32at(bytes, local_offset + 22)?)))
        {
            return Err(Diagnostic::fatal("ARCHIVE_INVALID", format!("Заголовки записи расходятся: {name}.")));
        }
        records.insert(local_offset, data_end);
        total = total.saturating_add(uncompressed_size as u64);
        if total > MAX_TOTAL_BYTES as u64 {
            return Err(Diagnostic::fatal("ARCHIVE_INVALID", "Превышен лимит распакованных данных."));
        }
        entries.push(ZipEntry {
            name,
            method,
            crc,
            compressed: bytes[data_start..data_end].to_vec(),
            uncompressed_size,
        });
        cursor = name_start + name_len + extra_len + comment_len;
    }
    if cursor != cd_end {
        return Err(Diagnostic::fatal("ARCHIVE_INVALID", "Размер центрального каталога не совпадает."));
    }
    Ok(entries)
}

/// Распаковать запись с ограничением и проверкой CRC/размера по фактическим байтам.
pub fn decompress(entry: &ZipEntry, limit: usize, code: &'static str) -> Result<Vec<u8>, Diagnostic> {
    if entry.uncompressed_size as usize > limit {
        return Err(Diagnostic::fatal("SIZE_MISMATCH", format!("Запись превышает лимит: {}.", entry.name)));
    }
    let data = if entry.method == 0 {
        if entry.compressed.len() != entry.uncompressed_size as usize
            || entry.compressed.len() > limit
        {
            return Err(Diagnostic::fatal("SIZE_MISMATCH", format!("Размеры записи не согласованы: {}.", entry.name)));
        }
        entry.compressed.clone()
    } else {
        // Объём ограничен и доверенным бюджетом, и размером из каталога:
        // поток, превысивший любой из них, уже не может пройти проверку CRC/размера.
        let mut decoder = Decompress::new(false);
        let mut out = Vec::new();
        let mut buffer = [0u8; 8192];
        loop {
            let before_in = decoder.total_in() as usize;
            let before_out = decoder.total_out() as usize;
            let remaining = entry.uncompressed_size as usize - out.len();
            let capacity = buffer.len().min(remaining + 1);
            let status = decoder
                .decompress(&entry.compressed[before_in..], &mut buffer[..capacity], FlushDecompress::None)
                .map_err(|_| Diagnostic::fatal("ARCHIVE_INVALID", format!("Не удалось распаковать {}.", entry.name)))?;
            let read = decoder.total_out() as usize - before_out;
            if read > remaining {
                return Err(Diagnostic::fatal("SIZE_MISMATCH", format!("Распакованные данные превышают заявленный размер: {}.", entry.name)));
            }
            out.extend_from_slice(&buffer[..read]);
            let consumed = decoder.total_in() as usize;
            if status == Status::StreamEnd && consumed == entry.compressed.len() {
                break;
            }
            if status == Status::StreamEnd || (read == 0 && consumed == before_in) {
                return Err(Diagnostic::fatal("ARCHIVE_INVALID", format!("Поток deflate повреждён: {}.", entry.name)));
            }
        }
        out
    };
    if data.len() as u32 != entry.uncompressed_size
        || crc32fast::hash(&data) != entry.crc
    {
        return Err(Diagnostic::fatal(code, format!("CRC/размер не совпадает: {}.", entry.name)));
    }
    Ok(data)
}

/// Записать детерминированный ZIP методом `store` (без сжатия и ZIP64).
pub fn write_zip(files: &[(&str, Vec<u8>)]) -> Result<Vec<u8>, Diagnostic> {
    if files.len() > MAX_ENTRIES {
        return Err(Diagnostic::fatal("ARCHIVE_INVALID", "Слишком много записей."));
    }
    let mut out: Vec<u8> = Vec::new();
    let mut central: Vec<Vec<u8>> = Vec::with_capacity(files.len());
    for (name, data) in files {
        validate_entry_name(name)?;
        if data.len() > MAX_ARCHIVE_BYTES {
            return Err(Diagnostic::fatal("ARCHIVE_INVALID", "Запись превышает лимит."));
        }
        let offset = out.len() as u32;
        let name_bytes = name.as_bytes();
        let crc = crc32fast::hash(data);
        put32(&mut out, 0x04034b50);
        put16(&mut out, 20); // версия
        put16(&mut out, 0x0800); // UTF-8
        put16(&mut out, 0); // store
        put16(&mut out, 0); // время
        put16(&mut out, 0x0021); // дата 1980-01-01
        put32(&mut out, crc);
        put32(&mut out, data.len() as u32);
        put32(&mut out, data.len() as u32);
        put16(&mut out, name_bytes.len() as u16);
        put16(&mut out, 0);
        out.extend_from_slice(name_bytes);
        out.extend_from_slice(data);

        let mut cd = Vec::with_capacity(46 + name_bytes.len());
        put32(&mut cd, 0x02014b50);
        put16(&mut cd, 20);
        put16(&mut cd, 20);
        put16(&mut cd, 0x0800);
        put16(&mut cd, 0);
        put16(&mut cd, 0);
        put16(&mut cd, 0x0021);
        put32(&mut cd, crc);
        put32(&mut cd, data.len() as u32);
        put32(&mut cd, data.len() as u32);
        put16(&mut cd, name_bytes.len() as u16);
        put16(&mut cd, 0);
        put16(&mut cd, 0);
        put16(&mut cd, 0);
        put16(&mut cd, 0);
        put32(&mut cd, 0);
        put32(&mut cd, offset);
        cd.extend_from_slice(name_bytes);
        central.push(cd);
    }
    let cd_offset = out.len() as u32;
    let cd_size: usize = central.iter().map(|c| c.len()).sum();
    for cd in &central {
        out.extend_from_slice(cd);
    }
    put32(&mut out, 0x06054b50);
    put16(&mut out, 0);
    put16(&mut out, 0);
    put16(&mut out, files.len() as u16);
    put16(&mut out, files.len() as u16);
    put32(&mut out, cd_size as u32);
    put32(&mut out, cd_offset);
    put16(&mut out, 0);

    if out.len() > MAX_ARCHIVE_BYTES {
        return Err(Diagnostic::fatal("ARCHIVE_INVALID", "Архив превышает лимит."));
    }
    Ok(out)
}

fn put16(out: &mut Vec<u8>, value: u16) {
    out.extend_from_slice(&value.to_le_bytes());
}
fn put32(out: &mut Vec<u8>, value: u32) {
    out.extend_from_slice(&value.to_le_bytes());
}

#[cfg(test)]
mod tests {
    use super::*;
    use flate2::write::DeflateEncoder;
    use flate2::Compression;
    use std::io::Write;

    fn deflate(data: &[u8]) -> Vec<u8> {
        let mut encoder = DeflateEncoder::new(Vec::new(), Compression::best());
        encoder.write_all(data).unwrap();
        encoder.finish().unwrap()
    }

    fn entry_for(name: &str, expanded: &[u8], compressed: Vec<u8>, declared: u32) -> ZipEntry {
        ZipEntry {
            name: name.into(),
            method: 8,
            crc: crc32fast::hash(expanded),
            compressed,
            uncompressed_size: declared,
        }
    }

    #[test]
    fn declared_size_cannot_bypass_unpack_limit() {
        // Небольшой детерминированный «bomb»: 1 МиБ нулей при заявленных 64 Б.
        let expanded = vec![0u8; 1024 * 1024];
        let compressed = deflate(&expanded);
        assert!(compressed.len() < 4096, "сжатая нагрузка должна быть маленькой");
        let entry = entry_for("bomb.bin", &expanded, compressed, 64);
        let error = decompress(&entry, 4096, "TEST").expect_err("лимит должен сработать");
        assert_eq!(error.code, "SIZE_MISMATCH");
    }

    #[test]
    fn valid_deflate_within_limit_is_unpacked() {
        let expanded = b"<svg/>".repeat(32);
        let compressed = deflate(&expanded);
        let entry = entry_for("ok.svg", &expanded, compressed, expanded.len() as u32);
        let data = decompress(&entry, 4096, "TEST").expect("запись в пределах лимита");
        assert_eq!(data, expanded);
    }

    #[test]
    fn incomplete_deflate_is_rejected() {
        let plain = b"test".repeat(32);
        let mut compressed = deflate(&plain);
        compressed.pop().unwrap();
        let entry = entry_for("truncated.bin", &plain, compressed, plain.len() as u32);
        assert_eq!(decompress(&entry, 4096, "TEST").unwrap_err().code, "ARCHIVE_INVALID");
    }

    #[test]
    fn truncated_local_header_name_is_rejected_without_panicking() {
        let mut bytes = write_zip(&[("project.json", b"{}".to_vec())]).unwrap();
        bytes[26..28].copy_from_slice(&512u16.to_le_bytes());
        assert_eq!(read_zip(&bytes, true).unwrap_err().code, "ARCHIVE_INVALID");
    }

    #[test]
    fn cumulative_budget_stops_oversized_archive() {
        let mut budget = UnpackBudget::new();
        budget.account(200 * 1024 * 1024, "a").unwrap();
        let error = budget.account(60 * 1024 * 1024, "b").expect_err("бюджет исчерпан");
        assert_eq!(error.code, "ARCHIVE_INVALID");
        assert_eq!(budget.used(), 260 * 1024 * 1024);
    }
}
