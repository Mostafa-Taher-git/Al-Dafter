// Phase 3 — Relation Rollups (Part 8.3): compute counts, progress percentages,
// sums, averages, min/max, and value lists across active related objects.

use super::{new_id, now_ms, trimmed, RepoError, RepoResult};
use crate::model::{RelationRollup, RollupValue};
use rusqlite::{params, Connection, OptionalExtension, Row};

pub const SUPPORTED_AGGREGATIONS: &[&str] = &[
    "count",
    "count_checked",
    "count_unchecked",
    "percent_checked",
    "sum",
    "avg",
    "min",
    "max",
    "values",
];

fn map_rollup(row: &Row<'_>) -> rusqlite::Result<RelationRollup> {
    Ok(RelationRollup {
        id: row.get(0)?,
        name: row.get(1)?,
        key: row.get(2)?,
        owner_type_name: row.get(3)?,
        relation_type_id: row.get(4)?,
        target_property_id: row.get(5)?,
        aggregation: row.get(6)?,
        space_id: row.get(7)?,
        created_at: row.get(8)?,
        updated_at: row.get(9)?,
    })
}

const COLS: &str = "id, name, key, owner_type_name, relation_type_id, target_property_id, aggregation, space_id, created_at, updated_at";

pub fn get(conn: &Connection, id: &str) -> RepoResult<RelationRollup> {
    conn.query_row(
        &format!("SELECT {COLS} FROM relation_rollups WHERE id = ?1"),
        [id],
        map_rollup,
    )
    .optional()?
    .ok_or_else(|| RepoError::NotFound(format!("rollup {id}")))
}

pub fn list(conn: &Connection, space_id: Option<&str>) -> RepoResult<Vec<RelationRollup>> {
    if let Some(sid) = space_id {
        super::spaces::get(conn, sid)?;
        let mut stmt = conn.prepare(&format!(
            "SELECT {COLS} FROM relation_rollups
             WHERE space_id IS NULL OR space_id = ?1
             ORDER BY name COLLATE NOCASE ASC"
        ))?;
        let rows = stmt.query_map([sid], map_rollup)?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    } else {
        let mut stmt = conn.prepare(&format!(
            "SELECT {COLS} FROM relation_rollups ORDER BY name COLLATE NOCASE ASC"
        ))?;
        let rows = stmt.query_map([], map_rollup)?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    }
}

pub fn create(
    conn: &Connection,
    name: &str,
    key: &str,
    owner_type_name: Option<&str>,
    relation_type_id: &str,
    target_property_id: Option<&str>,
    aggregation: &str,
    space_id: Option<&str>,
) -> RepoResult<RelationRollup> {
    let name = trimmed(name, "rollup name")?;
    let key = key.trim().to_ascii_lowercase();
    if key.len() < 2 || !key.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_') {
        return Err(RepoError::Validation(
            "rollup key must be >= 2 chars (lowercase letters, digits, _)".into(),
        ));
    }
    let agg = aggregation.trim().to_ascii_lowercase();
    if !SUPPORTED_AGGREGATIONS.contains(&agg.as_str()) {
        return Err(RepoError::Validation(format!(
            "unsupported aggregation '{agg}'"
        )));
    }
    super::relations::get_type(conn, relation_type_id)?;
    if let Some(ot) = owner_type_name {
        super::types::ensure_exists(conn, &ot.trim().to_ascii_lowercase())?;
    }
    if let Some(pid) = target_property_id {
        super::properties::get_definition(conn, pid)?;
    }
    if let Some(sid) = space_id {
        super::spaces::get(conn, sid)?;
    }
    let dup: i64 = conn.query_row(
        "SELECT COUNT(*) FROM relation_rollups
         WHERE COALESCE(space_id, '') = COALESCE(?1, '') AND LOWER(key) = LOWER(?2)",
        params![space_id, key],
        |r| r.get(0),
    )?;
    if dup > 0 {
        return Err(RepoError::Conflict(format!(
            "rollup key '{key}' already exists in this scope"
        )));
    }

    let id = new_id();
    let now = now_ms();
    conn.execute(
        "INSERT INTO relation_rollups
         (id, name, key, owner_type_name, relation_type_id, target_property_id, aggregation, space_id, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9)",
        params![
            id,
            name,
            key,
            owner_type_name.map(|s| s.trim().to_ascii_lowercase()),
            relation_type_id,
            target_property_id,
            agg,
            space_id,
            now
        ],
    )?;
    get(conn, &id)
}

pub fn evaluate_for_object(
    conn: &Connection,
    rollup: &RelationRollup,
    object_id: &str,
) -> RepoResult<serde_json::Value> {
    // Gather active related object IDs for this relation type (outgoing first, plus bidirectional incoming).
    let mut stmt = conn.prepare(
        "SELECT o.id FROM object_relations r
         JOIN objects o ON o.id = r.target_object_id AND o.deleted_at IS NULL
         WHERE r.relation_type_id = ?1 AND r.source_object_id = ?2
         UNION
         SELECT o.id FROM object_relations r
         JOIN relation_types rt ON rt.id = r.relation_type_id AND rt.bidirectional = 1
         JOIN objects o ON o.id = r.source_object_id AND o.deleted_at IS NULL
         WHERE r.relation_type_id = ?1 AND r.target_object_id = ?2",
    )?;
    let related_ids: Vec<String> = stmt
        .query_map(params![rollup.relation_type_id, object_id], |r| r.get(0))?
        .collect::<Result<Vec<_>, _>>()?;

    if rollup.aggregation == "count" {
        return Ok(serde_json::json!(related_ids.len()));
    }
    if related_ids.is_empty() {
        return Ok(match rollup.aggregation.as_str() {
            "count_checked" | "count_unchecked" | "percent_checked" | "sum" => serde_json::json!(0),
            "values" => serde_json::json!([]),
            _ => serde_json::Value::Null,
        });
    }

    let Some(prop_id) = rollup.target_property_id.as_deref() else {
        return Ok(serde_json::json!(related_ids.len()));
    };

    let mut checked = 0usize;
    let mut unchecked = 0usize;
    let mut nums: Vec<f64> = Vec::new();
    let mut texts: Vec<serde_json::Value> = Vec::new();

    for rid in &related_ids {
        let row: Option<(String, Option<String>, Option<f64>)> = conn
            .query_row(
                "SELECT value_json, text_value, num_value FROM property_values
                 WHERE object_id = ?1 AND property_id = ?2",
                params![rid, prop_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()?;
        if let Some((raw, text, num)) = row {
            let parsed: serde_json::Value =
                serde_json::from_str(&raw).unwrap_or(serde_json::Value::Null);
            let is_done = match &parsed {
                serde_json::Value::Bool(b) => *b,
                serde_json::Value::String(s) => {
                    let l = s.trim().to_ascii_lowercase();
                    l == "done" || l == "completed" || l == "true"
                }
                _ => num.is_some_and(|n| n > 0.0),
            };
            if is_done {
                checked += 1;
            } else {
                unchecked += 1;
            }
            if let Some(n) = num {
                nums.push(n);
            }
            if let Some(t) = text {
                texts.push(serde_json::Value::String(t));
            } else if !parsed.is_null() {
                texts.push(parsed);
            }
        } else {
            unchecked += 1;
        }
    }

    let total = related_ids.len();
    Ok(match rollup.aggregation.as_str() {
        "count_checked" => serde_json::json!(checked),
        "count_unchecked" => serde_json::json!(unchecked),
        "percent_checked" => {
            let pct = ((checked as f64) / (total as f64) * 100.0).round();
            serde_json::json!(pct)
        }
        "sum" => serde_json::json!(nums.iter().sum::<f64>()),
        "avg" => {
            if nums.is_empty() {
                serde_json::Value::Null
            } else {
                serde_json::json!(nums.iter().sum::<f64>() / (nums.len() as f64))
            }
        }
        "min" => nums
            .into_iter()
            .reduce(f64::min)
            .map(|v| serde_json::json!(v))
            .unwrap_or(serde_json::Value::Null),
        "max" => nums
            .into_iter()
            .reduce(f64::max)
            .map(|v| serde_json::json!(v))
            .unwrap_or(serde_json::Value::Null),
        "values" => serde_json::Value::Array(texts),
        _ => serde_json::Value::Null,
    })
}

pub fn evaluate_all_for_object(
    conn: &Connection,
    object_id: &str,
) -> RepoResult<Vec<RollupValue>> {
    let obj = super::objects::get(conn, object_id)?;
    let all = list(conn, None)?;
    let mut out = Vec::new();
    for r in all {
        if let Some(owner) = r.owner_type_name.as_deref() {
            if owner != obj.type_name {
                continue;
            }
        }
        let val = evaluate_for_object(conn, &r, object_id)?;
        out.push(RollupValue {
            rollup_id: r.id,
            key: r.key,
            value: val,
        });
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{CreateObjectInput, CreatePropertyInput};
    use crate::store::test_support::temp_db;

    #[test]
    fn computes_project_progress_and_counts_from_related_tasks() {
        let (_dir, db) = temp_db("rollups");
        let ws = super::super::workspaces::create(db.conn(), "WS", "").unwrap();
        let space = super::super::spaces::create(db.conn(), &ws.id, "Work", "").unwrap();

        let project = super::super::objects::create(
            db.conn(),
            &CreateObjectInput {
                type_name: "project".into(),
                title: "Launch".into(),
                content: "".into(),
                space_id: space.id.clone(),
                folder_id: None,
            },
        )
        .unwrap();

        let done_prop = super::super::properties::create_definition(
            db.conn(),
            &CreatePropertyInput {
                name: "Done".into(),
                key: "done".into(),
                prop_type: "checkbox".into(),
                space_id: None,
                required: false,
                default_value: None,
                options: serde_json::json!({}),
                description: "".into(),
            },
        )
        .unwrap();

        let rt = super::super::relations::create_type(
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

        for (i, is_done) in [true, true, false, false].into_iter().enumerate() {
            let t = super::super::objects::create(
                db.conn(),
                &CreateObjectInput {
                    type_name: "task".into(),
                    title: format!("Task {i}"),
                    content: "".into(),
                    space_id: space.id.clone(),
                    folder_id: None,
                },
            )
            .unwrap();
            super::super::properties::set_value(
                db.conn(),
                &t.object.id,
                &done_prop.id,
                &serde_json::json!(is_done),
            )
            .unwrap();
            super::super::relations::link(db.conn(), &rt.id, &project.object.id, &t.object.id, None)
                .unwrap();
        }

        let count_r = create(
            db.conn(),
            "Task Count",
            "task_count",
            Some("project"),
            &rt.id,
            None,
            "count",
            None,
        )
        .unwrap();
        let done_r = create(
            db.conn(),
            "Completed Tasks",
            "completed_tasks",
            Some("project"),
            &rt.id,
            Some(&done_prop.id),
            "count_checked",
            None,
        )
        .unwrap();
        let pct_r = create(
            db.conn(),
            "Progress",
            "progress",
            Some("project"),
            &rt.id,
            Some(&done_prop.id),
            "percent_checked",
            None,
        )
        .unwrap();

        assert_eq!(
            evaluate_for_object(db.conn(), &count_r, &project.object.id).unwrap(),
            serde_json::json!(4)
        );
        assert_eq!(
            evaluate_for_object(db.conn(), &done_r, &project.object.id).unwrap(),
            serde_json::json!(2)
        );
        assert_eq!(
            evaluate_for_object(db.conn(), &pct_r, &project.object.id).unwrap(),
            serde_json::json!(50.0)
        );
    }
}
