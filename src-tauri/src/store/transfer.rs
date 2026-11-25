// Phase 23/19 — Local Markdown/JSON export and folder import.
// No network, no cloud: files stay on this device.

use super::{new_id, now_ms, RepoError, RepoResult};
use crate::model::{CreateObjectInput, Object};
use rusqlite::Connection;
use std::path::PathBuf;

fn exports_dir(custom: Option<&str>) -> RepoResult<PathBuf> {
    let base = match custom {
        Some(path) if !path.trim().is_empty() => PathBuf::from(path),
        _ => crate::core::data_dir().map_err(RepoError::Validation)?.join("exports"),
    };
    std::fs::create_dir_all(&base).map_err(RepoError::from)?;
    Ok(base)
}

fn all_objects(conn: &Connection) -> RepoResult<Vec<Object>> {
    let mut stmt = conn.prepare(
        "SELECT id, type_name, title, content, created_at, updated_at, archived_at, deleted_at
         FROM objects WHERE deleted_at IS NULL ORDER BY title COLLATE NOCASE",
    )?;
    let rows = stmt.query_map([], |r| Ok(Object {
        id: r.get(0)?, type_name: r.get(1)?, title: r.get(2)?, content: r.get(3)?,
        created_at: r.get(4)?, updated_at: r.get(5)?, archived_at: r.get(6)?, deleted_at: r.get(7)?,
    }))?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

fn safe_file_name(title: &str, id: &str) -> String {
    let base: String = title.chars()
        .map(|c| if c.is_alphanumeric() || c == '-' || c == '_' { c } else { '_' })
        .take(60).collect();
    format!("{}_{}.md", if base.is_empty() { "untitled" } else { &base }, &id[..8.min(id.len())])
}

/// Write each active object as a Markdown file with simple frontmatter.
pub fn export_markdown(conn: &Connection, dir: Option<&str>) -> RepoResult<(usize, PathBuf)> {
    let base = exports_dir(dir)?;
    let objects = all_objects(conn)?;
    for object in &objects {
        let body = format!(
            "---\naldafter_id: {}\ntype: {}\ntitle: {}\ncreated_at: {}\nupdated_at: {}\n---\n\n{}\n",
            object.id, object.type_name, object.title.replace('\n', " "), object.created_at, object.updated_at, object.content,
        );
        std::fs::write(base.join(safe_file_name(&object.title, &object.id)), body).map_err(RepoError::from)?;
    }
    Ok((objects.len(), base))
}

pub fn export_json(conn: &Connection) -> RepoResult<String> {
    let objects = all_objects(conn)?;
    serde_json::to_string_pretty(&objects).map_err(|e| RepoError::Validation(e.to_string()))
}

/// Import Markdown files from a local folder. Existing files are never modified.
/// Files without frontmatter use their first heading or file name as the title.
pub fn import_markdown_folder(conn: &Connection, path: &str) -> RepoResult<usize> {
    let dir = PathBuf::from(path);
    if !dir.is_dir() { return Err(RepoError::Validation("folder not found on local disk".into())); }
    let ws = super::workspaces::list(conn)?.first()
        .cloned()
        .ok_or_else(|| RepoError::Validation("no workspace available".into()))?;
    let space = super::spaces::list(conn, &ws.id)?.first()
        .cloned()
        .ok_or_else(|| RepoError::Validation("no space available".into()))?;
    let mut imported = 0;
    for entry in std::fs::read_dir(&dir).map_err(RepoError::from)? {
        let entry = entry.map_err(RepoError::from)?;
        let file = entry.path();
        if file.extension().and_then(|e| e.to_str()) != Some("md") { continue; }
        let raw = std::fs::read_to_string(&file).map_err(RepoError::from)?;
        let (title, body) = parse_markdown(&raw, &file);
        super::objects::create(conn, &CreateObjectInput {
            type_name: "note".into(), title, content: body,
            space_id: space.id.clone(), folder_id: None,
        })?;
        imported += 1;
    }
    Ok(imported)
}

fn parse_markdown(raw: &str, file: &std::path::Path) -> (String, String) {
    let mut body = raw.to_string();
    let mut title = None;
    if raw.starts_with("---") {
        if let Some(end) = raw[3..].find("\n---") {
            let front = &raw[3..3 + end];
            for line in front.lines() {
                if let Some(value) = line.strip_prefix("title:") {
                    title = Some(value.trim().trim_matches('"').to_string());
                }
            }
            body = raw[3 + end + 4..].trim_start().to_string();
        }
    }
    if title.is_none() {
        title = body.lines().find_map(|line| line.strip_prefix("# ").map(str::trim))
            .filter(|s| !s.is_empty()).map(str::to_string);
    }
    let title = title.filter(|s| !s.is_empty()).unwrap_or_else(|| {
        file.file_stem().and_then(|s| s.to_str()).unwrap_or("Imported note").to_string()
    });
    (title, body)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::test_support::temp_db;

    #[test]
    fn exports_and_imports_markdown_round_trip() {
        let (_dir, db) = temp_db("transfer");
        let ws = super::super::workspaces::create(db.conn(), "WS", "").unwrap();
        let space = super::super::spaces::create(db.conn(), &ws.id, "Inbox", "").unwrap();
        super::super::objects::create(db.conn(), &CreateObjectInput {
            type_name: "note".into(), title: "Export me".into(), content: "Body text".into(),
            space_id: space.id, folder_id: None,
        }).unwrap();

        let out = std::env::temp_dir().join(format!("al-dafter-export-{}", std::process::id()));
        let (count, path) = export_markdown(db.conn(), out.to_str()).unwrap();
        assert_eq!(count, 1);
        assert!(std::fs::read_dir(&path).unwrap().count() == 1);
        assert!(export_json(db.conn()).unwrap().contains("Export me"));

        let imported = import_markdown_folder(db.conn(), path.to_str().unwrap()).unwrap();
        assert_eq!(imported, 1);
        assert_eq!(super::super::search::query_objects(db.conn(), "Export me", None, 10).unwrap().len(), 2);
    }
}
