//! Where the local IP is (D81, D82, D157) and where nodes' traffic leaves, watched.
use super::bridge;
use nsh_core::prelude::{JsObject, Signal, module, signal};

/// The local IP's address, country, and city with its coordinates; empty until first found.
#[derive(Clone, Default, PartialEq, JsObject)]
pub struct LocalPlace {
    pub ip: Option<String>,
    pub country_code: Option<String>,
    pub city: Option<String>,
    pub longitude: Option<f64>,
    pub latitude: Option<f64>,
}

impl LocalPlace {
    fn read(place: &Option<app::Place>) -> Self {
        let Some(place) = place else {
            return Self::default();
        };
        Self {
            ip: Some(place.ip.to_string()),
            country_code: Some(place.country.clone()),
            city: place.city.clone(),
            longitude: place.longitude,
            latitude: place.latitude,
        }
    }
}

/// Where a node's traffic leaves: the exit country, and the city with its coordinates when known.
#[derive(Clone, PartialEq, JsObject)]
pub struct NodeExit {
    pub name: String,
    pub country: String,
    pub city: Option<String>,
    pub longitude: Option<f64>,
    pub latitude: Option<f64>,
}

impl From<&app::NodeExit> for NodeExit {
    fn from(exit: &app::NodeExit) -> Self {
        Self {
            name: exit.name.clone(),
            country: exit.country.clone(),
            city: exit.city.clone(),
            longitude: exit.longitude,
            latitude: exit.latitude,
        }
    }
}

/// Place native API.
#[module]
pub struct Place;
#[module]
impl Place {
    /// Watch the local IP's place: looked up at launch, when the network changes and on demand.
    pub async fn local() -> Signal<LocalPlace> {
        match app::App::try_global() {
            Some(app) => bridge(app.home.watch_local_place(), LocalPlace::read),
            None => signal(LocalPlace::default()),
        }
    }

    /// Watch where the nodes whose exits have been learned leave, by the names the core gives them.
    pub async fn exits() -> Signal<Vec<NodeExit>> {
        match app::App::try_global() {
            Some(app) => bridge(app.home.watch_exit_places(), |exits| {
                exits.iter().map(NodeExit::from).collect()
            }),
            None => signal(Vec::new()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn local_place_carries_the_trace_and_the_city() {
        assert!(LocalPlace::read(&None) == LocalPlace::default());
        let place = LocalPlace::read(&Some(app::Place {
            ip: std::net::IpAddr::from([198, 51, 100, 23]),
            country: "CN".into(),
            city: Some("上海".into()),
            latitude: Some(31.23),
            longitude: Some(121.47),
        }));
        assert_eq!(place.ip.as_deref(), Some("198.51.100.23"));
        assert_eq!(place.country_code.as_deref(), Some("CN"));
        assert_eq!(place.city.as_deref(), Some("上海"));
        assert_eq!(
            (place.longitude, place.latitude),
            (Some(121.47), Some(31.23))
        );
    }
}
