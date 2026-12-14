//! The kernel's routing as the desktop's 规则 page reads it (D163), and the running
//! configuration's mesh networks (组网). Both go to the service through the profile library.
use super::*;

mirror! {
    /// One rule of the running core, as mihomo reports it.
    KernelRule {
        kind: String,
        payload: String,
        target: String,
    }
}

mirror! {
    /// The rule a destination meets first, and the way it takes from the rule's target to its node.
    RuleTest {
        matched: bool,
        index: f64,
        kind: String,
        payload: String,
        target: String,
        chain: Vec<String>,
        resolved_ip: String,
    }
}

/// Supported mesh state values.
#[derive(Debug, Clone, PartialEq, Eq, Copy, PropEnum)]
pub enum MeshState {
    Starting,
    NeedsLogin,
    Waiting,
    Online,
    Failed,
}

mirror! {
    /// A mesh network of the running configuration and where it stands.
    MeshNetwork {
        name: String,
        id: String,
        kind: String,
        state: MeshState,
        login_url: String,
        addresses: Vec<String>,
        peer_count: f64,
        node_id: String,
        network_name: String,
        error: String,
    }
}

/// Routing native API.
#[module]
pub struct Routing;
#[module]
impl Routing {
    /// List the running core's rules in order; none while it is stopped.
    pub async fn rules() -> Result<Vec<KernelRule>, String> {
        run(|host| async move {
            let rules = host.library.tunnel.rules().await?;
            Ok(rules
                .into_iter()
                .map(|rule| KernelRule {
                    kind: rule.kind,
                    payload: rule.payload,
                    target: rule.proxy,
                })
                .collect())
        })
        .await
    }

    /// Ask the kernel which rule of the active configuration a destination meets (a domain or an
    /// address; port 0 is 443; network "tcp" or "udp").
    pub async fn test(host: String, port: f64, network: String) -> Result<RuleTest, String> {
        if !port.is_finite() || port.fract() != 0.0 || !(0.0..=65535.0).contains(&port) {
            return Err("invalid_input".into());
        }
        run(move |services| async move {
            let found = services
                .library
                .tunnel
                .match_rule(&host, port as u16, &network)
                .await?;
            let rule = found.rule.unwrap_or(client::Rule {
                kind: String::new(),
                payload: String::new(),
                proxy: String::new(),
                entry_id: String::new(),
            });
            Ok(RuleTest {
                matched: found.matched,
                index: f64::from(found.index),
                kind: rule.kind,
                payload: rule.payload,
                target: rule.proxy,
                chain: found.chain,
                resolved_ip: found.resolved_ip,
            })
        })
        .await
    }
}

/// Networks native API.
#[module]
pub struct Networks;
#[module]
impl Networks {
    /// Read the running configuration's mesh networks; none while it is stopped.
    pub async fn status() -> Result<Vec<MeshNetwork>, String> {
        run(|host| async move {
            let list = host.library.tunnel.mesh_status().await?;
            Ok(list
                .into_iter()
                .map(|network| MeshNetwork {
                    state: match network.state {
                        client::MeshState::Starting => MeshState::Starting,
                        client::MeshState::NeedsLogin => MeshState::NeedsLogin,
                        client::MeshState::Waiting => MeshState::Waiting,
                        client::MeshState::Online => MeshState::Online,
                        client::MeshState::Failed => MeshState::Failed,
                    },
                    name: network.name,
                    id: network.id,
                    kind: network.kind,
                    login_url: network.login_url,
                    addresses: network.addresses,
                    peer_count: f64::from(network.peer_count),
                    node_id: network.node_id,
                    network_name: network.network_name,
                    error: network.error,
                })
                .collect())
        })
        .await
    }

    /// Get the sign-in page of a network that asks for one.
    pub async fn login(name: String) -> Result<String, String> {
        run(|host| async move { Ok(host.library.tunnel.login_mesh(&name).await?) }).await
    }
}
