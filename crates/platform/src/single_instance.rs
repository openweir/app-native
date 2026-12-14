//! NSH owns process exclusion and activation. Files and URLs have dedicated open events.
#[derive(PartialEq, Eq)]
pub enum Handoff {
    Show,
    Link(String),
    Quit,
    Activation(String),
}

/// Decode untrusted launch arguments, excluding the program name. Never log them.
pub fn from_args(args: &[String]) -> Handoff {
    if args == ["--quit"] {
        return Handoff::Quit;
    }
    args.iter()
        .find(|arg| {
            arg.len() <= 8192
                && !arg.contains(char::is_control)
                && arg.split_once(':').is_some_and(|(scheme, _)| {
                    product::URL_SCHEMES
                        .iter()
                        .any(|allowed| scheme.eq_ignore_ascii_case(allowed))
                })
        })
        .map_or(Handoff::Show, |link| Handoff::Link(link.clone()))
}

#[test]
fn the_message_a_later_ui_sends() {
    for arg in [
        "https://example.org",
        "clash:\n--quit",
        &format!("clash:{}", "a".repeat(8192)),
    ] {
        assert!(from_args(&[arg.into()]) == Handoff::Show);
    }
    assert!(from_args(&["--quit".into()]) == Handoff::Quit);
}
#[test]
fn a_second_ui_hands_over_its_link() {
    for config in [
        include_str!("../../../app/windows/nsh.json"),
        include_str!("../../../app/linux/nsh.json"),
        include_str!("../../../app/macos/nsh.json"),
    ] {
        let manifest: serde_json::Value = serde_json::from_str(config).unwrap();
        assert_eq!(manifest["schemes"], serde_json::json!(product::URL_SCHEMES));
    }
    let link = "CLASH://install-config?url=x".to_string();
    assert!(from_args(&["--background".into(), link.clone()]) == Handoff::Link(link));
}
