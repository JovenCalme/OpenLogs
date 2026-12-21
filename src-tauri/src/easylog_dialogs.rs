use std::path::PathBuf;

#[cfg(windows)]
pub fn choose_folder(owner: usize) -> Result<Option<PathBuf>, &'static str> {
    crate::log_folders::choose_native_folder(
        owner,
        "选择魔兽世界的 Interface\\AddOns 文件夹 / Select the World of Warcraft AddOns folder",
    )
}

#[cfg(windows)]
pub fn choose_admin_folder() -> Result<Option<PathBuf>, &'static str> {
    crate::log_folders::choose_native_folder(
        0,
        "已获得管理员权限，请再次选择魔兽世界 Interface\\AddOns 文件夹 / Confirm WoW Interface\\AddOns folder",
    )
}

#[cfg(windows)]
pub fn elevate(owner: usize) -> Result<i32, &'static str> {
    use std::ffi::c_void;
    use std::os::windows::ffi::OsStrExt;
    use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};

    #[repr(C)]
    struct ShellExecuteInfo {
        size: u32,
        mask: u32,
        owner: *mut c_void,
        verb: *const u16,
        file: *const u16,
        parameters: *const u16,
        directory: *const u16,
        show: i32,
        instance: *mut c_void,
        id_list: *mut c_void,
        class: *const u16,
        key: *mut c_void,
        hot_key: u32,
        icon_or_monitor: *mut c_void,
        process: *mut c_void,
    }

    #[link(name = "shell32")]
    unsafe extern "system" {
        fn ShellExecuteExW(info: *mut ShellExecuteInfo) -> i32;
    }

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn WaitForSingleObject(handle: *mut c_void, milliseconds: u32) -> u32;
        fn GetExitCodeProcess(handle: *mut c_void, exit_code: *mut u32) -> i32;
    }

    #[link(name = "ole32")]
    unsafe extern "system" {
        fn CoInitializeEx(reserved: *mut c_void, model: u32) -> i32;
        fn CoUninitialize();
    }

    let executable = std::env::current_exe().map_err(|_| "permission")?;
    let file: Vec<_> = executable.as_os_str().encode_wide().chain([0]).collect();
    let verb: Vec<_> = "runas\0".encode_utf16().collect();
    // The elevated process shows its own picker. No caller-provided path or argument crosses UAC.
    let parameters: Vec<_> = "--easylog-admin-install\0".encode_utf16().collect();
    // SHELLEXECUTEINFOW's unused pointer and integer fields accept NULL or zero.
    let mut info: ShellExecuteInfo = unsafe { std::mem::zeroed() };
    info.size = std::mem::size_of::<ShellExecuteInfo>() as u32;
    // SEE_MASK_FLAG_NO_UI | SEE_MASK_NOASYNC | SEE_MASK_NOCLOSEPROCESS.
    info.mask = 0x0400 | 0x0100 | 0x0040;
    info.owner = owner as *mut c_void;
    info.verb = verb.as_ptr();
    info.file = file.as_ptr();
    info.parameters = parameters.as_ptr();
    info.show = 1; // SW_SHOWNORMAL
    // The blocking worker can host Shell extensions that require an STA.
    if unsafe { CoInitializeEx(std::ptr::null_mut(), 0x2 | 0x4) } < 0 {
        return Err("permission");
    }
    let launched = unsafe { ShellExecuteExW(&mut info) };
    let error = (launched == 0).then(std::io::Error::last_os_error);
    unsafe { CoUninitialize() };
    if let Some(error) = error {
        const ERROR_CANCELLED: i32 = 1223;
        return if error.raw_os_error() == Some(ERROR_CANCELLED) {
            Err("cancelled")
        } else {
            Err("permission")
        };
    }
    if info.process.is_null() {
        return Err("permission");
    }
    // Ownership was requested with SEE_MASK_NOCLOSEPROCESS.
    let process = unsafe { OwnedHandle::from_raw_handle(info.process) };
    let mut exit_code = 0;
    if unsafe { WaitForSingleObject(process.as_raw_handle(), u32::MAX) } != 0
        || unsafe { GetExitCodeProcess(process.as_raw_handle(), &mut exit_code) } == 0
    {
        return Err("permission");
    }
    Ok(exit_code as i32)
}

#[cfg(windows)]
pub fn choose_zip(owner: usize, filename: &str) -> Result<Option<PathBuf>, &'static str> {
    use std::ffi::{OsString, c_void};
    use std::os::windows::ffi::OsStringExt;

    #[repr(C)]
    struct OpenFileName {
        size: u32,
        owner: *mut c_void,
        instance: *mut c_void,
        filter: *const u16,
        custom_filter: *mut u16,
        max_custom_filter: u32,
        filter_index: u32,
        file: *mut u16,
        max_file: u32,
        file_title: *mut u16,
        max_file_title: u32,
        initial_directory: *const u16,
        title: *const u16,
        flags: u32,
        file_offset: u16,
        file_extension: u16,
        default_extension: *const u16,
        custom_data: isize,
        hook: Option<unsafe extern "system" fn(*mut c_void, u32, usize, isize) -> usize>,
        template: *const u16,
        reserved: *mut c_void,
        reserved_word: u32,
        extended_flags: u32,
    }

    #[link(name = "comdlg32")]
    unsafe extern "system" {
        fn GetSaveFileNameW(info: *mut OpenFileName) -> i32;
        fn CommDlgExtendedError() -> u32;
    }

    let initial_name: Vec<u16> = filename.encode_utf16().collect();
    let mut path = vec![0u16; 32_768];
    if initial_name.len() >= path.len() || initial_name.contains(&0) {
        return Err("dialog");
    }
    path[..initial_name.len()].copy_from_slice(&initial_name);
    let filter: Vec<_> = "ZIP (*.zip)\0*.zip\0\0".encode_utf16().collect();
    let title: Vec<_> = "保存 Easylog ZIP / Save Easylog ZIP\0"
        .encode_utf16()
        .collect();
    let extension: Vec<_> = "zip\0".encode_utf16().collect();
    // OPENFILENAMEW's unused pointer and integer fields accept NULL or zero.
    let mut info: OpenFileName = unsafe { std::mem::zeroed() };
    info.size = std::mem::size_of::<OpenFileName>() as u32;
    info.owner = owner as *mut c_void;
    info.filter = filter.as_ptr();
    info.filter_index = 1;
    info.file = path.as_mut_ptr();
    info.max_file = path.len() as u32;
    info.title = title.as_ptr();
    info.default_extension = extension.as_ptr();
    // OFN_EXPLORER | OFN_PATHMUSTEXIST | OFN_NOCHANGEDIR | OFN_OVERWRITEPROMPT.
    info.flags = 0x0008_0000 | 0x0000_0800 | 0x0000_0008 | 0x0000_0002;
    if unsafe { GetSaveFileNameW(&mut info) } == 0 {
        return if unsafe { CommDlgExtendedError() } == 0 {
            Ok(None)
        } else {
            Err("dialog")
        };
    }
    let len = path.iter().position(|&unit| unit == 0).ok_or("dialog")?;
    let path = PathBuf::from(OsString::from_wide(&path[..len]));
    // Check the selected path without renaming it after the overwrite prompt.
    if !path.is_absolute()
        || !path
            .extension()
            .and_then(|extension| extension.to_str())
            .is_some_and(|extension| extension.eq_ignore_ascii_case("zip"))
    {
        return Err("dialog");
    }
    Ok(Some(path))
}

#[cfg(not(windows))]
pub fn choose_folder(_owner: usize) -> Result<Option<PathBuf>, &'static str> {
    Err("unsupported")
}

#[cfg(not(windows))]
pub fn choose_admin_folder() -> Result<Option<PathBuf>, &'static str> {
    Err("unsupported")
}

#[cfg(not(windows))]
pub fn elevate(_owner: usize) -> Result<i32, &'static str> {
    Err("unsupported")
}

#[cfg(not(windows))]
pub fn choose_zip(_owner: usize, _filename: &str) -> Result<Option<PathBuf>, &'static str> {
    Err("unsupported")
}
