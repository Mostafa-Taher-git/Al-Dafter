// Phase 1 — Tauri command handlers (docs/roadmap/phase-1.md).
// Sent via generate_handler![...] in lib.rs.

use crate::core;

/// Health/status command (Phase 1 smoke test).
#[tauri::command]
pub fn app_status() -> Result<serde_json::Value, String> {
    Ok(serde_json::json!({
        "app": "AL-Dafter",
        "phase": 1,
        "dataDir": core::data_dir()?,
    }))
}

/// Open/initialize the unified SQLite database (ADR-0003).
#[tauri::command]
pub fn db_open() -> Result<serde_json::Value, String> {
    let db = core::open_db()?;
    let version: i64 = db
        .conn()
        .query_row("SELECT COUNT(*) FROM migration_log", [], |r| r.get(0))
        .map_err(|e| e.to_string())?;
    Ok(serde_json::json!({ "ok": true, "migrationCount": version }))
}

/// Integrity check: PRAGMA quick_check (Part 37.2).
#[tauri::command]
pub fn db_quick_check() -> Result<String, String> {
    let db = core::open_db()?;
    Ok(db.quick_check().map_err(|e| e.to_string())?)
}
