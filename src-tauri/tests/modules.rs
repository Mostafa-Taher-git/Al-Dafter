// Integration coverage for the remaining local modules: habits, reminders,
// automation, files, devices, backup, integrity and system settings.

use al_dafter::db::{db_path, Db};
use al_dafter::model::CreateObjectInput;
use al_dafter::store;

fn db(tag: &str) -> Db {
    let dir = std::env::temp_dir().join(format!("al-dafter-modules-{tag}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    Db::open(db_path(&dir)).unwrap()
}

fn note(conn: &Db, title: &str) -> String {
    let ws = store::workspaces::create(conn.conn(), "WS", "").unwrap();
    let space = store::spaces::create(conn.conn(), &ws.id, "Inbox", "").unwrap();
    store::objects::create(conn.conn(), &CreateObjectInput {
        type_name: "note".into(), title: title.into(), content: "Body".into(),
        space_id: space.id, folder_id: None,
    }).unwrap().object.id
}

#[test]
fn habits_and_reminders_work_locally() {
    let conn = db("habit-reminder");
    let habit = store::habits::create(conn.conn(), "Read", "daily", 1, None).unwrap();
    assert_eq!(habit.today_count, 0);
    store::habits::log_today(conn.conn(), &habit.id, 1, "done").unwrap();
    assert_eq!(store::habits::get(conn.conn(), &habit.id).unwrap().today_count, 1);
    store::habits::archive(conn.conn(), &habit.id).unwrap();
    assert!(store::habits::list(conn.conn()).unwrap().is_empty());

    let reminder = store::reminders::create(conn.conn(), "Review", None, 9_000_000_000_000, "none").unwrap();
    store::reminders::snooze(conn.conn(), &reminder.id, 9_000_000_060_000).unwrap();
    assert!(store::reminders::get(conn.conn(), &reminder.id).unwrap().snoozed_until.is_some());
    store::reminders::dismiss(conn.conn(), &reminder.id).unwrap();
    assert!(store::reminders::get(conn.conn(), &reminder.id).unwrap().dismissed_at.is_some());
}

#[test]
fn automation_rule_runs_on_object_creation() {
    let conn = db("automation");
    let rule = store::automation::create_rule(
        conn.conn(), "Tag notes", "object_created", Some("note"), "add_tag", "inbox",
    ).unwrap();
    assert!(rule.enabled);
    let object_id = note(&conn, "Automation test");
    // object_create already triggers the enabled rule; no manual invocation needed.
    assert_eq!(store::automation::list_log(conn.conn()).unwrap().len(), 1);
    store::automation::toggle(conn.conn(), &rule.id, false).unwrap();
    assert_eq!(store::automation::run_for_event(conn.conn(), "object_created", &object_id, "note").unwrap(), 0);
    assert_eq!(store::automation::list_log(conn.conn()).unwrap().len(), 1);
}

#[test]
fn file_records_report_missing_paths() {
    let conn = db("files");
    let path = std::env::temp_dir().join("al-dafter-test-file.txt");
    std::fs::write(&path, "hello").unwrap();
    let attachment = store::files::add_attachment(conn.conn(), None, path.to_str().unwrap()).unwrap();
    assert_eq!(attachment.file_name, "al-dafter-test-file.txt");
    assert_eq!(store::files::list_attachments(conn.conn()).unwrap().len(), 1);
    let external = store::files::add_external(conn.conn(), None, "Missing", "/no/such/path").unwrap();
    assert!(!external.exists_on_disk);
}

#[test]
fn devices_paired_and_revoked_locally() {
    let conn = db("devices");
    let device = store::devices::pair(conn.conn(), "Laptop", "192.168.1.9:7000", "1234").unwrap();
    assert_eq!(device.device_name, "Laptop");
    assert_eq!(store::devices::list_devices(conn.conn()).unwrap().len(), 1);
    store::devices::record_sync(conn.conn(), Some(&device.id), "pending", 0, 0, "transport not implemented").unwrap();
    assert_eq!(store::devices::list_log(conn.conn()).unwrap().len(), 1);
    store::devices::revoke(conn.conn(), &device.id).unwrap();
    assert!(store::devices::list_devices(conn.conn()).unwrap().is_empty());
}

#[test]
fn integrity_report_detects_objects_without_home_without_deleting() {
    let conn = db("integrity");
    let id = note(&conn, "Integrity note");
    let report = store::integrity::report(conn.conn()).unwrap();
    assert_eq!(report.quick_check, "ok");
    assert_eq!(report.objects, 1);
    assert_eq!(report.objects_without_home, 0);
    assert!(report.healthy);

    // Insert an object without a placement (valid under foreign keys) and confirm the
    // report detects it without modifying or deleting any data.
    conn.conn().execute(
        "INSERT INTO objects (id, type_name, title, content, created_at, updated_at)
         VALUES ('no-home', 'note', 'No home', '', 1, 1)",
        [],
    ).unwrap();
    let report = store::integrity::report(conn.conn()).unwrap();
    assert_eq!(report.objects_without_home, 1);
    assert!(!report.healthy);
    assert_eq!(store::objects::get(conn.conn(), &id).unwrap().title, "Integrity note");
    assert_eq!(report.objects, 2);
}

#[test]
fn settings_onboarding_and_lock_round_trip() {
    let conn = db("system");
    assert!(!store::system::onboarding_done(conn.conn()).unwrap());
    store::system::complete_onboarding(conn.conn()).unwrap();
    assert!(store::system::onboarding_done(conn.conn()).unwrap());
    store::system::set_lock(conn.conn(), "1234").unwrap();
    assert!(store::system::lock_enabled(conn.conn()).unwrap());
    assert!(store::system::verify_lock(conn.conn(), "1234").unwrap());
    assert!(!store::system::verify_lock(conn.conn(), "9999").unwrap());
}
