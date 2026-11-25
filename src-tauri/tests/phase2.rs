// Phase 2 — Integration tests for workspaces, spaces, folders, objects and
// placements (WS-001, WS-002, OBJ-001, OBJ-002). Run: cargo test --test phase2

use al_dafter::db::{db_path, Db};
use al_dafter::model::CreateObjectInput;
use al_dafter::store;
use std::path::PathBuf;

fn temp_db(tag: &str) -> (PathBuf, Db) {
    let dir = std::env::temp_dir().join(format!("al-dafter-p2-{tag}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let db = Db::open(db_path(&dir)).unwrap();
    (dir, db)
}

fn note(space_id: &str, title: &str) -> CreateObjectInput {
    CreateObjectInput {
        type_name: "note".into(),
        title: title.into(),
        content: "# Body".into(),
        space_id: space_id.into(),
        folder_id: None,
    }
}

#[test]
fn first_run_seed_is_idempotent() {
    let (_dir, db) = temp_db("seed");
    store::ensure_seed(db.conn()).unwrap();
    store::ensure_seed(db.conn()).unwrap();

    let workspaces = store::workspaces::list(db.conn()).unwrap();
    assert_eq!(workspaces.len(), 1);
    assert_eq!(workspaces[0].name, "Personal");
    let spaces = store::spaces::list(db.conn(), &workspaces[0].id).unwrap();
    assert_eq!(spaces.len(), 1);
    assert_eq!(spaces[0].name, "Inbox");
    assert_eq!(db.quick_check().unwrap(), "ok");
}

#[test]
fn object_lifecycle_across_spaces_keeps_one_identity() {
    let (_dir, db) = temp_db("lifecycle");
    let ws = store::workspaces::create(db.conn(), "Work", "Job").unwrap();
    let inbox = store::spaces::create(db.conn(), &ws.id, "Inbox", "").unwrap();
    let projects = store::spaces::create(db.conn(), &ws.id, "Projects", "").unwrap();
    let folder = store::folders::create(db.conn(), &projects.id, None, "2026").unwrap();

    let created = store::objects::create(db.conn(), &note(&inbox.id, "Spec")).unwrap();
    let object_id = created.object.id.clone();
    assert_eq!(created.placements.len(), 1);
    assert_eq!(created.placements[0].kind, "home");

    // Link the same object into Projects (no duplicate record).
    let linked = store::placements::add(
        db.conn(),
        &object_id,
        &projects.id,
        Some(&folder.id),
        Some("Project spec"),
    )
    .unwrap();
    assert_eq!(linked.kind, "linked");
    assert_eq!(
        store::objects::list_in_space(db.conn(), &inbox.id, false)
            .unwrap()
            .len(),
        1
    );
    let in_projects = store::objects::list_in_space(db.conn(), &projects.id, false).unwrap();
    assert_eq!(in_projects.len(), 1);
    assert_eq!(in_projects[0].object.id, object_id);
    assert_eq!(in_projects[0].alias.as_deref(), Some("Project spec"));

    // Move home to Projects; the linked placement remains independent.
    let moved = store::objects::move_home(db.conn(), &object_id, &projects.id, Some(&folder.id))
        .unwrap();
    assert_eq!(moved.placements.len(), 2);
    assert_eq!(moved.placements[0].kind, "home");
    assert_eq!(moved.placements[0].space_id, projects.id);
    assert!(store::objects::list_in_space(db.conn(), &inbox.id, false)
        .unwrap()
        .is_empty());

    // Removing the linked placement never deletes the object.
    store::placements::remove(db.conn(), &linked.id).unwrap();
    assert!(store::objects::get(db.conn(), &object_id).is_ok());

    // Trash + restore round-trip.
    store::objects::trash(db.conn(), &object_id).unwrap();
    assert!(store::objects::get(db.conn(), &object_id).is_err());
    store::objects::restore(db.conn(), &object_id).unwrap();
    let restored = store::objects::detail(db.conn(), &object_id).unwrap();
    assert_eq!(restored.placements.len(), 1);
    assert_eq!(restored.placements[0].kind, "home");
    assert_eq!(db.quick_check().unwrap(), "ok");
}

#[test]
fn database_enforces_single_home_placement() {
    let (_dir, db) = temp_db("home-invariant");
    let ws = store::workspaces::create(db.conn(), "WS", "").unwrap();
    let space = store::spaces::create(db.conn(), &ws.id, "Inbox", "").unwrap();
    let created = store::objects::create(db.conn(), &note(&space.id, "One home")).unwrap();
    let second_home = rusqlite::params![
        uuid::Uuid::new_v4().to_string(),
        created.object.id,
        space.id,
        1_000_i64,
        1_000_i64
    ];
    let result = db.conn().execute(
        "INSERT INTO placements \
         (id, object_id, space_id, kind, position, visible, created_at, updated_at) \
         VALUES (?1, ?2, ?3, 'home', 9, 1, ?4, ?5)",
        second_home,
    );
    assert!(result.is_err(), "a second home placement must be rejected");
}
