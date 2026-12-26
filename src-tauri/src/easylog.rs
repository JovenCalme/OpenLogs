use crate::easylog_dialogs as dialogs;
use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::path::Path;
use std::sync::Mutex;
use tauri::WebviewWindow;

type Result<T> = std::result::Result<T, &'static str>;
static BUSY: Mutex<()> = Mutex::new(());
const ZIP: &str = "Easylog-1.1.5.zip";
const TOC: &str = "OpenLogsLogger.toc";

// The elevated process never reads executable Lua from a user-writable pack or IPC.
macro_rules! addon {
    ($name:literal) => {
        (
            $name,
            include_bytes!(concat!("../../addons/OpenLogsLogger/", $name)),
        )
    };
}
const FILES: [(&str, &[u8]); 6] = [
    addon!("Locale.lua"),
    addon!("RecordingButton.lua"),
    addon!("OpenLogsLogger.lua"),
    addon!("RecordingShapes.tga"),
    addon!("Icon.tga"),
    addon!("OpenLogsLogger.toc"),
];

#[derive(serde::Serialize, Debug, PartialEq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Outcome {
    Updated { written: usize, unchanged: usize },
    Newer { version: String },
}

fn updated(written: usize) -> Outcome {
    Outcome::Updated {
        written,
        unchanged: FILES.len() - written,
    }
}

fn error(e: io::Error) -> &'static str {
    if e.kind() == io::ErrorKind::PermissionDenied {
        "permission"
    } else {
        "write"
    }
}

fn is_link(meta: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        meta.file_attributes() & 0x400 != 0
    }
    #[cfg(not(windows))]
    meta.is_symlink()
}

fn original(path: &Path) -> Result<Option<Vec<u8>>> {
    match fs::symlink_metadata(path) {
        Ok(m) if m.is_file() && !is_link(&m) && m.len() <= 8 * 1024 * 1024 => {
            fs::read(path).map(Some).map_err(error)
        }
        Ok(_) => Err("write"),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(error(e)),
    }
}

// Create a sibling first. A failed write must not truncate an existing add-on or ZIP.
fn replace(path: &Path, bytes: &[u8]) -> Result<()> {
    let temp = path.with_file_name(format!(
        ".easylog-{}-{}.tmp",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos()
    ));
    let mut f = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&temp)
        .map_err(error)?;
    let result = f.write_all(bytes).and_then(|_| f.sync_all());
    drop(f);
    if let Err(e) = result.and_then(|_| fs::rename(&temp, path)) {
        let _ = fs::remove_file(&temp);
        return Err(error(e));
    }
    Ok(())
}

fn version(bytes: &[u8]) -> Option<[u32; 3]> {
    let text = std::str::from_utf8(bytes).ok()?;
    let value = text
        .lines()
        .find_map(|line| line.strip_prefix("## Version:"))?;
    let mut parts = value.trim().trim_start_matches('v').split('.');
    Some([
        parts.next()?.parse().ok()?,
        parts.next()?.parse().ok()?,
        parts.next()?.parse().ok()?,
    ])
}

fn install(addons: &Path) -> Result<Outcome> {
    let named = |p: &Path, s: &str| p.file_name().is_some_and(|n| n.eq_ignore_ascii_case(s));
    if !named(addons, "AddOns") || !addons.parent().is_some_and(|p| named(p, "Interface")) {
        return Err("wrongFolder");
    }
    let folder = addons.join("OpenLogsLogger");
    for dir in addons.ancestors() {
        let meta = fs::symlink_metadata(dir).map_err(error)?;
        if !meta.is_dir() || is_link(&meta) {
            return Err("wrongFolder");
        }
    }
    match fs::create_dir(&folder) {
        Err(e) if e.kind() != io::ErrorKind::AlreadyExists => return Err(error(e)),
        _ => {}
    }
    let meta = fs::symlink_metadata(&folder).map_err(error)?;
    if !meta.is_dir() || is_link(&meta) {
        return Err("wrongFolder");
    }
    let mut changes = Vec::new();
    for (name, contents) in FILES {
        let path = folder.join(name);
        let old = original(&path)?;
        if name == TOC
            && let Some(v) = old.as_deref().and_then(version)
            && v > version(contents).ok_or("archive")?
        {
            return Ok(Outcome::Newer {
                version: format!("{}.{}.{}", v[0], v[1], v[2]),
            });
        }
        if old.as_deref() != Some(contents) {
            changes.push((path, contents, old));
        }
    }
    for (i, (path, bytes, _)) in changes.iter().enumerate() {
        if let Err(e) = replace(path, bytes) {
            let mut failed = false;
            for (dest, _, old) in changes[..i].iter().rev() {
                failed |= match old {
                    Some(bytes) => replace(dest, bytes).is_err(),
                    None => fs::remove_file(dest).is_err(),
                };
            }
            return Err(if failed { "rollback" } else { e });
        }
    }
    Ok(updated(changes.len()))
}

// No IPC or user-supplied command line paths in the privileged process.
pub fn admin_install() -> i32 {
    match dialogs::choose_admin_folder().and_then(|dir| dir.map(|p| install(&p)).transpose()) {
        Ok(Some(Outcome::Updated { written, .. })) => written as i32,
        Ok(None) => 10,
        Err("wrongFolder") => 11,
        Err("permission") => 12,
        Err("rollback") => 13,
        Ok(Some(Outcome::Newer { .. })) => 14,
        Err(_) => 15,
    }
}

fn owner(window: &WebviewWindow) -> Result<usize> {
    #[cfg(windows)]
    return Ok(window.hwnd().map_err(|_| "dialog")?.0 as usize);
    #[cfg(not(windows))]
    {
        let _ = window;
        Err("unsupported")
    }
}

#[tauri::command]
pub async fn easylog_install(window: WebviewWindow) -> Result<Option<Outcome>> {
    let owner = owner(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = BUSY.try_lock().map_err(|_| "busy")?;
        let Some(dir) = dialogs::choose_folder(owner)? else {
            return Ok(None);
        };
        match install(&dir) {
            Err("permission") => match dialogs::elevate(owner)? {
                n if (n as usize) <= FILES.len() => Ok(Some(updated(n as usize))),
                10 => Ok(None),
                11 => Err("wrongFolder"),
                12 => Err("permission"),
                13 => Err("rollback"),
                14 => Err("newer"),
                _ => Err("write"),
            },
            result => result.map(Some),
        }
    })
    .await
    .map_err(|_| "write")?
}

#[tauri::command]
pub async fn easylog_save(window: WebviewWindow, app: tauri::AppHandle) -> Result<bool> {
    let owner = owner(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = BUSY.try_lock().map_err(|_| "busy")?;
        let Some(path) = dialogs::choose_zip(owner, ZIP)? else {
            return Ok(false);
        };
        let asset = app
            .asset_resolver()
            .get(format!("addons/{ZIP}"))
            .ok_or("archive")?;
        if !asset.bytes.starts_with(b"PK\x03\x04") {
            return Err("archive");
        }
        replace(&path, &asset.bytes)?;
        Ok(true)
    })
    .await
    .map_err(|_| "write")?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn protected_directory_names_and_incremental_install() {
        let root = std::env::temp_dir().join(format!(
            "easylog-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        for name in ["Program Files", "Program Files (x86)"] {
            let game = root.join(name).join("魔兽世界").join("_retail_");
            let dir = game.join("Interface").join("AddOns");
            fs::create_dir_all(&dir).unwrap();
            assert_eq!(install(&game), Err("wrongFolder"));
            assert_eq!(install(&dir), Ok(updated(FILES.len())));
            assert_eq!(install(&dir), Ok(updated(0)));
            let folder = dir.join("OpenLogsLogger");
            fs::write(folder.join("Locale.lua"), "old").unwrap();
            fs::write(folder.join("custom.lua"), "custom").unwrap();
            assert_eq!(install(&dir), Ok(updated(1)));
            assert_eq!(fs::read(folder.join("custom.lua")).unwrap(), b"custom");
            fs::write(folder.join(TOC), "## Version: 1.1.12").unwrap();
            assert_eq!(
                install(&dir),
                Ok(Outcome::Newer {
                    version: "1.1.12".into()
                })
            );
            let zip = game.join(ZIP);
            let bytes = include_bytes!("../../ui/public/addons/Easylog-1.1.5.zip");
            fs::write(&zip, "old").unwrap();
            replace(&zip, bytes).unwrap();
            assert_eq!(fs::read(zip).unwrap(), bytes);
        }
        fs::remove_dir_all(root).unwrap();
    }
}
