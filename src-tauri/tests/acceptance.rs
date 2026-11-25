// Focused acceptance tests for increment 2 data-integrity claims:
// conversion, placements, bulk selection, reminders, saved searches and facets.

use al_dafter::db::{db_path, Db};
use al_dafter::model::{CreateObjectInput, CreatePropertyInput};
use al_dafter::store;
use serde_json::json;

fn db(tag: &str) -> Db {
    let dir = std::env::temp_dir().join(format!("al-dafter-accept-{tag}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    Db::open(db_path(&dir)).unwrap()
}

fn fixture(tag: &str) -> (Db, String, String) {
    let conn = db(tag);
    let ws = store::workspaces::create(conn.conn(), "Work", "").unwrap();
    let a = store::spaces::create(conn.conn(), &ws.id, "Inbox", "").unwrap();
    let b = store::spaces::create(conn.conn(), &ws.id, "Projects", "").unwrap();
    (conn, a.id, b.id)
}

fn create(conn: &Db, space: &str, title: &str, type_name: &str) -> String {
    store::objects::create(conn.conn(), &CreateObjectInput {
        type_name: type_name.into(), title: title.into(), content: "Original body".into(),
        space_id: space.into(), folder_id: None,
    }).unwrap().object.id
}

#[test]
fn conversion_preserves_id_content_properties_and_relations() {
    let (conn, a, b) = fixture("convert");
    let id = create(&conn, &a, "Capture", "note");

    let prop = store::properties::create_definition(conn.conn(), &CreatePropertyInput {
        name: "Priority".into(), key: "priority".into(), prop_type: "number".into(),
        space_id: None, required: false, default_value: None, options: json!({}), description: String::new(),
    }).unwrap();
    store::properties::set_value(conn.conn(), &id, &prop.id, &json!(3)).unwrap();

    let rel = store::relations::create_type(conn.conn(), "relates to", "related by", "many_to_many", true, None, None, None).unwrap();
    let target = create(&conn, &b, "Target", "note");
    store::relations::link(conn.conn(), &rel.id, &id, &target, None).unwrap();

    let converted = store::objects::set_type(conn.conn(), &id, "task").unwrap();
    assert_eq!(converted.object.id, id, "Object ID must survive conversion");
    assert_eq!(converted.object.content, "Original body", "Content must survive conversion");
    assert_eq!(converted.object.type_name, "task");
    assert_eq!(store::properties::list_values_for_object(conn.conn(), &id).unwrap().len(), 1);
    assert_eq!(store::relations::list_for_object(conn.conn(), &id).unwrap().len(), 1);
    assert_eq!(store::objects::get(conn.conn(), &target).unwrap().title, "Target");
}

#[test]
fn placement_add_move_and_remove_never_duplicate_or_delete_the_object() {
    let (conn, a, b) = fixture("placements");
    let id = create(&conn, &a, "Shared", "note");
    let linked = store::placements::add(conn.conn(), &id, &b, None, Some("Alias")).unwrap();

    assert_eq!(store::objects::list_in_space(conn.conn(), &a, false).unwrap().len(), 1);
    assert_eq!(store::objects::list_in_space(conn.conn(), &b, false).unwrap().len(), 1,
        "a linked placement must not appear as a duplicate object");
    assert_eq!(conn.conn().query_row("SELECT COUNT(*) FROM objects", [], |r| r.get::<_, i64>(0)).unwrap(), 1);

    let moved = store::objects::move_home(conn.conn(), &id, &b, None).unwrap();
    let home = moved.placements.iter().find(|p| p.kind == "home").unwrap();
    assert_eq!(home.space_id, b, "move must update the intended home placement");
    assert_eq!(store::objects::list_in_space(conn.conn(), &a, false).unwrap().len(), 0);

    store::placements::remove(conn.conn(), &linked.id).unwrap();
    assert!(store::objects::get(conn.conn(), &id).is_ok(), "unlink must not delete the object");
    assert_eq!(conn.conn().query_row("SELECT COUNT(*) FROM placements WHERE object_id = ?1", [&id], |r| r.get::<_, i64>(0)).unwrap(), 1);
}

#[test]
fn bulk_operations_affect_only_selected_objects() {
    let (conn, a, _b) = fixture("bulk");
    let one = create(&conn, &a, "One", "note");
    let two = create(&conn, &a, "Two", "note");
    let three = create(&conn, &a, "Three", "note");

    let selected = [one.clone(), three.clone()];
    for id in &selected { store::objects::archive(conn.conn(), id).unwrap(); }

    assert!(store::objects::get(conn.conn(), &one).unwrap().archived_at.is_some());
    assert!(store::objects::get(conn.conn(), &three).unwrap().archived_at.is_some());
    assert!(store::objects::get(conn.conn(), &two).unwrap().archived_at.is_none(),
        "unselected objects must be untouched");

    store::objects::trash(conn.conn(), &three).unwrap();
    let restored = store::objects::restore(conn.conn(), &three).unwrap();
    assert!(restored.object.archived_at.is_some(), "restore must not clear archive state");
    assert_eq!(store::objects::list_trashed(conn.conn(), None).unwrap().len(), 0);
    assert_eq!(store::objects::get(conn.conn(), &two).unwrap().title, "Two");
}

#[test]
fn reminder_snooze_dismiss_and_saved_search_persist() {
    let (conn, _a, _b) = fixture("reminders");
    let r = store::reminders::create(conn.conn(), "Follow up", None, 9_000_000_000_000, "none").unwrap();
    store::reminders::snooze(conn.conn(), &r.id, 9_000_000_060_000).unwrap();
    assert_eq!(store::reminders::get(conn.conn(), &r.id).unwrap().snoozed_until, Some(9_000_000_060_000));
    store::reminders::dismiss(conn.conn(), &r.id).unwrap();
    assert!(store::reminders::get(conn.conn(), &r.id).unwrap().dismissed_at.is_some());

    store::system::set_setting(conn.conn(), "saved_search_daily", r#"{"query":"daily","facet":"task"}"#).unwrap();
    assert!(store::system::get_setting(conn.conn(), "saved_search_daily").unwrap()
        .unwrap().contains("\"facet\":\"task\""));
}

#[test]
fn search_facets_filter_by_type_without_link_duplicates() {
    let (conn, a, b) = fixture("search");
    let id = create(&conn, &a, "Unique needle", "note");
    create(&conn, &a, "Other", "task");
    store::placements::add(conn.conn(), &id, &b, None, None).unwrap();

    let notes = store::search::query_objects(conn.conn(), "needle", Some("note"), 20).unwrap();
    assert_eq!(notes.len(), 1);
    let tasks = store::search::query_objects(conn.conn(), "needle", Some("task"), 20).unwrap();
    assert!(tasks.is_empty(), "type facet must exclude other types");
    let all = store::search::query_objects(conn.conn(), "needle", None, 20).unwrap();
    assert_eq!(all.len(), 1, "a linked placement must not duplicate a search hit");
}
