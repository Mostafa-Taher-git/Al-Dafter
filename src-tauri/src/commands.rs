// Phase 1/2 — Tauri command handlers (docs/roadmap/phase-1.md, phase-2.md).
// Commands are invoked from TypeScript with camelCase argument names.

use crate::core;
use crate::model::{CreateObjectInput, ObjectDetail, ObjectListItem, ObjectType, Placement};
use crate::store::{self, RepoResult};

fn db() -> Result<crate::db::Db, String> {
    core::open_db()
}

fn flat<T>(result: RepoResult<T>) -> Result<T, String> {
    result.map_err(|e| e.to_string())
}

/// Health/status command (Phase 1 smoke test + Phase 2 counters).
#[tauri::command]
pub fn app_status() -> Result<serde_json::Value, String> {
    crate::log::info("app_status invoked (frontend IPC)");
    let db = db()?;
    let count = |sql: &str| -> Result<i64, String> {
        db.conn()
            .query_row(sql, [], |r| r.get(0))
            .map_err(|e| e.to_string())
    };
    Ok(serde_json::json!({
        "app": "AL-Dafter",
        "phase": 2,
        "schemaVersion": db.user_version().map_err(|e| e.to_string())?,
        "dataDir": core::data_dir()?,
        "workspaces": count("SELECT COUNT(*) FROM workspaces WHERE deleted_at IS NULL")?,
        "objects": count("SELECT COUNT(*) FROM objects WHERE deleted_at IS NULL")?,
    }))
}

/// Open/initialize the unified SQLite database (ADR-0003).
#[tauri::command]
pub fn db_open() -> Result<serde_json::Value, String> {
    let db = db()?;
    let migrations: i64 = db
        .conn()
        .query_row("SELECT COUNT(*) FROM migration_log", [], |r| r.get(0))
        .map_err(|e| e.to_string())?;
    Ok(serde_json::json!({
        "ok": true,
        "schemaVersion": db.user_version().map_err(|e| e.to_string())?,
        "migrationCount": migrations,
    }))
}

/// Integrity check: PRAGMA quick_check (Part 37.2).
#[tauri::command]
pub fn db_quick_check() -> Result<String, String> {
    let db = db()?;
    Ok(db.quick_check().map_err(|e| e.to_string())?)
}

// ---------------------------------------------------------------- workspaces

#[tauri::command]
pub fn workspace_list() -> Result<Vec<crate::model::Workspace>, String> {
    let db = db()?;
    let rows = flat(store::workspaces::list(db.conn()))?;
    crate::log::info(&format!("workspace_list -> {}", rows.len()));
    Ok(rows)
}

#[tauri::command]
pub fn workspace_create(
    name: String,
    description: Option<String>,
) -> Result<crate::model::Workspace, String> {
    let db = db()?;
    flat(store::workspaces::create(
        db.conn(),
        &name,
        description.as_deref().unwrap_or(""),
    ))
}

#[tauri::command]
pub fn workspace_update(
    id: String,
    name: Option<String>,
    description: Option<String>,
) -> Result<crate::model::Workspace, String> {
    let db = db()?;
    flat(store::workspaces::update(
        db.conn(),
        &id,
        name.as_deref(),
        description.as_deref(),
    ))
}

#[tauri::command]
pub fn workspace_delete(id: String) -> Result<(), String> {
    let db = db()?;
    flat(store::workspaces::soft_delete(db.conn(), &id))
}

// -------------------------------------------------------------------- spaces

#[tauri::command]
pub fn space_list(workspace_id: String) -> Result<Vec<crate::model::Space>, String> {
    let db = db()?;
    let rows = flat(store::spaces::list(db.conn(), &workspace_id))?;
    crate::log::info(&format!("space_list -> {}", rows.len()));
    Ok(rows)
}

#[tauri::command]
pub fn space_create(
    workspace_id: String,
    name: String,
    description: Option<String>,
) -> Result<crate::model::Space, String> {
    let db = db()?;
    flat(store::spaces::create(
        db.conn(),
        &workspace_id,
        &name,
        description.as_deref().unwrap_or(""),
    ))
}

#[tauri::command]
pub fn space_update(
    id: String,
    name: Option<String>,
    description: Option<String>,
) -> Result<crate::model::Space, String> {
    let db = db()?;
    flat(store::spaces::update(
        db.conn(),
        &id,
        name.as_deref(),
        description.as_deref(),
    ))
}

#[tauri::command]
pub fn space_delete(id: String) -> Result<(), String> {
    let db = db()?;
    flat(store::spaces::soft_delete(db.conn(), &id))
}

// ------------------------------------------------------------------- folders

#[tauri::command]
pub fn folder_list(space_id: String) -> Result<Vec<crate::model::Folder>, String> {
    let db = db()?;
    flat(store::folders::list(db.conn(), &space_id))
}

#[tauri::command]
pub fn folder_create(
    space_id: String,
    name: String,
    parent_id: Option<String>,
) -> Result<crate::model::Folder, String> {
    let db = db()?;
    flat(store::folders::create(
        db.conn(),
        &space_id,
        parent_id.as_deref(),
        &name,
    ))
}

#[tauri::command]
pub fn folder_update(id: String, name: String) -> Result<crate::model::Folder, String> {
    let db = db()?;
    flat(store::folders::update(db.conn(), &id, &name))
}

#[tauri::command]
pub fn folder_move(
    id: String,
    parent_id: Option<String>,
) -> Result<crate::model::Folder, String> {
    let db = db()?;
    flat(store::folders::move_folder(
        db.conn(),
        &id,
        parent_id.as_deref(),
    ))
}

#[tauri::command]
pub fn folder_delete(id: String) -> Result<(), String> {
    let db = db()?;
    flat(store::folders::soft_delete(db.conn(), &id))
}

// -------------------------------------------------------------- object types

#[tauri::command]
pub fn object_type_list() -> Result<Vec<ObjectType>, String> {
    let db = db()?;
    let rows = flat(store::types::list(db.conn()))?;
    crate::log::info(&format!("object_type_list -> {}", rows.len()));
    Ok(rows)
}

#[tauri::command]
pub fn object_type_create(type_name: String, label: String) -> Result<ObjectType, String> {
    let db = db()?;
    flat(store::types::create(db.conn(), &type_name, &label))
}

// ------------------------------------------------------------------- objects

#[tauri::command]
pub fn object_create(input: CreateObjectInput) -> Result<ObjectDetail, String> {
    let db = db()?;
    flat(store::objects::create(db.conn(), &input))
}

#[tauri::command]
pub fn object_get(id: String) -> Result<ObjectDetail, String> {
    let db = db()?;
    flat(store::objects::detail(db.conn(), &id))
}

#[tauri::command]
pub fn object_list(
    space_id: String,
    include_archived: Option<bool>,
) -> Result<Vec<ObjectListItem>, String> {
    let db = db()?;
    flat(store::objects::list_in_space(
        db.conn(),
        &space_id,
        include_archived.unwrap_or(false),
    ))
}

#[tauri::command]
pub fn object_update(
    id: String,
    title: Option<String>,
    content: Option<String>,
) -> Result<ObjectDetail, String> {
    let db = db()?;
    flat(store::objects::update(
        db.conn(),
        &id,
        title.as_deref(),
        content.as_deref(),
    ))
}

#[tauri::command]
pub fn object_trash(id: String) -> Result<(), String> {
    let db = db()?;
    flat(store::objects::trash(db.conn(), &id))
}

#[tauri::command]
pub fn object_restore(id: String) -> Result<ObjectDetail, String> {
    let db = db()?;
    flat(store::objects::restore(db.conn(), &id))
}

#[tauri::command]
pub fn object_archive(id: String) -> Result<ObjectDetail, String> {
    let db = db()?;
    flat(store::objects::archive(db.conn(), &id))
}

#[tauri::command]
pub fn object_unarchive(id: String) -> Result<ObjectDetail, String> {
    let db = db()?;
    flat(store::objects::unarchive(db.conn(), &id))
}

#[tauri::command]
pub fn object_duplicate(id: String) -> Result<ObjectDetail, String> {
    let db = db()?;
    flat(store::objects::duplicate(db.conn(), &id))
}

#[tauri::command]
pub fn object_move_home(
    id: String,
    space_id: String,
    folder_id: Option<String>,
) -> Result<ObjectDetail, String> {
    let db = db()?;
    flat(store::objects::move_home(
        db.conn(),
        &id,
        &space_id,
        folder_id.as_deref(),
    ))
}

// ---------------------------------------------------------------- placements

#[tauri::command]
pub fn placement_list(object_id: String) -> Result<Vec<Placement>, String> {
    let db = db()?;
    flat(store::placements::list_for_object(db.conn(), &object_id))
}

#[tauri::command]
pub fn placement_add(
    object_id: String,
    space_id: String,
    folder_id: Option<String>,
    alias: Option<String>,
) -> Result<Placement, String> {
    let db = db()?;
    flat(store::placements::add(
        db.conn(),
        &object_id,
        &space_id,
        folder_id.as_deref(),
        alias.as_deref(),
    ))
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn placement_update(
    id: String,
    alias: Option<String>,
    icon: Option<String>,
    color: Option<String>,
    visible: Option<bool>,
    position: Option<i64>,
) -> Result<Placement, String> {
    let db = db()?;
    flat(store::placements::update(
        db.conn(),
        &id,
        alias.as_deref(),
        icon.as_deref(),
        color.as_deref(),
        visible,
        position,
    ))
}

#[tauri::command]
pub fn placement_remove(id: String) -> Result<(), String> {
    let db = db()?;
    flat(store::placements::remove(db.conn(), &id))
}
