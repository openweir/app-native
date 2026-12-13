use accounts::*;
use nsh_core::prelude::*;
use std::sync::{Arc, OnceLock};
use store::secrets::{MemoryCredentials, Secret};
use tokio::sync::{mpsc, oneshot};

struct FakeProvider(mpsc::UnboundedSender<(String, oneshot::Sender<String>)>);

fn failed() -> ProviderError {
    ProviderError {
        code: ProviderCode::SignInFailed,
        message: String::new(),
        retry_after: None,
    }
}

impl FakeProvider {
    async fn get(&self, origin: &Origin, path: &str) -> Result<String, ProviderError> {
        let (send, receive) = oneshot::channel();
        self.0
            .send((format!("{}/{path}", origin.as_str()), send))
            .map_err(|_| failed())?;
        receive.await.map_err(|_| failed())
    }
}

#[async_trait::async_trait]
impl ProviderApi for FakeProvider {
    async fn site(&self, origin: &Origin) -> Result<Site, ProviderError> {
        Ok(Site {
            name: self.get(origin, "site").await?,
            currency: Currency {
                code: "USD".into(),
                symbol: "$".into(),
                digits: 2,
            },
            description: String::new(),
            default_locale: "en".into(),
        })
    }
    async fn sign_in_options(&self, origin: &Origin) -> Result<SignInOptions, ProviderError> {
        Ok(SignInOptions {
            methods: vec![self.get(origin, "options").await?],
            captcha: vec![],
            code_length: 6,
        })
    }
    async fn sign_in_password(
        &self,
        origin: &Origin,
        identifier: &str,
        password: &str,
    ) -> Result<SignInOutcome, ProviderError> {
        if (identifier, password) != ("user", "sample") {
            return Err(failed());
        }
        Ok(SignInOutcome::Session(Session {
            origin: origin.clone(),
            token: Secret::new("fixture-token".into()),
            account: Account {
                id: "1".into(),
                email: self.get(origin, "session").await?,
                name: String::new(),
                username: String::new(),
            },
        }))
    }
    async fn send_email_code(&self, _: &Origin, _: &str) -> Result<(), ProviderError> {
        Err(failed())
    }
    async fn sign_in_email_code(
        &self,
        _: &Origin,
        _: &str,
        _: &str,
    ) -> Result<SignInOutcome, ProviderError> {
        Err(failed())
    }
    async fn verify_totp(&self, _: &TwoFactorChallenge, _: &str) -> Result<Session, ProviderError> {
        Err(failed())
    }
    async fn account(&self, _: &Origin, _: &Secret) -> Result<Account, ProviderError> {
        Err(failed())
    }
    async fn sign_out(&self, _: &Origin, _: &Secret) -> Result<(), ProviderError> {
        Err(failed())
    }
    async fn subscriptions(
        &self,
        _: &Origin,
        _: &Secret,
    ) -> Result<Vec<RemoteSubscription>, ProviderError> {
        Err(failed())
    }
    async fn subscription(
        &self,
        _: &Origin,
        _: &Secret,
        _: i64,
    ) -> Result<RemoteSubscription, ProviderError> {
        Err(failed())
    }
    async fn config(&self, _: &Origin, _: &Secret, _: i64) -> Result<net::Response, ProviderError> {
        Err(failed())
    }
    async fn link(&self, _: &Secret) -> Result<net::Response, ProviderError> {
        Err(failed())
    }
}

/// Isolated smoke-test host.
#[module]
pub struct Fixture;
#[module]
impl Fixture {
    /// Install the fake services and return a temporary configuration path.
    pub async fn setup() -> Result<String, String> {
        static RUNTIME: OnceLock<tokio::runtime::Runtime> = OnceLock::new();
        let runtime = tokio::runtime::Runtime::new().map_err(|err| err.to_string())?;
        let handle = runtime.handle().clone();
        RUNTIME.set(runtime).map_err(|_| "already_installed")?;
        let (send, mut requests) = mpsc::unbounded_channel();
        let provider = Arc::new(FakeProvider(send));
        spawn(async move {
            while let Some((url, reply)) = requests.recv().await {
                if let Ok(response) = fetch(url).await {
                    let _ = reply.send(response.text());
                }
            }
        });
        let dir = tempfile::tempdir().map_err(|err| err.to_string())?;
        let path = dir.path().join("work.yaml");
        std::fs::write(
            &path,
            "proxies: [{name: Tokyo, type: ss}]\nrules: ['MATCH,DIRECT']\n",
        )
        .map_err(|err| err.to_string())?;
        let clock = Arc::new(testkit::FakeClock::new(1700000000.));
        let db = Arc::new(
            store::Database::open(dir.path(), clock.clone())
                .map_err(|err| err.code().to_string())?,
        );
        let settings =
            store::SettingsStore::new(db.clone()).map_err(|err| err.code().to_string())?;
        let backend = Arc::new(testkit::FakeKernel::new());
        let library = Arc::new(
            profiles::Library::new(profiles::LibraryDeps {
                db: db.clone(),
                backend: backend.clone(),
                settings: settings.clone(),
                clock,
                credentials: Arc::new(MemoryCredentials::default()),
                provider_api: provider.clone(),
                plan_locale: Arc::new(|| "en"),
                fetcher: Arc::new(profiles::subscription::UrlFetcher::new(
                    net::HttpClient::new(),
                    "smoke".into(),
                )),
            })
            .map_err(|err| err.code().to_string())?,
        );
        nsh_bindings::install_services(nsh_bindings::Services {
            runtime: handle,
            library,
            backend,
            db,
            settings,
            provider,
        })?;
        spawn(async move {
            let _dir = dir;
            std::future::pending::<()>().await
        });
        Ok(path.to_string_lossy().into_owned())
    }
}

#[native_module("fixture")]
fn native(registry: &mut Registry) {
    registry.module::<Fixture>();
}
