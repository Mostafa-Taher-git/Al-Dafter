// Phase 7 — Local offline automation rules (Part 22).

use super::{new_id, now_ms, trimmed, RepoError, RepoResult};
use crate::model::{AutomationLogItem, AutomationRule};
use rusqlite::{params, Connection, Row};

fn map_rule(row: &Row<'_>) -> rusqlite::Result<AutomationRule> {
    Ok(AutomationRule {
        id: row.get(0)?, name: row.get(1)?, trigger_event: row.get(2)?,
        filter_type: row.get(3)?, action_kind: row.get(4)?, action_value: row.get(5)?,
        enabled: row.get::<_, i64>(6)? != 0, created_at: row.get(7)?, updated_at: row.get(8)?,
    })
}

fn map_log(row: &Row<'_>) -> rusqlite::Result<AutomationLogItem> {
    Ok(AutomationLogItem {
        id: row.get(0)?, rule_id: row.get(1)?, rule_name: row.get(2)?,
        object_id: row.get(3)?, status: row.get(4)?, message: row.get(5)?, created_at: row.get(6)?,
    })
}

pub fn list_rules(conn: &Connection) -> RepoResult<Vec<AutomationRule>> {
    let mut stmt = conn.prepare(
        "SELECT id, name, trigger_event, filter_type, action_kind, action_value, enabled, created_at, updated_at
         FROM automation_rules ORDER BY created_at DESC",
    )?;
    let rows = stmt.query_map([], map_rule)?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

pub fn create_rule(conn: &Connection, name: &str, trigger: &str, filter_type: Option<&str>, action: &str, value: &str) -> RepoResult<AutomationRule> {
    let name = trimmed(name, "rule name")?;
    let id = new_id();
    conn.execute(
        "INSERT INTO automation_rules (id, name, trigger_event, filter_type, action_kind, action_value, enabled, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1, ?7, ?7)",
        params![id, name, trigger, filter_type, action, value, now_ms()],
    )?;
    let mut stmt = conn.prepare(
        "SELECT id, name, trigger_event, filter_type, action_kind, action_value, enabled, created_at, updated_at
         FROM automation_rules WHERE id = ?1",
    )?;
    let rule = stmt.query_row([&id], map_rule)?;
    Ok(rule)
}

pub fn toggle(conn: &Connection, id: &str, enabled: bool) -> RepoResult<AutomationRule> {
    conn.execute(
        "UPDATE automation_rules SET enabled = ?2, updated_at = ?3 WHERE id = ?1",
        params![id, if enabled { 1 } else { 0 }, now_ms()],
    )?;
    let mut stmt = conn.prepare(
        "SELECT id, name, trigger_event, filter_type, action_kind, action_value, enabled, created_at, updated_at
         FROM automation_rules WHERE id = ?1",
    )?;
    stmt.query_row([id], map_rule).map_err(RepoError::from)
}

pub fn delete_rule(conn: &Connection, id: &str) -> RepoResult<()> {
    let changed = conn.execute("DELETE FROM automation_rules WHERE id = ?1", [id])?;
    if changed == 0 { return Err(RepoError::NotFound(format!("rule {id}"))); }
    Ok(())
}

pub fn list_log(conn: &Connection) -> RepoResult<Vec<AutomationLogItem>> {
    let mut stmt = conn.prepare(
        "SELECT l.id, l.rule_id, r.name, l.object_id, l.status, l.message, l.created_at
         FROM automation_logs l JOIN automation_rules r ON r.id = l.rule_id
         ORDER BY l.created_at DESC LIMIT 100",
    )?;
    let rows = stmt.query_map([], map_log)?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

/// Run enabled rules for an object event; records an audit log entry per match.
pub fn run_for_event(conn: &Connection, event: &str, object_id: &str, type_name: &str) -> RepoResult<usize> {
    let rules = list_rules(conn)?;
    let mut count = 0;
    for rule in rules.into_iter().filter(|r| r.enabled && r.trigger_event == event) {
        if let Some(ref filter) = rule.filter_type {
            if filter != type_name { continue; }
        }
        let message = match rule.action_kind.as_str() {
            "add_tag" => format!("Action requested: add tag {}", rule.action_value),
            "set_property" => format!("Action requested: set property {}", rule.action_value),
            "create_reminder" => {
                super::reminders::create(conn, &rule.action_value, Some(object_id), now_ms() + 3_600_000, "none")?;
                format!("Created reminder {}", rule.action_value)
            }
            _ => "Unsupported action".to_string(),
        };
        conn.execute(
            "INSERT INTO automation_logs (id, rule_id, object_id, status, message, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![new_id(), rule.id, object_id, "applied", message, now_ms()],
        )?;
        count += 1;
    }
    Ok(count)
}
