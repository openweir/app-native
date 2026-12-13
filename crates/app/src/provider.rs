use accounts::*;
use std::pin::Pin;
use store::secrets::Secret;

pub(super) struct UnavailableProvider;

macro_rules! unavailable {
    ($method:ident ($($argument:ident: &$lifetime:lifetime $kind:ty),*) $(, $id:ident)? -> $output:ty) => {
        fn $method<'this, $($lifetime,)* 'task>(
            &'this self, $($argument: &$lifetime $kind),* $(, $id: i64)?
        ) -> Pin<Box<dyn Future<Output = Result<$output, ProviderError>> + Send + 'task>>
        where 'this: 'task, $($lifetime: 'task,)* Self: 'task {
            Box::pin(std::future::ready(Err(ProviderError {
                code: ProviderCode::Unreachable,
                message: "Provider service unavailable".into(),
                retry_after: None,
            })))
        }
    };
}

impl ProviderApi for UnavailableProvider {
    unavailable!(site(origin: &'origin Origin) -> Site);
    unavailable!(sign_in_options(origin: &'origin Origin) -> SignInOptions);
    unavailable!(sign_in_password(origin: &'origin Origin, id: &'id str, password: &'password str) -> SignInOutcome);
    unavailable!(send_email_code(origin: &'origin Origin, email: &'email str) -> ());
    unavailable!(sign_in_email_code(origin: &'origin Origin, email: &'email str, code: &'code str) -> SignInOutcome);
    unavailable!(verify_totp(challenge: &'challenge TwoFactorChallenge, code: &'code str) -> Session);
    unavailable!(account(origin: &'origin Origin, token: &'token Secret) -> Account);
    unavailable!(sign_out(origin: &'origin Origin, token: &'token Secret) -> ());
    unavailable!(subscriptions(origin: &'origin Origin, token: &'token Secret) -> Vec<RemoteSubscription>);
    unavailable!(subscription(origin: &'origin Origin, token: &'token Secret), id -> RemoteSubscription);
    unavailable!(config(origin: &'origin Origin, token: &'token Secret), id -> net::Response);
    unavailable!(link(url: &'url Secret) -> net::Response);
}
