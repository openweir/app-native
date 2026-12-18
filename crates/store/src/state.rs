use crate::{State, StoreError};
use rusqlite::{OptionalExtension, params};
use serde::{Serialize, de::DeserializeOwned};

pub(super) fn decode<T: DeserializeOwned>(text: &str) -> Result<T, StoreError> {
    serde_json::from_str(text).map_err(|_| StoreError::Unusable("invalid stored JSON".into()))
}

pub(super) fn encode<T: Serialize>(value: &T) -> Result<String, StoreError> {
    serde_json::to_string(value).map_err(|_| StoreError::Unusable("cannot encode JSON".into()))
}

impl State<'_> {
    pub fn get<T: DeserializeOwned>(&self, key: &str) -> Result<Option<T>, StoreError> {
        let text: Option<String> = self.0.read(|connection| {
            Ok(connection
                .query_row("SELECT value FROM state WHERE key=?", [key], |row| {
                    row.get(0)
                })
                .optional()?)
        })?;
        text.as_deref().map(decode).transpose()
    }

    pub fn set<T: Serialize>(&self, key: &str, value: &T) -> Result<(), StoreError> {
        let text = encode(value)?;
        self.0.transaction(|transaction| {
            transaction.execute(
                "INSERT INTO state(key,value,updated_at) VALUES (?,?,?)
                ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at
                WHERE value IS NOT excluded.value",
                params![key, text, self.0.clock.now()],
            )?;
            Ok(())
        })
    }

    pub fn delete(&self, key: &str) -> Result<(), StoreError> {
        self.0.transaction(|transaction| {
            transaction.execute("DELETE FROM state WHERE key=?", [key])?;
            Ok(())
        })
    }
}

#[derive(Clone, Copy, serde::Deserialize, Serialize)]
pub struct Latency {
    pub delay_ms: u32,
    /// Unix seconds.
    pub measured_at: f64,
}

impl Latency {
    /// When it was measured, in Unix milliseconds.
    pub fn measured_at_ms(&self) -> u64 {
        (self.measured_at * 1000.0).round() as u64
    }
}

#[derive(Default, serde::Deserialize, Serialize)]
pub struct Latencies(
    pub std::collections::BTreeMap<String, std::collections::BTreeMap<String, Latency>>,
);

impl Latencies {
    pub fn read(db: &crate::Database) -> Result<Self, StoreError> {
        Ok(State(db).get("node-latencies")?.unwrap_or_default())
    }

    pub fn save(&self, db: &crate::Database) -> Result<(), StoreError> {
        State(db).set("node-latencies", self)
    }

    pub fn delay(&self, key: &str, test: &str) -> Option<u32> {
        Some(self.latency(key, test)?.delay_ms)
    }

    pub fn latency(&self, key: &str, test: &str) -> Option<Latency> {
        self.0.get(key)?.get(test).copied()
    }
}
