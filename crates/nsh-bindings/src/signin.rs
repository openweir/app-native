use super::*;

pub(super) enum State {
    Initial(Option<String>),
    Ready(accounts::Probe),
    Challenge(accounts::Probe, accounts::TwoFactorChallenge),
    Confirm(accounts::Probe, accounts::Session),
}

impl Drop for SignInFlow {
    fn drop(&mut self) {
        if let Some(task) = self.pending.take() {
            task.abort();
        }
    }
}

async fn request<Output: Send + 'static>(
    this: Instance<SignInFlow>,
    operation: impl FnOnce(
        &mut State,
        &'static Services,
    ) -> Result<
        tokio::task::JoinHandle<Result<(State, Output), app::AppError>>,
        String,
    >,
) -> Result<Output, String> {
    let host = services()?;
    if this.is_disposed() {
        return Err("cancelled".into());
    }
    let task = this.with_mut(|flow| {
        if flow.pending.is_some() {
            return Err("busy".to_owned());
        }
        let task = operation(&mut flow.state, host)?;
        flow.pending = Some(task.abort_handle());
        Ok(task)
    })?;
    let result = task.await;
    if this.is_disposed() {
        return Err("cancelled".into());
    }
    this.with_mut(|flow| {
        flow.pending = None;
        let (state, output) = result
            .map_err(|_| "internal_error")?
            .map_err(|error| error.code)?;
        flow.state = state;
        Ok(output)
    })
}

pub(super) async fn probe(this: Instance<SignInFlow>, address: String) -> Result<Probe, String> {
    request(this, move |state, host| {
        let previous = std::mem::replace(state, State::Initial(None));
        Ok(host.runtime.spawn(async move {
            let address = match previous {
                State::Initial(Some(default)) if address.is_empty() => default,
                _ => address,
            };
            let origin = accounts::origin(&address)?;
            let site = host.provider.site(&origin).await?;
            let options = host.provider.sign_in_options(&origin).await?;
            if let Some(code) = options.unavailable() {
                return Err(accounts::ProviderError {
                    code,
                    message: String::new(),
                    retry_after: None,
                }
                .into());
            }
            let provider = store::Providers(&host.db)
                .providers()?
                .into_iter()
                .find(|record| record.origin == origin.as_str());
            let output = Probe {
                origin: origin.as_str().into(),
                name: site.name.clone(),
                methods: options.methods.clone(),
                captcha: options.captcha.clone(),
                code_length: options.code_length as f64,
                provider_id: provider.as_ref().map(|record| record.id.clone()),
            };
            Ok((
                State::Ready(accounts::Probe {
                    origin,
                    site,
                    options,
                    provider,
                }),
                output,
            ))
        }))
    })
    .await
}

pub(super) enum Credential {
    Password(String, String),
    Email(String, String),
    Totp(String),
}

pub(super) async fn authenticate(
    this: Instance<SignInFlow>,
    credential: Credential,
) -> Result<Step, String> {
    use accounts::SignInOutcome;
    request(this, move |state, host| {
        let (probe, challenge) = match (&credential, state) {
            (Credential::Totp(_), State::Challenge(probe, challenge)) => {
                if !challenge.expires_at.is_finite() || host.db.now() >= challenge.expires_at {
                    return Err("provider_two_factor_expired".into());
                }
                (probe.clone(), Some(challenge.clone()))
            }
            (Credential::Password(..), State::Ready(probe)) if probe.options.password() => {
                (probe.clone(), None)
            }
            (Credential::Email(..), State::Ready(probe)) if probe.options.email_code() => {
                (probe.clone(), None)
            }
            _ => return Err("invalid_step".into()),
        };
        Ok(host.runtime.spawn(async move {
            let outcome = match credential {
                Credential::Password(identifier, password) => {
                    host.provider
                        .sign_in_password(&probe.origin, &identifier, &password)
                        .await?
                }
                Credential::Email(email, code) => {
                    host.provider
                        .sign_in_email_code(&probe.origin, &email, &code)
                        .await?
                }
                Credential::Totp(code) => {
                    let challenge = challenge.ok_or(accounts::ProviderError {
                        code: accounts::ProviderCode::TwoFactorInvalid,
                        message: String::new(),
                        retry_after: None,
                    })?;
                    SignInOutcome::Session(host.provider.verify_totp(&challenge, &code).await?)
                }
            };
            Ok(match outcome {
                SignInOutcome::TwoFactor(challenge) => {
                    let step = Step {
                        kind: StepKind::TwoFactor,
                        methods: challenge.methods.clone(),
                        account: None,
                        expires_at: Some(challenge.expires_at),
                    };
                    (State::Challenge(probe, challenge), step)
                }
                SignInOutcome::Session(session) => {
                    let replace = probe
                        .provider
                        .as_ref()
                        .is_some_and(|record| record.user_id != session.user_id());
                    let step = Step {
                        kind: if replace {
                            StepKind::Replace
                        } else {
                            StepKind::Confirm
                        },
                        methods: vec![],
                        account: Some(session.account.display().into()),
                        expires_at: None,
                    };
                    (State::Confirm(probe, session), step)
                }
            })
        }))
    })
    .await
}

pub(super) async fn send(this: Instance<SignInFlow>, email: String) -> Result<(), String> {
    request(this, move |state, host| {
        let State::Ready(probe) = state else {
            return Err("invalid_step".into());
        };
        if !probe.options.email_code() {
            return Err("provider_sign_in_unsupported".into());
        }
        let probe = probe.clone();
        Ok(host.runtime.spawn(async move {
            host.provider.send_email_code(&probe.origin, &email).await?;
            Ok((State::Ready(probe), ()))
        }))
    })
    .await
}

#[test]
fn disposing_flow_aborts_pending_request() {
    let runtime = tokio::runtime::Builder::new_current_thread()
        .build()
        .unwrap();
    let task = runtime.spawn(std::future::pending::<()>());
    let flow = Instance::new(SignInFlow::new(None));
    flow.with_mut(|value| value.pending = Some(task.abort_handle()));
    flow.dispose();
    assert!(runtime.block_on(task).unwrap_err().is_cancelled());
}
