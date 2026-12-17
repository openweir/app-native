//! The region table the app shares with the core and OpenWrt (subconv's regions package): each
//! region's code, map place, names in the app's languages and the place names and codes that put a
//! node there. The app carries one copy and installs the newer one the rules branch publishes.

use serde::Deserialize;
use std::{
    collections::{HashMap, HashSet},
    sync::{Arc, LazyLock, Mutex, RwLock},
};

pub const OTHER: &str = "ZZ";
const BUNDLED: &str = include_str!("../../../resources/regions.json");

#[derive(Debug, Clone, Deserialize)]
pub struct Region {
    pub code: String,
    pub lon: f64,
    pub lat: f64,
    names: HashMap<String, String>,
    words: Vec<String>,
    #[serde(default)]
    codes: Vec<String>,
    #[serde(default)]
    last: bool,
}

impl Region {
    /// The name in the language of a BCP 47 tag, in English when the table has none in it.
    pub fn name(&self, tag: &str) -> &str {
        let tag = tag.to_ascii_lowercase().replace('_', "-");
        let mut parts = tag.split('-');
        let language = parts.next().unwrap_or_default();
        let key = if language == "zh" {
            if parts.any(|part| matches!(part, "hant" | "tw" | "hk" | "mo")) {
                "zh-TW"
            } else {
                "zh-CN"
            }
        } else {
            language
        };
        self.names
            .get(key)
            .or_else(|| self.names.get("en"))
            .map_or(&self.code, String::as_str)
    }
}

pub struct Table {
    regions: Vec<Region>,
    downloaded: Option<String>,
}

/// Reads a table as subconv writes it, refusing one the core would refuse.
pub fn parse(raw: &str) -> Option<Table> {
    let regions: Vec<Region> = serde_json::from_str(raw).ok()?;
    let mut seen = HashSet::new();
    let valid = !regions.is_empty()
        && regions.iter().all(|region| {
            let code = region.code.as_bytes();
            code.len() == 2
                && code.iter().all(u8::is_ascii_uppercase)
                && region.code != OTHER
                && seen.insert(region.code.clone())
                && region.names.get("en").is_some_and(|name| !name.is_empty())
                && !region.words.is_empty()
                && region
                    .words
                    .iter()
                    .all(|word| !word.is_empty() && *word == word.to_lowercase())
                && (-180.0..=180.0).contains(&region.lon)
                && (-90.0..=90.0).contains(&region.lat)
        });
    valid.then_some(Table {
        regions,
        downloaded: None,
    })
}

static CURRENT: LazyLock<RwLock<Arc<Table>>> =
    LazyLock::new(|| RwLock::new(Arc::new(parse(BUNDLED).expect("bundled region table"))));
static CACHE: LazyLock<Mutex<HashMap<String, String>>> = LazyLock::new(Default::default);

/// The table in use: the newest one installed, else the bundled one.
pub fn current() -> Arc<Table> {
    CURRENT
        .read()
        .unwrap_or_else(|error| error.into_inner())
        .clone()
}

/// Uses a downloaded table from now on; false if it does not parse.
pub fn install(raw: &str) -> bool {
    let Some(mut table) = parse(raw) else {
        return false;
    };
    table.downloaded = Some(raw.into());
    *CURRENT.write().unwrap_or_else(|error| error.into_inner()) = Arc::new(table);
    CACHE
        .lock()
        .unwrap_or_else(|error| error.into_inner())
        .clear();
    true
}

impl Table {
    /// Region codes in table order, then [`OTHER`].
    pub fn codes(&self) -> impl Iterator<Item = &str> {
        self.regions
            .iter()
            .map(|region| region.code.as_str())
            .chain([OTHER])
    }

    pub fn get(&self, code: &str) -> Option<&Region> {
        self.regions.iter().find(|region| region.code == code)
    }

    /// The table as downloaded, for the core to place nodes the same way; none for the bundled one,
    /// which the core carries too.
    pub fn downloaded(&self) -> Option<&str> {
        self.downloaded.as_deref()
    }

    /// The code of the region a node's name places it in, the way subconv's `Of` does: the longest
    /// place name of any region but the last ones, then a flag, then a code standing as a word,
    /// then the place names of the last regions.
    pub fn of(&self, name: &str) -> &str {
        let text = name.to_lowercase();
        self.longest(&text, false)
            .or_else(|| self.flag(name))
            .or_else(|| {
                self.regions.iter().find_map(|region| {
                    region
                        .codes
                        .iter()
                        .any(|code| stands_alone(name, code, region.last))
                        .then_some(region.code.as_str())
                })
            })
            .or_else(|| self.longest(&text, true))
            .unwrap_or(OTHER)
    }

    fn longest(&self, text: &str, last: bool) -> Option<&str> {
        let compact: String = text.split_whitespace().collect();
        let mut best = None;
        let mut size = 0;
        for region in self.regions.iter().filter(|region| region.last == last) {
            for word in &region.words {
                let count = word.chars().count();
                if count > size && says(text, &compact, word) {
                    best = Some(region.code.as_str());
                    size = count;
                }
            }
        }
        best
    }

    fn flag(&self, name: &str) -> Option<&str> {
        let chars: Vec<char> = name.chars().collect();
        let mut index = 0;
        while index + 1 < chars.len() {
            let (first, second) = (chars[index], chars[index + 1]);
            if indicator(first) && indicator(second) {
                let code: String = [first, second]
                    .iter()
                    .map(|&char| char::from(b'A' + (char as u32 - 0x1F1E6) as u8))
                    .collect();
                if let Some(region) = self.get(&code) {
                    return Some(&region.code);
                }
                index += 1;
            }
            index += 1;
        }
        None
    }
}

fn says(text: &str, compact: &str, word: &str) -> bool {
    let joined: String = word.split_whitespace().collect();
    if !word
        .bytes()
        .all(|byte| byte.is_ascii_alphabetic() || byte == b' ')
    {
        return compact.contains(&joined);
    }
    stands_alone(text, word, false) || stands_alone(compact, &joined, false)
}

fn indicator(char: char) -> bool {
    ('\u{1F1E6}'..='\u{1F1FF}').contains(&char)
}

/// Whether code is in name with no ASCII letter on either side; a strict code (the mainland's CN)
/// must not run into a digit either, as in the line name CN2.
fn stands_alone(name: &str, code: &str, strict: bool) -> bool {
    let (name, code) = (name.as_bytes(), code.as_bytes());
    let letter =
        |byte: u8, digits: bool| byte.is_ascii_alphabetic() || digits && byte.is_ascii_digit();
    !code.is_empty()
        && code.len() <= name.len()
        && (0..=name.len() - code.len()).any(|start| {
            let end = start + code.len();
            &name[start..end] == code
                && (start == 0 || !letter(name[start - 1], false))
                && (end == name.len() || !letter(name[end], strict))
        })
}

/// The code of the region a node's name places it in, [`OTHER`] when it names none.
pub fn region_of(name: &str) -> String {
    let cache = || CACHE.lock().unwrap_or_else(|error| error.into_inner());
    if let Some(code) = cache().get(name) {
        return code.clone();
    }
    let code = current().of(name).to_owned();
    let mut entries = cache();
    if entries.len() >= 8192 {
        entries.clear();
    }
    entries.insert(name.into(), code.clone());
    code
}

/// Where a region is on the map, as longitude and latitude.
pub fn place(code: &str) -> Option<(f64, f64)> {
    current().get(code).map(|region| (region.lon, region.lat))
}

/// Whether a code names a region of the table, or [`OTHER`].
pub fn known(code: &str) -> bool {
    code == OTHER || current().get(code).is_some()
}

#[cfg(test)]
mod tests;
