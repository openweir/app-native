use super::{HttpClient, Method, Policy, Redirects, Request, Url, ipapi, trace};
use std::{
    net::IpAddr,
    time::{Duration, SystemTime},
};
use tokio::{
    sync::{Mutex, watch},
    time::Instant,
};

#[cfg(test)]
mod tests;

const TIMEOUT: Duration = Duration::from_secs(5);

/// Where this device's address is: its country by Cloudflare's trace, its city by ip-api.com when
/// that knows one in the same country.
#[derive(Clone, Debug, PartialEq)]
pub struct Place {
    pub ip: IpAddr,
    pub country: String,
    pub city: Option<String>,
    pub latitude: Option<f64>,
    pub longitude: Option<f64>,
}

#[derive(Debug, PartialEq, Eq)]
pub enum PlaceError {
    RateLimited(Duration),
    Unanswered,
}

pub struct LocalPlace {
    next: Mutex<Option<Instant>>,
    current: watch::Sender<Option<Place>>,
    updated: watch::Sender<Option<SystemTime>>,
    client: HttpClient,
    cities: ipapi::Gate,
    platform: product::ClientPlatform,
}

impl LocalPlace {
    pub fn new(platform: product::ClientPlatform) -> Self {
        Self {
            next: Mutex::new(None),
            current: watch::Sender::new(None),
            updated: watch::Sender::new(None),
            client: direct(reqwest::Client::builder()),
            cities: ipapi::Gate::default(),
            platform,
        }
    }

    pub fn subscribe(&self) -> watch::Receiver<Option<Place>> {
        self.current.subscribe()
    }

    pub fn updated_at(&self) -> Option<SystemTime> {
        *self.updated.borrow()
    }

    /// Looks the place up again, at most once a minute; the city's name in ip-api's `lang`.
    pub async fn refresh(&self, lang: &str) -> Result<Place, PlaceError> {
        let mut next = self.next.lock().await;
        let now = Instant::now();
        if let Some(deadline) = *next
            && deadline > now
        {
            return Err(PlaceError::RateLimited(deadline - now));
        }
        *next = Some(now + Duration::from_secs(60));
        drop(next);
        let user_agent = product::config_user_agent(self.platform);
        let (trace, city) = tokio::join!(
            trace::direct(&self.client, &user_agent, TIMEOUT),
            self.city(&user_agent, lang),
        );
        let trace = trace.ok_or(PlaceError::Unanswered)?;
        let city = city.filter(|city| city.country == trace.country);
        let place = Place {
            ip: trace.ip,
            country: trace.country,
            latitude: city.as_ref().map(|city| city.lat),
            longitude: city.as_ref().map(|city| city.lon),
            city: city.map(|city| city.city),
        };
        self.updated.send_replace(Some(SystemTime::now()));
        self.current.send_if_modified(|current| {
            if current.as_ref() == Some(&place) {
                return false;
            }
            *current = Some(place.clone());
            true
        });
        Ok(place)
    }

    async fn city(&self, user_agent: &str, lang: &str) -> Option<ipapi::City> {
        if !self.cities.open() {
            return None;
        }
        let url = Url::parse(&ipapi::single_url(None, lang)).ok()?;
        let response = self
            .client
            .send(
                Request::new(Method::GET, url),
                &Policy {
                    user_agent: user_agent.into(),
                    timeout: TIMEOUT,
                    max_body: ipapi::MAX_BODY,
                    redirects: Redirects::Never,
                    headers: vec![],
                    scrub: vec![],
                },
            )
            .await
            .ok()?;
        let header = |name: &str| response.headers.get(name)?.to_str().ok();
        self.cities
            .answered(response.status, header("x-rl"), header("x-ttl"));
        (response.status == 200 && !response.truncated)
            .then(|| ipapi::parse(&response.body))
            .flatten()
    }
}

fn direct(builder: reqwest::ClientBuilder) -> HttpClient {
    HttpClient {
        client: builder
            .use_rustls_tls()
            .no_proxy()
            .pool_max_idle_per_host(0)
            .retry(reqwest::retry::never())
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .ok(),
        #[cfg(any(test, feature = "testing"))]
        mock: None,
    }
}
