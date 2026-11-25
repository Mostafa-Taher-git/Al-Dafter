// Daily-use wiring tests: FTS search, wiki backlinks, favorites, revisions
// and templates. These modules exist in src-tauri/src/store but must also be
// connected to object writes and exposed via Tauri commands (search_query,
// favorite_set, revision_restore, template_instantiate, ...).

use al_dafter::db::{db_path, Db};
use al_dafter::model::CreateObjectInput;
use al_dafter::store;

fn db(tag: &str) -> Db {
    let dir = std::env::temp_dir().join(format!("al-dafter-daily-{tag}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    Db::open(db_path(&dir)).unwrap()
}

fn fixture(tag: &str) -> (Db, String) {
    let conn = db(tag);
    let ws = store::workspaces::create(conn.conn(), "WS", "").unwrap();
    let space = store::spaces::create(conn.conn(), &ws.id, "Inbox", "").unwrap();
    (conn, space.id)
}

fn note(space: &str, title: &str, content: &str) -> CreateObjectInput {
    CreateObjectInput {
        type_name: "note".into(),
        title: title.into(),
        content: content.into(),
        space_id: space.into(),
        folder_id: None,
    }
}

#[test]
fn search_tracks_create_edit_trash_and_restore() {
    let (conn, space) = fixture("search");
    let obj = store::objects::create(
        conn.conn(),
        &note(&space, "Momentum", "Compile the roadmap for databases"),
    )
    .unwrap();

    let hits = store::search::query_objects(conn.conn(), "roadmap", None, 10).unwrap();
    assert_eq!(hits.len(), 1);
    assert_eq!(hits[0].object.id, obj.object.id);
    assert_eq!(hits[0].home_space_name.as_deref(), Some("Inbox"));

    store::objects::update(
        conn.conn(),
        &obj.object.id,
        None,
        Some("Replace the text with completely different content"),
    )
    .unwrap();
    assert!(store::search::query_objects(conn.conn(), "roadmap", None, 10)
        .unwrap()
        .is_empty());
    assert_eq!(
        store::search::query_objects(conn.conn(), "different", None, 10)
            .unwrap()
            .len(),
        1
    );

    store::objects::trash(conn.conn(), &obj.object.id).unwrap();
    assert!(store::search::query_objects(conn.conn(), "different", None, 10)
        .unwrap()
        .is_empty());
    store::objects::restore(conn.conn(), &obj.object.id).unwrap();
    assert_eq!(
        store::search::query_objects(conn.conn(), "different", None, 10)
            .unwrap()
            .len(),
        1
    );
}

#[test]
fn wiki_backlinks_resolve_by_title() {
    let (conn, space) = fixture("backlinks");
    let target = store::objects::create(conn.conn(), &note(&space, "Maple", "Target note")).unwrap();
    let source = store::objects::create(
        conn.conn(),
        &note(&space, "Journal", "Read [[Maple|the maple note]] today"),
    )
    .unwrap();

    let backlinks = store::search::backlinks_for_object(conn.conn(), &target.object.id).unwrap();
    assert_eq!(backlinks.len(), 1);
    assert_eq!(backlinks[0].source_object_id, source.object.id);
    assert_eq!(backlinks[0].source_title, "Journal");
}

#[test]
fn favorites_round_trip() {
    let (conn, space) = fixture("favorites");
    let a = store::objects::create(conn.conn(), &note(&space, "A", "")).unwrap();
    let b = store::objects::create(conn.conn(), &note(&space, "B", "")).unwrap();

    assert!(store::favorites::list_favorites(conn.conn()).unwrap().is_empty());
    assert!(store::favorites::set_favorite(conn.conn(), &a.object.id, true).unwrap());
    assert!(store::favorites::set_favorite(conn.conn(), &b.object.id, true).unwrap());
    let favorites = store::favorites::list_favorites(conn.conn()).unwrap();
    assert_eq!(favorites.len(), 2);
    assert!(favorites.iter().any(|f| f.object.id == a.object.id));

    store::favorites::set_favorite(conn.conn(), &a.object.id, false).unwrap();
    let favorites = store::favorites::list_favorites(conn.conn()).unwrap();
    assert_eq!(favorites.len(), 1);
    assert_eq!(favorites[0].object.id, b.object.id);
}

#[test]
fn revisions_undo_an_edit() {
    let (conn, space) = fixture("revisions");
    let obj = store::objects::create(conn.conn(), &note(&space, "Draft", "Original body")).unwrap();
    store::objects::update(
        conn.conn(),
        &obj.object.id,
        Some("Renamed"),
        Some("Edited body"),
    )
    .unwrap();

    let revisions = store::revisions::list_for_object(conn.conn(), &obj.object.id).unwrap();
    assert_eq!(revisions.len(), 1);
    assert_eq!(revisions[0].title, "Draft");
    assert_eq!(revisions[0].content, "Original body");

    let restored = store::revisions::restore(conn.conn(), &revisions[0].id).unwrap();
    assert_eq!(restored.object.title, "Draft");
    assert_eq!(restored.object.content, "Original body");
    assert_eq!(conn.quick_check().unwrap(), "ok");
}

#[test]
fn templates_instantiate_a_new_object() {
    let (conn, space) = fixture("templates");
    let tpl = store::templates::create(
        conn.conn(),
        "Meeting",
        "note",
        "Meeting notes",
        "## Attendees\n\n## Decisions",
    )
    .unwrap();

    let created = store::templates::instantiate(
        conn.conn(),
        &tpl.id,
        &space,
        None,
        Some("Weekly sync"),
    )
    .unwrap();
    assert_eq!(created.object.title, "Weekly sync");
    assert_eq!(created.object.content, "## Attendees\n\n## Decisions");
    assert_eq!(created.object.type_name, "note");
    assert_eq!(created.placements.len(), 1);

    let all = store::templates::list(conn.conn()).unwrap();
    assert_eq!(all.len(), 1);
    store::templates::delete(conn.conn(), &tpl.id).unwrap();
    assert!(store::templates::list(conn.conn()).unwrap().is_empty());
}
