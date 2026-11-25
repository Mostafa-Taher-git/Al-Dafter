// Phase 4 — Reusable Object Templates (Part 13).

use super::{new_id, now_ms, trimmed, RepoError, RepoResult};
use crate::model::{CreateObjectInput, ObjectDetail, TemplateRecord};
use rusqlite::{params, Connection, OptionalExtension, Row};

fn map(row: &Row<'_>) -> rusqlite::Result<TemplateRecord> {
    Ok(TemplateRecord {
        id: row.get(0)?,
        name: row.get(1)?,
        type_name: row.get(2)?,
        title_template: row.get(3)?,
        content: row.get(4)?,
        created_at: row.get(5)?,
        updated_at: row.get(6)?,
    })
}

pub fn list(conn: &Connection) -> RepoResult<Vec<TemplateRecord>> {
    let mut stmt = conn.prepare(
        "SELECT id, name, type_name, title_template, content, created_at, updated_at
         FROM templates ORDER BY name COLLATE NOCASE ASC",
    )?;
    let rows = stmt.query_map([], map)?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

pub fn get(conn: &Connection, id: &str) -> RepoResult<TemplateRecord> {
    conn.query_row(
        "SELECT id, name, type_name, title_template, content, created_at, updated_at
         FROM templates WHERE id = ?1",
        [id],
        map,
    )
    .optional()?
    .ok_or_else(|| RepoError::NotFound(format!("template {id}")))
}

pub fn create(
    conn: &Connection,
    name: &str,
    type_name: &str,
    title_template: &str,
    content: &str,
) -> RepoResult<TemplateRecord> {
    let name = trimmed(name, "template name")?;
    let tn = type_name.trim().to_ascii_lowercase();
    super::types::ensure_exists(conn, &tn)?;
    let id = new_id();
    let now = now_ms();
    conn.execute(
        "INSERT INTO templates (id, name, type_name, title_template, content, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)",
        params![id, name, tn, title_template.trim(), content, now],
    )?;
    get(conn, &id)
}

pub fn create_from_object(
    conn: &Connection,
    object_id: &str,
    template_name: &str,
) -> RepoResult<TemplateRecord> {
    let obj = super::objects::get(conn, object_id)?;
    create(
        conn,
        template_name,
        &obj.type_name,
        &obj.title,
        &obj.content,
    )
}

pub fn instantiate(
    conn: &Connection,
    template_id: &str,
    space_id: &str,
    folder_id: Option<&str>,
    title_override: Option<&str>,
) -> RepoResult<ObjectDetail> {
    let tpl = get(conn, template_id)?;
    let title = title_override
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| {
            if tpl.title_template.is_empty() {
                tpl.name.clone()
            } else {
                tpl.title_template.clone()
            }
        });
    super::objects::create(
        conn,
        &CreateObjectInput {
            type_name: tpl.type_name,
            title,
            content: tpl.content,
            space_id: space_id.to_string(),
            folder_id: folder_id.map(str::to_string),
        },
    )
}

pub fn delete(conn: &Connection, id: &str) -> RepoResult<()> {
    let changed = conn.execute("DELETE FROM templates WHERE id = ?1", [id])?;
    if changed == 0 {
        return Err(RepoError::NotFound(format!("template {id}")));
    }
    Ok(())
}
