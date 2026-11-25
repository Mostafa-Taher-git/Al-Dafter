// Phase 2 — Store error type shared by all repositories.

use std::fmt;

#[derive(Debug)]
pub enum RepoError {
    Validation(String),
    NotFound(String),
    Conflict(String),
    Db(rusqlite::Error),
}

pub type RepoResult<T> = Result<T, RepoError>;

impl From<rusqlite::Error> for RepoError {
    fn from(e: rusqlite::Error) -> Self {
        RepoError::Db(e)
    }
}

impl From<std::io::Error> for RepoError {
    fn from(e: std::io::Error) -> Self {
        RepoError::Validation(format!("filesystem: {e}"))
    }
}

impl fmt::Display for RepoError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            RepoError::Validation(m) => write!(f, "validation: {m}"),
            RepoError::NotFound(m) => write!(f, "not found: {m}"),
            RepoError::Conflict(m) => write!(f, "conflict: {m}"),
            RepoError::Db(e) => write!(f, "database: {e}"),
        }
    }
}

impl std::error::Error for RepoError {}
