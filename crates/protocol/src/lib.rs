//! Control wire types, framing and request budgets.

/// Generated control v1 messages.
#[allow(
    clippy::large_enum_variant,
    reason = "Preserve prost's generated oneof layout"
)]
pub mod pb {
    mod validate;
    pub use validate::{ValidateRequest, validate_request};

    include!(concat!(env!("OUT_DIR"), "/openweir.control.v1.rs"));
}

/// Stream envelope; message transports use bare protobuf.
pub mod frame {
    use product::{FRAME_MAGIC, PROTOCOL_VERSION};

    /// Size in bytes of the little-endian envelope.
    pub const HEADER_SIZE: usize = 12;
    /// Maximum request payload, excluding the header.
    pub const MAX_REQUEST: usize = 16 << 20;
    /// Maximum response payload, excluding the header.
    pub const MAX_RESPONSE: usize = 8 << 20;
    /// Framing failure before protobuf decoding.
    #[derive(Debug)]
    pub enum FrameError {
        BadMagic,
        UnsupportedVersion(u16),
        UnexpectedKind(u16),
        InvalidLength(usize),
        Io(std::io::Error),
    }
    impl FrameError {
        /// Stable, untranslated error identifier for feedback and diagnostics.
        pub fn code(&self) -> &str {
            match self {
                Self::BadMagic => "bad_magic",
                Self::UnsupportedVersion(_) => "unsupported_version",
                Self::UnexpectedKind(_) => "unexpected_kind",
                Self::InvalidLength(_) => "invalid_length",
                Self::Io(_) => "io",
            }
        }
    }

    /// Expected direction of a frame.
    #[derive(Debug, Clone, PartialEq, Eq, Copy)]
    pub enum Kind {
        Request = 1,
        Response = 2,
    }

    impl Kind {
        fn check_length(self, length: usize) -> Result<usize, FrameError> {
            let limit = match self {
                Self::Request => MAX_REQUEST,
                Self::Response => MAX_RESPONSE,
            };
            if (1..=limit).contains(&length) {
                Ok(length)
            } else {
                Err(FrameError::InvalidLength(length))
            }
        }
    }

    /// Prefix a nonempty, bounded payload with its protocol header.
    pub fn encode(kind: Kind, payload: &[u8]) -> Result<Vec<u8>, FrameError> {
        let length = kind.check_length(payload.len())?;
        let mut frame = Vec::with_capacity(HEADER_SIZE + length);
        frame.extend_from_slice(&FRAME_MAGIC);
        frame.extend_from_slice(&PROTOCOL_VERSION.to_le_bytes());
        frame.extend_from_slice(&(kind as u16).to_le_bytes());
        frame.extend_from_slice(&(length as u32).to_le_bytes());
        frame.extend_from_slice(payload);
        Ok(frame)
    }

    /// Check magic, version, direction and size before allocating a payload.
    pub fn parse_header(header: &[u8; HEADER_SIZE], want: Kind) -> Result<usize, FrameError> {
        if header[..4] != FRAME_MAGIC {
            return Err(FrameError::BadMagic);
        }
        let version = u16::from_le_bytes([header[4], header[5]]);
        if version != PROTOCOL_VERSION {
            return Err(FrameError::UnsupportedVersion(version));
        }
        let kind = u16::from_le_bytes([header[6], header[7]]);
        if kind != want as u16 {
            return Err(FrameError::UnexpectedKind(kind));
        }
        let length = u32::from_le_bytes([header[8], header[9], header[10], header[11]]);
        want.check_length(length as usize)
    }
    #[cfg(feature = "tokio")]
    /// Read exactly one validated frame, returning only its payload.
    pub async fn read_frame<R: tokio::io::AsyncRead + Unpin>(
        reader: &mut R,
        want: Kind,
    ) -> Result<Vec<u8>, FrameError> {
        use tokio::io::AsyncReadExt;

        let mut header = [0; HEADER_SIZE];
        reader
            .read_exact(&mut header)
            .await
            .map_err(FrameError::Io)?;
        let length = parse_header(&header, want)?;
        let mut payload = vec![0; length];
        reader
            .read_exact(&mut payload)
            .await
            .map_err(FrameError::Io)?;
        Ok(payload)
    }
}

/// One variant per Request method, including legacy wire operations.
#[derive(Debug, Clone, PartialEq, Eq, Copy)]
pub enum Method {
    GetInfo,
    Claim,
    Validate,
    Start,
    Reload,
    Stop,
    SetSystemProxy,
    GetStatus,
    SetMode,
    ListGroups,
    GetGroup,
    SelectProxy,
    HealthCheck,
    TestDelay,
    ListProviders,
    UpdateProvider,
    ListRules,
    CloseConnection,
    CloseAllConnections,
    FlushFakeIp,
    FlushDnsCache,
    SubscribeLogs,
    SubscribeTraffic,
    SubscribeConnections,
    PollEvents,
    Unsubscribe,
    InspectSource,
    ListGeoCategories,
    PreviewGroup,
    MatchRule,
    ConvertToPlan,
    ExportPlan,
    RegisterWarp,
    ListVpnGate,
    GetMeshStatus,
    LoginMesh,
    GetGeoUpdate,
    UploadGeo,
}

/// Return None when the oneof is unset.
pub fn method_of(request: &pb::Request) -> Option<Method> {
    use pb::request::Method as Wire;

    Some(match request.method.as_ref()? {
        Wire::GetInfo(_) => Method::GetInfo,
        Wire::Claim(_) => Method::Claim,
        Wire::Validate(_) => Method::Validate,
        Wire::Start(_) => Method::Start,
        Wire::Reload(_) => Method::Reload,
        Wire::Stop(_) => Method::Stop,
        Wire::SetSystemProxy(_) => Method::SetSystemProxy,
        Wire::GetStatus(_) => Method::GetStatus,
        Wire::SetMode(_) => Method::SetMode,
        Wire::ListGroups(_) => Method::ListGroups,
        Wire::GetGroup(_) => Method::GetGroup,
        Wire::SelectProxy(_) => Method::SelectProxy,
        Wire::HealthCheck(_) => Method::HealthCheck,
        Wire::TestDelay(_) => Method::TestDelay,
        Wire::ListProviders(_) => Method::ListProviders,
        Wire::UpdateProvider(_) => Method::UpdateProvider,
        Wire::ListRules(_) => Method::ListRules,
        Wire::CloseConnection(_) => Method::CloseConnection,
        Wire::CloseAllConnections(_) => Method::CloseAllConnections,
        Wire::FlushFakeIp(_) => Method::FlushFakeIp,
        Wire::FlushDnsCache(_) => Method::FlushDnsCache,
        Wire::SubscribeLogs(_) => Method::SubscribeLogs,
        Wire::SubscribeTraffic(_) => Method::SubscribeTraffic,
        Wire::SubscribeConnections(_) => Method::SubscribeConnections,
        Wire::PollEvents(_) => Method::PollEvents,
        Wire::Unsubscribe(_) => Method::Unsubscribe,
        Wire::InspectSource(_) => Method::InspectSource,
        Wire::ListGeoCategories(_) => Method::ListGeoCategories,
        Wire::PreviewGroup(_) => Method::PreviewGroup,
        Wire::MatchRule(_) => Method::MatchRule,
        Wire::ConvertToPlan(_) => Method::ConvertToPlan,
        Wire::ExportPlan(_) => Method::ExportPlan,
        Wire::RegisterWarp(_) => Method::RegisterWarp,
        Wire::ListVpnGate(_) => Method::ListVpnGate,
        Wire::GetMeshStatus(_) => Method::GetMeshStatus,
        Wire::LoginMesh(_) => Method::LoginMesh,
        Wire::GetGeoUpdate(_) => Method::GetGeoUpdate,
        Wire::UploadGeo(_) => Method::UploadGeo,
    })
}

/// End-to-end deadline accounting.
pub mod budget {
    use super::{Method, pb};
    use std::time::{Duration, SystemTime, UNIX_EPOCH};
    /// The caller exhausted its budget before sending.
    #[derive(Debug)]
    pub struct Expired;
    impl Expired {
        /// Stable, untranslated error identifier for feedback and diagnostics.
        pub fn code(&self) -> &str {
            "timeout"
        }
    }

    /// Total method budget, including transport setup and queueing.
    pub fn request_timeout(method: Method) -> Duration {
        use Method::*;
        Duration::from_secs(match method {
            Validate | Start | Reload | InspectSource | PreviewGroup | MatchRule
            | ConvertToPlan | ExportPlan | UploadGeo => 60,
            Stop | Claim | SetSystemProxy | LoginMesh => 30,
            RegisterWarp | HealthCheck | TestDelay | UpdateProvider => 120,
            ListVpnGate => 75,
            GetInfo | GetStatus | SetMode | ListGroups | GetGroup | SelectProxy | ListProviders
            | ListRules | CloseConnection | CloseAllConnections | FlushFakeIp | FlushDnsCache
            | SubscribeLogs | SubscribeTraffic | SubscribeConnections | PollEvents
            | Unsubscribe | ListGeoCategories | GetMeshStatus | GetGeoUpdate => 15,
        })
    }

    /// Set relative and absolute deadlines, reserving the lesser of 2 seconds and one fifth.
    pub fn stamp_deadline(request: &mut pb::Request, remaining: Duration) -> Result<(), Expired> {
        stamp_at(request, remaining, SystemTime::now())
    }

    fn stamp_at(
        request: &mut pb::Request,
        remaining: Duration,
        now: SystemTime,
    ) -> Result<(), Expired> {
        if remaining.is_zero() {
            return Err(Expired);
        }
        let margin = Duration::from_secs(2).min(remaining / 5);
        let budget = (remaining - margin).max(Duration::from_millis(1));
        let elapsed = now.duration_since(UNIX_EPOCH).map_err(|_| Expired)?;
        let deadline = elapsed.saturating_add(budget).as_millis();
        request.timeout_ms = budget.as_millis().min(u32::MAX as u128) as u32;
        request.deadline_unix_ms = deadline.min(i64::MAX as u128) as i64;
        Ok(())
    }

    #[test]
    fn stamp_deadline_margin_and_expiry() {
        let mut request = pb::Request::default();
        let now = UNIX_EPOCH + Duration::from_secs(100);
        for (remaining, expected) in [(1, 1), (1234, 987), (10_000, 8000), (60_000, 58_000)] {
            stamp_at(&mut request, Duration::from_millis(remaining), now).unwrap();
            assert_eq!(request.timeout_ms, expected);
            assert_eq!(request.deadline_unix_ms, 100_000 + i64::from(expected));
        }
        stamp_at(&mut request, Duration::MAX, now).unwrap();
        assert_eq!(request.timeout_ms, u32::MAX);
        assert_eq!(request.deadline_unix_ms, i64::MAX);
        let before = request.clone();
        assert_eq!(
            stamp_deadline(&mut request, Duration::ZERO)
                .unwrap_err()
                .code(),
            "timeout"
        );
        assert_eq!(request, before);
    }
}

/// Wire failure vocabulary.
pub mod codes {
    /// Host codes; preserve unrecognized identifiers.
    #[derive(Debug, Clone, PartialEq, Eq)]
    pub enum ErrorCode {
        InvalidRequest,
        UnsupportedProtocolVersion,
        UnsupportedMethod,
        NotImplemented,
        NotClaimed,
        OwnedByOtherUser,
        ServiceRestarting,
        InvalidConfig,
        NotRunning,
        AlreadyRunning,
        ApplyFailed,
        InboundFailed,
        SystemProxyFailed,
        SystemProxyUnavailable,
        StartedWithoutSystemProxy,
        ProviderUpdateFailed,
        MeshLoginFailed,
        ClaimFailed,
        TakeOverFailed,
        UnknownSubscription,
        TooManySubscriptions,
        OperationFailed,
        Timeout,
        Cancelled,
        CoreUnresponsive,
        ResponseTooLarge,
        InternalError,
        Other(String),
    }
}
