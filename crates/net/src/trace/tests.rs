use super::*;
use serde_json::Value;
use std::sync::{Arc, Mutex};

const CASES: &str = include_str!("../../../../resources/region-cases.json");

#[test]
fn trace_answers_read_as_every_client_reads_them() {
    let cases: Value = serde_json::from_str(CASES).unwrap();
    for case in cases["traces"].as_array().unwrap() {
        let status = case["status"].as_u64().unwrap() as u16;
        let body = case["body"].as_str().unwrap();
        let want = case["exit"].as_object().map(|exit| Trace {
            ip: exit["ip"].as_str().unwrap().parse().unwrap(),
            country: exit["country"].as_str().unwrap().into(),
        });
        assert_eq!(parse(status, body.as_bytes()), want, "{body}");
    }
}

fn client(
    answer: impl Fn(&str) -> Option<(u64, &'static str)> + Send + Sync + 'static,
) -> (HttpClient, Arc<Mutex<Vec<String>>>) {
    let asked = Arc::new(Mutex::new(Vec::new()));
    let seen = asked.clone();
    let client = HttpClient {
        client: None,
        mock: Some(Arc::new(move |request: Request| {
            let url = request.url().to_string();
            seen.lock().unwrap().push(url.clone());
            let reply = answer(&url);
            Box::pin(async move {
                let Some((after, body)) = reply else {
                    return Err(crate::NetError::Transport("refused".into()));
                };
                tokio::time::sleep(Duration::from_millis(after)).await;
                Ok(http::Response::new(body).into())
            })
        })),
    };
    (client, asked)
}

#[tokio::test(start_paused = true)]
async fn the_race_adds_an_endpoint_every_quarter_second_until_one_answers() {
    let (client, asked) = client(|url| match url {
        "https://1.0.0.1/cdn-cgi/trace" => Some((10, "ip=198.51.100.23\nloc=CN\n")),
        _ => Some((60_000, "")),
    });
    let start = Instant::now();
    let trace = direct(&client, "test", Duration::from_secs(5))
        .await
        .unwrap();
    assert_eq!(trace.ip.to_string(), "198.51.100.23");
    assert_eq!(trace.country, "CN");
    assert_eq!(start.elapsed(), STAGGER + Duration::from_millis(10));
    assert_eq!(*asked.lock().unwrap(), DIRECT[..2]);
}

#[tokio::test(start_paused = true)]
async fn a_failed_endpoint_brings_the_next_one_at_once() {
    let (client, asked) = client(|url| match url {
        "https://1.1.1.1/cdn-cgi/trace" | "https://1.0.0.1/cdn-cgi/trace" => None,
        "https://[2606:4700:4700::1111]/cdn-cgi/trace" => Some((0, "ip=2001:db8::5\nloc=US\n")),
        _ => Some((60_000, "")),
    });
    let start = Instant::now();
    let trace = direct(&client, "test", Duration::from_secs(5))
        .await
        .unwrap();
    assert_eq!(trace.country, "US");
    assert_eq!(start.elapsed(), Duration::ZERO);
    assert_eq!(*asked.lock().unwrap(), DIRECT[..3]);
}

#[tokio::test(start_paused = true)]
async fn no_valid_answer_leaves_no_trace() {
    let (client, asked) = client(|_| Some((0, "ip=203.0.113.8\nloc=XX\n")));
    assert_eq!(direct(&client, "test", Duration::from_secs(5)).await, None);
    assert_eq!(*asked.lock().unwrap(), DIRECT);
}
