use anyhow::{Context, Result, bail, ensure};
use std::{collections::HashMap, fs, path::Path};

/// The licences a text is recognised by, each with phrases it alone contains, in lower case.
const LICENCES: &[(&str, &[&str])] = &[
    (
        "MIT",
        &[
            "permission is hereby granted, free of charge, to any person obtaining",
            "the above copyright notice",
        ],
    ),
    (
        "MIT-0",
        &["permission is hereby granted, free of charge, to any person obtaining"],
    ),
    (
        "Apache-2.0",
        &[
            "apache license",
            "terms and conditions for use, reproduction, and distribution",
        ],
    ),
    (
        "LLVM-exception",
        &["llvm exceptions to the apache 2.0 license"],
    ),
    (
        "BSD-3-Clause",
        &[
            "redistribution and use in source and binary forms",
            "endorse or promote products",
        ],
    ),
    (
        "BSD-2-Clause",
        &["redistribution and use in source and binary forms"],
    ),
    (
        "ISC",
        &[
            "distribute this software for any purpose with or without fee is hereby granted, provided that the above copyright notice",
        ],
    ),
    (
        "0BSD",
        &["distribute this software for any purpose with or without fee is hereby granted"],
    ),
    (
        "Zlib",
        &["altered source versions must be plainly marked as such"],
    ),
    ("MPL-2.0", &["mozilla public license version 2.0"]),
    ("Unicode-3.0", &["unicode license v3"]),
    (
        "Unicode-DFS-2016",
        &["unicode, inc. license agreement - data files and software"],
    ),
    ("BSL-1.0", &["boost software license - version 1.0"]),
    ("CC0-1.0", &["cc0 1.0 universal"]),
    (
        "Unlicense",
        &["this is free and unencumbered software released into the public domain"],
    ),
    (
        "CDLA-Permissive-2.0",
        &["community data license agreement - permissive - version 2.0"],
    ),
    ("OpenSSL", &["openssl license"]),
    ("OFL-1.1", &["sil open font license version 1.1"]),
    (
        "GPL-3.0",
        &["gnu general public license version 3, 29 june 2007"],
    ),
    (
        "LGPL-3.0",
        &["gnu lesser general public license version 3, 29 june 2007"],
    ),
    (
        "GPL-2.0",
        &["gnu general public license version 2, june 1991"],
    ),
    (
        "GPL-3.0-or-later",
        &["either version 3 of the license, or (at your option) any later version"],
    ),
];

/// A licence whose phrases another one contains, too: only the fuller one is reported.
const CONTAINED: &[(&str, &str)] = &[
    ("MIT-0", "MIT"),
    ("BSD-2-Clause", "BSD-3-Clause"),
    ("0BSD", "ISC"),
    ("GPL-3.0-or-later", "GPL-3.0"),
];

/// The text as one line of lower-case words, without the comment marks of a source file.
fn plain(text: &str) -> String {
    text.lines()
        .flat_map(|line| {
            line.trim_start_matches([' ', '\t', '/', '#', '*'])
                .split_whitespace()
        })
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase()
}

/// The licences a text states in full.
pub fn stated(text: &str) -> Vec<&'static str> {
    let text = plain(text);
    let mut found: Vec<_> = LICENCES
        .iter()
        .filter(|(_, phrases)| phrases.iter().all(|phrase| text.contains(phrase)))
        .map(|(id, _)| *id)
        .collect();
    for (part, whole) in CONTAINED {
        if found.contains(whole) {
            found.retain(|id| id != part);
        }
    }
    found
}

/// Whether the texts state every licence an SPDX expression asks for. A `LicenseRef-` has no
/// standard text, so the text must name it.
pub fn satisfied(expression: &str, texts: &[String]) -> Result<bool> {
    let parsed = spdx::Expression::parse_mode(expression, spdx::ParseMode::LAX)
        .with_context(|| format!("licence {expression:?}"))?;
    let found: Vec<_> = texts.iter().flat_map(|text| stated(text)).collect();
    Ok(parsed.evaluate(|requirement| {
        requirement.to_string().split(" WITH ").all(|id| {
            let id = id.trim_end_matches("-only");
            found.contains(&id)
                || id.starts_with("LicenseRef-") && texts.iter().any(|text| text.contains(id))
        })
    }))
}

fn names_licence(name: &str) -> bool {
    let name = name.to_ascii_lowercase();
    let extension = name.rsplit_once('.').map_or("", |(_, extension)| extension);
    let source = [
        "c", "cc", "go", "h", "html", "js", "json", "py", "rs", "sh", "toml", "ts", "yaml", "yml",
    ];
    !name.starts_with('.')
        && !source.contains(&extension)
        && (["license", "licence"]
            .iter()
            .any(|word| name.contains(word))
            || ["copying", "copyright", "notice"]
                .iter()
                .any(|word| name.starts_with(word)))
}

fn read(path: &Path) -> Result<String> {
    let bytes = fs::read(path).with_context(|| path.display().to_string())?;
    let text = String::from_utf8_lossy(&bytes);
    let lines: Vec<_> = text
        .trim_start_matches('\u{feff}')
        .lines()
        .map(str::trim_end)
        .collect();
    Ok(lines.join("\n").trim_matches('\n').to_owned())
}

/// The licence files directly in a directory. One that only names another file (a symbolic link
/// checked out as text) is no licence text.
pub fn beside(directory: &Path) -> Result<Vec<String>> {
    let within = directory
        .file_name()
        .is_some_and(|name| name.eq_ignore_ascii_case("licenses"));
    let mut files = Vec::new();
    for entry in fs::read_dir(directory).with_context(|| directory.display().to_string())? {
        let path = entry?.path();
        let name = path.file_name().unwrap_or_default().to_string_lossy();
        if path.is_file() && (within || names_licence(&name)) {
            files.push(path);
        }
    }
    files.sort();
    let texts = files
        .iter()
        .map(|path| read(path))
        .collect::<Result<Vec<_>>>()?;
    Ok(texts
        .into_iter()
        .filter(|text| text.split_whitespace().nth(1).is_some())
        .collect())
}

/// The licence files anywhere in a package, without those of its tests and examples.
pub fn within(directory: &Path) -> Result<Vec<String>> {
    let skipped = [
        "bench",
        "benches",
        "example",
        "examples",
        "fuzz",
        "node_modules",
        "target",
        "test",
        "testdata",
        "tests",
    ];
    let mut texts = beside(directory)?;
    let mut folders = Vec::new();
    for entry in fs::read_dir(directory)? {
        let entry = entry?;
        let name = entry.file_name().to_string_lossy().to_lowercase();
        if entry.file_type()?.is_dir()
            && !name.starts_with('.')
            && !name.ends_with("-tests")
            && !skipped.contains(&name.as_str())
        {
            folders.push(entry.path());
        }
    }
    folders.sort();
    for folder in folders {
        texts.extend(within(&folder)?);
    }
    Ok(texts)
}

/// The reviewed table of what has no licence text of its own to be found (`notices.toml`).
#[derive(Default, serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct Table {
    #[serde(default)]
    repository: Vec<Repository>,
    #[serde(default)]
    maven: Vec<Bundled>,
    #[serde(default)]
    bundled: Vec<Bundled>,
}

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct Repository {
    url: String,
    texts: Vec<String>,
}

#[derive(Clone, serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Bundled {
    pub name: String,
    #[serde(default)]
    pub version: String,
    pub url: String,
    pub license: String,
    texts: Vec<String>,
    #[serde(skip)]
    pub contents: Vec<String>,
}

#[derive(Default)]
pub struct Supplied {
    repositories: HashMap<String, Vec<String>>,
    maven: HashMap<String, Bundled>,
    pub bundled: Vec<Bundled>,
}

fn repository_key(url: &str) -> String {
    let url = url.trim_start_matches("git+").to_lowercase();
    let path = url.split_once("://").map_or(url.as_str(), |(_, path)| path);
    let path = path.split(['?', '#']).next().unwrap_or_default();
    let path = path.split("/tree/").next().unwrap_or_default();
    path.trim_end_matches('/')
        .trim_end_matches(".git")
        .to_owned()
}

impl Supplied {
    pub fn add(&mut self, table: &Path) -> Result<()> {
        let folder = table.parent().context("table folder")?;
        let load = |names: &[String]| -> Result<Vec<String>> {
            ensure!(!names.is_empty(), "an entry names no texts");
            names.iter().map(|name| read(&folder.join(name))).collect()
        };
        let checked = |mut entry: Bundled| -> Result<Bundled> {
            entry.contents = load(&entry.texts)?;
            ensure!(
                satisfied(&entry.license, &entry.contents)?,
                "{}: its texts do not state {}",
                entry.name,
                entry.license
            );
            Ok(entry)
        };
        let parsed: Table =
            toml_edit::de::from_str(&read(table)?).with_context(|| table.display().to_string())?;
        for entry in parsed.repository {
            let texts = load(&entry.texts)?;
            self.repositories.insert(repository_key(&entry.url), texts);
        }
        for entry in parsed.maven {
            let entry = checked(entry)?;
            self.maven.insert(entry.name.clone(), entry);
        }
        for entry in parsed.bundled {
            self.bundled.push(checked(entry)?);
        }
        Ok(())
    }

    pub fn repository(&self, url: &str) -> &[String] {
        self.repositories
            .get(&repository_key(url))
            .map_or(&[], Vec::as_slice)
    }

    pub fn maven(&self, coordinates: &str) -> Result<Bundled> {
        let Some((module, version)) = coordinates.rsplit_once(':') else {
            bail!("expected group:name:version, not {coordinates}");
        };
        let mut entry = self
            .maven
            .get(module)
            .with_context(|| format!("{coordinates} is in no notices.toml"))?
            .clone();
        entry.version = version.to_owned();
        Ok(entry)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const MIT: &str = "Copyright (c) 2026 Someone\n\nPermission is hereby granted, free of charge, to any\n\
                       person obtaining a copy ... The above copyright notice shall be included";

    #[test]
    fn expressions_need_every_licence_they_combine() {
        let mit = [MIT.to_owned()];
        assert_eq!(stated(MIT), ["MIT"]);
        assert!(satisfied("MIT OR Apache-2.0", &mit).unwrap());
        assert!(satisfied("MIT/Apache-2.0", &mit).unwrap());
        assert!(!satisfied("MIT AND Unicode-3.0", &mit).unwrap());
        assert!(!satisfied("Apache-2.0 WITH LLVM-exception", &mit).unwrap());
        assert!(!satisfied("MIT", &["Licensed under the MIT license.".to_owned()]).unwrap());
        assert!(!satisfied("MIT", &[]).unwrap());
        let own = ["License: LicenseRef-Rules. Redistribution is permitted.".to_owned()];
        assert!(satisfied("LicenseRef-Rules", &own).unwrap());
        assert!(!satisfied("LicenseRef-Other", &own).unwrap());
    }

    #[test]
    fn licence_files_are_told_from_sources() {
        for name in [
            "LICENSE",
            "LICENSE-MIT",
            "license.md",
            "LICENCE",
            "UNLICENSE",
            "COPYING.txt",
            "NOTICE",
            "katex.LICENSE.txt",
            "MIT-LICENSE",
        ] {
            assert!(names_licence(name), "{name}");
        }
        for name in [
            "license.go",
            "license_test.go",
            ".licenserc.yaml",
            "copying.rs",
            "README.md",
        ] {
            assert!(!names_licence(name), "{name}");
        }
    }

    #[test]
    fn a_package_is_searched_without_its_tests_and_links() -> Result<()> {
        let scratch = tempfile::tempdir()?;
        for (file, text) in [
            ("LICENSE", "../LICENSE"),
            ("vendor/lib/COPYING", "vendored text"),
            ("LICENSES/MIT.txt", MIT),
            ("tests/fonts/LICENSE", "font text"),
        ] {
            let path = scratch.path().join(file);
            fs::create_dir_all(path.parent().unwrap())?;
            fs::write(path, text)?;
        }
        assert_eq!(within(scratch.path())?, [MIT, "vendored text"]);
        Ok(())
    }

    #[test]
    fn every_supplied_text_is_listed_and_known() -> Result<()> {
        let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../packaging/notices");
        let table = folder.join("notices.toml");
        let mut supplied = Supplied::default();
        supplied.add(&table)?;
        let listed = read(&table)?;
        for entry in fs::read_dir(&folder)? {
            let path = entry?.path();
            let name = path.file_name().unwrap().to_string_lossy().into_owned();
            if name != "notices.toml" {
                assert!(listed.contains(&format!("\"{name}\"")), "{name}");
            }
        }
        for (url, texts) in &supplied.repositories {
            assert!(texts.iter().any(|text| !stated(text).is_empty()), "{url}");
        }
        Ok(())
    }

    #[test]
    fn repository_addresses_match_however_they_are_written() {
        let key = repository_key("https://github.com/Longbridge/nsh");
        for url in [
            "https://github.com/longbridge/nsh.git",
            "http://github.com/longbridge/nsh/",
            "https://github.com/longbridge/nsh/tree/main/crates/nsh-core",
            "git+https://github.com/longbridge/nsh?rev=abc#def",
        ] {
            assert_eq!(repository_key(url), key, "{url}");
        }
    }
}
