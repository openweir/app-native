#![cfg(any(target_os = "android", test))]

#[cfg(target_os = "android")]
mod android;

use backup::BackupError;
use nsh_bindings::ffi::{FfiError, PerAppProxy, PlatformTunnelOptions};

fn decode_reply(answer: Vec<u8>) -> Result<Vec<u8>, FfiError> {
    match answer.as_slice() {
        [] => Err(FfiError::Timeout),
        [0] => Err(FfiError::Cancelled),
        _ => Ok(answer),
    }
}

/// `ok <value>`, or the word for what went wrong.
fn decode_google(answer: &str) -> Result<String, BackupError> {
    Err(match answer {
        "declined" => BackupError::NotAuthorized,
        "signed_out" => BackupError::NotSignedIn,
        "unreachable" => BackupError::Unreachable,
        "timed_out" => BackupError::SignInTimedOut,
        "cancelled" => BackupError::Cancelled,
        _ => match answer.strip_prefix("ok ").filter(|value| !value.is_empty()) {
            Some(value) => return Ok(value.into()),
            None => BackupError::Unavailable,
        },
    })
}

fn encode_options(options: PlatformTunnelOptions) -> Vec<u8> {
    let (mode, packages) = match options.per_app {
        Some(PerAppProxy::Include { packages }) => ("only", packages),
        Some(PerAppProxy::Exclude { packages }) => ("except", packages),
        None => ("all", Vec::new()),
    };
    serde_json::json!({
        "includeAll": options.include_all_networks,
        "mode": mode,
        "packages": packages,
    })
    .to_string()
    .into_bytes()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn distinguishes_timeout_and_denial_from_control_frames() {
        assert!(matches!(decode_reply(vec![]), Err(FfiError::Timeout)));
        assert!(matches!(decode_reply(vec![0]), Err(FfiError::Cancelled)));
        for reply in [vec![1], vec![8, 1, 16, 2]] {
            assert_eq!(decode_reply(reply.clone()).unwrap(), reply);
        }
    }

    #[test]
    fn reads_what_the_device_says_about_google_accounts() {
        assert_eq!(
            decode_google("ok test@example.org").as_deref(),
            Ok("test@example.org")
        );
        for (answer, error) in [
            ("declined", BackupError::NotAuthorized),
            ("signed_out", BackupError::NotSignedIn),
            ("unreachable", BackupError::Unreachable),
            ("timed_out", BackupError::SignInTimedOut),
            ("cancelled", BackupError::Cancelled),
            ("unavailable", BackupError::Unavailable),
            ("ok ", BackupError::Unavailable),
            ("", BackupError::Unavailable),
        ] {
            assert_eq!(decode_google(answer), Err(error), "{answer}");
        }
    }

    #[test]
    fn maps_per_app_policy_to_vpn_builder_options() {
        let packages = vec![String::from("org.example.app")];
        for (mode, per_app) in [
            ("all", None),
            (
                "only",
                Some(PerAppProxy::Include {
                    packages: packages.clone(),
                }),
            ),
            (
                "except",
                Some(PerAppProxy::Exclude {
                    packages: packages.clone(),
                }),
            ),
        ] {
            let bytes = encode_options(PlatformTunnelOptions {
                include_all_networks: true,
                per_app,
            });
            let options: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
            assert_eq!(options["includeAll"], true);
            assert_eq!(options["mode"], mode);
            assert_eq!(
                options["packages"],
                serde_json::json!(if mode == "all" {
                    vec![]
                } else {
                    packages.clone()
                })
            );
        }
    }
}
