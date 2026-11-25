// Phase 3 — Hybrid Databases, Linked Views & Safe Structured Query Engine (Part 10).
// Never executes user-supplied SQL; filters and sorts operate over typed models in Rust.

use super::{new_id, now_ms, trimmed, RepoError, RepoResult};
use crate::formula::{evaluate_formula, FormulaContext, FormulaValue};
use crate::model::{
    DatabaseDetail, DatabaseQueryResult, DatabaseRecord, DatabaseRow, DatabaseSource,
    DatabaseView, LinkedDatabaseView, PropertyDefinition,
};
use rusqlite::{params, Connection, OptionalExtension, Row};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

pub const SUPPORTED_VIEW_TYPES: &[&str] = &[
    "table",
    "list",
    "kanban",
    "calendar",
    "timeline",
    "gallery",
];

pub const SUPPORTED_SOURCE_KINDS: &[&str] = &["space", "type", "tag", "all"];

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct StructuredFilter {
    pub field: String, // "title", "typeName", "tag", "prop:<key>", "rollup:<key>"
    pub op: String,    // "eq", "neq", "contains", "gt", "gte", "lt", "lte", "is_empty", "not_empty"
    #[serde(default)]
    pub value: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct StructuredSort {
    pub field: String,
    #[serde(default)]
    pub descending: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ViewConfig {
    #[serde(default)]
    pub filters: Vec<StructuredFilter>,
    #[serde(default)]
    pub sorts: Vec<StructuredSort>,
    pub group_by: Option<String>,
    #[serde(default)]
    pub visible_properties: Vec<String>,
    pub date_field: Option<String>,
    pub end_date_field: Option<String>,
    pub kanban_field: Option<String>,
}

fn map_db(row: &Row<'_>) -> rusqlite::Result<DatabaseRecord> {
    Ok(DatabaseRecord {
        id: row.get(0)?,
        name: row.get(1)?,
        description: row.get(2)?,
        scope: row.get(3)?,
        space_id: row.get(4)?,
        created_at: row.get(5)?,
        updated_at: row.get(6)?,
        deleted_at: row.get(7)?,
    })
}

fn map_source(row: &Row<'_>) -> rusqlite::Result<DatabaseSource> {
    Ok(DatabaseSource {
        id: row.get(0)?,
        database_id: row.get(1)?,
        source_kind: row.get(2)?,
        source_ref: row.get(3)?,
        created_at: row.get(4)?,
    })
}

fn map_view(row: &Row<'_>) -> rusqlite::Result<DatabaseView> {
    let raw: String = row.get(4)?;
    Ok(DatabaseView {
        id: row.get(0)?,
        database_id: row.get(1)?,
        name: row.get(2)?,
        view_type: row.get(3)?,
        config: serde_json::from_str(&raw).unwrap_or_else(|_| serde_json::json!({})),
        position: row.get(5)?,
        created_at: row.get(6)?,
        updated_at: row.get(7)?,
    })
}

pub fn get_record(conn: &Connection, id: &str) -> RepoResult<DatabaseRecord> {
    conn.query_row(
        "SELECT id, name, description, scope, space_id, created_at, updated_at, deleted_at
         FROM databases WHERE id = ?1 AND deleted_at IS NULL",
        [id],
        map_db,
    )
    .optional()?
    .ok_or_else(|| RepoError::NotFound(format!("database {id}")))
}

pub fn list(conn: &Connection, space_id: Option<&str>) -> RepoResult<Vec<DatabaseRecord>> {
    if let Some(sid) = space_id {
        super::spaces::get(conn, sid)?;
        let mut stmt = conn.prepare(
            "SELECT id, name, description, scope, space_id, created_at, updated_at, deleted_at
             FROM databases
             WHERE deleted_at IS NULL AND (scope = 'global' OR space_id = ?1)
             ORDER BY (scope = 'local') DESC, name COLLATE NOCASE ASC",
        )?;
        let rows = stmt.query_map([sid], map_db)?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    } else {
        let mut stmt = conn.prepare(
            "SELECT id, name, description, scope, space_id, created_at, updated_at, deleted_at
             FROM databases WHERE deleted_at IS NULL
             ORDER BY (scope = 'global') DESC, name COLLATE NOCASE ASC",
        )?;
        let rows = stmt.query_map([], map_db)?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    }
}

pub fn detail(conn: &Connection, id: &str) -> RepoResult<DatabaseDetail> {
    let database = get_record(conn, id)?;
    let mut s_stmt = conn.prepare(
        "SELECT id, database_id, source_kind, source_ref, created_at
         FROM database_sources WHERE database_id = ?1 ORDER BY created_at ASC",
    )?;
    let sources = s_stmt
        .query_map([id], map_source)?
        .collect::<Result<Vec<_>, _>>()?;

    let mut v_stmt = conn.prepare(
        "SELECT id, database_id, name, view_type, config_json, position, created_at, updated_at
         FROM database_views WHERE database_id = ?1 ORDER BY position ASC, created_at ASC",
    )?;
    let views = v_stmt
        .query_map([id], map_view)?
        .collect::<Result<Vec<_>, _>>()?;

    Ok(DatabaseDetail {
        database,
        sources,
        views,
    })
}

pub fn create(
    conn: &Connection,
    name: &str,
    description: &str,
    scope: &str,
    space_id: Option<&str>,
    source_kind: &str,
    source_ref: Option<&str>,
) -> RepoResult<DatabaseDetail> {
    let name = trimmed(name, "database name")?;
    let scope = scope.trim().to_ascii_lowercase();
    if scope != "local" && scope != "global" {
        return Err(RepoError::Validation(
            "database scope must be 'local' or 'global'".into(),
        ));
    }
    if scope == "local" {
        let sid = space_id.ok_or_else(|| {
            RepoError::Validation("local database requires a spaceId".into())
        })?;
        super::spaces::get(conn, sid)?;
    } else if let Some(sid) = space_id {
        super::spaces::get(conn, sid)?;
    }

    let sk = source_kind.trim().to_ascii_lowercase();
    if !SUPPORTED_SOURCE_KINDS.contains(&sk.as_str()) {
        return Err(RepoError::Validation(format!(
            "unsupported database source kind '{sk}'"
        )));
    }
    validate_source_ref(conn, &sk, source_ref)?;

    let db_id = new_id();
    let now = now_ms();
    let tx = conn.unchecked_transaction()?;
    tx.execute(
        "INSERT INTO databases (id, name, description, scope, space_id, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)",
        params![
            db_id,
            name,
            description.trim(),
            scope,
            if scope == "local" { space_id } else { None },
            now
        ],
    )?;
    tx.execute(
        "INSERT INTO database_sources (id, database_id, source_kind, source_ref, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5)",
        params![new_id(), db_id, sk, source_ref, now],
    )?;
    tx.execute(
        "INSERT INTO database_views (id, database_id, name, view_type, config_json, position, created_at, updated_at)
         VALUES (?1, ?2, 'Table', 'table', '{}', 0, ?3, ?3)",
        params![new_id(), db_id, now],
    )?;
    tx.commit()?;
    detail(conn, &db_id)
}

fn validate_source_ref(
    conn: &Connection,
    kind: &str,
    source_ref: Option<&str>,
) -> RepoResult<()> {
    match kind {
        "all" => Ok(()),
        "space" => {
            let sid = source_ref
                .filter(|s| !s.trim().is_empty())
                .ok_or_else(|| RepoError::Validation("space source requires spaceId".into()))?;
            super::spaces::get(conn, sid)?;
            Ok(())
        }
        "type" => {
            let tn = source_ref
                .filter(|s| !s.trim().is_empty())
                .ok_or_else(|| RepoError::Validation("type source requires typeName".into()))?;
            super::types::ensure_exists(conn, &tn.trim().to_ascii_lowercase())
        }
        "tag" => {
            let tid = source_ref
                .filter(|s| !s.trim().is_empty())
                .ok_or_else(|| RepoError::Validation("tag source requires tagId".into()))?;
            super::tags::get(conn, tid)?;
            Ok(())
        }
        _ => Err(RepoError::Validation(format!(
            "unsupported source kind '{kind}'"
        ))),
    }
}

pub fn add_source(
    conn: &Connection,
    database_id: &str,
    source_kind: &str,
    source_ref: Option<&str>,
) -> RepoResult<DatabaseDetail> {
    let _ = get_record(conn, database_id)?;
    let sk = source_kind.trim().to_ascii_lowercase();
    if !SUPPORTED_SOURCE_KINDS.contains(&sk.as_str()) {
        return Err(RepoError::Validation(format!(
            "unsupported database source kind '{sk}'"
        )));
    }
    validate_source_ref(conn, &sk, source_ref)?;
    conn.execute(
        "INSERT INTO database_sources (id, database_id, source_kind, source_ref, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5)",
        params![new_id(), database_id, sk, source_ref, now_ms()],
    )?;
    detail(conn, database_id)
}

pub fn delete(conn: &Connection, id: &str) -> RepoResult<()> {
    let _ = get_record(conn, id)?;
    conn.execute(
        "UPDATE databases SET deleted_at = ?2, updated_at = ?2 WHERE id = ?1",
        params![id, now_ms()],
    )?;
    Ok(())
}

pub fn create_view(
    conn: &Connection,
    database_id: &str,
    name: &str,
    view_type: &str,
    config: &serde_json::Value,
) -> RepoResult<DatabaseView> {
    let _ = get_record(conn, database_id)?;
    let name = trimmed(name, "view name")?;
    let vt = view_type.trim().to_ascii_lowercase();
    if !SUPPORTED_VIEW_TYPES.contains(&vt.as_str()) {
        return Err(RepoError::Validation(format!(
            "unsupported view type '{vt}'"
        )));
    }
    // Validate structured config deserialization.
    let parsed_cfg: ViewConfig = serde_json::from_value(config.clone())
        .map_err(|e| RepoError::Validation(format!("invalid view config: {e}")))?;
    let cfg_str = serde_json::to_string(&parsed_cfg)
        .map_err(|e| RepoError::Validation(e.to_string()))?;

    let pos: i64 = conn.query_row(
        "SELECT COALESCE(MAX(position), -1) + 1 FROM database_views WHERE database_id = ?1",
        [database_id],
        |r| r.get(0),
    )?;
    let id = new_id();
    let now = now_ms();
    conn.execute(
        "INSERT INTO database_views (id, database_id, name, view_type, config_json, position, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)",
        params![id, database_id, name, vt, cfg_str, pos, now],
    )?;
    get_view(conn, &id)
}

pub fn get_view(conn: &Connection, view_id: &str) -> RepoResult<DatabaseView> {
    conn.query_row(
        "SELECT id, database_id, name, view_type, config_json, position, created_at, updated_at
         FROM database_views WHERE id = ?1",
        [view_id],
        map_view,
    )
    .optional()?
    .ok_or_else(|| RepoError::NotFound(format!("database view {view_id}")))
}

pub fn update_view(
    conn: &Connection,
    view_id: &str,
    name: Option<&str>,
    view_type: Option<&str>,
    config: Option<&serde_json::Value>,
) -> RepoResult<DatabaseView> {
    let existing = get_view(conn, view_id)?;
    let new_name = match name {
        Some(n) => trimmed(n, "view name")?,
        None => existing.name,
    };
    let new_vt = match view_type {
        Some(v) => {
            let vt = v.trim().to_ascii_lowercase();
            if !SUPPORTED_VIEW_TYPES.contains(&vt.as_str()) {
                return Err(RepoError::Validation(format!(
                    "unsupported view type '{vt}'"
                )));
            }
            vt
        }
        None => existing.view_type,
    };
    let new_cfg = match config {
        Some(c) => {
            let parsed: ViewConfig = serde_json::from_value(c.clone())
                .map_err(|e| RepoError::Validation(format!("invalid view config: {e}")))?;
            serde_json::to_string(&parsed).map_err(|e| RepoError::Validation(e.to_string()))?
        }
        None => serde_json::to_string(&existing.config).unwrap_or_else(|_| "{}".into()),
    };
    conn.execute(
        "UPDATE database_views SET name = ?2, view_type = ?3, config_json = ?4, updated_at = ?5 WHERE id = ?1",
        params![view_id, new_name, new_vt, new_cfg, now_ms()],
    )?;
    get_view(conn, view_id)
}

pub fn delete_view(conn: &Connection, view_id: &str) -> RepoResult<()> {
    let view = get_view(conn, view_id)?;
    let count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM database_views WHERE database_id = ?1",
        [&view.database_id],
        |r| r.get(0),
    )?;
    if count <= 1 {
        return Err(RepoError::Conflict(
            "a database must retain at least one view".into(),
        ));
    }
    conn.execute("DELETE FROM database_views WHERE id = ?1", [view_id])?;
    Ok(())
}

pub fn link_to_space(
    conn: &Connection,
    space_id: &str,
    database_id: &str,
    view_id: Option<&str>,
    title: Option<&str>,
) -> RepoResult<LinkedDatabaseView> {
    super::spaces::get(conn, space_id)?;
    let db = get_record(conn, database_id)?;
    if let Some(vid) = view_id {
        let v = get_view(conn, vid)?;
        if v.database_id != database_id {
            return Err(RepoError::Validation(
                "view belongs to another database".into(),
            ));
        }
    }
    let id = new_id();
    let now = now_ms();
    let pos: i64 = conn.query_row(
        "SELECT COALESCE(MAX(position), -1) + 1 FROM linked_database_views WHERE space_id = ?1",
        [space_id],
        |r| r.get(0),
    )?;
    let clean_title = title.map(str::trim).filter(|t| !t.is_empty());
    conn.execute(
        "INSERT INTO linked_database_views (id, space_id, database_id, view_id, title, position, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![id, space_id, database_id, view_id, clean_title, pos, now],
    )?;
    Ok(LinkedDatabaseView {
        id,
        space_id: space_id.to_string(),
        database_id: database_id.to_string(),
        database_name: db.name,
        view_id: view_id.map(str::to_string),
        title: clean_title.map(str::to_string),
        position: pos,
        created_at: now,
    })
}

pub fn list_linked_in_space(conn: &Connection, space_id: &str) -> RepoResult<Vec<LinkedDatabaseView>> {
    super::spaces::get(conn, space_id)?;
    let mut stmt = conn.prepare(
        "SELECT l.id, l.space_id, l.database_id, d.name, l.view_id, l.title, l.position, l.created_at
         FROM linked_database_views l
         JOIN databases d ON d.id = l.database_id AND d.deleted_at IS NULL
         WHERE l.space_id = ?1
         ORDER BY l.position ASC, l.created_at ASC",
    )?;
    let rows = stmt.query_map([space_id], |row| {
        Ok(LinkedDatabaseView {
            id: row.get(0)?,
            space_id: row.get(1)?,
            database_id: row.get(2)?,
            database_name: row.get(3)?,
            view_id: row.get(4)?,
            title: row.get(5)?,
            position: row.get(6)?,
            created_at: row.get(7)?,
        })
    })?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

pub fn unlink_from_space(conn: &Connection, link_id: &str) -> RepoResult<()> {
    let changed = conn.execute("DELETE FROM linked_database_views WHERE id = ?1", [link_id])?;
    if changed == 0 {
        return Err(RepoError::NotFound(format!(
            "linked database view {link_id}"
        )));
    }
    Ok(())
}

/// Safe structured query execution over objects matching the database's sources.
pub fn query(
    conn: &Connection,
    database_id: &str,
    view_id: Option<&str>,
    include_archived: bool,
) -> RepoResult<DatabaseQueryResult> {
    let db_detail = detail(conn, database_id)?;
    let active_view = if let Some(vid) = view_id {
        db_detail.views.iter().find(|v| v.id == vid).cloned()
    } else {
        db_detail.views.first().cloned()
    };

    let view_cfg: ViewConfig = active_view
        .as_ref()
        .and_then(|v| serde_json::from_value(v.config.clone()).ok())
        .unwrap_or_default();

    // Collect deduplicated candidate object IDs from sources.
    let mut object_ids = BTreeSet::new();
    let archived_clause = if include_archived {
        ""
    } else {
        "AND o.archived_at IS NULL"
    };

    for src in &db_detail.sources {
        match src.source_kind.as_str() {
            "all" => {
                let mut stmt = conn.prepare(&format!(
                    "SELECT o.id FROM objects o WHERE o.deleted_at IS NULL {archived_clause}"
                ))?;
                for id in stmt.query_map([], |r| r.get::<_, String>(0))? {
                    object_ids.insert(id?);
                }
            }
            "space" => {
                if let Some(sid) = src.source_ref.as_deref() {
                    let mut stmt = conn.prepare(&format!(
                        "SELECT DISTINCT o.id FROM objects o
                         JOIN placements p ON p.object_id = o.id AND p.space_id = ?1 AND p.visible = 1
                         WHERE o.deleted_at IS NULL {archived_clause}"
                    ))?;
                    for id in stmt.query_map([sid], |r| r.get::<_, String>(0))? {
                        object_ids.insert(id?);
                    }
                }
            }
            "type" => {
                if let Some(tn) = src.source_ref.as_deref() {
                    let mut stmt = conn.prepare(&format!(
                        "SELECT o.id FROM objects o
                         WHERE o.deleted_at IS NULL AND o.type_name = ?1 {archived_clause}"
                    ))?;
                    for id in stmt.query_map([tn], |r| r.get::<_, String>(0))? {
                        object_ids.insert(id?);
                    }
                }
            }
            "tag" => {
                if let Some(tid) = src.source_ref.as_deref() {
                    let mut stmt = conn.prepare(&format!(
                        "SELECT o.id FROM objects o
                         JOIN object_tags ot ON ot.object_id = o.id AND ot.tag_id = ?1
                         WHERE o.deleted_at IS NULL {archived_clause}"
                    ))?;
                    for id in stmt.query_map([tid], |r| r.get::<_, String>(0))? {
                        object_ids.insert(id?);
                    }
                }
            }
            _ => {}
        }
    }

    let scope_space = db_detail.database.space_id.as_deref();
    let properties: Vec<PropertyDefinition> = super::properties::list_definitions(conn, scope_space)?;
    let rollups = super::rollups::list(conn, scope_space)?;
    let now = now_ms();

    let mut rows: Vec<DatabaseRow> = Vec::new();
    for oid in object_ids {
        let obj = super::objects::get(conn, &oid)?;
        let tags = super::tags::list_for_object(conn, &oid)?;
        let raw_vals = super::properties::list_values_for_object(conn, &oid)?;

        let mut prop_map = serde_json::Map::new();
        let mut formula_ctx = FormulaContext {
            props: BTreeMap::new(),
            rollups: BTreeMap::new(),
            now_ms: now,
        };
        formula_ctx
            .props
            .insert("title".into(), FormulaValue::Text(obj.title.clone()));
        formula_ctx
            .props
            .insert("typeName".into(), FormulaValue::Text(obj.type_name.clone()));

        for def in &properties {
            let val = match def.prop_type.as_str() {
                "created_at" => serde_json::json!(obj.created_at),
                "modified_at" => serde_json::json!(obj.updated_at),
                "formula" => serde_json::Value::Null,
                _ => raw_vals
                    .iter()
                    .find(|v| v.property_id == def.id)
                    .map(|v| v.value.clone())
                    .or_else(|| def.default_value.clone())
                    .unwrap_or(serde_json::Value::Null),
            };
            formula_ctx
                .props
                .insert(def.key.clone(), FormulaValue::from_json(&val));
            prop_map.insert(def.key.clone(), val);
        }

        let mut rollup_map = serde_json::Map::new();
        for r in &rollups {
            if let Some(owner) = r.owner_type_name.as_deref() {
                if owner != obj.type_name {
                    continue;
                }
            }
            let val = super::rollups::evaluate_for_object(conn, r, &oid)?;
            formula_ctx
                .rollups
                .insert(r.key.clone(), FormulaValue::from_json(&val));
            rollup_map.insert(r.key.clone(), val);
        }

        let mut formula_map = serde_json::Map::new();
        for def in &properties {
            if def.prop_type == "formula" {
                let expr = def
                    .options
                    .get("expression")
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                let result_val = match evaluate_formula(expr, &formula_ctx) {
                    Ok(v) => v.to_json(),
                    Err(err) => serde_json::json!({ "error": err }),
                };
                prop_map.insert(def.key.clone(), result_val.clone());
                formula_map.insert(def.key.clone(), result_val);
            }
        }

        let row = DatabaseRow {
            object: obj,
            tags,
            properties: prop_map,
            rollups: rollup_map,
            formulas: formula_map,
        };

        if matches_filters(&row, &view_cfg.filters) {
            rows.push(row);
        }
    }

    apply_sorts(&mut rows, &view_cfg.sorts);

    Ok(DatabaseQueryResult {
        database: db_detail.database,
        sources: db_detail.sources,
        views: db_detail.views,
        active_view,
        properties,
        rollups,
        rows,
    })
}

fn resolve_field<'a>(row: &'a DatabaseRow, field: &str) -> serde_json::Value {
    match field {
        "title" => serde_json::Value::String(row.object.title.clone()),
        "typeName" => serde_json::Value::String(row.object.type_name.clone()),
        "createdAt" => serde_json::json!(row.object.created_at),
        "updatedAt" => serde_json::json!(row.object.updated_at),
        "tag" => serde_json::Value::Array(
            row.tags
                .iter()
                .map(|t| serde_json::Value::String(t.name.clone()))
                .collect(),
        ),
        other => {
            if let Some(key) = other.strip_prefix("prop:") {
                row.properties
                    .get(key)
                    .cloned()
                    .unwrap_or(serde_json::Value::Null)
            } else if let Some(key) = other.strip_prefix("rollup:") {
                row.rollups
                    .get(key)
                    .cloned()
                    .unwrap_or(serde_json::Value::Null)
            } else {
                row.properties
                    .get(other)
                    .or_else(|| row.rollups.get(other))
                    .cloned()
                    .unwrap_or(serde_json::Value::Null)
            }
        }
    }
}

fn matches_filters(row: &DatabaseRow, filters: &[StructuredFilter]) -> bool {
    for f in filters {
        let actual = resolve_field(row, &f.field);
        let pass = match f.op.as_str() {
            "is_empty" => match &actual {
                serde_json::Value::Null => true,
                serde_json::Value::String(s) => s.trim().is_empty(),
                serde_json::Value::Array(a) => a.is_empty(),
                _ => false,
            },
            "not_empty" => match &actual {
                serde_json::Value::Null => false,
                serde_json::Value::String(s) => !s.trim().is_empty(),
                serde_json::Value::Array(a) => !a.is_empty(),
                _ => true,
            },
            "eq" => value_str(&actual).eq_ignore_ascii_case(&value_str(&f.value)),
            "neq" => !value_str(&actual).eq_ignore_ascii_case(&value_str(&f.value)),
            "contains" => {
                let needle = value_str(&f.value).to_ascii_lowercase();
                if let Some(arr) = actual.as_array() {
                    arr.iter()
                        .any(|item| value_str(item).to_ascii_lowercase().contains(&needle))
                } else {
                    value_str(&actual).to_ascii_lowercase().contains(&needle)
                }
            }
            "gt" | "gte" | "lt" | "lte" => {
                let a = value_num(&actual);
                let b = value_num(&f.value);
                match (a, b) {
                    (Some(x), Some(y)) => match f.op.as_str() {
                        "gt" => x > y,
                        "gte" => x >= y,
                        "lt" => x < y,
                        "lte" => x <= y,
                        _ => false,
                    },
                    _ => false,
                }
            }
            _ => true,
        };
        if !pass {
            return false;
        }
    }
    true
}

fn apply_sorts(rows: &mut [DatabaseRow], sorts: &[StructuredSort]) {
    if sorts.is_empty() {
        rows.sort_by(|a, b| {
            a.object
                .title
                .to_lowercase()
                .cmp(&b.object.title.to_lowercase())
        });
        return;
    }
    rows.sort_by(|a, b| {
        for s in sorts {
            let va = resolve_field(a, &s.field);
            let vb = resolve_field(b, &s.field);
            let ord = match (value_num(&va), value_num(&vb)) {
                (Some(na), Some(nb)) => na.partial_cmp(&nb).unwrap_or(std::cmp::Ordering::Equal),
                _ => value_str(&va)
                    .to_lowercase()
                    .cmp(&value_str(&vb).to_lowercase()),
            };
            if ord != std::cmp::Ordering::Equal {
                return if s.descending { ord.reverse() } else { ord };
            }
        }
        std::cmp::Ordering::Equal
    });
}

fn value_str(v: &serde_json::Value) -> String {
    match v {
        serde_json::Value::Null => String::new(),
        serde_json::Value::String(s) => s.clone(),
        serde_json::Value::Bool(b) => b.to_string(),
        serde_json::Value::Number(n) => n.to_string(),
        serde_json::Value::Array(arr) => arr.iter().map(value_str).collect::<Vec<_>>().join(", "),
        other => other.to_string(),
    }
}

fn value_num(v: &serde_json::Value) -> Option<f64> {
    match v {
        serde_json::Value::Number(n) => n.as_f64(),
        serde_json::Value::Bool(b) => Some(if *b { 1.0 } else { 0.0 }),
        serde_json::Value::String(s) => s.trim().parse::<f64>().ok(),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{CreateObjectInput, CreatePropertyInput};
    use crate::store::test_support::temp_db;

    #[test]
    fn queries_views_with_filters_sorts_rollups_formulas_and_linked_views() {
        let (_dir, db) = temp_db("databases");
        let ws = super::super::workspaces::create(db.conn(), "WS", "").unwrap();
        let space = super::super::spaces::create(db.conn(), &ws.id, "Work", "").unwrap();
        let other_space = super::super::spaces::create(db.conn(), &ws.id, "Dashboard", "").unwrap();

        let status = super::super::properties::create_definition(
            db.conn(),
            &CreatePropertyInput {
                name: "Status".into(),
                key: "status".into(),
                prop_type: "select".into(),
                space_id: None,
                required: false,
                default_value: Some(serde_json::json!("todo")),
                options: serde_json::json!({"choices": ["todo", "doing", "done"]}),
                description: "".into(),
            },
        )
        .unwrap();
        let priority = super::super::properties::create_definition(
            db.conn(),
            &CreatePropertyInput {
                name: "Priority".into(),
                key: "priority".into(),
                prop_type: "number".into(),
                space_id: None,
                required: false,
                default_value: None,
                options: serde_json::json!({}),
                description: "".into(),
            },
        )
        .unwrap();
        let score_formula = super::super::properties::create_definition(
            db.conn(),
            &CreatePropertyInput {
                name: "Score".into(),
                key: "score".into(),
                prop_type: "formula".into(),
                space_id: None,
                required: false,
                default_value: None,
                options: serde_json::json!({"expression": "prop(\"priority\") * 10"}),
                description: "".into(),
            },
        )
        .unwrap();

        let t1 = super::super::objects::create(
            db.conn(),
            &CreateObjectInput {
                type_name: "task".into(),
                title: "Alpha".into(),
                content: "".into(),
                space_id: space.id.clone(),
                folder_id: None,
            },
        )
        .unwrap();
        let t2 = super::super::objects::create(
            db.conn(),
            &CreateObjectInput {
                type_name: "task".into(),
                title: "Beta".into(),
                content: "".into(),
                space_id: space.id.clone(),
                folder_id: None,
            },
        )
        .unwrap();
        super::super::properties::set_value(db.conn(), &t1.object.id, &status.id, &serde_json::json!("done")).unwrap();
        super::super::properties::set_value(db.conn(), &t1.object.id, &priority.id, &serde_json::json!(5)).unwrap();
        super::super::properties::set_value(db.conn(), &t2.object.id, &priority.id, &serde_json::json!(2)).unwrap();

        let detail = create(
            db.conn(),
            "Task Tracker",
            "All tasks",
            "global",
            None,
            "type",
            Some("task"),
        )
        .unwrap();

        let kanban = create_view(
            db.conn(),
            &detail.database.id,
            "Board",
            "kanban",
            &serde_json::json!({
                "filters": [{ "field": "prop:status", "op": "eq", "value": "done" }],
                "sorts": [{ "field": "prop:priority", "descending": true }],
                "kanbanField": "status",
                "visibleProperties": [status.id, priority.id, score_formula.id]
            }),
        )
        .unwrap();

        let result = query(db.conn(), &detail.database.id, Some(&kanban.id), false).unwrap();
        assert_eq!(result.rows.len(), 1);
        assert_eq!(result.rows[0].object.title, "Alpha");
        assert_eq!(result.rows[0].formulas.get("score"), Some(&serde_json::json!(50.0)));

        // Linked view in another space shows the same underlying objects without duplicating.
        let link = link_to_space(
            db.conn(),
            &other_space.id,
            &detail.database.id,
            Some(&kanban.id),
            Some("Embedded Tasks"),
        )
        .unwrap();
        assert_eq!(list_linked_in_space(db.conn(), &other_space.id).unwrap().len(), 1);
        assert_eq!(link.database_name, "Task Tracker");
    }
}
