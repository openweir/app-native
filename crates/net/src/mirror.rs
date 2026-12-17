use super::{HttpClient, Method, Policy, Request, Response, Url};
use std::sync::{
    Arc,
    atomic::{AtomicU8, AtomicUsize, Ordering},
};
use tokio::task::JoinSet;

/// Copies of one file on several hosts. The first fetch asks them all at once and remembers the
/// host that answered first; fetches meanwhile and later start there and go on in order.
pub struct Sources {
    client: HttpClient,
    policy: Arc<Policy>,
    first: AtomicUsize,
    timing: AtomicU8,
}

const UNTIMED: u8 = 0;
const RACING: u8 = 1;
const TIMED: u8 = 2;

impl Sources {
    pub fn new(client: HttpClient, policy: Policy) -> Self {
        Self {
            client,
            policy: Arc::new(policy),
            first: AtomicUsize::new(0),
            timing: AtomicU8::new(UNTIMED),
        }
    }

    /// The first answer `f` accepts from a host that replied in full with 200.
    pub async fn first_answer<T>(
        &self,
        urls: &[Url],
        f: impl AsyncFn(Response) -> Option<T>,
    ) -> Option<T> {
        if urls.len() > 1
            && self
                .timing
                .compare_exchange(UNTIMED, RACING, Ordering::AcqRel, Ordering::Acquire)
                .is_ok()
        {
            let answer = self.race(urls, &f).await;
            let timing = if answer.is_some() { TIMED } else { UNTIMED };
            self.timing.store(timing, Ordering::Release);
            return answer;
        }
        let first = self.first.load(Ordering::Relaxed);
        for step in 0..urls.len() {
            let index = (first + step) % urls.len();
            if let Some(answer) = self.accept(self.send(&urls[index]).await, &f).await {
                self.first.store(index, Ordering::Relaxed);
                return Some(answer);
            }
        }
        None
    }

    async fn race<T>(&self, urls: &[Url], f: &impl AsyncFn(Response) -> Option<T>) -> Option<T> {
        let mut tasks = JoinSet::new();
        for (index, url) in urls.iter().enumerate() {
            let (client, policy) = (self.client.clone(), self.policy.clone());
            let request = Request::new(Method::GET, url.clone());
            tasks.spawn(async move { (index, client.send(request, &policy).await.ok()) });
        }
        while let Some(joined) = tasks.join_next().await {
            let Ok((index, reply)) = joined else {
                continue;
            };
            if let Some(answer) = self.accept(reply, f).await {
                self.first.store(index, Ordering::Relaxed);
                return Some(answer);
            }
        }
        None
    }

    async fn send(&self, url: &Url) -> Option<Response> {
        let request = Request::new(Method::GET, url.clone());
        self.client.send(request, &self.policy).await.ok()
    }

    async fn accept<T>(
        &self,
        reply: Option<Response>,
        f: &impl AsyncFn(Response) -> Option<T>,
    ) -> Option<T> {
        let reply = reply.filter(|reply| reply.status == 200 && !reply.truncated)?;
        f(reply).await
    }
}
