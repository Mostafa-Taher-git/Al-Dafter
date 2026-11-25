// Phase 3 — Reusable Custom Properties & Typed Validation (Part 8.2, 9).

use super::{new_id, now_ms, trimmed, RepoError, RepoResult};
use crate::model::{CreatePropertyInput, PropertyDefinition, PropertyValueRecord};
use rusqlite::{params, Connection, OptionalExtension, Row};

pub const SUPPORTED_PROP_TYPES: &[&str] = &[
    "text",
    "rich_text",
    "number",
    "currency",
    "date",
    "date_range",
    "checkbox",
    "select",
    "multi_select",
    "url",
    "email",
    "file",
    "relation",
    "rating",
    "formula",
    "created_at",
    "modified_at",
];

fn map_def(row: &Row<'_>) -> rusqlite::Result<PropertyDefinition> {
    let default_raw: Option<String> = row.get(6)?;
    let options_raw: String = row.get(7)?;
    Ok(PropertyDefinition {
        id: row.get(0)?,
        name: row.get(1)?,
        key: row.get(2)?,
        prop_type: row.get(3)?,
        space_id: row.get(4)?,
        required: row.get::<_, i64>(5)? != 0,
        default_value: default_raw.and_then(|s| serde_json::from_str(&s).ok()),
        options: serde_json::from_str(&options_raw).unwrap_or_else(|_| serde_json::json!({})),
        description: row.get(8)?,
        created_at: row.get(9)?,
        updated_at: row.get(10)?,
    })
}

const DEF_COLS: &str = "id, name, key, prop_type, space_id, required, default_value, options_json, description, created_at, updated_at";

fn validate_key(key: &str) -> RepoResult<String> {
    let k = key.trim().to_ascii_lowercase();
    let valid = k.len() >= 2
        && k.len() <= 40
        && k.chars().next().is_some_and(|c| c.is_ascii_lowercase())
        && k.chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_');
    if !valid {
        return Err(RepoError::Validation(
            "property key must be 2-40 chars: lowercase letters, digits, or _".into(),
        ));
    }
    Ok(k)
}

fn validate_prop_type(prop_type: &str) -> RepoResult<String> {
    let pt = prop_type.trim().to_ascii_lowercase();
    if !SUPPORTED_PROP_TYPES.contains(&pt.as_str()) {
        return Err(RepoError::Validation(format!(
            "unsupported property type '{pt}'"
        )));
    }
    Ok(pt)
}

pub fn get_definition(conn: &Connection, id: &str) -> RepoResult<PropertyDefinition> {
    conn.query_row(
        &format!("SELECT {DEF_COLS} FROM property_definitions WHERE id = ?1"),
        [id],
        map_def,
    )
    .optional()?
    .ok_or_else(|| RepoError::NotFound(format!("property definition {id}")))
}

pub fn list_definitions(conn: &Connection, space_id: Option<&str>) -> RepoResult<Vec<PropertyDefinition>> {
    if let Some(sid) = space_id {
        super::spaces::get(conn, sid)?;
        let mut stmt = conn.prepare(&format!(
            "SELECT {DEF_COLS} FROM property_definitions
             WHERE space_id IS NULL OR space_id = ?1
             ORDER BY (space_id IS NOT NULL) ASC, name COLLATE NOCASE ASC"
        ))?;
        let rows = stmt.query_map([sid], map_def)?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    } else {
        let mut stmt = conn.prepare(&format!(
            "SELECT {DEF_COLS} FROM property_definitions
             ORDER BY (space_id IS NOT NULL) ASC, name COLLATE NOCASE ASC"
        ))?;
        let rows = stmt.query_map([], map_def)?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    }
}

pub fn create_definition(conn: &Connection, input: &CreatePropertyInput) -> RepoResult<PropertyDefinition> {
    let name = trimmed(&input.name, "property name")?;
    let key = validate_key(&input.key)?;
    let prop_type = validate_prop_type(&input.prop_type)?;
    if let Some(sid) = input.space_id.as_deref() {
        super::spaces::get(conn, sid)?;
    }
    let dup: i64 = conn.query_row(
        "SELECT COUNT(*) FROM property_definitions
         WHERE COALESCE(space_id, '') = COALESCE(?1, '') AND LOWER(key) = LOWER(?2)",
        params![input.space_id, key],
        |r| r.get(0),
    )?;
    if dup > 0 {
        return Err(RepoError::Conflict(format!(
            "property key '{key}' already exists in this scope"
        )));
    }
    if prop_type == "formula" {
        let expr = input
            .options
            .get("expression")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        crate::formula::validate_formula(expr).map_err(RepoError::Validation)?;
    }

    let id = new_id();
    let now = now_ms();
    let default_str = input
        .default_value
        .as_ref()
        .filter(|v| !v.is_null())
        .map(serde_json::to_string)
        .transpose()
        .map_err(|e| RepoError::Validation(e.to_string()))?;
    let options_str = serde_json::to_string(&input.options)
        .map_err(|e| RepoError::Validation(e.to_string()))?;

    conn.execute(
        "INSERT INTO property_definitions
         (id, name, key, prop_type, space_id, required, default_value, options_json, description, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10)",
        params![
            id,
            name,
            key,
            prop_type,
            input.space_id,
            if input.required { 1i64 } else { 0i64 },
            default_str,
            options_str,
            input.description.trim(),
            now
        ],
    )?;
    get_definition(conn, &id)
}

pub fn update_definition(
    conn: &Connection,
    id: &str,
    name: Option<&str>,
    required: Option<bool>,
    options: Option<&serde_json::Value>,
    description: Option<&str>,
) -> RepoResult<PropertyDefinition> {
    let existing = get_definition(conn, id)?;
    let now = now_ms();
    let new_name = match name {
        Some(n) => trimmed(n, "property name")?,
        None => existing.name,
    };
    let new_req = required.unwrap_or(existing.required);
    let new_opts = match options {
        Some(o) => {
            if existing.prop_type == "formula" {
                let expr = o.get("expression").and_then(|v| v.as_str()).unwrap_or("");
                crate::formula::validate_formula(expr).map_err(RepoError::Validation)?;
            }
            o.clone()
        }
        None => existing.options,
    };
    let new_desc = description
        .map(|d| d.trim().to_string())
        .unwrap_or(existing.description);
    let opts_str =
        serde_json::to_string(&new_opts).map_err(|e| RepoError::Validation(e.to_string()))?;

    conn.execute(
        "UPDATE property_definitions
         SET name = ?2, required = ?3, options_json = ?4, description = ?5, updated_at = ?6
         WHERE id = ?1",
        params![id, new_name, if new_req { 1i64 } else { 0i64 }, opts_str, new_desc, now],
    )?;
    get_definition(conn, id)
}

pub fn delete_definition(conn: &Connection, id: &str) -> RepoResult<()> {
    let _ = get_definition(conn, id)?;
    conn.execute("DELETE FROM property_definitions WHERE id = ?1", [id])?;
    Ok(())
}

pub fn attach_to_type(
    conn: &Connection,
    type_name: &str,
    property_id: &str,
    required_override: Option<bool>,
) -> RepoResult<()> {
    let type_name = type_name.trim().to_ascii_lowercase();
    super::types::ensure_exists(conn, &type_name)?;
    let _ = get_definition(conn, property_id)?;
    let pos: i64 = conn.query_row(
        "SELECT COALESCE(MAX(position), -1) + 1 FROM object_type_properties WHERE type_name = ?1",
        [&type_name],
        |r| r.get(0),
    )?;
    let req_int = required_override.map(|b| if b { 1i64 } else { 0i64 });
    conn.execute(
        "INSERT OR REPLACE INTO object_type_properties (type_name, property_id, position, required_override)
         VALUES (?1, ?2, ?3, ?4)",
        params![type_name, property_id, pos, req_int],
    )?;
    Ok(())
}

pub fn list_for_type(conn: &Connection, type_name: &str) -> RepoResult<Vec<PropertyDefinition>> {
    let type_name = type_name.trim().to_ascii_lowercase();
    super::types::ensure_exists(conn, &type_name)?;
    let mut stmt = conn.prepare(&format!(
        "SELECT p.id, p.name, p.key, p.prop_type, p.space_id,
                COALESCE(otp.required_override, p.required), p.default_value,
                p.options_json, p.description, p.created_at, p.updated_at
         FROM property_definitions p
         JOIN object_type_properties otp ON otp.property_id = p.id
         WHERE otp.type_name = ?1
         ORDER BY otp.position ASC, p.name COLLATE NOCASE ASC"
    ))?;
    let rows = stmt.query_map([type_name], map_def)?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

fn parse_date_epoch_ms(raw: &str) -> Option<f64> {
    // Expect YYYY-MM-DD (or prefix) -> deterministic integer day timestamp.
    let date_part = raw.trim().get(0..10)?;
    let mut parts = date_part.split('-');
    let y: i64 = parts.next()?.parse().ok()?;
    let m: i64 = parts.next()?.parse().ok()?;
    let d: i64 = parts.next()?.parse().ok()?;
    if !(1..=12).contains(&m) || !(1..=31).contains(&d) {
        return None;
    }
    Some((y * 10000 + m * 100 + d) as f64)
}

/// Validate a typed value against its PropertyDefinition and extract sortable/filterable projections.
pub fn validate_and_extract(
    def: &PropertyDefinition,
    value: &serde_json::Value,
) -> RepoResult<(Option<String>, Option<f64>)> {
    if value.is_null() {
        if def.required {
            return Err(RepoError::Validation(format!(
                "property '{}' is required",
                def.name
            )));
        }
        return Ok((None, None));
    }

    match def.prop_type.as_str() {
        "text" | "rich_text" | "file" | "relation" => {
            let text = value
                .as_str()
                .map(|s| s.to_string())
                .unwrap_or_else(|| value.to_string());
            if def.required && text.trim().is_empty() {
                return Err(RepoError::Validation(format!(
                    "property '{}' must not be empty",
                    def.name
                )));
            }
            Ok((Some(text), None))
        }
        "number" | "currency" => {
            let n = value
                .as_f64()
                .or_else(|| value.as_str().and_then(|s| s.trim().parse::<f64>().ok()))
                .ok_or_else(|| {
                    RepoError::Validation(format!("property '{}' must be a number", def.name))
                })?;
            if !n.is_finite() {
                return Err(RepoError::Validation("number must be finite".into()));
            }
            if let Some(min) = def.options.get("min").and_then(|v| v.as_f64()) {
                if n < min {
                    return Err(RepoError::Validation(format!(
                        "'{}' must be >= {min}",
                        def.name
                    )));
                }
            }
            if let Some(max) = def.options.get("max").and_then(|v| v.as_f64()) {
                if n > max {
                    return Err(RepoError::Validation(format!(
                        "'{}' must be <= {max}",
                        def.name
                    )));
                }
            }
            Ok((Some(n.to_string()), Some(n)))
        }
        "rating" => {
            let max = def.options.get("max").and_then(|v| v.as_f64()).unwrap_or(5.0);
            let n = value
                .as_f64()
                .or_else(|| value.as_str().and_then(|s| s.trim().parse::<f64>().ok()))
                .ok_or_else(|| {
                    RepoError::Validation(format!("rating '{}' must be a number", def.name))
                })?;
            if n < 0.0 || n > max {
                return Err(RepoError::Validation(format!(
                    "rating '{}' must be between 0 and {max}",
                    def.name
                )));
            }
            Ok((Some(n.to_string()), Some(n)))
        }
        "checkbox" => {
            let b = value.as_bool().ok_or_else(|| {
                RepoError::Validation(format!("checkbox '{}' must be boolean", def.name))
            })?;
            Ok((
                Some(if b { "true".into() } else { "false".into() }),
                Some(if b { 1.0 } else { 0.0 }),
            ))
        }
        "date" => {
            let s = value
                .as_str()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| {
                    RepoError::Validation(format!("date '{}' must be a YYYY-MM-DD string", def.name))
                })?;
            let num = parse_date_epoch_ms(s).ok_or_else(|| {
                RepoError::Validation(format!("invalid date format for '{}': {s}", def.name))
            })?;
            Ok((Some(s.to_string()), Some(num)))
        }
        "date_range" => {
            let start = value
                .get("start")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .unwrap_or("");
            let end = value
                .get("end")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .unwrap_or("");
            let start_num = parse_date_epoch_ms(start).ok_or_else(|| {
                RepoError::Validation("date_range requires valid 'start' YYYY-MM-DD".into())
            })?;
            let end_num = parse_date_epoch_ms(end).ok_or_else(|| {
                RepoError::Validation("date_range requires valid 'end' YYYY-MM-DD".into())
            })?;
            if start_num > end_num {
                return Err(RepoError::Validation(
                    "date_range start must not be after end".into(),
                ));
            }
            Ok((Some(format!("{start}..{end}")), Some(start_num)))
        }
        "select" => {
            let chosen = value.as_str().map(str::trim).unwrap_or("");
            if chosen.is_empty() {
                if def.required {
                    return Err(RepoError::Validation(format!(
                        "'{}' requires a selection",
                        def.name
                    )));
                }
                return Ok((None, None));
            }
            if let Some(choices) = def.options.get("choices").and_then(|c| c.as_array()) {
                let allowed = choices
                    .iter()
                    .filter_map(|c| c.as_str().or_else(|| c.get("value").and_then(|v| v.as_str())))
                    .any(|c| c == chosen);
                if !choices.is_empty() && !allowed {
                    return Err(RepoError::Validation(format!(
                        "'{chosen}' is not a valid option for '{}'",
                        def.name
                    )));
                }
            }
            Ok((Some(chosen.to_string()), None))
        }
        "multi_select" => {
            let arr = value.as_array().ok_or_else(|| {
                RepoError::Validation(format!("'{}' must be an array of options", def.name))
            })?;
            let mut items = Vec::new();
            for item in arr {
                let s = item
                    .as_str()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .ok_or_else(|| RepoError::Validation("multi_select items must be strings".into()))?;
                if let Some(choices) = def.options.get("choices").and_then(|c| c.as_array()) {
                    let allowed = choices
                        .iter()
                        .filter_map(|c| c.as_str().or_else(|| c.get("value").and_then(|v| v.as_str())))
                        .any(|c| c == s);
                    if !choices.is_empty() && !allowed {
                        return Err(RepoError::Validation(format!(
                            "'{s}' is not a valid option for '{}'",
                            def.name
                        )));
                    }
                }
                items.push(s.to_string());
            }
            Ok((Some(items.join(", ")), Some(items.len() as f64)))
        }
        "url" => {
            let s = value.as_str().map(str::trim).unwrap_or("");
            if !(s.starts_with("http://") || s.starts_with("https://") || s.starts_with("file://")) {
                return Err(RepoError::Validation(format!(
                    "URL '{}' must start with http://, https://, or file://",
                    def.name
                )));
            }
            Ok((Some(s.to_string()), None))
        }
        "email" => {
            let s = value.as_str().map(str::trim).unwrap_or("");
            let parts: Vec<&str> = s.split('@').collect();
            if parts.len() != 2 || parts[0].is_empty() || !parts[1].contains('.') {
                return Err(RepoError::Validation(format!(
                    "invalid email address for '{}'",
                    def.name
                )));
            }
            Ok((Some(s.to_string()), None))
        }
        "formula" | "created_at" | "modified_at" => Err(RepoError::Validation(format!(
            "computed property '{}' cannot be set directly",
            def.name
        ))),
        _ => Ok((Some(value.to_string()), None)),
    }
}

pub fn set_value(
    conn: &Connection,
    object_id: &str,
    property_id: &str,
    value: &serde_json::Value,
) -> RepoResult<Option<PropertyValueRecord>> {
    super::objects::get(conn, object_id)?;
    let def = get_definition(conn, property_id)?;
    let (text_val, num_val) = validate_and_extract(&def, value)?;
    if value.is_null() {
        conn.execute(
            "DELETE FROM property_values WHERE object_id = ?1 AND property_id = ?2",
            params![object_id, property_id],
        )?;
        return Ok(None);
    }
    let now = now_ms();
    let raw = serde_json::to_string(value).map_err(|e| RepoError::Validation(e.to_string()))?;
    conn.execute(
        "INSERT OR REPLACE INTO property_values (object_id, property_id, value_json, text_value, num_value, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![object_id, property_id, raw, text_val, num_val, now],
    )?;
    conn.execute(
        "UPDATE objects SET updated_at = ?2 WHERE id = ?1",
        params![object_id, now],
    )?;
    Ok(Some(PropertyValueRecord {
        object_id: object_id.to_string(),
        property_id: property_id.to_string(),
        value: value.clone(),
        text_value: text_val,
        num_value: num_val,
        updated_at: now,
    }))
}

pub fn list_values_for_object(conn: &Connection, object_id: &str) -> RepoResult<Vec<PropertyValueRecord>> {
    super::objects::get(conn, object_id)?;
    let mut stmt = conn.prepare(
        "SELECT object_id, property_id, value_json, text_value, num_value, updated_at
         FROM property_values WHERE object_id = ?1",
    )?;
    let rows = stmt.query_map([object_id], |row| {
        let raw: String = row.get(2)?;
        Ok(PropertyValueRecord {
            object_id: row.get(0)?,
            property_id: row.get(1)?,
            value: serde_json::from_str(&raw).unwrap_or(serde_json::Value::Null),
            text_value: row.get(3)?,
            num_value: row.get(4)?,
            updated_at: row.get(5)?,
        })
    })?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::CreateObjectInput;
    use crate::store::test_support::temp_db;

    #[test]
    fn validates_and_persists_typed_properties() {
        let (_dir, db) = temp_db("properties");
        let ws = super::super::workspaces::create(db.conn(), "WS", "").unwrap();
        let space = super::super::spaces::create(db.conn(), &ws.id, "Inbox", "").unwrap();
        let task = super::super::objects::create(
            db.conn(),
            &CreateObjectInput {
                type_name: "task".into(),
                title: "Build Phase 3".into(),
                content: "".into(),
                space_id: space.id.clone(),
                folder_id: None,
            },
        )
        .unwrap();

        let status = create_definition(
            db.conn(),
            &CreatePropertyInput {
                name: "Status".into(),
                key: "status".into(),
                prop_type: "select".into(),
                space_id: None,
                required: true,
                default_value: Some(serde_json::json!("todo")),
                options: serde_json::json!({"choices": ["todo", "doing", "done"]}),
                description: "".into(),
            },
        )
        .unwrap();
        attach_to_type(db.conn(), "task", &status.id, None).unwrap();

        // Invalid choice rejected.
        assert!(matches!(
            set_value(db.conn(), &task.object.id, &status.id, &serde_json::json!("invalid")),
            Err(RepoError::Validation(_))
        ));
        // Required null rejected.
        assert!(matches!(
            set_value(db.conn(), &task.object.id, &status.id, &serde_json::Value::Null),
            Err(RepoError::Validation(_))
        ));
        // Valid choice saved.
        let saved = set_value(db.conn(), &task.object.id, &status.id, &serde_json::json!("done"))
            .unwrap()
            .unwrap();
        assert_eq!(saved.text_value.as_deref(), Some("done"));

        // Email & date_range validation.
        let email = create_definition(
            db.conn(),
            &CreatePropertyInput {
                name: "Contact".into(),
                key: "contact_email".into(),
                prop_type: "email".into(),
                space_id: Some(space.id.clone()),
                required: false,
                default_value: None,
                options: serde_json::json!({}),
                description: "".into(),
            },
        )
        .unwrap();
        assert!(set_value(db.conn(), &task.object.id, &email.id, &serde_json::json!("bad")).is_err());
        assert!(set_value(
            db.conn(),
            &task.object.id,
            &email.id,
            &serde_json::json!("me@example.com")
        )
        .is_ok());
    }
}
