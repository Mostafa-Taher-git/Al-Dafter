// Phase 1 — Integration tests (Part 33, Part 38 step 11).
// Run: cargo test --test db_integration

use al_dafter::db::{db_path, Db};
use std::path::PathBuf;

fn temp_dir(tag: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("al-dafter-itest-{tag}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

#[test]
fn db_open_and_quick_check_ok() {
    let dir = temp_dir("open");
    let db = Db::open(db_path(&dir)).unwrap();
    assert_eq!(db.quick_check().unwrap(), "ok");
}

#[test]
fn migration_log_recorded() {
    let dir = temp_dir("mig");
    let db = Db::open(db_path(&dir)).unwrap();
    let n: i64 = db
        .conn()
        .query_row("SELECT COUNT(*) FROM migration_log", [], |r| r.get(0))
        .unwrap();
    assert!(n >= 1);
}

#[test]
fn db_is_reopenable_idempotently() {
    let dir = temp_dir("reopen");
    let _ = Db::open(db_path(&dir)).unwrap();
    let db = Db::open(db_path(&dir)).unwrap();
    assert_eq!(db.quick_check().unwrap(), "ok");
    let n: i64 = db
        .conn()
        .query_row(
            "SELECT COUNT(*) FROM migration_log WHERE name = 'schema_v2'",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(n, 1);
}
