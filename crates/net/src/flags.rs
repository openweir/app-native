use super::{HttpClient, Policy, Redirects, Url, mirror::Sources, svg::drawable};
use base64::{Engine, engine::general_purpose::STANDARD};
use product::ClientPlatform;
use std::{
    collections::HashMap,
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::{Arc, Mutex as Locks},
    time::Duration,
};
use tokio::{sync::Mutex, task::spawn_blocking};

const LIMIT: usize = 16 * 1024;
fn known(code: &str) -> bool {
    code.len() == 2 && code.bytes().all(|byte| byte.is_ascii_uppercase()) && code != "ZZ"
}

pub(super) fn urls(code: &str) -> Vec<Url> {
    // circle-flags keeps these as symlinks, which its hosts serve as the link's text.
    let name = match code {
        "BQ" => "bq-bo".to_owned(),
        "SH" => "sh-hl".to_owned(),
        "SJ" => "no".to_owned(),
        "UM" => "us".to_owned(),
        _ => code.to_ascii_lowercase(),
    };
    product::github_files(
        "HatScripts/circle-flags",
        "v2.9.0",
        &format!("flags/{name}.svg"),
    )
    .iter()
    .filter_map(|address| Url::parse(address).ok())
    .collect()
}

fn valid(path: &Path) -> bool {
    let mut data = Vec::new();
    path.is_file()
        && fs::File::open(path)
            .and_then(|file| file.take(LIMIT as u64 + 1).read_to_end(&mut data))
            .is_ok()
        && drawable(&data, LIMIT)
}

pub struct FlagCache {
    dir: PathBuf,
    sources: Sources,
    locks: Locks<HashMap<String, Arc<Mutex<()>>>>,
}

impl FlagCache {
    pub fn new(dir: PathBuf, client: HttpClient) -> Self {
        let platform = if cfg!(target_os = "windows") {
            ClientPlatform::Windows
        } else if cfg!(target_os = "macos") {
            ClientPlatform::MacOs
        } else if cfg!(target_os = "android") {
            ClientPlatform::Android
        } else if cfg!(target_os = "ios") {
            ClientPlatform::Ios
        } else {
            ClientPlatform::Linux
        };
        let sources = Sources::new(
            client,
            Policy {
                user_agent: product::config_user_agent(platform),
                timeout: Duration::from_secs(10),
                max_body: LIMIT,
                redirects: Redirects::HttpOnly,
                headers: vec![],
                scrub: vec![],
            },
        );
        Self {
            dir,
            sources,
            locks: Locks::default(),
        }
    }

    fn path(&self, code: &str) -> PathBuf {
        self.dir.join(format!("{}.svg", code.to_ascii_lowercase()))
    }

    /// The region's flag as an image source, fetched once and then read from disk.
    pub async fn image(&self, code: &str) -> Option<String> {
        let path = self.get(code).await?;
        let body = spawn_blocking(move || fs::read(path)).await.ok()?.ok()?;
        Some(format!(
            "data:image/svg+xml;base64,{}",
            STANDARD.encode(body)
        ))
    }

    pub async fn get(&self, code: &str) -> Option<PathBuf> {
        if !known(code) {
            return None;
        }
        let lock = self
            .locks
            .lock()
            .ok()?
            .entry(code.into())
            .or_default()
            .clone();
        let _guard = lock.lock().await;
        let path = self.path(code);
        let check = path.clone();
        if spawn_blocking(move || valid(&check)).await.ok()? {
            return Some(path);
        }
        let body = self
            .sources
            .first_answer(&urls(code), async |reply| {
                drawable(&reply.body, LIMIT).then_some(reply.body)
            })
            .await?;
        let dir = self.dir.clone();
        spawn_blocking(move || {
            fs::create_dir_all(&dir).ok()?;
            let mut file = tempfile::NamedTempFile::new_in(dir).ok()?;
            file.write_all(&body).ok()?;
            file.persist(&path).ok()?;
            Some(path)
        })
        .await
        .ok()?
    }
}
