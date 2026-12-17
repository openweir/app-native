//! ip-api.com's free endpoint: an address's city and coordinates. Plain HTTP with no key; it takes
//! 15 batch and 45 single requests a minute from each address that asks.

use serde::{Deserialize, Serialize};
use std::{net::IpAddr, sync::Mutex, time::Duration};
use tokio::time::Instant;

pub const FIELDS: &str = "status,countryCode,city,lat,lon,query";
/// The most addresses one batch request takes.
pub const BATCH_SIZE: usize = 100;
pub const MAX_BODY: usize = 64 * 1024;

/// ip-api's language for a BCP 47 tag: one of those it speaks, else English.
pub fn lang(tag: &str) -> &'static str {
    let tag = tag.to_ascii_lowercase().replace('_', "-");
    match tag.split('-').next().unwrap_or_default() {
        "zh" => "zh-CN",
        "pt" => "pt-BR",
        "de" => "de",
        "es" => "es",
        "fr" => "fr",
        "ja" => "ja",
        "ru" => "ru",
        _ => "en",
    }
}

pub fn batch_url(lang: &str) -> String {
    format!("http://ip-api.com/batch?fields={FIELDS}&lang={lang}")
}

/// The city of `ip`, or of the address asking when none.
pub fn single_url(ip: Option<IpAddr>, lang: &str) -> String {
    let ip = ip.map(|ip| ip.to_string()).unwrap_or_default();
    format!("http://ip-api.com/json/{ip}?fields={FIELDS}&lang={lang}")
}

pub fn batch_body(ips: &[IpAddr]) -> Vec<u8> {
    let ips: Vec<String> = ips.iter().map(ToString::to_string).collect();
    serde_json::to_vec(&ips).expect("addresses serialize")
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct City {
    pub ip: IpAddr,
    pub country: String,
    pub city: String,
    pub lat: f64,
    pub lon: f64,
}

#[derive(Deserialize)]
struct Answer {
    status: String,
    #[serde(rename = "countryCode", default)]
    country: String,
    #[serde(default)]
    city: String,
    lat: Option<f64>,
    lon: Option<f64>,
    query: Option<String>,
}

impl Answer {
    fn city(self) -> Option<City> {
        let (lat, lon) = (self.lat?, self.lon?);
        (self.status == "success"
            && !self.city.trim().is_empty()
            && self.country.len() == 2
            && (-90.0..=90.0).contains(&lat)
            && (-180.0..=180.0).contains(&lon))
        .then_some(City {
            ip: self.query?.parse().ok()?,
            country: self.country,
            city: self.city,
            lat,
            lon,
        })
    }
}

/// A single answer's city: none for a failure or an answer without a city.
pub fn parse(body: &[u8]) -> Option<City> {
    serde_json::from_slice::<Answer>(body).ok()?.city()
}

/// The cities of a batch answer, leaving out the addresses it has none for.
pub fn parse_batch(body: &[u8]) -> Vec<City> {
    serde_json::from_slice::<Vec<Answer>>(body)
        .unwrap_or_default()
        .into_iter()
        .filter_map(Answer::city)
        .collect()
}

/// How long ip-api asks to be left alone after an answer: a 429, or no requests left (`X-Rl: 0`),
/// means until the window ends (`X-Ttl` seconds, a minute when it does not say).
pub fn wait(status: u16, remaining: Option<&str>, ttl: Option<&str>) -> Duration {
    let spent = status == 429 || remaining.is_some_and(|left| left.trim() == "0");
    if !spent {
        return Duration::ZERO;
    }
    Duration::from_secs(ttl.and_then(|ttl| ttl.trim().parse().ok()).unwrap_or(60))
}

/// Holds requests of one kind back until ip-api's window ends.
#[derive(Debug, Default)]
pub struct Gate(Mutex<Option<Instant>>);

impl Gate {
    pub fn open(&self) -> bool {
        let until = *self.0.lock().unwrap_or_else(|error| error.into_inner());
        until.is_none_or(|until| Instant::now() >= until)
    }

    pub fn answered(&self, status: u16, remaining: Option<&str>, ttl: Option<&str>) {
        let wait = wait(status, remaining, ttl);
        if !wait.is_zero() {
            *self.0.lock().unwrap_or_else(|error| error.into_inner()) = Some(Instant::now() + wait);
        }
    }
}

#[cfg(test)]
mod tests;
