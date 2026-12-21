use std::collections::BTreeMap;
use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::UNIX_EPOCH;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State, WebviewWindow, ipc::Response};

type Result<T> = std::result::Result<T, &'static str>;
const MAX_CHUNK: u64 = 16 * 1024 * 1024;
const NOT_FOUND: &str = "not_found";
const FOLDER_UNAVAILABLE: &str = "folder_unavailable";
const PERMISSION_DENIED: &str = "permission_denied";

#[derive(Clone, Default)]
pub struct FolderState {
    store: Arc<Mutex<()>>,
    chooser: Arc<Mutex<()>>,
}

#[derive(Clone, PartialEq, Eq, Deserialize, Serialize)]
struct DirectoryIdentity {
    volume: u32,
    index: u64,
}

#[derive(Deserialize, Serialize)]
struct Grant {
    id: String,
    path: PathBuf,
    directory: DirectoryIdentity,
}

type Grants = BTreeMap<String, Grant>;

#[derive(Serialize)]
pub struct ChosenFolder {
    id: String,
    name: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LogFile {
    name: String,
    size: u64,
    last_modified: u64,
}

fn validate_game(game: &str) -> Result<()> {
    if matches!(game, "retail" | "forever" | "titan" | "pandaria") {
        Ok(())
    } else {
        Err("invalid_game")
    }
}

fn file_error(error: io::Error) -> &'static str {
    if error.kind() == io::ErrorKind::PermissionDenied
        || matches!(error.raw_os_error(), Some(32 | 33))
    {
        return PERMISSION_DENIED;
    }
    if matches!(
        error.kind(),
        io::ErrorKind::NotFound | io::ErrorKind::NotADirectory
    ) {
        NOT_FOUND
    } else {
        "io"
    }
}

fn folder_error(error: io::Error) -> &'static str {
    if file_error(error) == PERMISSION_DENIED {
        PERMISSION_DENIED
    } else {
        FOLDER_UNAVAILABLE
    }
}

fn valid_name(name: &str) -> bool {
    // A single Windows file name, never a relative path, device, or NTFS stream.
    if name.chars().any(|c| {
        c.is_control() || matches!(c, '/' | '\\' | ':' | '<' | '>' | '"' | '|' | '?' | '*')
    }) {
        return false;
    }
    let lower = name.to_ascii_lowercase();
    lower
        .strip_prefix("wowcombatlog")
        .and_then(|rest| rest.strip_suffix(".txt"))
        .is_some_and(|suffix| suffix.is_empty() || suffix.starts_with('-'))
}

fn store_path(app: &AppHandle) -> Result<PathBuf> {
    Ok(app
        .path()
        .app_data_dir()
        .map_err(|_| "storage")?
        .join("log-folders.json"))
}

fn load_grants(path: &Path) -> Result<Grants> {
    match fs::read(path) {
        Ok(data) => serde_json::from_slice(&data).map_err(|_| "storage"),
        Err(err) if err.kind() == io::ErrorKind::NotFound => Ok(Grants::new()),
        Err(_) => Err("storage"),
    }
}

fn save_grants(path: &Path, grants: &Grants) -> Result<()> {
    let parent = path.parent().ok_or("storage")?;
    fs::create_dir_all(parent).map_err(|_| "storage")?;
    let temp = parent.join(format!("log-folders-{}.tmp", native::new_id()?));
    let bytes = serde_json::to_vec(grants).map_err(|_| "storage")?;
    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&temp)
        .map_err(|_| "storage")?;
    let written = file.write_all(&bytes).and_then(|()| file.sync_all());
    drop(file);
    let result = written
        .and_then(|()| fs::rename(&temp, path))
        .map_err(|_| "storage");
    if result.is_err() {
        let _ = fs::remove_file(&temp);
    }
    result
}

fn chosen_for(
    path: PathBuf,
    directory: DirectoryIdentity,
    previous: Option<&Grant>,
) -> Result<Grant> {
    let id = match previous.filter(|grant| grant.path == path && grant.directory == directory) {
        Some(grant) => grant.id.clone(),
        None => native::new_id()?,
    };
    Ok(Grant {
        id,
        path,
        directory,
    })
}

fn current_grant(path: &Path, game: &str, id: &str) -> Result<Grant> {
    load_grants(path)?
        .remove(game)
        .filter(|grant| grant.id == id)
        .ok_or(NOT_FOUND)
}

fn open_granted_directory(grant: &Grant) -> Result<File> {
    let (directory, identity) = native::open_directory(&grant.path)?;
    if identity != grant.directory {
        return Err(FOLDER_UNAVAILABLE);
    }
    Ok(directory)
}

fn log_open(grant: &Grant, name: &str) -> Result<(File, LogFile)> {
    if !valid_name(name) {
        return Err(NOT_FOUND);
    }
    let file = native::open_child(&grant.path, name)?;
    let metadata = file.metadata().map_err(file_error)?;
    let modified = metadata.modified().map_err(file_error)?;
    let last_modified = modified
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64;
    Ok((
        file,
        LogFile {
            name: name.to_string(),
            size: metadata.len(),
            last_modified,
        },
    ))
}

fn read_window(mut file: File, offset: u64, length: u64) -> Result<Vec<u8>> {
    if length > MAX_CHUNK || offset.checked_add(length).is_none() {
        return Err("invalid_range");
    }
    file.seek(SeekFrom::Start(offset)).map_err(file_error)?;
    let mut bytes = Vec::with_capacity(length as usize);
    file.take(length)
        .read_to_end(&mut bytes)
        .map_err(file_error)?;
    Ok(bytes)
}

async fn authorized<T: Send + 'static>(
    app: AppHandle,
    state: FolderState,
    game: String,
    id: String,
    task: impl FnOnce(&Grant) -> Result<T> + Send + 'static,
) -> Result<T> {
    validate_game(&game)?;
    tauri::async_runtime::spawn_blocking(move || {
        let _lock = state.store.lock().map_err(|_| "storage")?;
        let grant = current_grant(&store_path(&app)?, &game, &id)?;
        // Hold the directory open during enumeration or reading to deny renames.
        let _directory = open_granted_directory(&grant)?;
        task(&grant)
    })
    .await
    .map_err(|_| "internal")?
}

#[tauri::command]
pub async fn log_folder_choose(
    app: AppHandle,
    window: WebviewWindow,
    state: State<'_, FolderState>,
    game: String,
) -> Result<Option<ChosenFolder>> {
    validate_game(&game)?;
    let state = state.inner().clone();
    let owner = native::owner(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        let _chooser = state.chooser.try_lock().map_err(|_| "busy")?;
        let Some((path, name)) = native::choose(owner)? else {
            return Ok(None);
        };
        let (_dir, directory) = native::open_directory(&path)?;
        let _lock = state.store.lock().map_err(|_| "storage")?;
        let storage = store_path(&app)?;
        let mut grants = load_grants(&storage)?;
        let grant = chosen_for(path, directory, grants.get(&game))?;
        let chosen = ChosenFolder {
            id: grant.id.clone(),
            name,
        };
        grants.insert(game, grant);
        save_grants(&storage, &grants)?;
        Ok(Some(chosen))
    })
    .await
    .map_err(|_| "internal")?
}

#[tauri::command]
pub async fn log_folder_scan(
    app: AppHandle,
    state: State<'_, FolderState>,
    game: String,
    id: String,
) -> Result<Vec<LogFile>> {
    authorized(app, state.inner().clone(), game, id, |grant| {
        let mut logs = Vec::new();
        for entry in fs::read_dir(&grant.path).map_err(folder_error)? {
            let entry = match entry {
                Ok(entry) => entry,
                Err(error) if error.kind() == io::ErrorKind::NotFound => continue,
                Err(error) => return Err(folder_error(error)),
            };
            match entry.file_type() {
                Ok(kind) if kind.is_file() => {}
                Ok(_) => continue,
                Err(error) if error.kind() == io::ErrorKind::NotFound => continue,
                Err(error) => return Err(folder_error(error)),
            }
            let Ok(name) = entry.file_name().into_string() else {
                continue;
            };
            match log_open(grant, &name) {
                Ok((_, file)) if file.size > 0 => logs.push(file),
                Ok(_) | Err(NOT_FOUND) => {}
                Err(error) => return Err(error),
            }
        }
        logs.sort_unstable_by(|left, right| left.name.cmp(&right.name));
        Ok(logs)
    })
    .await
}

#[tauri::command]
pub async fn log_folder_stat(
    app: AppHandle,
    state: State<'_, FolderState>,
    game: String,
    id: String,
    name: String,
) -> Result<LogFile> {
    authorized(app, state.inner().clone(), game, id, move |grant| {
        log_open(grant, &name).map(|(_, file)| file)
    })
    .await
}

#[tauri::command]
pub async fn log_folder_read(
    app: AppHandle,
    state: State<'_, FolderState>,
    game: String,
    id: String,
    name: String,
    offset: u64,
    length: u64,
) -> Result<Response> {
    authorized(app, state.inner().clone(), game, id, move |grant| {
        let (file, _) = log_open(grant, &name)?;
        read_window(file, offset, length).map(Response::new)
    })
    .await
}

#[tauri::command]
pub async fn log_folder_clear(
    app: AppHandle,
    state: State<'_, FolderState>,
    game: String,
    id: String,
) -> Result<()> {
    validate_game(&game)?;
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let _lock = state.store.lock().map_err(|_| "storage")?;
        let storage = store_path(&app)?;
        let mut grants = load_grants(&storage)?;
        if grants.get(&game).is_some_and(|grant| grant.id == id) {
            grants.remove(&game);
            save_grants(&storage, &grants)?;
        }
        Ok(())
    })
    .await
    .map_err(|_| "internal")?
}

#[cfg(windows)]
pub(crate) use native::choose_native_folder;

#[cfg(windows)]
mod native {
    use super::*;
    use std::ffi::{OsString, c_void};
    use std::os::windows::ffi::OsStringExt;
    use std::os::windows::fs::OpenOptionsExt;
    use std::os::windows::io::AsRawHandle;
    use std::ptr::{null, null_mut};

    const REPARSE_POINT: u32 = 0x0400;
    const DIRECTORY: u32 = 0x0010;
    const OPEN_REPARSE_POINT: u32 = 0x0020_0000;
    const BACKUP_SEMANTICS: u32 = 0x0200_0000;
    const SHARE_READ_WRITE: u32 = 3;
    const SHARE_READ_WRITE_DELETE: u32 = 7;
    const READ_ATTRIBUTES: u32 = 0x0080;
    const MAX_WIDE_PATH: usize = 32_768;

    type Handle = *mut c_void;

    #[repr(C)]
    struct BrowseInfo {
        owner: Handle,
        root: *const c_void,
        display_name: *mut u16,
        title: *const u16,
        flags: u32,
        callback: Option<unsafe extern "system" fn(Handle, u32, isize, isize) -> i32>,
        context: isize,
        image: i32,
    }

    #[repr(C)]
    #[derive(Default)]
    struct FileInfo {
        attributes: u32,
        creation: [u32; 2],
        last_access: [u32; 2],
        last_write: [u32; 2],
        volume: u32,
        size_high: u32,
        size_low: u32,
        links: u32,
        index_high: u32,
        index_low: u32,
    }

    #[link(name = "shell32")]
    unsafe extern "system" {
        fn SHBrowseForFolderW(info: *mut BrowseInfo) -> Handle;
        fn SHGetPathFromIDListEx(id: *const c_void, path: *mut u16, len: u32, flags: u32) -> i32;
    }
    #[link(name = "ole32")]
    unsafe extern "system" {
        fn CoInitializeEx(reserved: Handle, model: u32) -> i32;
        fn CoUninitialize();
        fn CoTaskMemFree(memory: Handle);
    }
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetFileInformationByHandle(file: Handle, info: *mut FileInfo) -> i32;
        fn GetFinalPathNameByHandleW(file: Handle, name: *mut u16, len: u32, flags: u32) -> u32;
    }
    #[link(name = "bcrypt")]
    unsafe extern "system" {
        fn BCryptGenRandom(algorithm: Handle, bytes: *mut u8, len: u32, flags: u32) -> i32;
    }

    pub fn owner(window: &WebviewWindow) -> Result<usize> {
        Ok(window.hwnd().map_err(|_| "dialog")?.0 as usize)
    }

    pub fn choose_native_folder(owner: usize, title: &str) -> Result<Option<PathBuf>> {
        // The blocking worker owns a dedicated COM apartment for the native dialog.
        let initialized = unsafe { CoInitializeEx(null_mut(), 2) };
        if initialized < 0 {
            return Err("dialog");
        }
        let mut display_name = [0u16; 260];
        let title: Vec<_> = title.encode_utf16().chain([0]).collect();
        let mut info = BrowseInfo {
            owner: owner as Handle,
            root: null(),
            display_name: display_name.as_mut_ptr(),
            title: title.as_ptr(),
            // BIF_RETURNONLYFSDIRS | BIF_NEWDIALOGSTYLE | BIF_NONEWFOLDERBUTTON.
            flags: 0x0001 | 0x0040 | 0x0200,
            callback: None,
            context: 0,
            image: 0,
        };
        let mut path = vec![0u16; MAX_WIDE_PATH];
        let selected = unsafe {
            let pidl = SHBrowseForFolderW(&mut info);
            let result = if pidl.is_null() {
                None
            } else {
                let ok = SHGetPathFromIDListEx(pidl, path.as_mut_ptr(), path.len() as u32, 0) != 0;
                CoTaskMemFree(pidl);
                Some(ok)
            };
            CoUninitialize();
            result
        };
        match selected {
            None => Ok(None),
            Some(false) => Err("dialog"),
            Some(true) => {
                let len = path.iter().position(|&unit| unit == 0).ok_or("dialog")?;
                Ok(Some(PathBuf::from(OsString::from_wide(&path[..len]))))
            }
        }
    }

    pub fn choose(owner: usize) -> Result<Option<(PathBuf, String)>> {
        let Some(display_path) = choose_native_folder(
            owner,
            "选择魔兽世界的 Logs 文件夹 / Select the World of Warcraft Logs folder",
        )?
        else {
            return Ok(None);
        };
        let display_name = display_path.to_str().ok_or("dialog")?.to_string();
        let (selected, _) = open_directory(&display_path)?;
        Ok(Some((final_path(&selected)?, display_name)))
    }

    pub fn new_id() -> Result<String> {
        let mut bytes = [0u8; 16];
        // BCRYPT_USE_SYSTEM_PREFERRED_RNG.
        let status =
            unsafe { BCryptGenRandom(null_mut(), bytes.as_mut_ptr(), bytes.len() as u32, 2) };
        if status < 0 {
            return Err("internal");
        }
        Ok(format!("{:032x}", u128::from_le_bytes(bytes)))
    }

    fn information(file: &File) -> io::Result<FileInfo> {
        let mut info = FileInfo::default();
        let ok = unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut info) };
        if ok == 0 {
            Err(io::Error::last_os_error())
        } else {
            Ok(info)
        }
    }

    fn final_path(file: &File) -> Result<PathBuf> {
        let mut path = vec![0u16; 512];
        loop {
            let size = unsafe {
                GetFinalPathNameByHandleW(
                    file.as_raw_handle(),
                    path.as_mut_ptr(),
                    path.len() as u32,
                    0,
                )
            } as usize;
            if size == 0 {
                return Err(file_error(io::Error::last_os_error()));
            }
            if size >= MAX_WIDE_PATH {
                return Err("io");
            }
            if size < path.len() {
                return Ok(PathBuf::from(OsString::from_wide(&path[..size])));
            }
            path.resize(size + 1, 0);
        }
    }

    pub fn open_directory(path: &Path) -> Result<(File, DirectoryIdentity)> {
        let file = OpenOptions::new()
            .access_mode(READ_ATTRIBUTES)
            .share_mode(SHARE_READ_WRITE)
            .custom_flags(BACKUP_SEMANTICS | OPEN_REPARSE_POINT)
            .open(path)
            .map_err(folder_error)?;
        let info = information(&file).map_err(folder_error)?;
        if info.attributes & (DIRECTORY | REPARSE_POINT) != DIRECTORY {
            return Err(FOLDER_UNAVAILABLE);
        }
        let index = (u64::from(info.index_high) << 32) | u64::from(info.index_low);
        Ok((
            file,
            DirectoryIdentity {
                volume: info.volume,
                index,
            },
        ))
    }

    pub fn open_child(root: &Path, name: &str) -> Result<File> {
        let path = root.join(name);
        let file = OpenOptions::new()
            .read(true)
            .share_mode(SHARE_READ_WRITE_DELETE)
            .custom_flags(BACKUP_SEMANTICS | OPEN_REPARSE_POINT)
            .open(path)
            .map_err(file_error)?;
        let info = information(&file).map_err(file_error)?;
        let opened = final_path(&file)?;
        if info.attributes & (REPARSE_POINT | DIRECTORY) != 0
            || info.links != 1
            || opened.parent() != Some(root)
            || opened
                .file_name()
                .and_then(|value| value.to_str())
                .is_none_or(|value| !valid_name(value))
        {
            return Err(NOT_FOUND);
        }
        Ok(file)
    }
}

#[cfg(not(windows))]
mod native {
    use super::*;

    pub fn owner(_: &WebviewWindow) -> Result<usize> {
        Err("unsupported")
    }
    pub fn choose(_: usize) -> Result<Option<(PathBuf, String)>> {
        Err("unsupported")
    }
    pub fn open_directory(_: &Path) -> Result<(File, DirectoryIdentity)> {
        Err("unsupported")
    }
    pub fn open_child(_: &Path, _: &str) -> Result<File> {
        Err("unsupported")
    }
    pub fn new_id() -> Result<String> {
        Err("unsupported")
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    struct Sample(PathBuf);

    impl Sample {
        fn new() -> Self {
            let path =
                std::env::temp_dir().join(format!("OpenLogs-日志-{}", native::new_id().unwrap()));
            fs::create_dir(&path).unwrap();
            Self(path.canonicalize().unwrap())
        }

        fn grant(&self, previous: Option<&Grant>) -> Grant {
            let (_, identity) = native::open_directory(&self.0).unwrap();
            chosen_for(self.0.clone(), identity, previous).unwrap()
        }
    }

    impl Drop for Sample {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn scope_accepts_only_log_basenames() {
        for name in ["WoWCombatLog.txt", "wowcombatlog-中文.TXT"] {
            assert!(valid_name(name));
        }
        for name in [
            "../WoWCombatLog.txt",
            "WoWCombatLog-..\\secret.txt",
            "WoWCombatLog-x:stream.txt",
            "D:\\WoWCombatLog.txt",
            "WoWCombatLog.txt.exe",
            "not-a-log.txt",
            "WoWCombatLog-\u{0}.txt",
        ] {
            assert!(!valid_name(name));
        }
    }

    #[test]
    fn persisted_grants_match_game_id_and_directory_identity() {
        let root = Sample::new();
        let other = Sample::new();
        let grant = root.grant(None);
        let id = grant.id.clone();
        assert_eq!(root.grant(Some(&grant)).id, id);
        assert_ne!(other.grant(Some(&grant)).id, id);
        let storage = other.0.join("log-folders.json");
        let mut grants = Grants::from([("forever".into(), grant)]);
        save_grants(&storage, &grants).unwrap();
        assert_eq!(
            current_grant(&storage, "forever", &id).unwrap().path,
            root.0
        );
        assert!(matches!(
            current_grant(&storage, "retail", &id),
            Err(NOT_FOUND)
        ));
        assert!(matches!(
            current_grant(&storage, "forever", "forged"),
            Err(NOT_FOUND)
        ));
        let wrong_directory = Grant {
            path: other.0.clone(),
            ..grants.remove("forever").unwrap()
        };
        assert!(matches!(
            open_granted_directory(&wrong_directory),
            Err(FOLDER_UNAVAILABLE)
        ));
        save_grants(&storage, &grants).unwrap();
        assert!(matches!(
            current_grant(&storage, "forever", &id),
            Err(NOT_FOUND)
        ));
    }

    #[test]
    fn reads_the_requested_chunk_from_a_unicode_path_and_rejects_links() {
        let root = Sample::new();
        let other = Sample::new();
        let grant = root.grant(None);
        let _directory = open_granted_directory(&grant).unwrap();
        let name = "WoWCombatLog-战斗.txt";
        let path = root.0.join(name);
        let mut output = File::create(&path).unwrap();
        output.set_len(MAX_CHUNK + 2).unwrap();
        output.seek(SeekFrom::Start(MAX_CHUNK)).unwrap();
        output.write_all(b"ab").unwrap();
        drop(output);
        let (log, stat) = log_open(&grant, name).unwrap();
        assert_eq!((stat.size, stat.name.as_str()), (MAX_CHUNK + 2, name));
        let chunk = read_window(log, 2, MAX_CHUNK).unwrap();
        assert_eq!(chunk.len(), MAX_CHUNK as usize);
        assert!(chunk.ends_with(b"ab"));
        let (log, _) = log_open(&grant, name).unwrap();
        assert_eq!(read_window(log, MAX_CHUNK + 1, 20).unwrap(), b"b");
        let (log, _) = log_open(&grant, name).unwrap();
        assert_eq!(read_window(log, 0, MAX_CHUNK + 1), Err("invalid_range"));
        assert!(matches!(
            log_open(&grant, "WoWCombatLog-missing.txt"),
            Err(NOT_FOUND)
        ));
        let outside = other.0.join("private.txt");
        fs::write(&outside, b"private").unwrap();
        fs::hard_link(&outside, root.0.join("WoWCombatLog-hardlink.txt")).unwrap();
        assert!(matches!(
            log_open(&grant, "WoWCombatLog-hardlink.txt"),
            Err(NOT_FOUND)
        ));
        if std::os::windows::fs::symlink_file(&outside, root.0.join("WoWCombatLog-symlink.txt"))
            .is_ok()
        {
            assert!(matches!(
                log_open(&grant, "WoWCombatLog-symlink.txt"),
                Err(NOT_FOUND)
            ));
        }
    }
}
