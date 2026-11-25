// Phase 5 — Global Favorites & Multi-Dashboard Builder (Parts 11, 12).

use super::{new_id, now_ms, trimmed, RepoError, RepoResult};
use crate::model::{DashboardRecord, ObjectListItem};
use rusqlite::{params, Connection, OptionalExtension, Row};

pub fn list_favorites(conn: &Connection) -> RepoResult<Vec<ObjectListItem>> {
    let mut stmt = conn.prepare(
        "SELECT o.id, o.type_name, o.title, o.content, o.created_at, o.updated_at,
                o.archived_at, o.deleted_at, p.id, p.kind, p.folder_id, p.alias
         FROM favorites f
         JOIN objects o ON o.id = f.object_id AND o.deleted_at IS NULL
         JOIN placements p ON p.object_id = o.id AND p.kind = 'home'
         ORDER BY f.position ASC, f.created_at DESC",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok(ObjectListItem {
            object: crate::model::Object {
                id: row.get(0)?,
                type_name: row.get(1)?,
                title: row.get(2)?,
                content: row.get(3)?,
                created_at: row.get(4)?,
                updated_at: row.get(5)?,
                archived_at: row.get(6)?,
                deleted_at: row.get(7)?,
            },
            placement_id: row.get(8)?,
            placement_kind: row.get(9)?,
            folder_id: row.get(10)?,
            alias: row.get(11)?,
        })
    })?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

pub fn set_favorite(conn: &Connection, object_id: &str, favorite: bool) -> RepoResult<bool> {
    super::objects::get(conn, object_id)?;
    if favorite {
        let pos: i64 = conn.query_row(
            "SELECT COALESCE(MAX(position), -1) + 1 FROM favorites",
            [],
            |r| r.get(0),
        )?;
        conn.execute(
            "INSERT OR IGNORE INTO favorites (object_id, position, created_at) VALUES (?1, ?2, ?3)",
            params![object_id, pos, now_ms()],
        )?;
        Ok(true)
    } else {
        conn.execute("DELETE FROM favorites WHERE object_id = ?1", [object_id])?;
        Ok(false)
    }
}

fn map_dashboard(row: &Row<'_>) -> rusqlite::Result<DashboardRecord> {
    let raw: String = row.get(5)?;
    Ok(DashboardRecord {
        id: row.get(0)?,
        name: row.get(1)?,
        scope: row.get(2)?,
        workspace_id: row.get(3)?,
        layout_profile: row.get(4)?,
        widgets: serde_json::from_str(&raw).unwrap_or_else(|_| serde_json::json!([])),
        created_at: row.get(6)?,
        updated_at: row.get(7)?,
    })
}

pub fn list_dashboards(
    conn: &Connection,
    workspace_id: Option<&str>,
) -> RepoResult<Vec<DashboardRecord>> {
    let mut stmt = conn.prepare(
        "SELECT id, name, scope, workspace_id, layout_profile, widgets_json, created_at, updated_at
         FROM dashboards
         WHERE scope = 'global' OR (?1 IS NOT NULL AND workspace_id = ?1)
         ORDER BY created_at ASC",
    )?;
    let rows = stmt.query_map([workspace_id], map_dashboard)?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

pub fn get_dashboard(conn: &Connection, id: &str) -> RepoResult<DashboardRecord> {
    conn.query_row(
        "SELECT id, name, scope, workspace_id, layout_profile, widgets_json, created_at, updated_at
         FROM dashboards WHERE id = ?1",
        [id],
        map_dashboard,
    )
    .optional()?
    .ok_or_else(|| RepoError::NotFound(format!("dashboard {id}")))
}

pub fn create_dashboard(
    conn: &Connection,
    name: &str,
    scope: &str,
    workspace_id: Option<&str>,
    layout_profile: &str,
    widgets: &serde_json::Value,
) -> RepoResult<DashboardRecord> {
    let name = trimmed(name, "dashboard name")?;
    let scope = if scope == "workspace" { "workspace" } else { "global" };
    if scope == "workspace" {
        let wid = workspace_id
            .ok_or_else(|| RepoError::Validation("workspace dashboard requires workspaceId".into()))?;
        super::workspaces::get(conn, wid)?;
    }
    let id = new_id();
    let now = now_ms();
    let w_str = serde_json::to_string(widgets).map_err(|e| RepoError::Validation(e.to_string()))?;
    conn.execute(
        "INSERT INTO dashboards (id, name, scope, workspace_id, layout_profile, widgets_json, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)",
        params![id, name, scope, workspace_id, layout_profile.trim(), w_str, now],
    )?;
    get_dashboard(conn, &id)
}

pub fn update_dashboard(
    conn: &Connection,
    id: &str,
    name: Option<&str>,
    layout_profile: Option<&str>,
    widgets: Option<&serde_json::Value>,
) -> RepoResult<DashboardRecord> {
    let cur = get_dashboard(conn, id)?;
    let new_name = match name {
        Some(n) => trimmed(n, "dashboard name")?,
        None => cur.name,
    };
    let new_profile = layout_profile
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or(cur.layout_profile);
    let new_widgets = widgets.unwrap_or(&cur.widgets);
    let w_str =
        serde_json::to_string(new_widgets).map_err(|e| RepoError::Validation(e.to_string()))?;
    conn.execute(
        "UPDATE dashboards SET name = ?2, layout_profile = ?3, widgets_json = ?4, updated_at = ?5 WHERE id = ?1",
        params![id, new_name, new_profile, w_str, now_ms()],
    )?;
    get_dashboard(conn, id)
}

pub fn delete_dashboard(conn: &Connection, id: &str) -> RepoResult<()> {
    let changed = conn.execute("DELETE FROM dashboards WHERE id = ?1", [id])?;
    if changed == 0 {
        return Err(RepoError::NotFound(format!("dashboard {id}")));
    }
    Ok(())
}
