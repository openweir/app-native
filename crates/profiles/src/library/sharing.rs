use super::*;
use client::{ProxyLogin, ProxySharing};
use serde_json::{Value, json};
use store::secrets::{CredentialError, Secret};

pub const PASSWORD: &str = "settings.tunnel.proxy.password";
/// Tells a keyring that is not there from one that does not answer.
pub(super) const PASSWORD_KEPT: &str = "sharing-password-kept";

/// A phone has its own switch and port for this; a desktop shares the mixed port.
const PHONE: bool = cfg!(any(target_os = "ios", target_os = "android"));
const PORT: u16 = 7890;

/// What the settings ask to share with the network, before the password is known.
#[derive(Debug, PartialEq, Eq)]
struct Request {
    port: u16,
    user: String,
}

fn request(settings: &Settings, phone: bool) -> Option<Request> {
    let document: Value = serde_json::from_str(&settings.tunnel_settings).unwrap_or_default();
    let proxy = &document["proxy"];
    let (on, port) = if phone {
        let port = proxy["httpPort"]
            .as_u64()
            .and_then(|port| u16::try_from(port).ok());
        (
            proxy["share"] == true,
            port.filter(|port| *port >= 1024).unwrap_or(PORT),
        )
    } else {
        (settings.allow_lan, settings.mixed_port)
    };
    on.then(|| Request {
        port,
        user: proxy["user"].as_str().unwrap_or_default().into(),
    })
}

/// `None` when nothing is shared: also with half a login, or one that a client could not send.
fn resolve(request: Request, password: Option<Secret>) -> Option<ProxySharing> {
    let password = password.map_or_else(String::new, |secret| secret.expose().into());
    let usable = |text: &str| {
        (1..=255).contains(&text.len()) && !text.chars().any(|letter| letter.is_control())
    };
    let login = if request.user.is_empty() && password.is_empty() {
        None
    } else if usable(&request.user) && usable(&password) && !request.user.contains(':') {
        Some(ProxyLogin {
            username: request.user,
            password,
        })
    } else {
        return None;
    };
    Some(ProxySharing {
        port: request.port,
        login,
    })
}

impl Core {
    /// An error when a password was kept and cannot be read now.
    pub(super) fn sharing_password(&self) -> Result<Option<Secret>, CredentialError> {
        let credentials = &self.deps.credentials;
        let state = store::State(&self.deps.db);
        let kept = !matches!(state.get::<bool>(PASSWORD_KEPT), Ok(None));
        match credentials.read(PASSWORD) {
            Ok(Some(password)) => {
                if !kept {
                    let _ = state.set(PASSWORD_KEPT, &true);
                }
                Ok(Some(password))
            }
            Ok(None) | Err(CredentialError::Unavailable) if credentials.may_be_missing() => {
                if kept {
                    Err(CredentialError::Unavailable)
                } else {
                    Ok(None)
                }
            }
            read => read,
        }
    }

    /// An error when the password cannot be read: sharing then would leave out what the user set.
    pub(super) fn sharing(
        &self,
        settings: &Settings,
    ) -> Result<Option<ProxySharing>, CredentialError> {
        let Some(request) = request(settings, PHONE) else {
            return Ok(None);
        };
        Ok(resolve(request, self.sharing_password()?))
    }
}

pub(super) fn requested(settings: &Settings) -> bool {
    request(settings, PHONE).is_some()
}

pub(super) fn changed(before: &Settings, after: &Settings) -> bool {
    request(before, PHONE) != request(after, PHONE)
}

/// The system proxy and this device's own programs send no login.
pub(super) fn apply(patch: &mut Value, sharing: &ProxySharing, own_port: bool) {
    if let Some(login) = &sharing.login {
        patch["authentication"] = json!([format!("{}:{}", login.username, login.password)]);
        patch["skip-auth-prefixes"] = json!(["127.0.0.0/8", "::1/128"]);
    }
    if own_port {
        patch["openweir-share-port"] = json!(sharing.port);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn settings(document: Value) -> Settings {
        Settings {
            tunnel_settings: document.to_string(),
            allow_lan: true,
            mixed_port: 9347,
            ..Default::default()
        }
    }

    fn login(user: &str, password: &str) -> Option<ProxySharing> {
        let password = (!password.is_empty()).then(|| Secret::new(password.into()));
        resolve(
            Request {
                port: 7890,
                user: user.into(),
            },
            password,
        )
    }

    #[test]
    fn a_phone_uses_its_switch_and_port_and_a_desktop_the_mixed_port() {
        let shared = settings(json!({"proxy":{"share":true,"httpPort":8899,"user":"ann"}}));
        let ask = |settings: &Settings, phone| {
            request(settings, phone).map(|request| (request.port, request.user))
        };
        assert_eq!(ask(&shared, true), Some((8899, "ann".into())));
        assert_eq!(ask(&shared, false), Some((9347, "ann".into())));
        let off = settings(json!({"proxy":{"share":false,"httpPort":8899}}));
        assert_eq!(ask(&off, true), None);
        assert_eq!(ask(&off, false), Some((9347, String::new())));
        assert_eq!(ask(&Settings::default(), false), None);
        assert_eq!(ask(&Settings::default(), true), None);
        for port in [json!(80), json!(65536), json!("8899"), Value::Null] {
            let shared = settings(json!({"proxy":{"share":true,"httpPort":port}}));
            assert_eq!(ask(&shared, true), Some((7890, String::new())), "{port}");
        }
    }

    #[test]
    fn half_or_unusable_logins_share_nothing() {
        assert_eq!(login("", "").unwrap().login, None);
        let long = "x".repeat(255);
        for (user, password) in [("ann", "p:w"), ("名", "\u{2028}'\"{"), (&long, &long)] {
            let shared = login(user, password).unwrap().login.unwrap();
            assert_eq!((&*shared.username, &*shared.password), (user, password));
        }
        let longer = "x".repeat(256);
        for (user, password) in [
            ("ann", ""),
            ("", "pw"),
            ("a:b", "pw"),
            ("a\n", "pw"),
            ("ann", "p\u{7f}"),
            ("ann", "p\u{85}"),
            (&longer, "pw"),
            ("ann", &longer),
        ] {
            assert_eq!(login(user, password), None);
        }
    }

    #[test]
    fn the_override_asks_the_network_for_the_login_and_this_device_for_none() {
        let mut patch = json!({"ipv6":true});
        apply(&mut patch, &login("", "").unwrap(), false);
        assert_eq!(patch, json!({"ipv6":true}));
        apply(&mut patch, &login("ann", "p:'w").unwrap(), true);
        assert_eq!(
            patch,
            json!({
                "ipv6":true, "authentication":["ann:p:'w"],
                "skip-auth-prefixes":["127.0.0.0/8","::1/128"], "openweir-share-port":7890
            })
        );
        assert!(!format!("{:?}", login("ann", "secret")).contains("secret"));
    }
}
