use super::*;
use crate::regions::{self, Exits};
use std::collections::HashSet;
use store::State;

pub(super) fn load(db: &Database) -> Result<Exits, ProfileError> {
    Ok(State(db).get(regions::EXITS_KEY)?.unwrap_or_default())
}

impl Core {
    pub(super) fn node_exits(&self) -> Arc<Exits> {
        self.node_exits.borrow().clone()
    }

    /// Notes that a subscription was fetched, whether or not it changed.
    pub(super) fn fetched(&self) {
        self.fetched
            .send_modify(|count| *count = count.wrapping_add(1));
    }

    /// The exit countries of the pool's nodes, by [`regions::key`], for the core to place them by.
    pub(super) fn node_regions(
        &self,
        state: &LibraryState,
        sources: &[CompositionSource],
    ) -> BTreeMap<String, String> {
        let exits = self.node_exits();
        if exits.nodes.is_empty() {
            return BTreeMap::new();
        }
        let keys: Vec<String> = sources
            .iter()
            .flat_map(|source| {
                let inspection = state
                    .inspections
                    .iter()
                    .find(|(id, _)| id.as_str() == source.id)
                    .map(|(_, inspection)| inspection);
                nodes::addresses(&source.yaml, inspection)
            })
            .map(|node| node.key())
            .collect();
        exits.regions(keys.iter().map(String::as_str))
    }

    fn addresses(&self, state: &LibraryState) -> Result<Vec<NodeAddress>, ProfileError> {
        let mut out = Vec::new();
        for profile in state.list.profiles.iter().filter(|profile| !profile.unread) {
            let text = match self.effective_text(&profile.id) {
                Ok(text) => text,
                Err(error) if error.code == ProfileCode::ConfigMissing => continue,
                Err(error) => return Err(error),
            };
            out.extend(nodes::addresses(&text, state.inspections.get(&profile.id)));
        }
        Ok(out)
    }

    /// Places the pool's nodes again, in the core and in the views.
    pub(super) async fn place_again(&self) -> Result<(), ProfileError> {
        let mut state = self.state.borrow().clone();
        if state.list.profiles.iter().any(|p| p.in_pool && !p.unread) {
            let mut config = self.current_config(&state)?;
            state.report = if self.reload_if_running(&mut config).await? {
                self.state.borrow().report.clone()
            } else {
                self.check(&config).await?
            };
        }
        self.state.send_replace(state);
        Ok(())
    }
}

impl Profiles {
    /// Where nodes' traffic leaves, as far as it has been learned.
    pub fn node_exits(&self) -> Arc<Exits> {
        self.core.node_exits()
    }

    pub fn watch_node_exits(&self) -> watch::Receiver<Arc<Exits>> {
        self.core.node_exits.subscribe()
    }

    /// Changes each time a subscription is fetched, by hand, automatically or on import, whether
    /// or not its content changed.
    pub fn watch_fetches(&self) -> watch::Receiver<u64> {
        self.core.fetched.subscribe()
    }

    /// Every node of every subscription with the protocol, server and port it connects to.
    pub fn node_addresses(&self) -> Result<Vec<NodeAddress>, ProfileError> {
        let core = &self.core;
        let state = core.state.borrow().clone();
        core.addresses(&state)
    }

    /// Changes what is known of nodes' exits, forgetting nodes no subscription has any more; when
    /// that moves a node to another region, places the nodes again. True if it did.
    pub async fn record_exits(
        &self,
        change: impl FnOnce(&mut Exits),
    ) -> Result<bool, ProfileError> {
        let core = &self.core;
        let _guard = core.lock.lock().await;
        let state = core.state.borrow().clone();
        let keys: HashSet<String> = core
            .addresses(&state)?
            .iter()
            .map(NodeAddress::key)
            .collect();
        let previous = core.node_exits();
        let mut exits = (*previous).clone();
        change(&mut exits);
        exits.retain(&keys);
        if exits == *previous {
            return Ok(false);
        }
        State(&core.deps.db).set(regions::EXITS_KEY, &exits)?;
        let placed = |exits: &Exits| exits.regions(keys.iter().map(String::as_str));
        let moved = placed(&exits) != placed(&previous);
        core.node_exits.send_replace(Arc::new(exits));
        if !moved {
            return Ok(false);
        }
        core.place_again().await?;
        Ok(true)
    }
}
