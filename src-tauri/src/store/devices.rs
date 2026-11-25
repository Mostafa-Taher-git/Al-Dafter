// Phase 9 — Local trusted-device registry and manual sync log.
// NO network transport is implemented: pairing records are local intent only.

use super::{new_id, now_ms, trimmed, RepoError, RepoResult};
use crate::model::{SyncLogItem, TrustedDevice};
use rusqlite::{params, Connection, Row};

fn map_device(row: &Row<'_>) -> rusqlite::Result<TrustedDevice> {
    Ok(TrustedDevice {
        id: row.get(0)?, device_name: row.get(1)?, endpoint: row.get(2)?,
        last_synced_at: row.get(4)?, created_at: row.get(5)?,
    })
}

fn map_log(row: &Row<'_>) -> rusqlite::Result<SyncLogItem> {
    Ok(SyncLogItem {
        id: row.get(0)?, peer_id: row.get(1)?, direction: row.get(2)?,
        status: row.get(3)?, items_transferred: row.get(4)?, conflicts: row.get(5)?,
        details: row.get(6)?, created_at: row.get(7)?,
    })
}

pub fn list_devices(conn: &Connection) -> RepoResult<Vec<TrustedDevice>> {
    let mut stmt = conn.prepare("SELECT id, device_name, endpoint, pair_code_hash, last_synced_at, created_at FROM trusted_devices ORDER BY created_at DESC")?;
    let rows = stmt.query_map([], map_device)?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

/// Register a peer locally. `pair_code` is hashed in-process and never stored in plain text.
pub fn pair(conn: &Connection, name: &str, endpoint: &str, pair_code: &str) -> RepoResult<TrustedDevice> {
    let name = trimmed(name, "device name")?;
    let endpoint = trimmed(endpoint, "endpoint")?;
    let hash = simple_hash(pair_code);
    let id = new_id();
    conn.execute(
        "INSERT INTO trusted_devices (id, device_name, endpoint, pair_code_hash, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![id, name, endpoint, hash, now_ms()],
    )?;
    let mut stmt = conn.prepare("SELECT id, device_name, endpoint, pair_code_hash, last_synced_at, created_at FROM trusted_devices WHERE id = ?1")?;
    stmt.query_row([&id], map_device).map_err(RepoError::from)
}

fn simple_hash(input: &str) -> String {
    // FNV-1a 64-bit: adequate for a local pairing intent record, not a password store.
    let mut hash: u64 = 0xcbf29ce484222325;
    for byte in input.bytes() {
        hash ^= byte as u64;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    format!("{hash:016x}")
}

pub fn revoke(conn: &Connection, id: &str) -> RepoResult<()> {
    let changed = conn.execute("DELETE FROM trusted_devices WHERE id = ?1", [id])?;
    if changed == 0 { return Err(RepoError::NotFound(format!("device {id}"))); }
    Ok(())
}

pub fn list_log(conn: &Connection) -> RepoResult<Vec<SyncLogItem>> {
    let mut stmt = conn.prepare("SELECT id, peer_id, direction, status, items_transferred, conflicts, details, created_at FROM sync_log ORDER BY created_at DESC LIMIT 100")?;
    let rows = stmt.query_map([], map_log)?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

pub fn record_sync(conn: &Connection, peer_id: Option<&str>, status: &str, items: i64, conflicts: i64, details: &str) -> RepoResult<SyncLogItem> {
    let id = new_id();
    conn.execute(
        "INSERT INTO sync_log (id, peer_id, direction, status, items_transferred, conflicts, details, created_at)
         VALUES (?1, ?2, 'manual', ?3, ?4, ?5, ?6, ?7)",
        params![id, peer_id, status, items, conflicts, details, now_ms()],
    )?;
    let mut stmt = conn.prepare("SELECT id, peer_id, direction, status, items_transferred, conflicts, details, created_at FROM sync_log WHERE id = ?1")?;
    stmt.query_row([&id], map_log).map_err(RepoError::from)
}
