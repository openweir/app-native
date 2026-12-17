use std::{collections::BTreeMap, env, fs, path::PathBuf};

fn catalog(path: &str) -> BTreeMap<String, (String, String)> {
    println!("cargo:rerun-if-changed={path}");
    let source = fs::read_to_string(path).unwrap();
    let mut lines = source.lines();
    let mut messages = BTreeMap::new();
    while let Some(line) = lines.next() {
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let (key, value) = line.split_once(" = ").unwrap();
        let patterns = if value == "{ $count ->" {
            let one = lines.next().unwrap().trim().strip_prefix("[one] ").unwrap();
            let other = lines
                .next()
                .unwrap()
                .trim()
                .strip_prefix("*[other] ")
                .unwrap();
            assert_eq!(lines.next().unwrap().trim(), "}");
            (one.into(), other.into())
        } else {
            assert!(!value.is_empty() && !value.contains("->"));
            (value.into(), value.into())
        };
        assert!(
            messages.insert(key.into(), patterns).is_none(),
            "duplicate {key}"
        );
    }
    messages
}

const LANGUAGES: [&str; 10] = [
    "zh-CN", "zh-TW", "en-US", "ja-JP", "ko-KR", "de-DE", "fr-FR", "es-ES", "it-IT", "pt-BR",
];

fn main() {
    let catalogs: Vec<_> = LANGUAGES
        .iter()
        .map(|lang| catalog(&format!("{lang}.ftl")))
        .collect();
    let en = &catalogs[2];
    for (lang, catalog) in LANGUAGES.iter().zip(&catalogs) {
        assert!(
            catalog.keys().eq(en.keys()),
            "{lang}.ftl has other keys than en-US.ftl"
        );
    }
    let entries: Vec<_> = en
        .keys()
        .map(|key| {
            (
                key,
                catalogs
                    .iter()
                    .map(|catalog| &catalog[key])
                    .collect::<Vec<_>>(),
            )
        })
        .collect();
    let mut out = String::from("&[");
    for (key, patterns) in entries {
        out.push_str(&format!("({key:?}, ["));
        for (one, other) in patterns {
            out.push_str(&format!("({one:?}, {other:?}), "));
        }
        out.push_str("]), ");
    }
    out.push(']');
    fs::write(
        PathBuf::from(env::var_os("OUT_DIR").unwrap()).join("catalog.rs"),
        out,
    )
    .unwrap();
}
