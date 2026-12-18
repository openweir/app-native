use super::*;
use std::collections::{HashMap, HashSet};
use store::{Latencies, Latency};

/// How far a kernel-reported delay that has not changed may move its kept time before it is
/// written again, in seconds.
const RESTAMP_AFTER: f64 = 60.0;

impl Core {
    pub(super) fn addresses_for(
        &self,
        state: &LibraryState,
        id: &ProfileId,
    ) -> Result<Vec<NodeAddress>, ProfileError> {
        let inspection = state.inspections.get(id);
        let text = if inspection.is_some_and(|read| {
            read.nodes
                .iter()
                .all(|node| node.mesh || node.info || !node.server.is_empty())
        }) {
            String::new()
        } else {
            self.effective_text(id)?
        };
        Ok(nodes::addresses(&text, inspection))
    }

    pub(super) async fn ensure_inspections(&self) {
        let missing = {
            let state = self.state.borrow();
            state
                .list
                .profiles
                .iter()
                .any(|p| !p.unread && !state.inspections.contains_key(&p.id))
        };
        if !missing || !self.deps.backend.core_available() {
            return;
        }
        let mut state = self.state.borrow().clone();
        let before = state.inspections.len();
        self.inspect_missing(&mut state).await;
        if state.inspections.len() != before {
            self.state
                .send_modify(|current| current.inspections = state.inspections);
        }
    }
}

impl Profiles {
    pub async fn profile_addresses(
        &self,
        id: &ProfileId,
    ) -> Result<Vec<NodeAddress>, ProfileError> {
        let core = &self.core;
        let _guard = core.lock.lock().await;
        if !core.state.borrow().inspections.contains_key(id) {
            core.ensure_inspections().await;
        }
        let state = core.state.borrow();
        updates::position(&state.list, id)?;
        core.addresses_for(&state, id)
    }

    pub async fn prune_latencies(&self) -> Result<(), ProfileError> {
        self.record_latencies(HashMap::new(), false).await
    }

    pub async fn record_latencies(
        &self,
        results: HashMap<(String, &'static str), Latency>,
        kernel: bool,
    ) -> Result<(), ProfileError> {
        let core = &self.core;
        let _guard = core.lock.lock().await;
        let mut saved = Latencies::read(&core.deps.db)?;
        let prune = results.is_empty();
        let mut changed = HashSet::new();
        for ((key, test), result) in results {
            if kernel
                && saved.latency(&key, test).is_some_and(|kept| {
                    kept.delay_ms == result.delay_ms
                        && result.measured_at - kept.measured_at <= RESTAMP_AFTER
                })
            {
                continue;
            }
            changed.insert(key.clone());
            saved.0.entry(key).or_default().insert(test.into(), result);
        }
        if changed.is_empty() && (!prune || saved.0.is_empty()) {
            return Ok(());
        }
        core.ensure_inspections().await;
        let mut retained = HashSet::new();
        let mut affected = Vec::new();
        {
            let state = core.state.borrow();
            for profile in &state.list.profiles {
                let id = &profile.id;
                let addresses = match core.addresses_for(&state, id) {
                    Ok(addresses) => addresses,
                    Err(error) if error.code == ProfileCode::ConfigMissing => continue,
                    Err(error) => return Err(error),
                };
                let mut touched = false;
                for node in addresses {
                    let key = node.key();
                    touched |= changed.contains(&key);
                    retained.insert(key);
                }
                if touched {
                    affected.push(id.clone());
                }
            }
        }
        let count = saved.0.len();
        saved.0.retain(|key, _| retained.contains(key));
        if count != saved.0.len() || !affected.is_empty() {
            saved.save(&core.deps.db)?;
        }
        if !affected.is_empty() {
            core.state.send_modify(|state| {
                for id in affected {
                    *state.latency_revisions.entry(id).or_default() += 1;
                }
            });
        }
        Ok(())
    }
}
