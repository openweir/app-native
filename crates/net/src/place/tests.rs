use super::*;
use std::sync::{Arc, Mutex as SyncMutex};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpListener,
};

async fn server(replies: Vec<(u16, &'static str)>) -> Url {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = Url::parse(&format!(
        "http://{}/cdn-cgi/trace",
        listener.local_addr().unwrap()
    ))
    .unwrap();
    tokio::spawn(async move {
        for (status, body) in replies {
            let (mut stream, _) = listener.accept().await.unwrap();
            let mut request = Vec::new();
            while !request.ends_with(b"\r\n\r\n") {
                request.push(stream.read_u8().await.unwrap());
            }
            assert!(request.starts_with(b"GET /cdn-cgi/trace HTTP/1.1\r\n"));
            let response = format!(
                "HTTP/1.1 {status} Reply\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            );
            stream.write_all(response.as_bytes()).await.unwrap();
        }
    });
    url
}

#[tokio::test]
async fn bypasses_configured_proxy() {
    let url = server(vec![(200, "ip=198.51.100.23\nloc=CN\n")]).await;
    let proxy = server(vec![(502, "")]).await;
    let builder = reqwest::Client::builder().proxy(reqwest::Proxy::all(proxy).unwrap());
    let response = direct(builder)
        .send(
            Request::new(Method::GET, url),
            &Policy {
                user_agent: "test".into(),
                timeout: TIMEOUT,
                max_body: trace::MAX_BODY,
                redirects: Redirects::Never,
                headers: vec![],
                scrub: vec![],
            },
        )
        .await
        .unwrap();
    assert_eq!(
        trace::parse(response.status, &response.body)
            .unwrap()
            .country,
        "CN"
    );
}

type Replies = Arc<SyncMutex<Vec<(&'static str, u16, &'static str)>>>;

/// Answers each request with the first reply scripted for its URL, which it then drops; a URL
/// with none left is refused.
fn scripted(local: &mut LocalPlace, replies: Vec<(&'static str, u16, &'static str)>) -> Replies {
    let replies: Replies = Arc::new(SyncMutex::new(replies));
    let script = replies.clone();
    local.client.mock = Some(Arc::new(move |request| {
        assert_eq!(request.method(), Method::GET);
        let url = request.url().to_string();
        let mut script = script.lock().unwrap();
        let reply = script
            .iter()
            .position(|(target, ..)| *target == url)
            .map(|at| script.remove(at));
        Box::pin(async move {
            let Some((_, status, body)) = reply else {
                return Err(crate::NetError::Transport("refused".into()));
            };
            Ok(http::Response::builder()
                .status(status)
                .body(body)
                .unwrap()
                .into())
        })
    }));
    replies
}

const CITY: &str =
    "http://ip-api.com/json/?fields=status,countryCode,city,lat,lon,query&lang=zh-CN";

#[tokio::test(start_paused = true)]
async fn the_trace_gives_the_country_and_ip_api_the_city() {
    let mut local = LocalPlace::new(product::ClientPlatform::Ios);
    scripted(
        &mut local,
        vec![
            (trace::DIRECT[0], 200, "ip=198.51.100.23\nloc=CN\n"),
            (
                CITY,
                200,
                r#"{"status":"success","countryCode":"CN","city":"上海","lat":31.23,"lon":121.47,"query":"198.51.100.23"}"#,
            ),
        ],
    );
    assert_eq!(
        local.refresh("zh-CN").await.unwrap(),
        Place {
            ip: "198.51.100.23".parse().unwrap(),
            country: "CN".into(),
            city: Some("上海".into()),
            latitude: Some(31.23),
            longitude: Some(121.47),
        }
    );
}

#[tokio::test(start_paused = true)]
async fn a_city_elsewhere_or_none_leaves_the_country_alone() {
    let mut local = LocalPlace::new(product::ClientPlatform::Android);
    scripted(
        &mut local,
        vec![
            (trace::DIRECT[0], 200, "ip=198.51.100.23\nloc=CN\n"),
            (
                CITY,
                200,
                r#"{"status":"success","countryCode":"HK","city":"Hong Kong","lat":22.3,"lon":114.2,"query":"198.51.100.23"}"#,
            ),
            (trace::DIRECT[0], 200, "ip=198.51.100.23\nloc=CN\n"),
            (CITY, 429, ""),
        ],
    );
    let bare = Place {
        ip: "198.51.100.23".parse().unwrap(),
        country: "CN".into(),
        city: None,
        latitude: None,
        longitude: None,
    };
    assert_eq!(local.refresh("zh-CN").await.unwrap(), bare);
    tokio::time::advance(Duration::from_secs(60)).await;
    assert_eq!(local.refresh("zh-CN").await.unwrap(), bare);
    assert!(!local.cities.open());
}

#[tokio::test(start_paused = true)]
async fn failed_lookups_keep_the_last_place_and_the_minute_guard() {
    let mut local = LocalPlace::new(product::ClientPlatform::Ios);
    let replies = scripted(
        &mut local,
        vec![(trace::DIRECT[0], 200, "ip=198.51.100.23\nloc=CN\n")],
    );
    let mut changes = local.subscribe();
    assert!(local.updated_at().is_none());
    let place = local.refresh("en").await.unwrap();
    assert_eq!(changes.borrow_and_update().as_ref(), Some(&place));
    let time = local.updated_at().unwrap();
    assert_eq!(
        local.refresh("en").await,
        Err(PlaceError::RateLimited(Duration::from_secs(60)))
    );
    tokio::time::advance(Duration::from_secs(60)).await;
    assert_eq!(local.refresh("en").await, Err(PlaceError::Unanswered));
    assert_eq!(local.updated_at(), Some(time));
    assert_eq!(changes.borrow().as_ref(), Some(&place));
    tokio::time::advance(Duration::from_secs(60)).await;
    replies
        .lock()
        .unwrap()
        .push((trace::DIRECT[1], 200, "ip=198.51.100.23\nloc=CN\n"));
    assert_eq!(local.refresh("en").await, Ok(place));
    assert!(!changes.has_changed().unwrap());
}
