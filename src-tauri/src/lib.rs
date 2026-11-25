// AL-Dafter — Rust core (Tauri 2)
// Phase 0/1: application foundation, storage, DB init (ADR-0001/0003, Part 1, 2).
// Phase 2: universal objects, workspaces, spaces, folders and placements.

pub mod commands;
pub mod core;
pub mod db;
pub mod formula;
pub mod log;
pub mod model;
pub mod store;

use tauri::{generate_handler, Builder};

pub fn run() {
  Builder::default()
    .invoke_handler(generate_handler![
      commands::app_status,
      commands::db_open,
      commands::db_quick_check,
      commands::workspace_list,
      commands::workspace_create,
      commands::workspace_update,
      commands::workspace_delete,
      commands::space_list,
      commands::space_create,
      commands::space_update,
      commands::space_delete,
      commands::folder_list,
      commands::folder_create,
      commands::folder_update,
      commands::folder_move,
      commands::folder_delete,
      commands::object_type_list,
      commands::object_type_create,
      commands::object_create,
      commands::object_get,
      commands::object_list,
      commands::object_list_trashed,
      commands::object_update,
      commands::object_trash,
      commands::object_restore,
      commands::object_archive,
      commands::object_unarchive,
      commands::object_duplicate,
      commands::object_move_home,
      commands::object_set_type,
      commands::placement_list,
      commands::placement_add,
      commands::placement_update,
      commands::placement_remove,
      commands::tag_list,
      commands::tag_create,
      commands::tag_update,
      commands::tag_merge,
      commands::tag_delete,
      commands::tag_list_for_object,
      commands::tag_attach_object,
      commands::tag_detach_object,
      commands::tag_list_for_placement,
      commands::tag_attach_placement,
      commands::tag_detach_placement,
      commands::property_list_definitions,
      commands::property_create_definition,
      commands::property_update_definition,
      commands::property_delete_definition,
      commands::property_attach_to_type,
      commands::property_list_for_type,
      commands::property_set_value,
      commands::property_list_for_object,
      commands::relation_type_list,
      commands::relation_type_create,
      commands::relation_link,
      commands::relation_unlink,
      commands::relation_list_for_object,
      commands::rollup_list,
      commands::rollup_create,
      commands::rollup_evaluate_for_object,
      commands::formula_validate,
      commands::database_list,
      commands::database_get,
      commands::database_create,
      commands::database_add_source,
      commands::database_delete,
      commands::database_view_create,
      commands::database_view_update,
      commands::database_view_delete,
      commands::database_link_to_space,
      commands::database_list_linked_in_space,
      commands::database_unlink_from_space,
      commands::database_query,
      commands::search_query,
      commands::backlinks_for_object,
      commands::favorite_list,
      commands::favorite_set,
      commands::revision_list,
      commands::revision_restore,
      commands::template_list,
      commands::template_create,
      commands::template_create_from_object,
      commands::template_instantiate,
      commands::template_delete,
      commands::habit_list,
      commands::habit_create,
      commands::habit_log,
      commands::habit_archive,
      commands::reminder_list,
      commands::reminder_create,
      commands::reminder_snooze,
      commands::reminder_dismiss,
      commands::reminder_delete,
      commands::automation_list_rules,
      commands::automation_create_rule,
      commands::automation_toggle_rule,
      commands::automation_delete_rule,
      commands::automation_list_log,
      commands::attachment_list,
      commands::attachment_add,
      commands::attachment_remove,
      commands::external_list,
      commands::external_add,
      commands::external_remove,
      commands::device_list,
      commands::device_pair,
      commands::device_revoke,
      commands::sync_log_list,
      commands::backup_create,
      commands::backup_list,
      commands::backup_verify,
      commands::integrity_report,
      commands::setting_get,
      commands::setting_set,
      commands::onboarding_status,
      commands::onboarding_complete,
      commands::lock_status,
      commands::lock_set,
      commands::lock_verify,
      commands::export_markdown,
      commands::export_json,
      commands::import_markdown_folder,
    ])
    .setup(|app| {
      core::init_directories(app.handle()).map_err(std::io::Error::other)?;
      // Phase 1 smoke requirement: the unified database must exist at startup,
      // not only after the first command invocation.
      let db = core::open_db().map_err(std::io::Error::other)?;
      db.quick_check().map_err(std::io::Error::other)?;
      // First run: create a Personal workspace + Inbox space (Phase 2).
      store::ensure_seed(db.conn()).map_err(std::io::Error::other)?;
      log::info(&format!(
        "app started; schema v{}",
        db.user_version().map_err(std::io::Error::other)?
      ));
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while running tauri application");
}
