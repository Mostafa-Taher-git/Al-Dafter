// Phase 11/26 — Local settings, onboarding state and app lock (no accounts).

use super::{RepoError, RepoResult};
use rusqlite::{params, Connection, OptionalExtension};

pub fn get_setting(conn: &Connection, key: &str) -> RepoResult<Option<String>> {
    conn.query_row("SELECT value FROM settings WHERE key = ?1", [key], |r| r.get(0))
        .optional().map_err(RepoError::from)
}

pub fn set_setting(conn: &Connection, key: &str, value: &str) -> RepoResult<()> {
    conn.execute(
        "INSERT INTO settings (key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )?;
    Ok(())
}

pub fn onboarding_done(conn: &Connection) -> RepoResult<bool> {
    Ok(get_setting(conn, "onboarding_done")?.as_deref() == Some("true"))
}

pub fn complete_onboarding(conn: &Connection) -> RepoResult<()> {
    set_setting(conn, "onboarding_done", "true")
}

fn hash(input: &str) -> String {
    let mut h: u64 = 0xcbf29ce484222325;
    for b in input.bytes() { h ^= b as u64; h = h.wrapping_mul(0x100000001b3); }
    format!("{h:016x}")
}

pub fn set_lock(conn: &Connection, pin: &str) -> RepoResult<()> {
    if pin.len() < 4 { return Err(RepoError::Validation("PIN must be at least 4 characters".into())); }
    set_setting(conn, "lock_hash", &hash(pin))
}

pub fn verify_lock(conn: &Connection, pin: &str) -> RepoResult<bool> {
    Ok(get_setting(conn, "lock_hash")?.as_deref() == Some(&hash(pin)))
}

pub fn lock_enabled(conn: &Connection) -> RepoResult<bool> {
    Ok(get_setting(conn, "lock_hash")?.is_some())
}
