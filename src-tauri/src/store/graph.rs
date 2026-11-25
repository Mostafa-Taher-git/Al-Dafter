// Graph data built ONLY from stored relations, wiki links and page parenting.

use super::RepoResult;
use crate::model::{GraphData, GraphEdge, GraphNode};
use rusqlite::{params, Connection};
use std::collections::HashSet;

pub fn build(conn: &Connection, workspace_id: Option<&str>, space_id: Option<&str>) -> RepoResult<GraphData> {
    let mut nodes = Vec::new();
    let mut edges = Vec::new();
    let mut seen = HashSet::new();

    let (sql, has_param) = if space_id.is_some() {
        (
            "SELECT o.id, o.title, o.type_name, p.space_id FROM objects o \
             JOIN placements p ON p.object_id = o.id AND p.kind = 'home' \
             WHERE o.deleted_at IS NULL AND p.space_id = ?1 ORDER BY o.title COLLATE NOCASE",
            true,
        )
    } else if workspace_id.is_some() {
        (
            "SELECT o.id, o.title, o.type_name, p.space_id FROM objects o \
             JOIN placements p ON p.object_id = o.id AND p.kind = 'home' \
             JOIN spaces s ON s.id = p.space_id \
             WHERE o.deleted_at IS NULL AND s.workspace_id = ?1 ORDER BY o.title COLLATE NOCASE",
            true,
        )
    } else {
        (
            "SELECT o.id, o.title, o.type_name, p.space_id FROM objects o \
             LEFT JOIN placements p ON p.object_id = o.id AND p.kind = 'home' \
             WHERE o.deleted_at IS NULL ORDER BY o.title COLLATE NOCASE",
            false,
        )
    };
    let param: &str = space_id.or(workspace_id).unwrap_or("");
    let mut stmt = conn.prepare(sql)?;
    let rows: Vec<(String, String, String, Option<String>)> = if has_param {
        stmt.query_map(params![param], |r| Ok((
            r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, Option<String>>(3)?,
        )))?.collect::<Result<Vec<_>, _>>()?
    } else {
        stmt.query_map([], |r| Ok((
            r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, Option<String>>(3)?,
        )))?.collect::<Result<Vec<_>, _>>()?
    };
    for (id, title, type_name, sid) in rows {
        seen.insert(id.clone());
        nodes.push(GraphNode { id, title, type_name, space_id: sid });
    }

    // Saved relations between visible objects.
    let mut stmt = conn.prepare(
        "SELECT source_object_id, target_object_id FROM object_relations",
    )?;
    for row in stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))? {
        let (from, to) = row?;
        if seen.contains(&from) && seen.contains(&to) {
            edges.push(GraphEdge { from, to, kind: "relation".into() });
        }
    }

    // Page hierarchy links.
    let mut stmt = conn.prepare(
        "SELECT id, parent_id FROM objects WHERE parent_id IS NOT NULL AND deleted_at IS NULL",
    )?;
    for row in stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))? {
        let (id, parent) = row?;
        if seen.contains(&id) && seen.contains(&parent) {
            edges.push(GraphEdge { from: parent, to: id, kind: "page".into() });
        }
    }

    // Wiki links inside Markdown content resolve by title to real objects.
    for node in &nodes {
        let content: String = conn.query_row("SELECT content FROM objects WHERE id = ?1", [&node.id], |r| r.get(0))
            .unwrap_or_default();
        for link in super::search::extract_wiki_links(&content) {
            if let Ok(target) = conn.query_row(
                "SELECT id FROM objects WHERE deleted_at IS NULL AND (title = ?1 COLLATE NOCASE OR id = ?1) LIMIT 1",
                [&link], |r| r.get::<_, String>(0),
            ) {
                if seen.contains(&target) && target != node.id {
                    edges.push(GraphEdge { from: node.id.clone(), to: target, kind: "wiki".into() });
                }
            }
        }
    }

    Ok(GraphData { nodes, edges })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::test_support::temp_db;

    #[test]
    fn graph_uses_real_relations_and_page_links() {
        let (_dir, db) = temp_db("graph");
        let ws = super::super::workspaces::create(db.conn(), "WS", "").unwrap();
        let space = super::super::spaces::create(db.conn(), &ws.id, "Inbox", "").unwrap();
        let a = super::super::objects::create(db.conn(), &crate::model::CreateObjectInput {
            type_name: "note".into(), title: "A".into(), content: "See [[B]]".into(),
            space_id: space.id.clone(), folder_id: None,
        }).unwrap().object.id;
        let b = super::super::objects::create(db.conn(), &crate::model::CreateObjectInput {
            type_name: "note".into(), title: "B".into(), content: String::new(),
            space_id: space.id.clone(), folder_id: None,
        }).unwrap().object.id;
        let page = super::super::pages::create(db.conn(), &space.id, None, "Page").unwrap();

        let graph = build(db.conn(), None, None).unwrap();
        assert_eq!(graph.nodes.len(), 3);
        assert!(graph.edges.iter().any(|e| e.kind == "wiki" && e.from == a && e.to == b));
        assert!(graph.nodes.iter().any(|n| n.id == page.object.id && n.type_name == "page"));
    }
}
