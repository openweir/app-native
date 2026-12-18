//! How many entries each rule set held when the kernel last loaded it, kept by name so the rules
//! pages can show the sizes while the tunnel is off.
use super::*;
use client::{RuleSetSize, RunState};
use std::collections::BTreeMap;

const KEY: &str = "rule-set-sizes";

fn listed(kept: BTreeMap<String, u32>) -> Vec<RuleSetSize> {
    kept.into_iter()
        .map(|(name, count)| RuleSetSize { name, count })
        .collect()
}

pub(super) fn load(db: &store::Database) -> Vec<RuleSetSize> {
    listed(store::State(db).get(KEY).ok().flatten().unwrap_or_default())
}

impl Shared {
    /// Reads the sizes again each time the kernel starts or loads a configuration.
    pub(super) fn start_rule_set_task(self: &Arc<Self>) {
        let weak = Arc::downgrade(self);
        let mut loads = self._library.tunnel.watch_loads();
        self.handle.spawn(async move {
            while loads.changed().await.is_ok() {
                let Some(shared) = weak.upgrade() else { break };
                shared.read_rule_sets().await;
            }
        });
    }

    async fn read_rule_sets(&self) {
        let Ok(sizes) = self.backend.rule_set_sizes().await else {
            return;
        };
        if sizes.is_empty()
            && !self
                .backend
                .get_status()
                .await
                .is_ok_and(|status| status.state == RunState::Running)
        {
            return;
        }
        let kept: BTreeMap<_, _> = sizes
            .into_iter()
            .map(|size| (size.name, size.count))
            .collect();
        if store::State(&self.db).set(KEY, &kept).is_err() {
            return;
        }
        let sizes = listed(kept);
        self.rule_sets
            .send_if_modified(|current| std::mem::replace(current, sizes) != *current);
    }
}

impl TunnelService {
    /// How many entries each rule set held when the kernel last loaded it, kept while it is
    /// stopped and across launches.
    pub fn rule_sets(&self) -> watch::Receiver<Vec<RuleSetSize>> {
        self._shared.rule_sets.subscribe()
    }
}
