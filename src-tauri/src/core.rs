// Phase 1 — Rust core: storage paths, logging, DB initialization.
// See docs/roadmap/phase-1.md

use std::path::PathBuf;

/// Application data directory (see docs/architecture/storage-architecture.md).
pub fn data_dir() -> Result<PathBuf, String> {
    let base = if cfg!(target_os = "windows") {
        std::env::var("APPDATA")
            .map(PathBuf::from)
            .unwrap_or_else(|_| {
                std::env::current_dir()
                    .unwrap_or_else(|_| PathBuf::from("."))
                    .join(".al-dafter-local")
            })
    } else {
        // Linux: ~/.local/share/AL-Dafter (XDG-ish, keeps data out of dotfiles).
        std::env::var("HOME")
            .map(PathBuf::from)
            .map(|h| h.join(".local/share/AL-Dafter"))
            .unwrap_or_else(|_| PathBuf::from(".al-dafter"))
    };
    std::fs::create_dir_all(&base).map_err(|e| format!("cannot create data dir: {e}"))?;
    Ok(base)
}

/// Open the unified SQLite database inside the data dir (Phase 1).
pub fn open_db() -> Result<crate::db::Db, String> {
    let dir = data_dir()?;
    let path = crate::db::db_path(&dir);
    crate::db::Db::open(path).map_err(|e| format!("db open failed: {e}"))
}

/// Initialize local storage directories (AL-Dafter runs local-first, Part 2).
pub fn init_directories(_app: &tauri::AppHandle) -> Result<(), String> {
    let dir = data_dir()?;
    for sub in ["data", "config", "logs"] {
        std::fs::create_dir_all(dir.join(sub)).map_err(|e| format!("create {sub}: {e}"))?;
    }
    Ok(())
}
