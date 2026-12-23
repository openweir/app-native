//! The region table the app shares with the core and OpenWrt (subconv's regions package): each
//! region's code, map place, names in the app's languages and the place names and codes that put a
//! node there. The app carries one copy and installs the newer one the rules branch publishes.

use serde::Deserialize;
use std::{
    cmp::Reverse,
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
    /// The name in the language of a BCP 47 tag, in English when the table has none in it; Chinese
    /// in the tag's script, else traditional for a place that writes it, else simplified.
    pub fn name(&self, tag: &str) -> &str {
        let tag = tag.to_ascii_lowercase().replace('_', "-");
        let mut parts = tag.split('-');
        let language = parts.next().unwrap_or_default();
        let key = if language == "zh" {
            let parts: Vec<&str> = parts.collect();
            if !parts.contains(&"hans")
                && parts
                    .iter()
                    .any(|part| matches!(*part, "hant" | "tw" | "hk" | "mo"))
            {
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

struct Word {
    region: usize,
    length: usize,
    boundary: bool,
    text: String,
}

pub struct Table {
    words: HashMap<char, Vec<Word>>,
    cache: Mutex<HashMap<String, String>>,
    regions: Vec<Region>,
    downloaded: Option<String>,
}

/// Reads a table as subconv writes it, refusing one the core would refuse.
pub fn parse(raw: &str) -> Option<Table> {
    let mut regions: Vec<Region> = serde_json::from_str(raw).ok()?;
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
                    .all(|word| !word.is_empty() && *word == lower(word))
                && (-180.0..=180.0).contains(&region.lon)
                && (-90.0..=90.0).contains(&region.lat)
        });
    if !valid {
        return None;
    }
    let mut words: HashMap<char, Vec<Word>> = HashMap::new();
    for (region, entry) in regions.iter_mut().enumerate() {
        for word in std::mem::take(&mut entry.words) {
            let length = word.chars().count();
            let boundary = word.bytes().all(|b| b.is_ascii_alphabetic() || b == b' ');
            let joined: String = word.split_whitespace().collect();
            let mut index = |text: String| {
                if let Some(first) = text.chars().next() {
                    words.entry(first).or_default().push(Word {
                        region,
                        length,
                        boundary,
                        text,
                    });
                }
            };
            if joined != word {
                index(joined);
            }
            index(word);
        }
    }
    Some(Table {
        words,
        cache: Mutex::default(),
        regions,
        downloaded: None,
    })
}

static CURRENT: LazyLock<RwLock<Arc<Table>>> =
    LazyLock::new(|| RwLock::new(Arc::new(parse(BUNDLED).expect("bundled region table"))));

/// The table in use: the newest one installed, else the bundled one.
pub fn current() -> Arc<Table> {
    CURRENT
        .read()
        .unwrap_or_else(|error| error.into_inner())
        .clone()
}

/// Uses a downloaded table from now on; false if it does not parse. One the same as the bundled
/// table is the bundled one, which the core carries too.
pub fn install(raw: &str) -> bool {
    let Some(mut table) = parse(raw) else {
        return false;
    };
    table.downloaded = (raw != BUNDLED).then(|| raw.into());
    *CURRENT.write().unwrap_or_else(|error| error.into_inner()) = Arc::new(table);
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

    /// The code of the region a node's name places it in, the way subconv's `Of` does: a flag of
    /// any region but the last ones, then the longest place name of those regions, then a code
    /// standing as a word, then the place names of the last regions, and last their flags.
    pub fn of(&self, name: &str) -> &str {
        if let Some(code) = self.flag(name, false) {
            return code;
        }
        let text = lower(name).split_whitespace().collect::<Vec<_>>().join(" ");
        let mut best = [None; 2];
        for (start, first) in text.char_indices() {
            let Some(words) = self.words.get(&first) else {
                continue;
            };
            for word in words {
                let rank = (word.length, Reverse(word.region));
                let slot = &mut best[self.regions[word.region].last as usize];
                if slot.is_none_or(|old| rank > old)
                    && text[start..].starts_with(&word.text)
                    && (!word.boundary
                        || boundary(text.as_bytes(), start, start + word.text.len(), false))
                {
                    *slot = Some(rank);
                }
            }
        }
        let code = |(_, Reverse(index)): (usize, Reverse<usize>)| self.regions[index].code.as_str();
        best[0]
            .map(code)
            .or_else(|| {
                self.regions.iter().find_map(|region| {
                    region
                        .codes
                        .iter()
                        .any(|code| stands_alone(name, code, region.last))
                        .then_some(region.code.as_str())
                })
            })
            .or_else(|| best[1].map(code))
            .or_else(|| self.flag(name, true))
            .unwrap_or(OTHER)
    }

    fn flag(&self, name: &str, last: bool) -> Option<&str> {
        let mut chars = name.chars().peekable();
        while let Some(first) = chars.next() {
            if indicator(first)
                && let Some(second) = chars.next_if(|&c| indicator(c))
            {
                let code: String = [first, second]
                    .iter()
                    .map(|&char| char::from(b'A' + (char as u32 - 0x1F1E6) as u8))
                    .collect();
                if let Some(region) = self.flagged(&code).filter(|region| region.last == last) {
                    return Some(&region.code);
                }
            }
        }
        None
    }

    /// A flag counts for the region whose codes hold it (🇺🇲 for the United States), else for the
    /// region with its code.
    fn flagged(&self, code: &str) -> Option<&Region> {
        self.regions
            .iter()
            .find(|region| region.codes.iter().any(|other| other == code))
            .or_else(|| self.get(code))
    }
}

/// Lowercase as Go's `strings.ToLower`, one character for each.
fn lower(text: &str) -> String {
    text.chars()
        .flat_map(|char| char.to_lowercase().take(1))
        .collect()
}

fn boundary(name: &[u8], start: usize, end: usize, strict: bool) -> bool {
    (start == 0 || !name[start - 1].is_ascii_alphabetic())
        && (end == name.len()
            || !(name[end].is_ascii_alphabetic() || strict && name[end].is_ascii_digit()))
}

fn indicator(char: char) -> bool {
    ('\u{1F1E6}'..='\u{1F1FF}').contains(&char)
}

/// Whether code is in name with no ASCII letter on either side; a strict code (the mainland's CN)
/// must not run into a digit either, as in the line name CN2.
fn stands_alone(name: &str, code: &str, strict: bool) -> bool {
    let (name, code) = (name.as_bytes(), code.as_bytes());
    !code.is_empty()
        && name
            .windows(code.len())
            .enumerate()
            .any(|(start, part)| part == code && boundary(name, start, start + code.len(), strict))
}

/// The code of the region a node's name places it in, [`OTHER`] when it names none.
pub fn region_of(name: &str) -> String {
    let table = current();
    let lock = || {
        table
            .cache
            .lock()
            .unwrap_or_else(|error| error.into_inner())
    };
    if let Some(code) = lock().get(name) {
        return code.clone();
    }
    let code = table.of(name).to_owned();
    let mut cache = lock();
    if cache.len() >= 8192 {
        cache.clear();
    }
    cache.insert(name.into(), code.clone());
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

mod exits;
pub(crate) use exits::KEY as EXITS_KEY;
pub use exits::{City, Exit, ExitPlace, Exits, FRESH, RECENT, WARP, key, placeable};

#[cfg(test)]
mod tests;
