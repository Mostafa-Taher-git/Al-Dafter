// Page-first workspace: pages are universal objects with parent_id.
// No separate page table — identity, placements and relations are preserved.

use super::{now_ms, RepoError, RepoResult};
use crate::model::{CreateObjectInput, Object, ObjectDetail, PageNode};
use rusqlite::{params, Connection, Row};

const COLS: &str = "id, type_name, title, content, created_at, updated_at, archived_at, deleted_at, parent_id";

fn map(row: &Row<'_>) -> rusqlite::Result<Object> {
    Ok(Object {
        id: row.get(0)?, type_name: row.get(1)?, title: row.get(2)?, content: row.get(3)?,
        created_at: row.get(4)?, updated_at: row.get(5)?, archived_at: row.get(6)?, deleted_at: row.get(7)?,
    })
}

pub fn create(conn: &Connection, space_id: &str, parent_id: Option<&str>, title: &str) -> RepoResult<ObjectDetail> {
    if let Some(pid) = parent_id {
        let parent = super::objects::get(conn, pid)?;
        if parent.type_name != "page" {
            return Err(RepoError::Validation("parent must be a page".into()));
        }
    }
    let created = super::objects::create(conn, &CreateObjectInput {
        type_name: "page".into(), title: title.into(), content: String::new(),
        space_id: space_id.into(), folder_id: None,
    })?;
    if let Some(pid) = parent_id {
        conn.execute("UPDATE objects SET parent_id = ?2 WHERE id = ?1", params![created.object.id, pid])?;
    }
    detail(conn, &created.object.id)
}

pub fn detail(conn: &Connection, id: &str) -> RepoResult<ObjectDetail> {
    super::objects::detail(conn, id)
}

fn node_from_row(conn: &Connection, row: &Row<'_>) -> rusqlite::Result<PageNode> {
    let object = map(row)?;
    let parent_id: Option<String> = row.get(8)?;
    let child_count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM objects WHERE parent_id = ?1 AND deleted_at IS NULL",
        [&object.id], |r| r.get(0),
    ).unwrap_or(0);
    Ok(PageNode { object, parent_id, child_count, depth: 0 })
}

/// Flat tree ordered by hierarchy using a recursive CTE over page parent links.
pub fn list_tree(conn: &Connection, space_id: &str) -> RepoResult<Vec<PageNode>> {
    super::spaces::get(conn, space_id)?;
    let sql = format!(
        "WITH RECURSIVE tree(id, depth) AS (
            SELECT o.id, 0 FROM objects o
            JOIN placements p ON p.object_id = o.id AND p.kind = 'home'
            WHERE o.type_name = 'page' AND o.deleted_at IS NULL AND p.space_id = ?1 AND o.parent_id IS NULL
            UNION ALL
            SELECT o.id, t.depth + 1 FROM objects o JOIN tree t ON o.parent_id = t.id
            WHERE o.type_name = 'page' AND o.deleted_at IS NULL
         )
         SELECT o.{COLS}, t.depth FROM tree t JOIN objects o ON o.id = t.id
         ORDER BY t.depth, o.title COLLATE NOCASE"
    );
    let mut stmt = conn.prepare(&sql.replace("o.{COLS}", &format!("o.{}", COLS.replace(", ", ", o."))))?;
    let rows = stmt.query_map([space_id], |r| {
        let mut node = node_from_row(conn, r)?;
        node.depth = r.get(9)?;
        Ok(node)
    })?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

pub fn children(conn: &Connection, parent_id: Option<&str>) -> RepoResult<Vec<PageNode>> {
    let sql = match parent_id {
        Some(_) => format!(
            "SELECT {COLS} FROM objects WHERE type_name = 'page' AND deleted_at IS NULL AND parent_id = ?1 ORDER BY title COLLATE NOCASE"
        ),
        None => format!(
            "SELECT o.{COLS} FROM objects o WHERE o.type_name = 'page' AND o.deleted_at IS NULL AND o.parent_id IS NULL ORDER BY o.title COLLATE NOCASE"
        ),
    };
    let mut stmt = conn.prepare(&sql)?;
    let rows: Vec<PageNode> = if let Some(pid) = parent_id {
        stmt.query_map([pid], |r| node_from_row(conn, r))?
            .collect::<Result<Vec<_>, _>>()?
    } else {
        stmt.query_map([], |r| node_from_row(conn, r))?
            .collect::<Result<Vec<_>, _>>()?
    };
    Ok(rows)
}

/// Move a page under another parent. Rejects cycles and non-page parents.
pub fn move_page(conn: &Connection, id: &str, parent_id: Option<&str>, space_id: Option<&str>) -> RepoResult<()> {
    let page = super::objects::get(conn, id)?;
    if page.type_name != "page" { return Err(RepoError::Validation("only pages can be moved".into())); }
    if let Some(pid) = parent_id {
        if pid == id { return Err(RepoError::Validation("a page cannot contain itself".into())); }
        let parent = super::objects::get(conn, pid)?;
        if parent.type_name != "page" { return Err(RepoError::Validation("parent must be a page".into())); }
        // Cycle check: walk up from the proposed parent; if we reach id, reject.
        let mut cursor = Some(pid.to_string());
        let mut seen = std::collections::HashSet::new();
        while let Some(current) = cursor {
            if current == id { return Err(RepoError::Validation("move would create a cycle".into())); }
            if !seen.insert(current.clone()) { break; }
            cursor = conn.query_row(
                "SELECT parent_id FROM objects WHERE id = ?1", [&current], |r| r.get(0),
            ).ok().flatten();
        }
    }
    conn.execute("UPDATE objects SET parent_id = ?2, updated_at = ?3 WHERE id = ?1",
        params![id, parent_id, now_ms()])?;
    if let Some(sid) = space_id {
        // Move the home placement as well so sidebar and content stay consistent.
        let home = super::placements::home_for_object(conn, id)?;
        conn.execute("UPDATE placements SET space_id = ?2, folder_id = NULL, updated_at = ?3 WHERE id = ?1",
            params![home.id, sid, now_ms()])?;
    }
    Ok(())
}

pub fn breadcrumbs(conn: &Connection, id: &str) -> RepoResult<Vec<Object>> {
    let mut out = Vec::new();
    let mut cursor = Some(id.to_string());
    let mut seen = std::collections::HashSet::new();
    while let Some(current) = cursor {
        if !seen.insert(current.clone()) { break; }
        if let Ok(object) = super::objects::get(conn, &current) {
            out.push(object);
            cursor = conn.query_row("SELECT parent_id FROM objects WHERE id = ?1", [&current], |r| r.get(0)).ok().flatten();
        } else { break; }
    }
    out.reverse();
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::test_support::temp_db;

    #[test]
    fn nested_pages_and_cycle_protection() {
        let (_dir, db) = temp_db("pages");
        let ws = super::super::workspaces::create(db.conn(), "WS", "").unwrap();
        let space = super::super::spaces::create(db.conn(), &ws.id, "Inbox", "").unwrap();
        let root = create(db.conn(), &space.id, None, "Root").unwrap();
        let child = create(db.conn(), &space.id, Some(&root.object.id), "Child").unwrap();
        let grand = create(db.conn(), &space.id, Some(&child.object.id), "Grandchild").unwrap();

        let tree = list_tree(db.conn(), &space.id).unwrap();
        assert_eq!(tree.len(), 3);
        assert_eq!(tree[0].object.id, root.object.id);
        assert_eq!(tree[2].depth, 2);
        assert_eq!(breadcrumbs(db.conn(), &grand.object.id).unwrap().len(), 3);
        assert!(move_page(db.conn(), &root.object.id, Some(&grand.object.id), None).is_err());
        assert_eq!(super::super::objects::get(db.conn(), &child.object.id).unwrap().type_name, "page");
    }
}
