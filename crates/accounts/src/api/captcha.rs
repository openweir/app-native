use super::*;
use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD};
use serde::Deserialize;
use std::{
    sync::atomic::{AtomicUsize, Ordering},
    time::Instant,
};
use tokio::{sync::oneshot, task::JoinSet};

const COUNT: usize = 32;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Challenge {
    token: String,
    algorithm: String,
    count: usize,
    bits: u32,
    expires_at: jiff::Timestamp,
}

#[derive(Deserialize)]
struct Payload {
    seed: String,
    count: usize,
    bits: u32,
    exp: i64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Answer {
    captcha_token: String,
    expires_at: jiff::Timestamp,
}

fn invalid() -> ProviderError {
    error(CaptchaRequired, "verification failed")
}

impl Challenge {
    fn validate(&self, now: f64) -> Result<([u8; 16], Instant), ProviderError> {
        let expiry = self.expires_at.as_millisecond();
        let remaining = expiry as f64 / 1000. - now;
        if !valid_token(&self.token)
            || self.algorithm != "sha256"
            || self.count != COUNT
            || !matches!(self.bits, 14 | 16 | 18)
            || remaining <= 0.
        {
            return Err(invalid());
        }
        let (body, signature) = self.token.split_once('.').ok_or_else(invalid)?;
        let payload: Payload =
            serde_json::from_slice(&URL_SAFE_NO_PAD.decode(body).map_err(|_| invalid())?)
                .map_err(|_| invalid())?;
        if signature.is_empty()
            || signature.contains('.')
            || payload.bits != self.bits
            || payload.count != self.count
            || payload.exp != expiry
        {
            return Err(invalid());
        }
        let seed: [u8; 16] = URL_SAFE_NO_PAD
            .decode(payload.seed)
            .map_err(|_| invalid())?
            .try_into()
            .map_err(|_| invalid())?;
        Ok((
            seed,
            Instant::now() + Duration::from_secs_f64(remaining.min(120.)),
        ))
    }
}

impl HttpProviderApi {
    pub(super) async fn exchange_captcha(
        &self,
        origin: &Origin,
    ) -> Result<CaptchaProof, ProviderError> {
        let reply = self
            .send(
                origin.page("/api/v1/captcha/challenge"),
                Endpoint::Challenge,
                None,
            )
            .await?;
        let challenge: Challenge = wire::read(&reply, CaptchaRequired)?;
        let (seed, deadline) = challenge.validate((self.now)())?;
        let nonces = solve(seed, challenge.bits, deadline).await?;
        let reply = self
            .send(
                origin.page("/api/v1/captcha/redeem"),
                Endpoint::Redeem,
                Some(Body::Redeem {
                    token: &challenge.token,
                    nonces: &nonces,
                }),
            )
            .await?;
        let answer: Answer = wire::read(&reply, CaptchaRequired)?;
        let now = (self.now)();
        let expiry = answer.expires_at.as_millisecond() as f64 / 1000.;
        if !valid_token(&answer.captcha_token) || expiry <= now {
            return Err(invalid());
        }
        Ok(CaptchaProof {
            origin: origin.clone(),
            token: Secret::new(answer.captcha_token),
            expires_at: expiry.min(now + 300.),
        })
    }
}

// Independent v1 challenges can be computed concurrently. A dropped receiver
// cancels the outstanding work even if a blocking task has already started.
// Keep the scheduler bounded and put answers back in the API's index order.
async fn solve(seed: [u8; 16], bits: u32, deadline: Instant) -> Result<Vec<String>, ProviderError> {
    let workers = std::thread::available_parallelism().map_or(1, |n| n.get().min(4));
    let next = Arc::new(AtomicUsize::new(0));
    let mut tasks = JoinSet::new();
    let (cancel, _guard) = oneshot::channel::<()>();
    let cancel = Arc::new(cancel);
    for _ in 0..workers {
        let (next, cancel) = (next.clone(), cancel.clone());
        tasks.spawn_blocking(move || run_solver(seed, bits, deadline, &cancel, &next));
    }
    let mut answers = vec![String::new(); COUNT];
    while let Some(result) = tasks.join_next().await {
        for (index, answer) in result.map_err(|_| invalid())?? {
            answers[index] = answer;
        }
    }
    Ok(answers)
}

fn run_solver(
    seed: [u8; 16],
    bits: u32,
    deadline: Instant,
    cancel: &oneshot::Sender<()>,
    next: &AtomicUsize,
) -> Result<Vec<(usize, String)>, ProviderError> {
    let mut answers = Vec::new();
    loop {
        let index = next.fetch_add(1, Ordering::Relaxed);
        if index >= COUNT {
            break;
        }
        let mut start = 0;
        loop {
            if cancel.is_closed() || Instant::now() >= deadline || start >= 1 << 24 {
                return Err(invalid());
            }
            let end = start + 4096;
            if let Some(found) = api_pow::search(&seed, index as u32, bits, start, end) {
                answers.push((index, found.to_string()));
                break;
            }
            start = end;
        }
    }
    Ok(answers)
}
