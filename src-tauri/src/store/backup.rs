// Phase 8 — Local backup snapshots with integrity verification (Part 23).

use super::{now_ms, RepoError, RepoResult};
use crate::model::BackupInfo;
use std::path::{Path, PathBuf};

fn backup_dir() -> RepoResult<PathBuf> {
    let dir = crate::core::data_dir().map_err(RepoError::Validation)?.join("backups");
    std::fs::create_dir_all(&dir).map_err(RepoError::from)?;
    Ok(dir)
}

fn name_from_time(ms: i64) -> String {
    let secs = ms / 1000;
    let days = secs.div_euclid(86_400);
    let remainder = secs.rem_euclid(86_400);
    format!("al-dafter-backup-{days:05}-{remainder:05}.sqlite3")
}

/// Copy the live database into a timestamped snapshot and verify it.
pub fn create(conn: &rusqlite::Connection) -> RepoResult<BackupInfo> {
    let now = now_ms();
    let file_name = name_from_time(now);
    let path = backup_dir()?.join(&file_name);
    // Checkpoint WAL so the copy is self-contained.
    conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE)")?;
    std::fs::copy(crate::db::db_path(&crate::core::data_dir().map_err(RepoError::Validation)?), &path).map_err(RepoError::from)?;
    let quick_check_ok = quick_check_file(&path)?;
    let size_bytes = std::fs::metadata(&path).map_err(RepoError::from)?.len() as i64;
    Ok(BackupInfo { file_name, path: path.to_string_lossy().into_owned(), size_bytes, created_at: now, quick_check_ok })
}

fn quick_check_file(path: &Path) -> RepoResult<bool> {
    let conn = rusqlite::Connection::open(path).map_err(RepoError::from)?;
    let result: String = conn.query_row("PRAGMA quick_check", [], |r| r.get(0)).map_err(RepoError::from)?;
    Ok(result == "ok")
}

pub fn list() -> RepoResult<Vec<BackupInfo>> {
    let mut out = Vec::new();
    for entry in std::fs::read_dir(backup_dir()?).map_err(RepoError::from)? {
        let entry = entry.map_err(RepoError::from)?;
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("sqlite3") { continue; }
        let meta = std::fs::metadata(&path).map_err(RepoError::from)?;
        out.push(BackupInfo {
            file_name: path.file_name().and_then(|n| n.to_str()).unwrap_or("backup").to_string(),
            path: path.to_string_lossy().into_owned(),
            size_bytes: meta.len() as i64,
            created_at: meta.modified().map_err(RepoError::from)?
                .duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_millis() as i64,
            quick_check_ok: quick_check_file(&path).unwrap_or(false),
        });
    }
    out.sort_by(|a, b| b.created_at.cmp(&a.created_at));
    Ok(out)
}

pub fn verify(file_name: &str) -> RepoResult<bool> {
    let path = backup_dir()?.join(file_name);
    if !path.exists() { return Err(RepoError::NotFound(format!("backup {file_name}"))); }
    quick_check_file(&path)
}
