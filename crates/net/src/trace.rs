//! Cloudflare's trace: the address a request comes from and that address's country. Asked through
//! a node it tells where the node's traffic leaves; asked directly, where this device is.

use super::{HttpClient, Method, Policy, Redirects, Request, Url};
use std::{net::IpAddr, time::Duration};
use tokio::{
    task::JoinSet,
    time::{Instant, sleep_until},
};

/// Asked through a node, the second only when the first fails: plain HTTP, since the way to the
/// node is encrypted already.
pub const THROUGH_NODE: [&str; 2] = [
    "http://cp.cloudflare.com/cdn-cgi/trace",
    "http://openweir.org/cdn-cgi/trace",
];

/// Raced directly: the first at once, one more every [`STAGGER`] (or as soon as one fails) while
/// no valid answer has come.
pub const DIRECT: [&str; 6] = [
    "https://1.1.1.1/cdn-cgi/trace",
    "https://1.0.0.1/cdn-cgi/trace",
    "https://[2606:4700:4700::1111]/cdn-cgi/trace",
    "https://[2606:4700:4700::1001]/cdn-cgi/trace",
    "https://openweir.org/cdn-cgi/trace",
    "https://www.openweir.org/cdn-cgi/trace",
];

pub const STAGGER: Duration = Duration::from_millis(250);
pub const MAX_BODY: usize = 4096;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Trace {
    pub ip: IpAddr,
    pub country: String,
}

/// A trace answer's address and country: status 200, an `ip=` line and a `loc=` line with two
/// capital letters, neither unknown (XX) nor Tor (T1).
pub fn parse(status: u16, body: &[u8]) -> Option<Trace> {
    if status != 200 {
        return None;
    }
    let text = String::from_utf8_lossy(body);
    let (mut ip, mut country) = (None, None);
    for line in text.lines() {
        if let Some(value) = line.strip_prefix("ip=") {
            ip = value.parse().ok();
        } else if let Some(value) = line.strip_prefix("loc=") {
            country = Some(value).filter(|code| known(code)).map(str::to_owned);
        }
    }
    Some(Trace {
        ip: ip?,
        country: country?,
    })
}

fn known(code: &str) -> bool {
    code.len() == 2 && code.bytes().all(|byte| byte.is_ascii_uppercase()) && code != "XX"
}

/// Where this device is, by the first valid answer of the [`DIRECT`] race; the others are dropped
/// with it, which closes their connections.
pub async fn direct(client: &HttpClient, user_agent: &str, timeout: Duration) -> Option<Trace> {
    let mut urls = DIRECT.iter();
    let mut pending = JoinSet::new();
    let mut start = |pending: &mut JoinSet<Option<Trace>>| {
        let Some(url) = urls.next() else {
            return false;
        };
        let client = client.clone();
        let policy = Policy {
            user_agent: user_agent.into(),
            timeout,
            max_body: MAX_BODY,
            redirects: Redirects::Never,
            headers: vec![],
            scrub: vec![],
        };
        let url = Url::parse(url).expect("static trace endpoint");
        pending.spawn(async move {
            let response = client
                .send(Request::new(Method::GET, url), &policy)
                .await
                .ok()?;
            parse(response.status, &response.body)
        });
        true
    };
    let mut more = start(&mut pending);
    let mut next = Instant::now() + STAGGER;
    loop {
        tokio::select! {
            joined = pending.join_next() => match joined {
                Some(Ok(Some(trace))) => return Some(trace),
                Some(_) => {
                    more = more && start(&mut pending);
                    next = Instant::now() + STAGGER;
                }
                None if more => {
                    more = start(&mut pending);
                    next = Instant::now() + STAGGER;
                }
                None => return None,
            },
            () = sleep_until(next), if more => {
                more = start(&mut pending);
                next = Instant::now() + STAGGER;
            }
        }
    }
}

#[cfg(test)]
mod tests;
