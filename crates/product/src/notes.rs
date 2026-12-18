/// Strips Markdown links to their text and drops a trailing commit or issue reference.
fn plain(item: &str) -> String {
    let mut text = item.trim();
    if let Some(start) = text.find(" ([")
        && text.ends_with(')')
    {
        text = &text[..start];
    }
    if let Some(rest) = text.strip_prefix("**")
        && let Some((scope, rest)) = rest.split_once(":** ")
        && !scope.contains(' ')
    {
        text = rest;
    }
    let mut out = String::new();
    let mut rest = text;
    while let Some(open) = rest.find('[') {
        let Some(close) = rest[open..].find("](").map(|at| open + at) else {
            break;
        };
        let Some(end) = rest[close..].find(')').map(|at| close + at) else {
            break;
        };
        out.push_str(&rest[..open]);
        out.push_str(&rest[open + 1..close]);
        rest = &rest[end + 1..];
    }
    out.push_str(rest);
    out.replace("**", "").replace('`', "")
}

pub fn parse(text: &str) -> Vec<(String, Vec<String>)> {
    let mut sections: Vec<(String, Vec<String>)> = Vec::new();
    for line in text.lines() {
        if let Some(title) = line.strip_prefix("### ") {
            sections.push((title.trim().to_owned(), Vec::new()));
        } else if let Some(item) = line.strip_prefix("* ").or_else(|| line.strip_prefix("- "))
            && let Some((_, items)) = sections.last_mut()
        {
            items.push(plain(item));
        }
    }
    sections.retain(|(_, items)| !items.is_empty());
    sections
}

#[test]
fn sections_and_markdown() {
    let text = "* hidden\n### Empty\n### Features\n* **app:** [Open](url) `settings` ([abc](url))\n- **Fix**";
    assert_eq!(
        parse(text),
        vec![(
            "Features".into(),
            vec!["Open settings".into(), "Fix".into()]
        )]
    );
}
