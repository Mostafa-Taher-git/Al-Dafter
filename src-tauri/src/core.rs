// Phase 1 — Rust core: storage paths, logging, DB initialization.
// See docs/roadmap/phase-1.md

use tauri::AppHandle;

/// Initialize local storage directories (AL-Dafter runs local-first).
pub fn init_directories(_app: &AppHandle) -> Result<(), String> {
  // Data directory will be created in Phase 1.
  Ok(())
}
