// Phase 1/2 — Minimal local logging (no network, no telemetry).
// Writes to <data-dir>/logs/app.log; failures never break a command.

use std::io::Write;

use crate::store::now_ms;

pub fn info(message: &str) {
    let Ok(dir) = crate::core::data_dir() else {
        return;
    };
    let logs = dir.join("logs");
    if std::fs::create_dir_all(&logs).is_err() {
        return;
    }
    let line = format!("[{}] INFO {message}\n", now_ms());
    if let Ok(mut file) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(logs.join("app.log"))
    {
        let _ = file.write_all(line.as_bytes());
    }
}
