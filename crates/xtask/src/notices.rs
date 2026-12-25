mod texts;

use crate::host_arch;
use anyhow::{Context, Result, bail, ensure};
use clap::Args;
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, BTreeSet, HashMap},
    fmt::Write,
    fs,
    path::{Path, PathBuf},
    process::Command,
};
use texts::{Supplied, beside, satisfied, stated, within};

pub const FILE: &str = "THIRD_PARTY_NOTICES.txt";
/// OpenWeir's own modules, which its own licence covers.
const OWN_MODULES: &[&str] = &[
    "github.com/openweir/app-native/",
    "github.com/openweir/subconv",
];
const OWN_LICENCE: &str = "GPL-3.0-only";

#[derive(Args)]
pub struct Notices {
    /// The file to write: plain text, or JSON if its name ends in `.json`.
    #[arg(long)]
    out: PathBuf,
    /// List what the app for this platform ships, after `nsh test` or `nsh package` has written
    /// its Rust workspace.
    #[arg(long, value_parser = ["macos", "linux", "windows", "android"])]
    target: Option<String>,
    #[arg(long, value_parser = ["amd64", "arm64"], default_value = host_arch())]
    arch: String,
    /// A Cargo manifest whose dependencies ship.
    #[arg(long, requires = "triple")]
    rust: Vec<PathBuf>,
    /// The Rust targets the manifests are built for.
    #[arg(long)]
    triple: Vec<String>,
    /// The output of `go list -deps -json=Dir,Module` for a Go program that ships.
    #[arg(long)]
    go_list: Vec<PathBuf>,
    /// A Maven component that ships, as `group:name:version`.
    #[arg(long)]
    maven: Vec<String>,
    /// More licence texts, listed as in `packaging/notices/notices.toml`.
    #[arg(long)]
    texts: Vec<PathBuf>,
}

impl Notices {
    pub fn run(&self, root: &Path) -> Result<()> {
        let mut book = Book::new(root)?;
        for table in &self.texts {
            book.supplied.add(table)?;
        }
        if let Some(target) = &self.target {
            book.app(root, target, &self.arch, &root.join("app").join(target))?;
        }
        book.rust(&self.rust, &self.triple)?;
        for list in &self.go_list {
            book.go(&fs::read_to_string(list)?)?;
        }
        for component in &self.maven {
            book.maven(component);
        }
        book.write(&self.out)
    }
}

struct Component {
    version: String,
    license: String,
    url: String,
    texts: Vec<usize>,
}

/// What ships, by name and version, and the licence texts it needs, each text once.
pub struct Book {
    supplied: Supplied,
    own: Option<usize>,
    components: BTreeMap<(String, String), Component>,
    texts: Vec<String>,
    known: HashMap<String, usize>,
    missing: BTreeSet<String>,
}

fn output(command: &mut Command) -> Result<String> {
    let tool = command.get_program().to_string_lossy().into_owned();
    let output = command
        .output()
        .with_context(|| format!("running {tool}"))?;
    ensure!(
        output.status.success(),
        "{tool} failed: {}",
        String::from_utf8_lossy(&output.stderr)
    );
    Ok(String::from_utf8(output.stdout)?)
}

fn triples(target: &str, arch: &str) -> Vec<String> {
    let cpu = if arch == "arm64" { "aarch64" } else { "x86_64" };
    match target {
        "macos" => vec![format!("{cpu}-apple-darwin")],
        "linux" => vec![format!("{cpu}-unknown-linux-gnu")],
        "windows" => vec![format!("{cpu}-pc-windows-msvc")],
        _ => [
            "aarch64-linux-android",
            "armv7-linux-androideabi",
            "x86_64-linux-android",
        ]
        .map(str::to_owned)
        .to_vec(),
    }
}

impl Book {
    pub fn new(root: &Path) -> Result<Self> {
        let mut supplied = Supplied::default();
        supplied.add(&root.join("packaging/notices/notices.toml"))?;
        Ok(Self {
            supplied,
            own: None,
            components: BTreeMap::new(),
            texts: Vec::new(),
            known: HashMap::new(),
            missing: BTreeSet::new(),
        })
    }

    /// Everything the app for a platform ships but its Maven components, which only Gradle knows.
    /// `entry` is the app's folder, with the Rust workspace NSH writes for its runner.
    pub fn app(&mut self, root: &Path, target: &str, arch: &str, entry: &Path) -> Result<()> {
        let licence = fs::read_to_string(root.join("LICENSE"))?.replace('\r', "");
        self.own = Some(self.text(licence.trim_matches('\n')));
        let manifests = if target == "android" {
            vec![root.join("android/runtime/Cargo.toml")]
        } else {
            let found: Vec<_> = ["rust", "rust-describe"]
                .map(|folder| entry.join(format!(".nsh/{folder}/{target}-app/Cargo.toml")))
                .into_iter()
                .filter(|manifest| manifest.is_file())
                .collect();
            ensure!(
                !found.is_empty(),
                "no Rust workspace in {}: run `nsh test` there first",
                entry.display()
            );
            found
        };
        self.rust(&manifests, &triples(target, arch))?;
        let (os, package, cgo) = match target {
            "macos" => ("darwin", "./apple", "1"),
            "android" => ("android", "./android", "1"),
            _ => (target, "./service", "0"),
        };
        let arches = if target == "android" {
            &["arm64", "arm", "amd64"][..]
        } else {
            &[arch]
        };
        for arch in arches {
            let list = output(
                Command::new("go")
                    .current_dir(root.join("core"))
                    .env("GOOS", os)
                    .env("GOARCH", arch)
                    .env("CGO_ENABLED", cgo)
                    .env("GOWORK", "off")
                    .args([
                        "list",
                        "-deps",
                        "-tags",
                        "with_gvisor",
                        "-json=Dir,Module",
                        package,
                    ]),
            )?;
            self.go(&list)?;
        }
        Ok(())
    }

    fn text(&mut self, text: &str) -> usize {
        let key = text
            .chars()
            .filter(|character| character.is_alphanumeric())
            .flat_map(char::to_lowercase)
            .collect();
        *self.known.entry(key).or_insert_with(|| {
            self.texts.push(text.to_owned());
            self.texts.len() - 1
        })
    }

    fn add(&mut self, name: &str, version: &str, license: &str, url: &str, texts: &[String]) {
        let mut numbers: Vec<_> = texts.iter().map(|text| self.text(text)).collect();
        numbers.sort_unstable();
        numbers.dedup();
        self.components.insert(
            (name.to_owned(), version.to_owned()),
            Component {
                version: version.to_owned(),
                license: license.to_owned(),
                url: url.to_owned(),
                texts: numbers,
            },
        );
    }

    /// The crates that the manifests link for the triples, without build scripts and procedural
    /// macros, and the standard library.
    fn rust(&mut self, manifests: &[PathBuf], triples: &[String]) -> Result<()> {
        for manifest in manifests {
            let mut command = Command::new("cargo");
            command
                .args(["metadata", "--locked", "--format-version", "1"])
                .arg("--manifest-path")
                .arg(manifest);
            for triple in triples {
                command.args(["--filter-platform", triple]);
            }
            let metadata: Value = serde_json::from_str(&output(&mut command)?)?;
            let mut linked = BTreeSet::new();
            for triple in triples {
                let tree = output(
                    Command::new("cargo")
                        .args(["tree", "--locked", "--prefix", "none", "--format", "{p}"])
                        .args(["--edges", "normal,no-proc-macro", "--target", triple])
                        .arg("--manifest-path")
                        .arg(manifest),
                )?;
                for line in tree.lines() {
                    let mut words = line.split_whitespace();
                    if let (Some(name), Some(version)) = (words.next(), words.next()) {
                        linked
                            .insert((name.to_owned(), version.trim_start_matches('v').to_owned()));
                    }
                }
            }
            let packages = metadata["packages"].as_array().context("cargo packages")?;
            for (name, version) in linked {
                let mut found = false;
                for package in packages {
                    if package["name"] == name.as_str() && package["version"] == version.as_str() {
                        found = true;
                        self.package(&name, &version, package)?;
                    }
                }
                ensure!(found, "cargo metadata lacks {name} {version}");
            }
        }
        if !manifests.is_empty() {
            self.rust_library(triples)?;
        }
        Ok(())
    }

    fn package(&mut self, name: &str, version: &str, package: &Value) -> Result<()> {
        let license = package["license"].as_str();
        if package["source"].is_null() && license.is_none_or(|license| license == OWN_LICENCE) {
            return Ok(());
        }
        let manifest = package["manifest_path"].as_str().context("manifest path")?;
        let mut texts = within(Path::new(manifest).parent().context("crate folder")?)?;
        let url = package["repository"]
            .as_str()
            .or(package["homepage"].as_str())
            .unwrap_or_default();
        let license = license.unwrap_or_default();
        if license.is_empty() || !satisfied(license, &texts)? {
            texts.extend_from_slice(self.supplied.repository(url));
        }
        if license.is_empty() || !satisfied(license, &texts)? {
            self.missing
                .insert(format!("crate {name} {version}: {license} ({url})"));
        }
        let crate_url;
        let url = if url.is_empty() {
            crate_url = format!("https://crates.io/crates/{name}");
            &crate_url
        } else {
            url
        };
        self.add(name, version, license, url, &texts);
        Ok(())
    }

    /// The Rust standard library and the crates it links, from the copyright notices that come
    /// with the compiler.
    fn rust_library(&mut self, triples: &[String]) -> Result<()> {
        let sysroot =
            PathBuf::from(output(Command::new("rustc").args(["--print", "sysroot"]))?.trim());
        let release = output(Command::new("rustc").arg("--version"))?;
        let release = release.split_whitespace().nth(1).context("rustc version")?;
        let docs = sysroot.join("share/doc/rust");
        let page = fs::read_to_string(docs.join("COPYRIGHT-library.html"))
            .context("the compiler's COPYRIGHT-library.html")?;
        let mut linked = BTreeSet::new();
        for triple in triples {
            let folder = sysroot.join("lib/rustlib").join(triple).join("lib");
            for entry in fs::read_dir(&folder)
                .with_context(|| format!("run `rustup target add {triple}`"))?
            {
                let name = entry?.file_name().to_string_lossy().into_owned();
                if let Some((name, _)) = name
                    .strip_prefix("lib")
                    .and_then(|name| name.strip_suffix(".rlib"))
                    .and_then(|name| name.rsplit_once('-'))
                {
                    linked.insert(name.to_owned());
                }
            }
        }
        let library = Library::parse(&page)?;
        let mut texts = vec![library.own];
        for name in ["Apache-2.0", "MIT", "Unicode-3.0"] {
            texts.push(fs::read_to_string(
                docs.join("licenses").join(format!("{name}.txt")),
            )?);
        }
        let license = "(MIT OR Apache-2.0) AND Unicode-3.0";
        ensure!(satisfied(license, &texts)?, "Rust's licence texts changed");
        self.add(
            "Rust standard library",
            release,
            license,
            "https://github.com/rust-lang/rust",
            &texts,
        );
        for (name, version, license, texts) in library.crates {
            if !linked.contains(&name.replace('-', "_")) {
                continue;
            }
            if !satisfied(&license, &texts)? {
                self.missing
                    .insert(format!("Rust library crate {name} {version}: {license}"));
            }
            let url = format!("https://crates.io/crates/{name}");
            self.add(&name, &version, &license, &url, &texts);
        }
        Ok(())
    }

    /// The modules of a Go program, with the licence files of the packages it links, and Go's own.
    fn go(&mut self, list: &str) -> Result<()> {
        let mut modules: BTreeMap<String, (Value, BTreeSet<PathBuf>)> = BTreeMap::new();
        for package in serde_json::Deserializer::from_str(list).into_iter::<Value>() {
            let package = package.context("go list output")?;
            let module = &package["Module"];
            let Some(path) = module["Path"].as_str() else {
                continue;
            };
            let own = OWN_MODULES
                .iter()
                .any(|own| format!("{path}/").starts_with(own));
            if own || module["Main"] == true {
                continue;
            }
            let root = Path::new(module["Dir"].as_str().context("module folder")?);
            let folder = Path::new(package["Dir"].as_str().context("package folder")?);
            let folders = &mut modules
                .entry(path.to_owned())
                .or_insert_with(|| (module.clone(), BTreeSet::new()))
                .1;
            folders.extend(
                folder
                    .ancestors()
                    .take_while(|folder| folder.starts_with(root))
                    .map(Path::to_owned),
            );
        }
        ensure!(!modules.is_empty(), "go list names no modules");
        for (path, (module, folders)) in modules {
            let mut texts = Vec::new();
            for folder in folders {
                texts.extend(beside(&folder)?);
            }
            let source = if module["Replace"].is_object() {
                &module["Replace"]
            } else {
                &module
            };
            let url = format!("https://{}", source["Path"].as_str().unwrap_or(&path));
            let version = source["Version"].as_str().unwrap_or_default();
            let licences: BTreeSet<_> = texts.iter().flat_map(|text| stated(text)).collect();
            if licences.is_empty() {
                self.missing
                    .insert(format!("Go module {path} {version} ({url})"));
            }
            let licences: Vec<_> = licences.into_iter().collect();
            self.add(&path, version, &licences.join(", "), &url, &texts);
        }
        let release = output(Command::new("go").args(["env", "GOVERSION"]))?;
        let root = output(Command::new("go").args(["env", "GOROOT"]))?;
        let texts = beside(Path::new(root.trim()))?;
        ensure!(
            satisfied("BSD-3-Clause", &texts)?,
            "Go's own licence is missing"
        );
        self.add(
            "Go standard library",
            release.trim().trim_start_matches("go"),
            "BSD-3-Clause",
            "https://go.dev",
            &texts,
        );
        Ok(())
    }

    fn maven(&mut self, coordinates: &str) {
        match self.supplied.maven(coordinates) {
            Ok(entry) => self.add(
                &entry.name,
                &entry.version,
                &entry.license,
                &entry.url,
                &entry.contents,
            ),
            Err(error) => {
                self.missing.insert(format!("Maven component: {error:#}"));
            }
        }
    }

    pub fn write(mut self, path: &Path) -> Result<()> {
        for entry in std::mem::take(&mut self.supplied.bundled) {
            self.add(
                &entry.name,
                &entry.version,
                &entry.license,
                &entry.url,
                &entry.contents,
            );
        }
        if !self.missing.is_empty() {
            bail!(
                "These ship without their licence text. Add the text from their source to \
                 packaging/notices (packaging/README.md, Third-party notices):\n  {}",
                self.missing.into_iter().collect::<Vec<_>>().join("\n  ")
            );
        }
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?;
        }
        let contents = if path
            .extension()
            .is_some_and(|extension| extension == "json")
        {
            serde_json::to_string(&self.json())?
        } else {
            self.plain()?
        };
        fs::write(path, contents)?;
        println!(
            "{}: {} components, {} licence texts",
            path.display(),
            self.components.len(),
            self.texts.len()
        );
        Ok(())
    }

    fn json(&self) -> Value {
        let components: Vec<_> = self
            .components
            .iter()
            .map(|((name, _), component)| {
                json!({
                    "name": name,
                    "version": component.version,
                    "license": component.license,
                    "url": component.url,
                    "texts": component.texts,
                })
            })
            .collect();
        json!({"components": components, "texts": self.texts})
    }

    fn plain(&self) -> Result<String> {
        let mut page = String::from("THIRD-PARTY NOTICES\n\n");
        if let Some(own) = self.own {
            writeln!(
                page,
                "{} {} is free software under the GNU General Public License, version 3 only\n\
                 (text {}). Its source code is at https://github.com/{}.\n",
                product::DISPLAY_NAME,
                product::version(),
                own + 1,
                product::REPOSITORY
            )?;
        }
        page.push_str(
            "The software below is part of this package. Each entry gives its licence, its source\n\
             and the numbers of the licence texts that follow the list.\n\n",
        );
        for ((name, _), component) in &self.components {
            let numbers: Vec<_> = component
                .texts
                .iter()
                .map(|number| (number + 1).to_string())
                .collect();
            writeln!(
                page,
                "{}\n  {}\n  {}\n  Texts: {}",
                format!("{name} {}", component.version).trim_end(),
                component.license,
                component.url,
                numbers.join(", ")
            )?;
        }
        for (number, text) in self.texts.iter().enumerate() {
            write!(page, "\n{}\n[{}]\n\n{text}\n", "=".repeat(80), number + 1)?;
        }
        Ok(page)
    }
}

type LibraryCrate = (String, String, String, Vec<String>);

struct Library {
    own: String,
    crates: Vec<LibraryCrate>,
}

fn unescape(html: &str) -> String {
    let mut text = String::new();
    let mut rest = html;
    while let Some((before, after)) = rest.split_once('<') {
        text.push_str(before);
        rest = after.split_once('>').map_or("", |(_, after)| after);
    }
    text.push_str(rest);
    for (entity, character) in [
        ("&#34;", "\""),
        ("&#39;", "'"),
        ("&#60;", "<"),
        ("&#62;", ">"),
        ("&quot;", "\""),
        ("&lt;", "<"),
        ("&gt;", ">"),
        ("&#38;", "&"),
        ("&amp;", "&"),
    ] {
        text = text.replace(entity, character);
    }
    text
}

impl Library {
    fn parse(page: &str) -> Result<Self> {
        let (_, page) = page
            .split_once("id=\"in-tree-files\">")
            .context("the library's in-tree files")?;
        let (own, crates) = page
            .split_once("<h2 id=\"out-of-tree-dependencies\">")
            .context("the library's dependencies")?;
        let own = unescape(own)
            .lines()
            .map(str::trim)
            .filter(|line| !line.is_empty())
            .collect::<Vec<_>>()
            .join("\n");
        ensure!(own.contains("Copyright:"), "the library's own notices");
        let crates = crates
            .split("<h3>📦 ")
            .skip(1)
            .map(|section| {
                let (title, section) = section.split_once("</h3>").context("crate title")?;
                let digit = title
                    .match_indices('-')
                    .find(|(at, _)| title[at + 1..].starts_with(|c: char| c.is_ascii_digit()))
                    .context("crate version")?
                    .0;
                let (_, license) = section
                    .split_once("<b>License:</b>")
                    .context("crate licence")?;
                let license = license.split("</p>").next().unwrap_or_default();
                let texts = section
                    .split("<pre>")
                    .skip(1)
                    .filter_map(|text| text.split("</pre>").next())
                    .map(|text| unescape(text).trim_matches('\n').to_owned())
                    .collect();
                Ok((
                    title[..digit].to_owned(),
                    title[digit + 1..].to_owned(),
                    unescape(license).trim().to_owned(),
                    texts,
                ))
            })
            .collect::<Result<Vec<_>>>()?;
        ensure!(!crates.is_empty(), "the library's dependencies");
        Ok(Self { own, crates })
    }
}
