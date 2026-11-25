// AL-Dafter — Rust core (Tauri 2)
// Phase 0/1: application foundation, storage, DB init (ADR-0001/0003, Part 1, 2).
// Phase 2: universal objects, workspaces, spaces, folders and placements.

pub mod commands;
pub mod core;
pub mod db;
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
      commands::object_update,
      commands::object_trash,
      commands::object_restore,
      commands::object_archive,
      commands::object_unarchive,
      commands::object_duplicate,
      commands::object_move_home,
      commands::placement_list,
      commands::placement_add,
      commands::placement_update,
      commands::placement_remove,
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
