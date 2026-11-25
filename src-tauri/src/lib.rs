// AL-Dafter — Rust core (Tauri 2)
// Phase 0: Application Foundation (see docs/roadmap/phase-0.md)

pub mod commands;
pub mod core;
pub mod log;

use tauri::{generate_handler, Builder, Manager};

pub fn run() {
  Builder::default()
    .invoke_handler(generate_handler![])
    .setup(|app| {
      // Initialize local storage directories (Phase 1)
      core::init_directories(app.handle())?;
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while running tauri application");
}
