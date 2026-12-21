use std::{
    borrow::Cow,
    collections::{BTreeMap, HashMap},
    fs::File,
    io::{Read, Seek, SeekFrom},
    path::Path,
    sync::{Arc, Mutex},
};
use tauri::{
    Assets, Wry,
    utils::assets::{AssetKey, AssetsIter, CspHash},
    utils::mime_type::MimeType,
};

const MAX_INDEX_BYTES: u64 = 16 * 1024 * 1024;
const MAX_ASSET_BYTES: u64 = 64 * 1024 * 1024;
const MISSING_PACK_PAGE: &str = r#"<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>OpenLogs · 资源包无法读取</title></head>
<body><h1>OpenLogs 资源包无法读取</h1><p>请用完整安装包修复安装，或将随程序提供的 packs 文件夹放回 openlogs.exe 所在目录。</p></body></html>"#;

#[derive(serde::Deserialize)]
struct Index {
    schema: u32,
    files: BTreeMap<String, (String, u64, u64)>,
}

struct PackedAsset {
    file: Arc<Mutex<File>>,
    start: u64,
    length: usize,
}

impl PackedAsset {
    fn read(&self, name: &str) -> Option<Vec<u8>> {
        let mut file = self.file.lock().ok()?;
        file.seek(SeekFrom::Start(self.start)).ok()?;
        let mut bytes = vec![0; self.length];
        file.read_exact(&mut bytes).ok()?;
        // Tauri infers MIME from bytes and falls back to HTML for
        // unrecognized suffixes. Serve packed data only as its expected type.
        let expected = match name.rsplit_once('.')?.1 {
            "json" => "application/json",
            "png" => "image/png",
            "webp" => "image/webp",
            "jpg" => "image/jpeg",
            "gz" => "application/gzip",
            "zip" => "application/zip",
            _ => return None,
        };
        (MimeType::parse(&bytes, name) == expected).then_some(bytes)
    }
}

struct Packs(BTreeMap<String, PackedAsset>);

fn safe_segment(segment: &str) -> bool {
    !segment.is_empty()
        && !segment.starts_with('.')
        && !segment.ends_with('.')
        && segment
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'_' | b'-'))
}

fn allowed_asset(path: &str) -> bool {
    let Some((root, key)) = path.split_once('/') else {
        return false;
    };
    if root == "addons" {
        return key
            .strip_prefix("Easylog-")
            .and_then(|s| s.strip_suffix(".zip"))
            .is_some_and(|version| {
                version.split('.').count() == 3
                    && version
                        .split('.')
                        .all(|part| !part.is_empty() && part.bytes().all(|b| b.is_ascii_digit()))
            });
    }
    safe_segment(root)
        && (matches!(
            root,
            "game-data"
                | "aura-spells"
                | "forever-assets"
                | "hover-data"
                | "player-icons"
                | "spell-names-zh-CN"
        ) || root.starts_with("replay3d-"))
        && key.split('/').all(safe_segment)
        && path
            .rsplit_once('.')
            .is_some_and(|(_, ext)| matches!(ext, "json" | "png" | "webp" | "jpg" | "gz"))
}

fn invalid(message: &str) -> std::io::Error {
    std::io::Error::new(std::io::ErrorKind::InvalidData, message)
}

/// Open only real files located directly in the pack directory.
fn open_pack(directory: &Path, name: &str) -> std::io::Result<File> {
    let path = directory.join(name).canonicalize()?;
    if path.parent() != Some(directory) || !path.is_file() {
        return Err(invalid("Pack is outside the resource directory"));
    }
    File::open(path)
}

impl Packs {
    fn open(directory: &Path) -> std::io::Result<Self> {
        let directory = directory.canonicalize()?;
        let index = open_pack(&directory, "index.json")?;
        let mut bytes = Vec::new();
        index.take(MAX_INDEX_BYTES + 1).read_to_end(&mut bytes)?;
        if bytes.len() as u64 > MAX_INDEX_BYTES {
            return Err(invalid("Pack index exceeds size limit"));
        }
        let index: Index = serde_json::from_slice(&bytes)?;
        if index.schema != 1 || !index.files.contains_key("game-data/manifest.json") {
            return Err(invalid("Pack index version or game data is missing"));
        }
        let mut files = HashMap::new();
        let mut assets = BTreeMap::new();
        for (key, (name, start, length)) in index.files {
            if !allowed_asset(&key) || !safe_segment(&name) || !name.ends_with(".pack") {
                return Err(invalid("Unexpected resource path"));
            }
            if length > MAX_ASSET_BYTES {
                return Err(invalid("Resource exceeds size limit"));
            }
            let (file, file_len): &(Arc<Mutex<File>>, u64) = match files.entry(name) {
                std::collections::hash_map::Entry::Occupied(entry) => entry.into_mut(),
                std::collections::hash_map::Entry::Vacant(entry) => {
                    let file = open_pack(&directory, entry.key())?;
                    let len = file.metadata()?.len();
                    entry.insert((Arc::new(Mutex::new(file)), len))
                }
            };
            if start.checked_add(length).is_none_or(|end| end > *file_len) {
                return Err(invalid("Resource lies outside its pack"));
            }
            assets.insert(
                key,
                PackedAsset {
                    file: Arc::clone(file),
                    start,
                    length: length as usize,
                },
            );
        }
        Ok(Self(assets))
    }
}

enum Source {
    Ready(Packs),
    Missing,
}

struct PackedAssets {
    embedded: Box<dyn Assets<Wry>>,
    source: Source,
}

impl Assets<Wry> for PackedAssets {
    fn setup(&self, app: &tauri::App<Wry>) {
        self.embedded.setup(app);
    }

    fn get(&self, key: &AssetKey) -> Option<Cow<'_, [u8]>> {
        if let Some(name) = key.as_ref().strip_prefix('/') {
            match &self.source {
                Source::Missing if name == "index.html" => {
                    return Some(Cow::Borrowed(MISSING_PACK_PAGE.as_bytes()));
                }
                Source::Ready(packs) => {
                    if let Some(asset) = packs.0.get(name) {
                        return asset.read(name).map(Cow::Owned);
                    }
                }
                Source::Missing => {}
            }
        }
        self.embedded.get(key)
    }

    fn iter(&self) -> Box<AssetsIter<'_>> {
        self.embedded.iter()
    }

    fn csp_hashes(&self, key: &AssetKey) -> Box<dyn Iterator<Item = CspHash<'_>> + '_> {
        self.embedded.csp_hashes(key)
    }
}

pub fn mount(context: &mut tauri::Context) {
    if cfg!(debug_assertions)
        || context
            .assets()
            .get(&"game-data/manifest.json".into())
            .is_some()
    {
        return;
    }
    let source = std::env::current_exe()
        .and_then(|path| Packs::open(&path.with_file_name("packs")))
        .map(Source::Ready)
        .unwrap_or_else(|error| {
            eprintln!("OpenLogs packs: {error}");
            Source::Missing
        });
    // Replace the provider without dropping Tauri's embedded assets.
    struct EmptyAssets;
    impl Assets<Wry> for EmptyAssets {
        fn get(&self, _: &AssetKey) -> Option<Cow<'_, [u8]>> {
            None
        }
        fn iter(&self) -> Box<AssetsIter<'_>> {
            Box::new(std::iter::empty())
        }
        fn csp_hashes(&self, _: &AssetKey) -> Box<dyn Iterator<Item = CspHash<'_>> + '_> {
            Box::new(std::iter::empty())
        }
    }
    let embedded = context.set_assets(Box::new(EmptyAssets));
    context.set_assets(Box::new(PackedAssets { embedded, source }));
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Fixture(std::path::PathBuf);

    impl Fixture {
        fn new() -> Self {
            use std::sync::atomic::{AtomicU32, Ordering};
            static NEXT: AtomicU32 = AtomicU32::new(0);
            let path = std::env::temp_dir().join(format!(
                "openlogs-pack-test-{}-{}",
                std::process::id(),
                NEXT.fetch_add(1, Ordering::Relaxed)
            ));
            std::fs::create_dir(&path).unwrap();
            std::fs::write(path.join("data.pack"), br#"{"a":1}{"b":2}<html></html>"#).unwrap();
            Self(path)
        }

        fn open(&self, files: serde_json::Value) -> std::io::Result<Packs> {
            let index = serde_json::json!({ "schema": 1, "files": files });
            std::fs::write(self.0.join("index.json"), index.to_string()).unwrap();
            Packs::open(&self.0)
        }
    }

    impl Drop for Fixture {
        fn drop(&mut self) {
            std::fs::remove_dir_all(&self.0).unwrap();
        }
    }

    #[test]
    #[ignore = "requires a packaged Windows build and the matching Vite output"]
    fn reads_packaged_assets() {
        let dist = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../ui/dist");
        let packs = Packs::open(&dist.join("packs")).unwrap();
        for (name, asset) in packs.0 {
            let actual = asset
                .read(&name)
                .unwrap_or_else(|| panic!("Cannot serve {name}"));
            assert!(actual == std::fs::read(dist.join(&name)).unwrap(), "{name}");
        }
    }

    #[test]
    fn only_accepts_versioned_easylog_archives() {
        assert!(allowed_asset("addons/Easylog-1.1.4.zip"));
        for key in [
            "addons/other.zip",
            "addons/Easylog-../1.2.3.zip",
            "addons/Easylog-1.2.3.lua",
            "game-data/other.zip",
        ] {
            assert!(!allowed_asset(key));
        }
    }

    #[test]
    fn reads_only_the_requested_slice() {
        let fixture = Fixture::new();
        let packs = fixture
            .open(serde_json::json!({
                "game-data/manifest.json": ["data.pack", 0, 7],
                "replay3d-classic-clients/model.json": ["data.pack", 7, 7],
                "replay3d-classic-clients/model.png": ["data.pack", 14, 13]
            }))
            .unwrap();
        assert_eq!(
            packs.0["replay3d-classic-clients/model.json"]
                .read("model.json")
                .unwrap(),
            br#"{"b":2}"#
        );
        assert_eq!(
            packs.0["game-data/manifest.json"]
                .read("manifest.json")
                .unwrap(),
            br#"{"a":1}"#
        );
        assert!(
            packs.0["replay3d-classic-clients/model.png"]
                .read("model.png")
                .is_none()
        );
    }

    #[test]
    fn rejects_traversal_code_and_invalid_ranges() {
        let fixture = Fixture::new();
        for (path, pack, start, len) in [
            ("game-data/../secret.json", "data.pack", 0, 5),
            ("game-data/app.js", "data.pack", 0, 5),
            ("game-data/file.json", "../data.pack", 0, 5),
            ("game-data/file.json", "data.pack", u64::MAX, 5),
            ("game-data/file.json", "data.pack", 26, 5),
            ("game-data/file.json", "missing.pack", 0, 5),
        ] {
            assert!(
                fixture
                    .open(serde_json::json!({
                        "game-data/manifest.json": ["data.pack", 0, 5],
                        (path): [pack, start, len]
                    }))
                    .is_err(),
                "{path} {pack} {start} {len}"
            );
        }
    }
}
