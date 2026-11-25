// Phase 3 — Integration tests for tags, custom properties, relations,
// rollups, safe formulas, databases and linked views.

use al_dafter::db::{db_path, Db};
use al_dafter::model::{CreateObjectInput, CreatePropertyInput};
use al_dafter::store;
use std::path::PathBuf;

fn temp_db(tag: &str) -> (PathBuf, Db) {
    let dir = std::env::temp_dir().join(format!("al-dafter-p3-{tag}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let db = Db::open(db_path(&dir)).unwrap();
    (dir, db)
}

#[test]
fn end_to_end_database_properties_relations_rollups_and_formulas() {
    let (_dir, db) = temp_db("e2e");
    let ws = store::workspaces::create(db.conn(), "Main", "").unwrap();
    let s_projects = store::spaces::create(db.conn(), &ws.id, "Projects", "").unwrap();
    let s_tasks = store::spaces::create(db.conn(), &ws.id, "Tasks", "").unwrap();

    // Custom properties + formula
    let done = store::properties::create_definition(
        db.conn(),
        &CreatePropertyInput {
            name: "Done".into(),
            key: "done".into(),
            prop_type: "checkbox".into(),
            space_id: None,
            required: false,
            default_value: Some(serde_json::json!(false)),
            options: serde_json::json!({}),
            description: "".into(),
        },
    )
    .unwrap();
    let due = store::properties::create_definition(
        db.conn(),
        &CreatePropertyInput {
            name: "Due".into(),
            key: "due".into(),
            prop_type: "date".into(),
            space_id: None,
            required: false,
            default_value: None,
            options: serde_json::json!({}),
            description: "".into(),
        },
    )
    .unwrap();
    let summary = store::properties::create_definition(
        db.conn(),
        &CreatePropertyInput {
            name: "Progress Text".into(),
            key: "progress_text".into(),
            prop_type: "formula".into(),
            space_id: None,
            required: false,
            default_value: None,
            options: serde_json::json!({
                "expression": "concat(formatPercent(rollup(\"pct_done\")), \" complete\")"
            }),
            description: "".into(),
        },
    )
    .unwrap();

    // Relation + Rollup
    let rt = store::relations::create_type(
        db.conn(),
        "Tasks",
        "Project",
        "one_to_many",
        true,
        Some("project"),
        Some("task"),
        None,
    )
    .unwrap();
    let _pct = store::rollups::create(
        db.conn(),
        "Percent Done",
        "pct_done",
        Some("project"),
        &rt.id,
        Some(&done.id),
        "percent_checked",
        None,
    )
    .unwrap();

    // Objects & tags
    let project = store::objects::create(
        db.conn(),
        &CreateObjectInput {
            type_name: "project".into(),
            title: "Website Redesign".into(),
            content: "".into(),
            space_id: s_projects.id.clone(),
            folder_id: None,
        },
    )
    .unwrap();
    let t1 = store::objects::create(
        db.conn(),
        &CreateObjectInput {
            type_name: "task".into(),
            title: "Design tokens".into(),
            content: "".into(),
            space_id: s_tasks.id.clone(),
            folder_id: None,
        },
    )
    .unwrap();
    let t2 = store::objects::create(
        db.conn(),
        &CreateObjectInput {
            type_name: "task".into(),
            title: "Ship CSS".into(),
            content: "".into(),
            space_id: s_tasks.id.clone(),
            folder_id: None,
        },
    )
    .unwrap();

    store::properties::set_value(db.conn(), &t1.object.id, &done.id, &serde_json::json!(true)).unwrap();
    store::properties::set_value(db.conn(), &t2.object.id, &done.id, &serde_json::json!(false)).unwrap();
    store::properties::set_value(db.conn(), &project.object.id, &due.id, &serde_json::json!("2026-12-01")).unwrap();
    store::relations::link(db.conn(), &rt.id, &project.object.id, &t1.object.id, None).unwrap();
    store::relations::link(db.conn(), &rt.id, &project.object.id, &t2.object.id, None).unwrap();

    let tag = store::tags::create(db.conn(), "Q4", Some("#2563eb"), None).unwrap();
    store::tags::attach_to_object(db.conn(), &project.object.id, &tag.id).unwrap();

    // Database + Linked view
    let db_detail = store::databases::create(
        db.conn(),
        "Projects",
        "Active projects",
        "global",
        None,
        "type",
        Some("project"),
    )
    .unwrap();
    let res = store::databases::query(db.conn(), &db_detail.database.id, None, false).unwrap();
    assert_eq!(res.rows.len(), 1);
    assert_eq!(res.rows[0].rollups.get("pct_done"), Some(&serde_json::json!(50.0)));
    assert_eq!(
        res.rows[0].formulas.get(&summary.key),
        Some(&serde_json::json!("50% complete"))
    );
    assert_eq!(res.rows[0].tags.len(), 1);

    store::databases::link_to_space(
        db.conn(),
        &s_tasks.id,
        &db_detail.database.id,
        Some(&db_detail.views[0].id),
        Some("Linked Projects"),
    )
    .unwrap();
    assert_eq!(
        store::databases::list_linked_in_space(db.conn(), &s_tasks.id)
            .unwrap()
            .len(),
        1
    );
    assert_eq!(db.quick_check().unwrap(), "ok");
}
