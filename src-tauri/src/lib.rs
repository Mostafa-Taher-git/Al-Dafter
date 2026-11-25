// AL-Dafter — Rust core (Tauri 2)
// Phase 0/1: application foundation, storage, DB init (ADR-0001/0003, Part 1, 2).

pub mod commands;
pub mod core;
pub mod db;
pub mod log;

use tauri::{generate_handler, Builder, Manager};

pub fn run() {
  Builder::default()
    .invoke_handler(generate_handler![
      commands::app_status,
      commands::db_open,
      commands::db_quick_check,
    ])
    .setup(|app| {
      core::init_directories(app.handle())?;
      app.manage(core::open_db()?);
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while running tauri application");
}
