// Phase 8 — Managed attachments and external file references (Part 18).
// Paths are recorded, not copied: local-first and no network.

use super::{new_id, now_ms, trimmed, RepoError, RepoResult};
use crate::model::{AttachmentRecord, ExternalReferenceRecord};
use rusqlite::{params, Connection, Row};

fn map_attachment(row: &Row<'_>) -> rusqlite::Result<AttachmentRecord> {
    Ok(AttachmentRecord {
        id: row.get(0)?, object_id: row.get(1)?, file_name: row.get(2)?,
        mime_type: row.get(3)?, size_bytes: row.get(4)?, stored_path: row.get(5)?,
        sha256_hex: row.get(6)?, created_at: row.get(7)?,
    })
}

pub fn list_attachments(conn: &Connection) -> RepoResult<Vec<AttachmentRecord>> {
    let mut stmt = conn.prepare("SELECT id, object_id, file_name, mime_type, size_bytes, stored_path, sha256_hex, created_at FROM attachments ORDER BY created_at DESC")?;
    let rows = stmt.query_map([], map_attachment)?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

pub fn add_attachment(conn: &Connection, object_id: Option<&str>, path: &str) -> RepoResult<AttachmentRecord> {
    let path = std::path::Path::new(path);
    if !path.exists() { return Err(RepoError::Validation("file not found on local disk".into())); }
    if let Some(id) = object_id { super::objects::get(conn, id)?; }
    let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("unnamed").to_string();
    let size = std::fs::metadata(path).map_err(RepoError::from)?.len() as i64;
    let id = new_id();
    conn.execute(
        "INSERT INTO attachments (id, object_id, file_name, mime_type, size_bytes, stored_path, sha256_hex, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, '', ?7)",
        params![id, object_id, name, guess_mime(&name), size, path.to_string_lossy(), now_ms()],
    )?;
    let mut stmt = conn.prepare("SELECT id, object_id, file_name, mime_type, size_bytes, stored_path, sha256_hex, created_at FROM attachments WHERE id = ?1")?;
    stmt.query_row([&id], map_attachment).map_err(RepoError::from)
}

fn guess_mime(name: &str) -> &'static str {
    match name.rsplit('.').next().unwrap_or("").to_ascii_lowercase().as_str() {
        "pdf" => "application/pdf", "png" => "image/png", "jpg" | "jpeg" => "image/jpeg",
        "md" | "txt" => "text/markdown", "json" => "application/json", _ => "application/octet-stream",
    }
}

pub fn remove_attachment(conn: &Connection, id: &str) -> RepoResult<()> {
    let changed = conn.execute("DELETE FROM attachments WHERE id = ?1", [id])?;
    if changed == 0 { return Err(RepoError::NotFound(format!("attachment {id}"))); }
    Ok(())
}

fn map_external(row: &Row<'_>) -> rusqlite::Result<ExternalReferenceRecord> {
    let path: String = row.get(3)?;
    Ok(ExternalReferenceRecord {
        id: row.get(0)?, object_id: row.get(1)?, label: row.get(2)?,
        target_path: path.clone(), exists_on_disk: std::path::Path::new(&path).exists(),
        created_at: row.get(4)?,
    })
}

pub fn list_external(conn: &Connection) -> RepoResult<Vec<ExternalReferenceRecord>> {
    let mut stmt = conn.prepare("SELECT id, object_id, label, target_path, created_at FROM external_references ORDER BY created_at DESC")?;
    let rows = stmt.query_map([], map_external)?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

pub fn add_external(conn: &Connection, object_id: Option<&str>, label: &str, path: &str) -> RepoResult<ExternalReferenceRecord> {
    let label = trimmed(label, "label")?;
    if let Some(id) = object_id { super::objects::get(conn, id)?; }
    let id = new_id();
    conn.execute(
        "INSERT INTO external_references (id, object_id, label, target_path, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![id, object_id, label, path, now_ms()],
    )?;
    let mut stmt = conn.prepare("SELECT id, object_id, label, target_path, created_at FROM external_references WHERE id = ?1")?;
    stmt.query_row([&id], map_external).map_err(RepoError::from)
}

pub fn remove_external(conn: &Connection, id: &str) -> RepoResult<()> {
    let changed = conn.execute("DELETE FROM external_references WHERE id = ?1", [id])?;
    if changed == 0 { return Err(RepoError::NotFound(format!("external reference {id}"))); }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::test_support::temp_db;

    #[test]
    fn records_files_and_reports_missing_external_paths() {
        let (_dir, db) = temp_db("files");
        let file = std::env::temp_dir().join("al-dafter-file-test.txt");
        std::fs::write(&file, "hello").unwrap();
        let a = add_attachment(db.conn(), None, file.to_str().unwrap()).unwrap();
        assert_eq!(a.file_name, "al-dafter-file-test.txt");
        assert_eq!(list_attachments(db.conn()).unwrap().len(), 1);
        let ext = add_external(db.conn(), None, "Docs", "/definitely/missing/path").unwrap();
        assert!(!ext.exists_on_disk);
        assert!(list_external(db.conn()).unwrap().iter().any(|e| !e.exists_on_disk));
    }
}
