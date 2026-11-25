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
        "phase": 3,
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
pub fn object_list_trashed(space_id: Option<String>) -> Result<Vec<ObjectListItem>, String> {
    let db = db()?;
    flat(store::objects::list_trashed(
        db.conn(),
        space_id.as_deref(),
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
pub fn object_set_type(id: String, type_name: String) -> Result<ObjectDetail, String> {
    let db = db()?;
    flat(store::objects::set_type(db.conn(), &id, &type_name))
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

// ----------------------------------------------------------------------- tags

#[tauri::command]
pub fn tag_list(space_id: Option<String>) -> Result<Vec<crate::model::Tag>, String> {
    let db = db()?;
    flat(store::tags::list(db.conn(), space_id.as_deref()))
}

#[tauri::command]
pub fn tag_create(
    name: String,
    color: Option<String>,
    space_id: Option<String>,
) -> Result<crate::model::Tag, String> {
    let db = db()?;
    flat(store::tags::create(
        db.conn(),
        &name,
        color.as_deref(),
        space_id.as_deref(),
    ))
}

#[tauri::command]
pub fn tag_update(
    id: String,
    name: Option<String>,
    color: Option<String>,
    promote_global: Option<bool>,
) -> Result<crate::model::Tag, String> {
    let db = db()?;
    flat(store::tags::update(
        db.conn(),
        &id,
        name.as_deref(),
        color.as_deref(),
        promote_global.unwrap_or(false),
    ))
}

#[tauri::command]
pub fn tag_merge(source_id: String, target_id: String) -> Result<crate::model::Tag, String> {
    let db = db()?;
    flat(store::tags::merge(db.conn(), &source_id, &target_id))
}

#[tauri::command]
pub fn tag_delete(id: String) -> Result<(), String> {
    let db = db()?;
    flat(store::tags::delete(db.conn(), &id))
}

#[tauri::command]
pub fn tag_list_for_object(object_id: String) -> Result<Vec<crate::model::Tag>, String> {
    let db = db()?;
    flat(store::tags::list_for_object(db.conn(), &object_id))
}

#[tauri::command]
pub fn tag_attach_object(object_id: String, tag_id: String) -> Result<Vec<crate::model::Tag>, String> {
    let db = db()?;
    flat(store::tags::attach_to_object(db.conn(), &object_id, &tag_id))
}

#[tauri::command]
pub fn tag_detach_object(object_id: String, tag_id: String) -> Result<Vec<crate::model::Tag>, String> {
    let db = db()?;
    flat(store::tags::detach_from_object(db.conn(), &object_id, &tag_id))
}

#[tauri::command]
pub fn tag_list_for_placement(placement_id: String) -> Result<Vec<crate::model::Tag>, String> {
    let db = db()?;
    flat(store::tags::list_for_placement(db.conn(), &placement_id))
}

#[tauri::command]
pub fn tag_attach_placement(
    placement_id: String,
    tag_id: String,
) -> Result<Vec<crate::model::Tag>, String> {
    let db = db()?;
    flat(store::tags::attach_to_placement(
        db.conn(),
        &placement_id,
        &tag_id,
    ))
}

#[tauri::command]
pub fn tag_detach_placement(
    placement_id: String,
    tag_id: String,
) -> Result<Vec<crate::model::Tag>, String> {
    let db = db()?;
    flat(store::tags::detach_from_placement(
        db.conn(),
        &placement_id,
        &tag_id,
    ))
}

// ----------------------------------------------------------------- properties

#[tauri::command]
pub fn property_list_definitions(
    space_id: Option<String>,
) -> Result<Vec<crate::model::PropertyDefinition>, String> {
    let db = db()?;
    flat(store::properties::list_definitions(
        db.conn(),
        space_id.as_deref(),
    ))
}

#[tauri::command]
pub fn property_create_definition(
    input: crate::model::CreatePropertyInput,
) -> Result<crate::model::PropertyDefinition, String> {
    let db = db()?;
    flat(store::properties::create_definition(db.conn(), &input))
}

#[tauri::command]
pub fn property_update_definition(
    id: String,
    name: Option<String>,
    required: Option<bool>,
    options: Option<serde_json::Value>,
    description: Option<String>,
) -> Result<crate::model::PropertyDefinition, String> {
    let db = db()?;
    flat(store::properties::update_definition(
        db.conn(),
        &id,
        name.as_deref(),
        required,
        options.as_ref(),
        description.as_deref(),
    ))
}

#[tauri::command]
pub fn property_delete_definition(id: String) -> Result<(), String> {
    let db = db()?;
    flat(store::properties::delete_definition(db.conn(), &id))
}

#[tauri::command]
pub fn property_attach_to_type(
    type_name: String,
    property_id: String,
    required_override: Option<bool>,
) -> Result<(), String> {
    let db = db()?;
    flat(store::properties::attach_to_type(
        db.conn(),
        &type_name,
        &property_id,
        required_override,
    ))
}

#[tauri::command]
pub fn property_list_for_type(
    type_name: String,
) -> Result<Vec<crate::model::PropertyDefinition>, String> {
    let db = db()?;
    flat(store::properties::list_for_type(db.conn(), &type_name))
}

#[tauri::command]
pub fn property_set_value(
    object_id: String,
    property_id: String,
    value: serde_json::Value,
) -> Result<Option<crate::model::PropertyValueRecord>, String> {
    let db = db()?;
    flat(store::properties::set_value(
        db.conn(),
        &object_id,
        &property_id,
        &value,
    ))
}

#[tauri::command]
pub fn property_list_for_object(
    object_id: String,
) -> Result<Vec<crate::model::PropertyValueRecord>, String> {
    let db = db()?;
    flat(store::properties::list_values_for_object(
        db.conn(),
        &object_id,
    ))
}

// --------------------------------------------------------- relations & rollups

#[tauri::command]
pub fn relation_type_list(
    space_id: Option<String>,
) -> Result<Vec<crate::model::RelationType>, String> {
    let db = db()?;
    flat(store::relations::list_types(db.conn(), space_id.as_deref()))
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn relation_type_create(
    name: String,
    inverse_name: String,
    cardinality: String,
    bidirectional: Option<bool>,
    source_type: Option<String>,
    target_type: Option<String>,
    space_id: Option<String>,
) -> Result<crate::model::RelationType, String> {
    let db = db()?;
    flat(store::relations::create_type(
        db.conn(),
        &name,
        &inverse_name,
        &cardinality,
        bidirectional.unwrap_or(true),
        source_type.as_deref(),
        target_type.as_deref(),
        space_id.as_deref(),
    ))
}

#[tauri::command]
pub fn relation_link(
    relation_type_id: String,
    source_object_id: String,
    target_object_id: String,
    data: Option<serde_json::Value>,
) -> Result<String, String> {
    let db = db()?;
    flat(store::relations::link(
        db.conn(),
        &relation_type_id,
        &source_object_id,
        &target_object_id,
        data.as_ref(),
    ))
}

#[tauri::command]
pub fn relation_unlink(relation_id: String) -> Result<(), String> {
    let db = db()?;
    flat(store::relations::unlink(db.conn(), &relation_id))
}

#[tauri::command]
pub fn relation_list_for_object(
    object_id: String,
) -> Result<Vec<crate::model::ObjectRelationItem>, String> {
    let db = db()?;
    flat(store::relations::list_for_object(db.conn(), &object_id))
}

#[tauri::command]
pub fn rollup_list(space_id: Option<String>) -> Result<Vec<crate::model::RelationRollup>, String> {
    let db = db()?;
    flat(store::rollups::list(db.conn(), space_id.as_deref()))
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn rollup_create(
    name: String,
    key: String,
    owner_type_name: Option<String>,
    relation_type_id: String,
    target_property_id: Option<String>,
    aggregation: String,
    space_id: Option<String>,
) -> Result<crate::model::RelationRollup, String> {
    let db = db()?;
    flat(store::rollups::create(
        db.conn(),
        &name,
        &key,
        owner_type_name.as_deref(),
        &relation_type_id,
        target_property_id.as_deref(),
        &aggregation,
        space_id.as_deref(),
    ))
}

#[tauri::command]
pub fn rollup_evaluate_for_object(
    object_id: String,
) -> Result<Vec<crate::model::RollupValue>, String> {
    let db = db()?;
    flat(store::rollups::evaluate_all_for_object(
        db.conn(),
        &object_id,
    ))
}

#[tauri::command]
pub fn formula_validate(expression: String) -> Result<(), String> {
    crate::formula::validate_formula(&expression)
}

// --------------------------------------------------------- databases & views

#[tauri::command]
pub fn database_list(space_id: Option<String>) -> Result<Vec<crate::model::DatabaseRecord>, String> {
    let db = db()?;
    flat(store::databases::list(db.conn(), space_id.as_deref()))
}

#[tauri::command]
pub fn database_get(id: String) -> Result<crate::model::DatabaseDetail, String> {
    let db = db()?;
    flat(store::databases::detail(db.conn(), &id))
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn database_create(
    name: String,
    description: Option<String>,
    scope: String,
    space_id: Option<String>,
    source_kind: String,
    source_ref: Option<String>,
) -> Result<crate::model::DatabaseDetail, String> {
    let db = db()?;
    flat(store::databases::create(
        db.conn(),
        &name,
        description.as_deref().unwrap_or(""),
        &scope,
        space_id.as_deref(),
        &source_kind,
        source_ref.as_deref(),
    ))
}

#[tauri::command]
pub fn database_add_source(
    database_id: String,
    source_kind: String,
    source_ref: Option<String>,
) -> Result<crate::model::DatabaseDetail, String> {
    let db = db()?;
    flat(store::databases::add_source(
        db.conn(),
        &database_id,
        &source_kind,
        source_ref.as_deref(),
    ))
}

#[tauri::command]
pub fn database_delete(id: String) -> Result<(), String> {
    let db = db()?;
    flat(store::databases::delete(db.conn(), &id))
}

#[tauri::command]
pub fn database_view_create(
    database_id: String,
    name: String,
    view_type: String,
    config: Option<serde_json::Value>,
) -> Result<crate::model::DatabaseView, String> {
    let db = db()?;
    flat(store::databases::create_view(
        db.conn(),
        &database_id,
        &name,
        &view_type,
        &config.unwrap_or_else(|| serde_json::json!({})),
    ))
}

#[tauri::command]
pub fn database_view_update(
    view_id: String,
    name: Option<String>,
    view_type: Option<String>,
    config: Option<serde_json::Value>,
) -> Result<crate::model::DatabaseView, String> {
    let db = db()?;
    flat(store::databases::update_view(
        db.conn(),
        &view_id,
        name.as_deref(),
        view_type.as_deref(),
        config.as_ref(),
    ))
}

#[tauri::command]
pub fn database_view_delete(view_id: String) -> Result<(), String> {
    let db = db()?;
    flat(store::databases::delete_view(db.conn(), &view_id))
}

#[tauri::command]
pub fn database_link_to_space(
    space_id: String,
    database_id: String,
    view_id: Option<String>,
    title: Option<String>,
) -> Result<crate::model::LinkedDatabaseView, String> {
    let db = db()?;
    flat(store::databases::link_to_space(
        db.conn(),
        &space_id,
        &database_id,
        view_id.as_deref(),
        title.as_deref(),
    ))
}

#[tauri::command]
pub fn database_list_linked_in_space(
    space_id: String,
) -> Result<Vec<crate::model::LinkedDatabaseView>, String> {
    let db = db()?;
    flat(store::databases::list_linked_in_space(db.conn(), &space_id))
}

#[tauri::command]
pub fn database_unlink_from_space(link_id: String) -> Result<(), String> {
    let db = db()?;
    flat(store::databases::unlink_from_space(db.conn(), &link_id))
}

#[tauri::command]
pub fn database_query(
    database_id: String,
    view_id: Option<String>,
    include_archived: Option<bool>,
) -> Result<crate::model::DatabaseQueryResult, String> {
    let db = db()?;
    flat(store::databases::query(
        db.conn(),
        &database_id,
        view_id.as_deref(),
        include_archived.unwrap_or(false),
    ))
}

// -------------------------------------------------------------- search / wiki

#[tauri::command]
pub fn search_query(
    query: String,
    type_name: Option<String>,
    limit: Option<i64>,
) -> Result<Vec<crate::model::SearchHit>, String> {
    let db = db()?;
    let rows = flat(store::search::query_objects(
        db.conn(),
        &query,
        type_name.as_deref(),
        limit.unwrap_or(50),
    ))?;
    crate::log::info(&format!("search_query -> {}", rows.len()));
    Ok(rows)
}

#[tauri::command]
pub fn backlinks_for_object(
    object_id: String,
) -> Result<Vec<crate::model::BacklinkItem>, String> {
    let db = db()?;
    flat(store::search::backlinks_for_object(db.conn(), &object_id))
}

// ------------------------------------------------------------------ favorites

#[tauri::command]
pub fn favorite_list() -> Result<Vec<ObjectListItem>, String> {
    let db = db()?;
    let rows = flat(store::favorites::list_favorites(db.conn()))?;
    crate::log::info(&format!("favorite_list -> {}", rows.len()));
    Ok(rows)
}

#[tauri::command]
pub fn favorite_set(object_id: String, favorite: bool) -> Result<bool, String> {
    let db = db()?;
    flat(store::favorites::set_favorite(db.conn(), &object_id, favorite))
}

// ------------------------------------------------------------------ revisions

#[tauri::command]
pub fn revision_list(object_id: String) -> Result<Vec<crate::model::ObjectRevision>, String> {
    let db = db()?;
    flat(store::revisions::list_for_object(db.conn(), &object_id))
}

#[tauri::command]
pub fn revision_restore(revision_id: String) -> Result<ObjectDetail, String> {
    let db = db()?;
    flat(store::revisions::restore(db.conn(), &revision_id))
}

// ------------------------------------------------------------------ templates

#[tauri::command]
pub fn template_list() -> Result<Vec<crate::model::TemplateRecord>, String> {
    let db = db()?;
    let rows = flat(store::templates::list(db.conn()))?;
    crate::log::info(&format!("template_list -> {}", rows.len()));
    Ok(rows)
}

#[tauri::command]
pub fn template_create(
    name: String,
    type_name: String,
    title_template: String,
    content: String,
) -> Result<crate::model::TemplateRecord, String> {
    let db = db()?;
    flat(store::templates::create(
        db.conn(),
        &name,
        &type_name,
        &title_template,
        &content,
    ))
}

#[tauri::command]
pub fn template_create_from_object(
    object_id: String,
    name: String,
) -> Result<crate::model::TemplateRecord, String> {
    let db = db()?;
    flat(store::templates::create_from_object(db.conn(), &object_id, &name))
}

#[tauri::command]
pub fn template_instantiate(
    template_id: String,
    space_id: String,
    folder_id: Option<String>,
    title_override: Option<String>,
) -> Result<ObjectDetail, String> {
    let db = db()?;
    flat(store::templates::instantiate(
        db.conn(),
        &template_id,
        &space_id,
        folder_id.as_deref(),
        title_override.as_deref(),
    ))
}

#[tauri::command]
pub fn template_delete(id: String) -> Result<(), String> {
    let db = db()?;
    flat(store::templates::delete(db.conn(), &id))
}

// ----------------------------------------------------- habits / reminders

#[tauri::command]
pub fn habit_list() -> Result<Vec<crate::model::HabitRecord>, String> {
    let db = db()?;
    flat(store::habits::list(db.conn()))
}
#[tauri::command]
pub fn habit_create(name: String, frequency: String, target_count: i64, color: Option<String>) -> Result<crate::model::HabitRecord, String> {
    let db = db()?;
    flat(store::habits::create(db.conn(), &name, &frequency, target_count, color.as_deref()))
}
#[tauri::command]
pub fn habit_log(id: String, count: i64, note: String) -> Result<crate::model::HabitRecord, String> {
    let db = db()?;
    flat(store::habits::log_today(db.conn(), &id, count, &note))
}
#[tauri::command]
pub fn habit_archive(id: String) -> Result<(), String> {
    let db = db()?;
    flat(store::habits::archive(db.conn(), &id))
}

#[tauri::command]
pub fn reminder_list() -> Result<Vec<crate::model::ReminderRecord>, String> {
    let db = db()?;
    flat(store::reminders::list(db.conn()))
}
#[tauri::command]
pub fn reminder_create(title: String, object_id: Option<String>, remind_at: i64, recurrence: String) -> Result<crate::model::ReminderRecord, String> {
    let db = db()?;
    flat(store::reminders::create(db.conn(), &title, object_id.as_deref(), remind_at, &recurrence))
}
#[tauri::command]
pub fn reminder_snooze(id: String, until: i64) -> Result<crate::model::ReminderRecord, String> {
    let db = db()?;
    flat(store::reminders::snooze(db.conn(), &id, until))
}
#[tauri::command]
pub fn reminder_dismiss(id: String) -> Result<crate::model::ReminderRecord, String> {
    let db = db()?;
    flat(store::reminders::dismiss(db.conn(), &id))
}
#[tauri::command]
pub fn reminder_delete(id: String) -> Result<(), String> {
    let db = db()?;
    flat(store::reminders::delete(db.conn(), &id))
}

// --------------------------------------------------------------- automation

#[tauri::command]
pub fn automation_list_rules() -> Result<Vec<crate::model::AutomationRule>, String> {
    let db = db()?;
    flat(store::automation::list_rules(db.conn()))
}
#[tauri::command]
pub fn automation_create_rule(name: String, trigger_event: String, filter_type: Option<String>, action_kind: String, action_value: String) -> Result<crate::model::AutomationRule, String> {
    let db = db()?;
    flat(store::automation::create_rule(db.conn(), &name, &trigger_event, filter_type.as_deref(), &action_kind, &action_value))
}
#[tauri::command]
pub fn automation_toggle_rule(id: String, enabled: bool) -> Result<crate::model::AutomationRule, String> {
    let db = db()?;
    flat(store::automation::toggle(db.conn(), &id, enabled))
}
#[tauri::command]
pub fn automation_delete_rule(id: String) -> Result<(), String> {
    let db = db()?;
    flat(store::automation::delete_rule(db.conn(), &id))
}
#[tauri::command]
pub fn automation_list_log() -> Result<Vec<crate::model::AutomationLogItem>, String> {
    let db = db()?;
    flat(store::automation::list_log(db.conn()))
}

// -------------------------------------------------------------------- files

#[tauri::command]
pub fn attachment_list() -> Result<Vec<crate::model::AttachmentRecord>, String> {
    let db = db()?;
    flat(store::files::list_attachments(db.conn()))
}
#[tauri::command]
pub fn attachment_add(object_id: Option<String>, path: String) -> Result<crate::model::AttachmentRecord, String> {
    let db = db()?;
    flat(store::files::add_attachment(db.conn(), object_id.as_deref(), &path))
}
#[tauri::command]
pub fn attachment_remove(id: String) -> Result<(), String> {
    let db = db()?;
    flat(store::files::remove_attachment(db.conn(), &id))
}
#[tauri::command]
pub fn external_list() -> Result<Vec<crate::model::ExternalReferenceRecord>, String> {
    let db = db()?;
    flat(store::files::list_external(db.conn()))
}
#[tauri::command]
pub fn external_add(object_id: Option<String>, label: String, path: String) -> Result<crate::model::ExternalReferenceRecord, String> {
    let db = db()?;
    flat(store::files::add_external(db.conn(), object_id.as_deref(), &label, &path))
}
#[tauri::command]
pub fn external_remove(id: String) -> Result<(), String> {
    let db = db()?;
    flat(store::files::remove_external(db.conn(), &id))
}

// ------------------------------------------------------- devices / sync log

#[tauri::command]
pub fn device_list() -> Result<Vec<crate::model::TrustedDevice>, String> {
    let db = db()?;
    flat(store::devices::list_devices(db.conn()))
}
#[tauri::command]
pub fn device_pair(name: String, endpoint: String, pair_code: String) -> Result<crate::model::TrustedDevice, String> {
    let db = db()?;
    flat(store::devices::pair(db.conn(), &name, &endpoint, &pair_code))
}
#[tauri::command]
pub fn device_revoke(id: String) -> Result<(), String> {
    let db = db()?;
    flat(store::devices::revoke(db.conn(), &id))
}
#[tauri::command]
pub fn sync_log_list() -> Result<Vec<crate::model::SyncLogItem>, String> {
    let db = db()?;
    flat(store::devices::list_log(db.conn()))
}

// ---------------------------------------------------------- backup & repair

#[tauri::command]
pub fn backup_create() -> Result<crate::model::BackupInfo, String> {
    let db = db()?;
    flat(store::backup::create(db.conn()))
}
#[tauri::command]
pub fn backup_list() -> Result<Vec<crate::model::BackupInfo>, String> {
    flat(store::backup::list())
}
#[tauri::command]
pub fn backup_verify(file_name: String) -> Result<bool, String> {
    flat(store::backup::verify(&file_name))
}
#[tauri::command]
pub fn integrity_report() -> Result<crate::model::IntegrityReport, String> {
    let db = db()?;
    flat(store::integrity::report(db.conn()))
}

// --------------------------------------------------------------- system/UX

#[tauri::command]
pub fn setting_get(key: String) -> Result<Option<String>, String> {
    let db = db()?;
    flat(store::system::get_setting(db.conn(), &key))
}
#[tauri::command]
pub fn setting_set(key: String, value: String) -> Result<(), String> {
    let db = db()?;
    flat(store::system::set_setting(db.conn(), &key, &value))
}
#[tauri::command]
pub fn onboarding_status() -> Result<bool, String> {
    let db = db()?;
    flat(store::system::onboarding_done(db.conn()))
}
#[tauri::command]
pub fn onboarding_complete() -> Result<(), String> {
    let db = db()?;
    flat(store::system::complete_onboarding(db.conn()))
}
#[tauri::command]
pub fn lock_status() -> Result<bool, String> {
    let db = db()?;
    flat(store::system::lock_enabled(db.conn()))
}
#[tauri::command]
pub fn lock_set(pin: String) -> Result<(), String> {
    let db = db()?;
    flat(store::system::set_lock(db.conn(), &pin))
}
#[tauri::command]
pub fn lock_verify(pin: String) -> Result<bool, String> {
    let db = db()?;
    flat(store::system::verify_lock(db.conn(), &pin))
}

// ------------------------------------------------------------ import/export

#[tauri::command]
pub fn export_markdown(dir: Option<String>) -> Result<serde_json::Value, String> {
    let db = db()?;
    match flat(store::transfer::export_markdown(db.conn(), dir.as_deref())) {
        Ok((count, path)) => Ok(serde_json::json!({ "count": count, "path": path })),
        Err(e) => Err(e),
    }
}
#[tauri::command]
pub fn export_json() -> Result<String, String> {
    let db = db()?;
    flat(store::transfer::export_json(db.conn()))
}
#[tauri::command]
pub fn import_markdown_folder(path: String) -> Result<usize, String> {
    let db = db()?;
    flat(store::transfer::import_markdown_folder(db.conn(), &path))
}

// --------------------------------------------------------- pages & blocks

#[tauri::command]
pub fn page_create(space_id: String, parent_id: Option<String>, title: String) -> Result<ObjectDetail, String> {
    let db = db()?;
    flat(store::pages::create(db.conn(), &space_id, parent_id.as_deref(), &title))
}
#[tauri::command]
pub fn page_tree(space_id: String) -> Result<Vec<crate::model::PageNode>, String> {
    let db = db()?;
    let rows = flat(store::pages::list_tree(db.conn(), &space_id))?;
    crate::log::info(&format!("page_tree -> {}", rows.len()));
    Ok(rows)
}
#[tauri::command]
pub fn page_children(parent_id: Option<String>) -> Result<Vec<crate::model::PageNode>, String> {
    let db = db()?;
    flat(store::pages::children(db.conn(), parent_id.as_deref()))
}
#[tauri::command]
pub fn page_move(id: String, parent_id: Option<String>, space_id: Option<String>) -> Result<(), String> {
    let db = db()?;
    flat(store::pages::move_page(db.conn(), &id, parent_id.as_deref(), space_id.as_deref()))
}
#[tauri::command]
pub fn page_breadcrumbs(id: String) -> Result<Vec<crate::model::Object>, String> {
    let db = db()?;
    flat(store::pages::breadcrumbs(db.conn(), &id))
}

#[tauri::command]
pub fn block_list(page_id: String) -> Result<Vec<crate::model::PageBlock>, String> {
    let db = db()?;
    flat(store::blocks::list(db.conn(), &page_id))
}
#[tauri::command]
pub fn block_insert(page_id: String, kind: String, content: String, data: Option<serde_json::Value>, position: Option<i64>) -> Result<crate::model::PageBlock, String> {
    let db = db()?;
    flat(store::blocks::insert(db.conn(), &page_id, &kind, &content, &data.unwrap_or_else(|| serde_json::json!({})), position))
}
#[tauri::command]
pub fn block_update(id: String, content: String, data: Option<serde_json::Value>) -> Result<crate::model::PageBlock, String> {
    let db = db()?;
    flat(store::blocks::update(db.conn(), &id, &content, &data.unwrap_or_else(|| serde_json::json!({}))))
}
#[tauri::command]
pub fn block_move(id: String, position: i64) -> Result<(), String> {
    let db = db()?;
    flat(store::blocks::move_block(db.conn(), &id, position))
}
#[tauri::command]
pub fn block_delete(id: String) -> Result<(), String> {
    let db = db()?;
    flat(store::blocks::remove(db.conn(), &id))
}

#[tauri::command]
pub fn whiteboard_create(space_id: String, name: String) -> Result<crate::model::WhiteboardDoc, String> {
    let db = db()?;
    flat(store::whiteboards::create(db.conn(), &space_id, &name))
}
#[tauri::command]
pub fn whiteboard_get(object_id: String) -> Result<crate::model::WhiteboardDoc, String> {
    let db = db()?;
    flat(store::whiteboards::get(db.conn(), &object_id))
}
#[tauri::command]
pub fn whiteboard_save(object_id: String, nodes: Vec<crate::model::WhiteboardNode>, edges: Vec<crate::model::WhiteboardEdge>) -> Result<crate::model::WhiteboardDoc, String> {
    let db = db()?;
    flat(store::whiteboards::save(db.conn(), &object_id, &nodes, &edges))
}

#[tauri::command]
pub fn graph_data(workspace_id: Option<String>, space_id: Option<String>) -> Result<crate::model::GraphData, String> {
    let db = db()?;
    let data = flat(store::graph::build(db.conn(), workspace_id.as_deref(), space_id.as_deref()))?;
    crate::log::info(&format!("graph_data -> {} nodes, {} edges", data.nodes.len(), data.edges.len()));
    Ok(data)
}
