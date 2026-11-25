// Structured page blocks. Each block is a small row, not a separate document.

use super::{new_id, now_ms, RepoError, RepoResult};
use crate::model::PageBlock;
use rusqlite::{params, Connection, Row};

fn map(row: &Row<'_>) -> rusqlite::Result<PageBlock> {
    let raw: String = row.get(4)?;
    Ok(PageBlock {
        id: row.get(0)?, page_id: row.get(1)?, kind: row.get(2)?, content: row.get(3)?,
        data: serde_json::from_str(&raw).unwrap_or_else(|_| serde_json::json!({})),
        position: row.get(5)?, created_at: row.get(6)?, updated_at: row.get(7)?,
    })
}

pub fn list(conn: &Connection, page_id: &str) -> RepoResult<Vec<PageBlock>> {
    let mut stmt = conn.prepare(
        "SELECT id, page_id, kind, content, data_json, position, created_at, updated_at
         FROM page_blocks WHERE page_id = ?1 ORDER BY position, created_at",
    )?;
    let rows = stmt.query_map([page_id], map)?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

pub fn insert(conn: &Connection, page_id: &str, kind: &str, content: &str, data: &serde_json::Value, position: Option<i64>) -> RepoResult<PageBlock> {
    let page = super::objects::get(conn, page_id)?;
    if page.type_name != "page" { return Err(RepoError::Validation("blocks require a page".into())); }
    let pos = match position {
        Some(p) => p,
        None => conn.query_row(
            "SELECT COALESCE(MAX(position), -1) + 1 FROM page_blocks WHERE page_id = ?1",
            [page_id], |r| r.get(0),
        )?,
    };
    let id = new_id();
    let now = now_ms();
    conn.execute(
        "INSERT INTO page_blocks (id, page_id, kind, content, data_json, position, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)",
        params![id, page_id, kind, content, data.to_string(), pos, now],
    )?;
    let mut stmt = conn.prepare(
        "SELECT id, page_id, kind, content, data_json, position, created_at, updated_at FROM page_blocks WHERE id = ?1",
    )?;
    stmt.query_row([&id], map).map_err(RepoError::from)
}

pub fn update(conn: &Connection, id: &str, content: &str, data: &serde_json::Value) -> RepoResult<PageBlock> {
    conn.execute(
        "UPDATE page_blocks SET content = ?2, data_json = ?3, updated_at = ?4 WHERE id = ?1",
        params![id, content, data.to_string(), now_ms()],
    )?;
    let mut stmt = conn.prepare(
        "SELECT id, page_id, kind, content, data_json, position, created_at, updated_at FROM page_blocks WHERE id = ?1",
    )?;
    stmt.query_row([id], map).map_err(RepoError::from)
}

pub fn move_block(conn: &Connection, id: &str, position: i64) -> RepoResult<()> {
    conn.execute("UPDATE page_blocks SET position = ?2, updated_at = ?3 WHERE id = ?1",
        params![id, position, now_ms()])?;
    Ok(())
}

pub fn remove(conn: &Connection, id: &str) -> RepoResult<()> {
    conn.execute("DELETE FROM page_blocks WHERE id = ?1", [id])?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::test_support::temp_db;

    #[test]
    fn blocks_insert_update_reorder_and_delete() {
        let (_dir, db) = temp_db("blocks");
        let ws = super::super::workspaces::create(db.conn(), "WS", "").unwrap();
        let space = super::super::spaces::create(db.conn(), &ws.id, "Inbox", "").unwrap();
        let page = super::super::pages::create(db.conn(), &space.id, None, "Page").unwrap();
        let a = insert(db.conn(), &page.object.id, "paragraph", "A", &serde_json::json!({}), None).unwrap();
        let b = insert(db.conn(), &page.object.id, "subpage", "Child ref", &serde_json::json!({"objectId": "x"}), None).unwrap();
        assert_eq!(list(db.conn(), &page.object.id).unwrap().len(), 2);
        update(db.conn(), &a.id, "A2", &serde_json::json!({})).unwrap();
        move_block(db.conn(), &b.id, -1).unwrap();
        let rows = list(db.conn(), &page.object.id).unwrap();
        assert_eq!(rows[0].id, b.id);
        assert_eq!(rows[1].content, "A2");
        remove(db.conn(), &a.id).unwrap();
        assert_eq!(list(db.conn(), &page.object.id).unwrap().len(), 1);
    }
}
