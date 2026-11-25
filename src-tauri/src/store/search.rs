// Phase 4/5 — FTS5 Full-Text Search & Wiki Backlinks (Parts 13.4, 28).

use super::RepoResult;
use crate::model::{BacklinkItem, Object, SearchHit};
use rusqlite::{params, Connection, Row};

fn map_object(row: &Row<'_>) -> rusqlite::Result<Object> {
    Ok(Object {
        id: row.get(0)?,
        type_name: row.get(1)?,
        title: row.get(2)?,
        content: row.get(3)?,
        created_at: row.get(4)?,
        updated_at: row.get(5)?,
        archived_at: row.get(6)?,
        deleted_at: row.get(7)?,
    })
}

/// Keep `objects_fts` synchronized when an object is created, updated, restored, or trashed.
pub fn sync_object_fts(conn: &Connection, object_id: &str) -> RepoResult<()> {
    conn.execute("DELETE FROM objects_fts WHERE object_id = ?1", [object_id])?;
    conn.execute(
        "INSERT INTO objects_fts (object_id, title, content)
         SELECT id, title, content FROM objects WHERE id = ?1 AND deleted_at IS NULL",
        [object_id],
    )?;
    Ok(())
}

fn fts_query_tokens(raw: &str) -> String {
    raw.split_whitespace()
        .map(|w| {
            let clean: String = w.chars().filter(|c| c.is_alphanumeric() || *c == '_').collect();
            if clean.is_empty() {
                String::new()
            } else {
                format!("\"{clean}\"*")
            }
        })
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
}

pub fn query_objects(
    conn: &Connection,
    query: &str,
    type_name: Option<&str>,
    limit: i64,
) -> RepoResult<Vec<SearchHit>> {
    let trimmed = query.trim();
    let cap = limit.clamp(1, 200);
    let type_filter = type_name.map(|t| t.trim().to_ascii_lowercase()).filter(|t| !t.is_empty());

    if trimmed.is_empty() {
        let mut stmt = conn.prepare(
            "SELECT o.id, o.type_name, o.title, o.content, o.created_at, o.updated_at,
                    o.archived_at, o.deleted_at, p.space_id, s.name
             FROM objects o
             LEFT JOIN placements p ON p.object_id = o.id AND p.kind = 'home'
             LEFT JOIN spaces s ON s.id = p.space_id
             WHERE o.deleted_at IS NULL AND (?1 IS NULL OR o.type_name = ?1)
             ORDER BY o.updated_at DESC
             LIMIT ?2",
        )?;
        let rows = stmt.query_map(params![type_filter, cap], |row| {
            let obj = map_object(row)?;
            let snippet = obj.content.chars().take(120).collect::<String>();
            Ok(SearchHit {
                object: obj,
                snippet,
                home_space_id: row.get(8)?,
                home_space_name: row.get(9)?,
            })
        })?;
        return Ok(rows.collect::<Result<Vec<_>, _>>()?);
    }

    let fts_expr = fts_query_tokens(trimmed);
    if !fts_expr.is_empty() {
        let mut stmt = conn.prepare(
            "SELECT o.id, o.type_name, o.title, o.content, o.created_at, o.updated_at,
                    o.archived_at, o.deleted_at,
                    snippet(objects_fts, 2, '[', ']', '…', 16),
                    p.space_id, s.name
             FROM objects_fts f
             JOIN objects o ON o.id = f.object_id AND o.deleted_at IS NULL
             LEFT JOIN placements p ON p.object_id = o.id AND p.kind = 'home'
             LEFT JOIN spaces s ON s.id = p.space_id
             WHERE objects_fts MATCH ?1 AND (?2 IS NULL OR o.type_name = ?2)
             ORDER BY rank, o.updated_at DESC
             LIMIT ?3",
        )?;
        let rows = stmt.query_map(params![fts_expr, type_filter, cap], |row| {
            Ok(SearchHit {
                object: map_object(row)?,
                snippet: row.get::<_, Option<String>>(8)?.unwrap_or_default(),
                home_space_id: row.get(9)?,
                home_space_name: row.get(10)?,
            })
        })?;
        let hits = rows.collect::<Result<Vec<_>, _>>()?;
        if !hits.is_empty() {
            return Ok(hits);
        }
    }

    // Fallback substring search (handles punctuation, symbols, and Arabic/Unicode substrings).
    let like = format!("%{}%", trimmed.to_lowercase());
    let mut stmt = conn.prepare(
        "SELECT o.id, o.type_name, o.title, o.content, o.created_at, o.updated_at,
                o.archived_at, o.deleted_at, p.space_id, s.name
         FROM objects o
         LEFT JOIN placements p ON p.object_id = o.id AND p.kind = 'home'
         LEFT JOIN spaces s ON s.id = p.space_id
         WHERE o.deleted_at IS NULL
           AND (?1 IS NULL OR o.type_name = ?1)
           AND (LOWER(o.title) LIKE ?2 OR LOWER(o.content) LIKE ?2)
         ORDER BY o.updated_at DESC
         LIMIT ?3",
    )?;
    let rows = stmt.query_map(params![type_filter, like, cap], |row| {
        let obj = map_object(row)?;
        let snippet = obj.content.chars().take(120).collect::<String>();
        Ok(SearchHit {
            object: obj,
            snippet,
            home_space_id: row.get(8)?,
            home_space_name: row.get(9)?,
        })
    })?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

/// Extract `[[...]]` wiki-links from Markdown content.
pub fn extract_wiki_links(content: &str) -> Vec<String> {
    let mut links = Vec::new();
    let mut rest = content;
    while let Some(start) = rest.find("[[") {
        let after = &rest[start + 2..];
        if let Some(end) = after.find("]]") {
            let inner = after[..end].trim();
            if !inner.is_empty() {
                let target = inner.split('|').next().unwrap_or(inner).trim();
                if !target.is_empty() {
                    links.push(target.to_string());
                }
            }
            rest = &after[end + 2..];
        } else {
            break;
        }
    }
    links
}

/// Find active objects whose Markdown content links to `object_id` via `[[Title]]` or `[[id]]`.
pub fn backlinks_for_object(conn: &Connection, object_id: &str) -> RepoResult<Vec<BacklinkItem>> {
    let target = super::objects::get(conn, object_id)?;
    let target_title_lower = target.title.trim().to_ascii_lowercase();
    let mut stmt = conn.prepare(
        "SELECT id, type_name, title, content FROM objects
         WHERE deleted_at IS NULL AND id != ?1 AND content LIKE '%[[%'",
    )?;
    let rows = stmt.query_map([object_id], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, String>(2)?,
            row.get::<_, String>(3)?,
        ))
    })?;

    let mut out = Vec::new();
    for item in rows {
        let (sid, stype, stitle, content) = item?;
        for link in extract_wiki_links(&content) {
            let link_lower = link.to_ascii_lowercase();
            if link == target.id || (!target_title_lower.is_empty() && link_lower == target_title_lower) {
                out.push(BacklinkItem {
                    source_object_id: sid.clone(),
                    source_title: stitle.clone(),
                    source_type_name: stype.clone(),
                    link_text: link,
                });
                break;
            }
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::CreateObjectInput;
    use crate::store::test_support::temp_db;

    #[test]
    fn searches_via_fts5_and_finds_wiki_backlinks() {
        let (_dir, db) = temp_db("search-backlinks");
        let ws = super::super::workspaces::create(db.conn(), "WS", "").unwrap();
        let space = super::super::spaces::create(db.conn(), &ws.id, "Inbox", "").unwrap();

        let target = super::super::objects::create(
            db.conn(),
            &CreateObjectInput {
                type_name: "note".into(),
                title: "Architecture Spec".into(),
                content: "Unified SQLite FTS5 indexing".into(),
                space_id: space.id.clone(),
                folder_id: None,
            },
        )
        .unwrap();
        let referrer = super::super::objects::create(
            db.conn(),
            &CreateObjectInput {
                type_name: "note".into(),
                title: "Daily Log".into(),
                content: "Reviewed [[Architecture Spec]] today.".into(),
                space_id: space.id,
                folder_id: None,
            },
        )
        .unwrap();

        let hits = query_objects(db.conn(), "SQLite", None, 20).unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].object.id, target.object.id);

        let backlinks = backlinks_for_object(db.conn(), &target.object.id).unwrap();
        assert_eq!(backlinks.len(), 1);
        assert_eq!(backlinks[0].source_object_id, referrer.object.id);
    }
}
