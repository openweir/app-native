use super::{HttpClient, Method, Policy, Request, Response, Url};
use std::sync::{
    Arc,
    atomic::{AtomicUsize, Ordering},
};
use tokio::{sync::Mutex, task::JoinSet};

/// Copies of one file on several hosts. The first fetch asks them all at once and remembers the
/// host that answered first; later fetches start there and go on in order.
pub struct Sources {
    client: HttpClient,
    policy: Arc<Policy>,
    first: AtomicUsize,
    timed: Mutex<bool>,
}

impl Sources {
    pub fn new(client: HttpClient, policy: Policy) -> Self {
        Self {
            client,
            policy: Arc::new(policy),
            first: AtomicUsize::new(0),
            timed: Mutex::new(false),
        }
    }

    /// The first answer `f` accepts from a host that replied in full with 200.
    pub async fn first_answer<T>(
        &self,
        urls: &[Url],
        f: impl AsyncFn(Response) -> Option<T>,
    ) -> Option<T> {
        {
            let mut timed = self.timed.lock().await;
            if !*timed && urls.len() > 1 {
                let answer = self.race(urls, &f).await;
                *timed = answer.is_some();
                return answer;
            }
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
