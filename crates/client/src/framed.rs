use super::{DuplexStream, ErrorCode, KernelError, StreamTransport};
use prost::Message;
use protocol::{budget::stamp_deadline, frame, frame::Kind, pb};
use std::{
    collections::HashMap,
    sync::{
        Arc, Mutex as StdMutex,
        atomic::{AtomicU64, Ordering},
    },
    time::Duration,
};
use tokio::{
    io::{self, AsyncWriteExt},
    sync::{Mutex, Semaphore, oneshot, watch},
    time::{Instant, timeout},
};

const VERSION: u32 = product::PROTOCOL_VERSION as u32;
const MAX_IN_FLIGHT: usize = 16;

/// Multiplexed requests matched by id.
pub struct FramedConnection {
    transport: Arc<dyn StreamTransport>,
    session: Mutex<Option<Arc<Session>>>,
    next_id: AtomicU64,
}

impl FramedConnection {
    /// Create a lazy connection.
    pub fn new(transport: Arc<dyn StreamTransport>) -> Self {
        Self {
            transport,
            session: Mutex::new(None),
            next_id: AtomicU64::new(1),
        }
    }

    async fn connected(&self) -> Result<Arc<Session>, KernelError> {
        let mut current = self.session.lock().await;
        if let Some(session) = current.as_ref().filter(|session| !*session.closed.borrow()) {
            return Ok(session.clone());
        }
        let session = Session::open(self.transport.open().await?);
        *current = Some(session.clone());
        Ok(session)
    }

    /// Include opening, send lock and response in one budget.
    pub async fn call(
        &self,
        mut request: pb::Request,
        budget: Duration,
    ) -> Result<pb::Response, KernelError> {
        let started = Instant::now();
        timeout(budget, async {
            let session = self.connected().await?;
            request.id = self.next_id.fetch_add(1, Ordering::Relaxed);
            request.protocol_version = VERSION;
            let mut closed = session.closed.subscribe();
            let mut call = Call {
                session: &session,
                id: request.id,
                abort_on_drop: true,
            };
            tokio::select! {
                biased;
                result = call.run(request, started, budget) => result,
                _ = closed.wait_for(|value| *value) => Err(connection_closed()),
            }
        })
        .await
        .map_err(|_| timed_out())?
    }
}

type Stream = Box<dyn DuplexStream>;
type Pending = StdMutex<HashMap<u64, oneshot::Sender<pb::Response>>>;

struct Session {
    writer: Arc<Mutex<Option<io::WriteHalf<Stream>>>>,
    pending: Arc<Pending>,
    closed: watch::Sender<bool>,
    slots: Semaphore,
}

impl Session {
    fn open(stream: Stream) -> Arc<Self> {
        let (reader, writer) = io::split(stream);
        let writer = Arc::new(Mutex::new(Some(writer)));
        let pending = Arc::new(Pending::default());
        let (closed, mut shutdown) = watch::channel(false);
        let session = Arc::new(Self {
            writer: writer.clone(),
            pending: pending.clone(),
            closed: closed.clone(),
            slots: Semaphore::new(MAX_IN_FLIGHT),
        });
        tokio::spawn(async move {
            tokio::select! {
                biased;
                _ = shutdown.changed() => (),
                _ = read_responses(reader, &pending) => { closed.send_replace(true); }
            }
            writer.lock().await.take();
        });
        session
    }
}

impl Drop for Session {
    fn drop(&mut self) {
        self.closed.send_replace(true);
    }
}

async fn read_responses(mut reader: io::ReadHalf<Stream>, pending: &Pending) {
    while let Ok(payload) = frame::read_frame(&mut reader, Kind::Response).await {
        let Ok(response) = pb::Response::decode(payload.as_slice()) else {
            break;
        };
        if response.protocol_version != VERSION {
            break;
        }
        let sender = pending
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .remove(&response.id);
        if let Some(sender) = sender {
            let _ = sender.send(response);
        }
    }
}

struct Call<'session> {
    session: &'session Session,
    id: u64,
    abort_on_drop: bool,
}

impl Drop for Call<'_> {
    fn drop(&mut self) {
        if self.abort_on_drop {
            self.session.closed.send_replace(true);
        }
        self.session
            .pending
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .remove(&self.id);
    }
}

impl Call<'_> {
    async fn run(
        &mut self,
        mut request: pb::Request,
        started: Instant,
        budget: Duration,
    ) -> Result<pb::Response, KernelError> {
        let _slot = self
            .session
            .slots
            .acquire()
            .await
            .map_err(|_| connection_closed())?;
        let (sender, receiver) = oneshot::channel();
        {
            let mut guard = self.session.writer.lock().await;
            if *self.session.closed.borrow() {
                return Err(connection_closed());
            }
            stamp_deadline(&mut request, budget.saturating_sub(started.elapsed()))
                .map_err(|_| timed_out())?;
            if request.encoded_len() > frame::MAX_REQUEST {
                self.abort_on_drop = false;
                return Err(invalid_request());
            }
            let bytes = frame::encode(Kind::Request, &request.encode_to_vec())
                .map_err(|_| invalid_request())?;
            if started.elapsed() >= budget {
                return Err(timed_out());
            }
            let mut writer = guard.take().ok_or_else(connection_closed)?;
            self.session
                .pending
                .lock()
                .unwrap_or_else(|error| error.into_inner())
                .insert(self.id, sender);
            writer
                .write_all(&bytes)
                .await
                .map_err(|_| connection_closed())?;
            writer.flush().await.map_err(|_| connection_closed())?;
            *guard = Some(writer);
            self.abort_on_drop = false;
        }
        let response = receiver.await.map_err(|_| connection_closed())?;
        if let Some(pb::response::Result::Error(error)) = response.result {
            return Err(host_error(error));
        }
        Ok(response)
    }
}

fn invalid_request() -> KernelError {
    KernelError {
        code: ErrorCode::InvalidRequest,
        message: "request exceeds frame limit".into(),
        retryable: false,
    }
}

fn timed_out() -> KernelError {
    KernelError {
        code: ErrorCode::Timeout,
        message: "request timed out".into(),
        retryable: true,
    }
}

fn connection_closed() -> KernelError {
    KernelError {
        code: ErrorCode::ConnectionClosed,
        message: "control connection closed".into(),
        retryable: true,
    }
}

pub(super) fn host_error(error: pb::Error) -> KernelError {
    let code = match error.code.as_str() {
        "invalid_request" => ErrorCode::InvalidRequest,
        "unsupported_protocol_version" => ErrorCode::UnsupportedProtocolVersion,
        "unsupported_method" => ErrorCode::UnsupportedMethod,
        "not_implemented" => ErrorCode::NotImplemented,
        "not_claimed" => ErrorCode::NotClaimed,
        "owned_by_other_user" => ErrorCode::OwnedByOtherUser,
        "service_restarting" => ErrorCode::ServiceRestarting,
        "invalid_config" => ErrorCode::InvalidConfig,
        "not_running" => ErrorCode::NotRunning,
        "already_running" => ErrorCode::AlreadyRunning,
        "apply_failed" => ErrorCode::ApplyFailed,
        "inbound_failed" => ErrorCode::InboundFailed,
        "system_proxy_failed" => ErrorCode::SystemProxyFailed,
        "system_proxy_unavailable" => ErrorCode::SystemProxyUnavailable,
        "started_without_system_proxy" => ErrorCode::StartedWithoutSystemProxy,
        "provider_update_failed" => ErrorCode::ProviderUpdateFailed,
        "mesh_login_failed" => ErrorCode::MeshLoginFailed,
        "claim_failed" => ErrorCode::ClaimFailed,
        "take_over_failed" => ErrorCode::TakeOverFailed,
        "unknown_subscription" => ErrorCode::UnknownSubscription,
        "too_many_subscriptions" => ErrorCode::TooManySubscriptions,
        "operation_failed" => ErrorCode::OperationFailed,
        "timeout" => ErrorCode::Timeout,
        "cancelled" => ErrorCode::Cancelled,
        "core_unresponsive" => ErrorCode::CoreUnresponsive,
        "response_too_large" => ErrorCode::ResponseTooLarge,
        "internal_error" => ErrorCode::InternalError,
        _ => ErrorCode::Other(error.code),
    };
    KernelError {
        code,
        message: error.message,
        retryable: error.retryable,
    }
}

#[cfg(test)]
mod tests;
