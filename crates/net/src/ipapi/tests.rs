use super::*;
use serde_json::Value;

const CASES: &str = include_str!("../../../../resources/region-cases.json");

fn cases() -> Value {
    serde_json::from_str(CASES).unwrap()
}

fn city(value: &Value) -> Option<City> {
    value.as_object()?;
    Some(serde_json::from_value(value.clone()).unwrap())
}

#[test]
fn answers_read_as_every_client_reads_them() {
    let cases = cases();
    for case in cases["cities"].as_array().unwrap() {
        let body = case["body"].as_str().unwrap();
        assert_eq!(parse(body.as_bytes()), city(&case["city"]), "{body}");
    }
    let batch = &cases["batch"];
    let ips: Vec<IpAddr> = batch["ips"]
        .as_array()
        .unwrap()
        .iter()
        .map(|ip| ip.as_str().unwrap().parse().unwrap())
        .collect();
    assert_eq!(
        batch_body(&ips),
        batch["request"].as_str().unwrap().as_bytes()
    );
    let want: Vec<City> = batch["cities"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(city)
        .collect();
    assert_eq!(
        parse_batch(batch["body"].as_str().unwrap().as_bytes()),
        want
    );
    assert!(parse_batch(b"<html>").is_empty());
}

#[test]
fn requests_and_languages_match_the_other_clients() {
    let cases = cases();
    let urls = &cases["urls"];
    let lang = urls["lang"].as_str().unwrap();
    assert_eq!(batch_url(lang), urls["batch"].as_str().unwrap());
    assert_eq!(
        single_url(Some("203.0.113.7".parse().unwrap()), lang),
        urls["single"].as_str().unwrap()
    );
    assert_eq!(single_url(None, lang), urls["local"].as_str().unwrap());
    for case in cases["langs"].as_array().unwrap() {
        let tag = case["tag"].as_str().unwrap();
        assert_eq!(super::lang(tag), case["lang"].as_str().unwrap(), "{tag}");
    }
}

#[tokio::test(start_paused = true)]
async fn spent_windows_hold_requests_back_until_they_end() {
    for case in cases()["limits"].as_array().unwrap() {
        let header = |name: &str| case["headers"][name].as_str();
        let status = case["status"].as_u64().unwrap() as u16;
        let seconds = case["wait"].as_u64().unwrap();
        assert_eq!(
            wait(status, header("X-Rl"), header("X-Ttl")),
            Duration::from_secs(seconds),
            "{case}"
        );
        let gate = Gate::default();
        gate.answered(status, header("X-Rl"), header("X-Ttl"));
        assert_eq!(gate.open(), seconds == 0);
        tokio::time::advance(Duration::from_secs(seconds)).await;
        assert!(gate.open());
    }
}
