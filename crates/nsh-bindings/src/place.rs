//! Where the local IP is (D81, D82, D157): the business layer's FreeIPAPI lookup, watched.
use super::bridge;
use nsh_core::prelude::{JsObject, Signal, module, signal};

/// The local IP's address, place and network; all empty until the first lookup succeeds.
#[derive(Clone, Default, PartialEq, JsObject)]
pub struct LocalPlace {
    pub ip: Option<String>,
    pub city: Option<String>,
    pub region: Option<String>,
    pub country_code: Option<String>,
    pub isp: Option<String>,
    pub longitude: Option<f64>,
    pub latitude: Option<f64>,
}

impl LocalPlace {
    fn read(place: &Option<app::Place>) -> Self {
        let Some(place) = place else { return Self::default() };
        Self {
            ip: place.ip.map(|ip| ip.to_string()),
            city: place.city.clone(),
            region: place.region.clone(),
            country_code: place.country_code.clone(),
            isp: place.isp.clone(),
            longitude: place.longitude,
            latitude: place.latitude,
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
}
