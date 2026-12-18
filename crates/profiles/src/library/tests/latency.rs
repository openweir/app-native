use super::*;

const TOKYO: &str = "proxies: [{name: Tokyo, type: ss, server: 127.0.0.1, port: 1234}]\n";

async fn record(scene: &Scene, delay_ms: u32, kernel: bool) {
    let key = crate::regions::key("ss", "127.0.0.1", 1234);
    let latency = store::Latency {
        delay_ms,
        measured_at: scene.clock.now(),
    };
    scene
        .library
        .profiles
        .record_latencies(
            std::collections::HashMap::from([((key, "connect"), latency)]),
            kernel,
        )
        .await
        .unwrap();
}

async fn tested(scene: &Scene, id: &ProfileId) -> (Option<u32>, Option<u64>, u64) {
    let node = scene.library.profiles.nodes(id).await.unwrap().remove(0);
    let revision = scene
        .state()
        .latency_revisions
        .get(id)
        .copied()
        .unwrap_or_default();
    (node.delay_ms, node.tested_at, revision)
}

#[tokio::test]
async fn a_kernel_delay_that_holds_moves_its_time_once_a_minute() {
    let scene = Scene::new(TOKYO, "zh-CN");
    let id = scene.import().await;
    let start = 1_800_000_000_000;
    assert_eq!(tested(&scene, &id).await, (None, None, 0));
    record(&scene, 80, true).await;
    assert_eq!(tested(&scene, &id).await, (Some(80), Some(start), 1));
    scene.clock.advance(30.0);
    record(&scene, 80, true).await;
    assert_eq!(tested(&scene, &id).await, (Some(80), Some(start), 1));
    scene.clock.advance(31.0);
    record(&scene, 80, true).await;
    assert_eq!(
        tested(&scene, &id).await,
        (Some(80), Some(start + 61_000), 2)
    );
    scene.clock.advance(1.0);
    record(&scene, 95, true).await;
    assert_eq!(
        tested(&scene, &id).await,
        (Some(95), Some(start + 62_000), 3)
    );
    scene.clock.advance(1.0);
    record(&scene, 95, false).await;
    assert_eq!(
        tested(&scene, &id).await,
        (Some(95), Some(start + 63_000), 4)
    );
}
