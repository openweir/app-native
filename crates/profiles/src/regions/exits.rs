//! Where nodes' traffic leaves: for each node, the address and country Cloudflare's trace gave
//! through it; for each such address, the city ip-api.com gave. A node's exit country places it
//! before its name does.

use super::{OTHER, current, region_of};
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, HashSet},
    net::IpAddr,
};

pub(crate) const KEY: &str = "node-exits";
/// What WARP's exit is kept by, as nodes' are by [`key`].
pub const WARP: &str = "egress:warp";
/// How long an exit counts as fresh, in seconds; an older one still places its node until a new
/// probe replaces it.
pub const FRESH: i64 = 7 * 86_400;
/// How long after a probe connecting or switching to the node does not probe it again, in seconds.
pub const RECENT: i64 = 30 * 60;

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Exits {
    /// By [`key`].
    #[serde(default)]
    pub nodes: BTreeMap<String, Exit>,
    /// By exit address.
    #[serde(default)]
    pub cities: BTreeMap<IpAddr, City>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Exit {
    pub ip: IpAddr,
    pub country: String,
    /// Unix seconds.
    pub at: i64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct City {
    pub country: String,
    pub city: String,
    pub lat: f64,
    pub lon: f64,
    /// The ip-api language the name is in.
    pub lang: String,
    /// Unix seconds.
    pub at: i64,
}

/// Where a node's traffic leaves, for the map: the city and its coordinates when known.
#[derive(Clone, Debug, PartialEq)]
pub struct ExitPlace {
    pub country: String,
    pub city: Option<String>,
    pub lat: Option<f64>,
    pub lon: Option<f64>,
}

/// The Clash type a core's adapter type names, as subscriptions write it.
fn protocol(kind: &str) -> String {
    match kind.to_ascii_lowercase().as_str() {
        "shadowsocks" => "ss".into(),
        "shadowsocksr" => "ssr".into(),
        "gostrelay" => "gost-relay".into(),
        other => other.into(),
    }
}

/// How every client keys a node: its protocol, host and port, as in `ss://203.0.113.7:8388` or
/// `vmess://[2001:db8::1]:443`; `kind` is a Clash type or the core's adapter type.
pub fn key(kind: &str, server: &str, port: u16) -> String {
    let host = server
        .trim_start_matches('[')
        .trim_end_matches(']')
        .trim_end_matches('.')
        .to_ascii_lowercase();
    let host = if host.contains(':') {
        format!("[{host}]")
    } else {
        host
    };
    format!("{}://{host}:{port}", protocol(kind))
}

/// Whether a trace's country can place a node: a region of the table other than [`OTHER`].
/// Anything else (`XX`, `T1`, a code the table lacks) leaves the exit unknown and is not kept.
pub fn placeable(country: &str) -> bool {
    country != OTHER && current().get(country).is_some()
}

impl Exits {
    /// The country a node's traffic leaves from, when it is a region of the table.
    pub fn country(&self, key: &str) -> Option<&str> {
        let code = self.nodes.get(key)?.country.as_str();
        placeable(code).then_some(code)
    }

    /// A node's region: where its traffic leaves, else where its name says, else [`OTHER`].
    pub fn region(&self, name: &str, key: &str) -> String {
        self.country(key)
            .map_or_else(|| region_of(name), str::to_owned)
    }

    /// Whether a node's exit was learned less than `seconds` before `now`.
    pub fn within(&self, key: &str, now: i64, seconds: i64) -> bool {
        self.nodes
            .get(key)
            .is_some_and(|exit| placeable(&exit.country) && (0..seconds).contains(&(now - exit.at)))
    }

    /// Whether a node needs probing after a subscription update: its name places it nowhere and
    /// its exit is not fresh.
    pub fn wanted(&self, name: &str, key: &str, now: i64) -> bool {
        region_of(name) == OTHER && !self.within(key, now, FRESH)
    }

    /// The exit countries of these nodes, by [`key`], for the core to place them by.
    pub fn regions<'a>(&self, keys: impl IntoIterator<Item = &'a str>) -> BTreeMap<String, String> {
        keys.into_iter()
            .filter_map(|key| Some((key.to_owned(), self.country(key)?.to_owned())))
            .collect()
    }

    pub fn place(&self, key: &str) -> Option<ExitPlace> {
        let exit = self
            .nodes
            .get(key)
            .filter(|exit| placeable(&exit.country))?;
        let city = self
            .cities
            .get(&exit.ip)
            .filter(|city| city.country == exit.country);
        Some(ExitPlace {
            country: exit.country.clone(),
            city: city.map(|city| city.city.clone()),
            lat: city.map(|city| city.lat),
            lon: city.map(|city| city.lon),
        })
    }

    /// Whether an exit address has no city in `lang`.
    pub fn needs_city(&self, ip: IpAddr, lang: &str) -> bool {
        self.cities.get(&ip).is_none_or(|city| city.lang != lang)
    }

    /// Keeps only the exits of these nodes and WARP and the cities of their addresses.
    pub fn retain(&mut self, keys: &HashSet<String>) {
        self.nodes
            .retain(|key, _| key == WARP || keys.contains(key));
        let ips: HashSet<IpAddr> = self.nodes.values().map(|exit| exit.ip).collect();
        self.cities.retain(|ip, _| ips.contains(ip));
    }
}
