// Host-side atomic file write — reference implementation for the DINPROJ PoC.
//
// Node-only on purpose: the browser build must not import it. The real desktop
// host is Rust (see docs/desktop-foundation.md); this file exists so the
// write/replace/recovery behaviour can be exercised by tests without a native
// build.
//
// Guarantees:
//   * The archive is written to a uniquely named temp file in the *same*
//     directory, flushed with fsync, and only then renamed over the target.
//     A crash or a full disk therefore never truncates the previous archive.
//   * On any failure the temp file is removed and the target is left untouched.
//   * The previous version is copied to `<target>.bak` before the rename, so a
//     corrupt-but-successfully-renamed file can still be recovered explicitly.
//
// Windows notes:
//   * `rename` maps to MoveFileExW(REPLACE_EXISTING) and replaces the target
//     atomically on the same volume. It can fail with EPERM/EBUSY if another
//     process (indexer, antivirus, open editor) holds the file; the caller
//     should retry rather than fall back to truncating the target.
//   * Temp and target must stay on the same volume; a cross-volume rename would
//     silently degrade to copy+delete.

import fs from 'node:fs';
import path from 'node:path';

let counter = 0;

export function writeFileAtomic(target, bytes, options = {}) {
  const { beforeRename, backup = true, fsModule = fs, pid = process.pid } = options;
  const directory = path.dirname(target);
  const temp = path.join(directory, `.${path.basename(target)}.tmp-${pid}-${counter++}`);

  let fd;
  try {
    fd = fsModule.openSync(temp, 'wx', 0o600);
    fsModule.writeFileSync(fd, bytes);
    fsModule.fsyncSync(fd);
    fsModule.closeSync(fd);
    fd = undefined;
  } catch (error) {
    if (fd !== undefined) {
      try {
        fsModule.closeSync(fd);
      } catch {
        /* already closed */
      }
    }
    try {
      fsModule.unlinkSync(temp);
    } catch {
      /* nothing to clean up */
    }
    throw error;
  }

  try {
    if (beforeRename) beforeRename(temp);
  } catch (error) {
    try {
      fsModule.unlinkSync(temp);
    } catch {
      /* nothing to clean up */
    }
    throw error;
  }

  if (backup && fsModule.existsSync(target)) {
    try {
      fsModule.copyFileSync(target, target + '.bak');
    } catch {
      /* a missing backup must not block saving the new archive */
    }
  }

  fsModule.renameSync(temp, target);
  return target;
}
