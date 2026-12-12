//! Small app-level helpers: open folders in Explorer, in-app update check / install,
//! and Lite Mode (lower WebView2 memory use + measuring what DriftKord uses).
use serde::Serialize;
use tauri::{AppHandle, Manager};

const REPO: &str = "Anant777OP/DriftKord";

// ------------------------------------------------------------------ Explorer
/// Open a folder in Explorer. A file path opens its containing folder.
pub fn open_folder(path: &str) -> Result<(), String> {
    let p = path.split('?').next().unwrap_or(path);
    let p = std::path::Path::new(p);
    let dir = if p.is_dir() { p.to_path_buf() } else { p.parent().map(|d| d.to_path_buf()).ok_or("No folder for that path")? };
    if !dir.is_dir() {
        return Err(format!("Folder not found: {}", dir.display()));
    }
    std::process::Command::new("explorer.exe").arg(&dir).spawn().map(|_| ()).map_err(|e| e.to_string())
}

// ------------------------------------------------------------------ updates
#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub current: String,
    pub latest: String,
    pub newer: bool,
    pub name: String,
    pub notes: String,
    pub url: String,
    pub published: String,
    pub asset_name: String,
    pub asset_url: String,
    pub asset_size: u64,
}

fn ver(s: &str) -> Vec<u64> {
    s.trim().trim_start_matches(|c: char| !c.is_ascii_digit()).split(['.', '-', '+']).take(3).map(|x| x.parse().unwrap_or(0)).collect()
}

pub fn check_update() -> Result<UpdateInfo, String> {
    let url = format!("https://api.github.com/repos/{REPO}/releases/latest");
    let res = ureq::get(&url)
        .set("User-Agent", "DriftKord-Updater")
        .set("Accept", "application/vnd.github+json")
        .timeout(std::time::Duration::from_secs(12))
        .call()
        .map_err(|e| match e {
            ureq::Error::Status(404, _) => "No releases published yet".to_string(),
            ureq::Error::Status(c, _) => format!("GitHub answered {c}"),
            other => format!("Couldn't reach GitHub ({other})"),
        })?;
    let j: serde_json::Value = res.into_json().map_err(|e| e.to_string())?;
    let current = env!("CARGO_PKG_VERSION").to_string();
    let tag = j["tag_name"].as_str().unwrap_or("").to_string();
    let mut info = UpdateInfo {
        newer: !tag.is_empty() && ver(&tag) > ver(&current),
        current,
        latest: tag.trim_start_matches(|c: char| !c.is_ascii_digit()).to_string(),
        name: j["name"].as_str().unwrap_or("").to_string(),
        notes: j["body"].as_str().unwrap_or("").to_string(),
        url: j["html_url"].as_str().unwrap_or("").to_string(),
        published: j["published_at"].as_str().unwrap_or("").to_string(),
        ..Default::default()
    };
    // prefer the installer, else the portable exe
    if let Some(assets) = j["assets"].as_array() {
        let pick = |pred: &dyn Fn(&str) -> bool| assets.iter().find(|a| pred(&a["name"].as_str().unwrap_or("").to_lowercase())).cloned();
        let a = pick(&|n| n.ends_with(".exe") && n.contains("setup")).or_else(|| pick(&|n| n.ends_with(".exe")));
        if let Some(a) = a {
            info.asset_name = a["name"].as_str().unwrap_or("").to_string();
            info.asset_url = a["browser_download_url"].as_str().unwrap_or("").to_string();
            info.asset_size = a["size"].as_u64().unwrap_or(0);
        }
    }
    Ok(info)
}

/// Download the release's installer from this project's GitHub releases and start it.
/// Returns once the installer has been launched; the UI then closes DriftKord so files aren't locked.
pub fn install_update(url: &str, name: &str) -> Result<(), String> {
    let allowed = format!("https://github.com/{REPO}/releases/download/");
    if !url.starts_with(&allowed) {
        return Err("Updates are only downloaded from DriftKord's own GitHub releases".into());
    }
    let safe: String = name.chars().filter(|c| c.is_ascii_alphanumeric() || "._-".contains(*c)).collect();
    if !safe.to_lowercase().ends_with(".exe") {
        return Err("Unexpected update file".into());
    }
    let res = ureq::get(url).set("User-Agent", "DriftKord-Updater").timeout(std::time::Duration::from_secs(300)).call().map_err(|e| e.to_string())?;
    let dir = std::env::temp_dir().join("DriftKord-update");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let dest = dir.join(&safe);
    let mut f = std::fs::File::create(&dest).map_err(|e| e.to_string())?;
    let n = std::io::copy(&mut res.into_reader().take(512 * 1024 * 1024), &mut f).map_err(|e| e.to_string())?;
    drop(f);
    if n < 1024 * 1024 {
        let _ = std::fs::remove_file(&dest);
        return Err("The download was incomplete".into());
    }
    if safe.to_lowercase().contains("setup") {
        std::process::Command::new(&dest).spawn().map_err(|e| e.to_string())?;
    } else {
        // portable exe: show it in Explorer so it can replace the old one
        std::process::Command::new("explorer.exe").arg(format!("/select,{}", dest.display())).spawn().map_err(|e| e.to_string())?;
    }
    Ok(())
}
use std::io::Read as _;

// ------------------------------------------------------------------ Lite Mode / memory
/// Every process that belongs to DriftKord: this one plus its WebView2 process tree.
fn own_processes() -> Vec<u32> {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Diagnostics::ToolHelp::*;
    let me = std::process::id();
    let mut pairs: Vec<(u32, u32)> = Vec::new();
    unsafe {
        let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else { return vec![me] };
        let mut e = PROCESSENTRY32W { dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
        if Process32FirstW(snap, &mut e).is_ok() {
            loop {
                pairs.push((e.th32ProcessID, e.th32ParentProcessID));
                if Process32NextW(snap, &mut e).is_err() {
                    break;
                }
            }
        }
        let _ = CloseHandle(snap);
    }
    let mut out = vec![me];
    let mut i = 0;
    while i < out.len() {
        let p = out[i];
        for (c, par) in &pairs {
            if *par == p && *c != p && !out.contains(c) {
                out.push(*c);
            }
        }
        i += 1;
    }
    out
}

#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct MemoryUsage {
    /// working set of all DriftKord processes (MB)
    pub working_mb: f64,
    /// private memory (commit) of all DriftKord processes (MB)
    pub private_mb: f64,
    pub processes: u32,
}

/// Measure (and optionally trim) the memory of DriftKord's processes.
pub fn memory(trim: bool) -> MemoryUsage {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::ProcessStatus::*;
    use windows::Win32::System::Threading::*;
    let mut m = MemoryUsage::default();
    for pid in own_processes() {
        unsafe {
            let access = PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SET_QUOTA | PROCESS_QUERY_INFORMATION;
            let Ok(h) = OpenProcess(access, false, pid).or_else(|_| OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid)) else { continue };
            if trim {
                let _ = EmptyWorkingSet(h);
            }
            let mut c = PROCESS_MEMORY_COUNTERS_EX { cb: std::mem::size_of::<PROCESS_MEMORY_COUNTERS_EX>() as u32, ..Default::default() };
            if GetProcessMemoryInfo(h, &mut c as *mut _ as *mut PROCESS_MEMORY_COUNTERS, c.cb).is_ok() {
                m.working_mb += c.WorkingSetSize as f64 / 1048576.0;
                m.private_mb += c.PrivateUsage as f64 / 1048576.0;
                m.processes += 1;
            }
            let _ = CloseHandle(h);
        }
    }
    m.working_mb = (m.working_mb * 10.0).round() / 10.0;
    m.private_mb = (m.private_mb * 10.0).round() / 10.0;
    m
}

/// Tell every WebView2 view to keep its memory low (Lite Mode) or normal.
pub fn set_low_memory(app: &AppHandle, low: bool) {
    for (_, w) in app.webviews() {
        let _ = w.with_webview(move |pv| unsafe {
            use webview2_com::Microsoft::Web::WebView2::Win32::*;
            use windows::core::Interface;
            if let Ok(core) = pv.controller().CoreWebView2() {
                if let Ok(c19) = core.cast::<ICoreWebView2_19>() {
                    let _ = c19.SetMemoryUsageTargetLevel(if low { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW } else { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL });
                }
            }
        });
    }
}

/// Close the hidden video view (music videos) to free its memory.
pub fn close_video(app: &AppHandle) {
    if let Some(w) = app.get_webview(crate::video::LABEL) {
        let _ = w.close();
    }
}

/// Window placement before Lite Mode shrank it to the mini player.
static SAVED: parking_lot::Mutex<Option<(tauri::PhysicalPosition<i32>, tauri::PhysicalSize<u32>, bool)>> = parking_lot::Mutex::new(None);

fn mini_window(app: &AppHandle, on: bool) {
    let Some(w) = app.get_webview_window("main") else { return };
    if on {
        let maxed = w.is_maximized().unwrap_or(false);
        if let (Ok(p), Ok(s)) = (w.outer_position(), w.outer_size()) {
            *SAVED.lock() = Some((p, s, maxed));
        }
        if maxed {
            let _ = w.unmaximize();
        }
        let _ = w.set_fullscreen(false);
        let _ = w.set_min_size(Some(tauri::LogicalSize::new(380.0, 132.0)));
        let _ = w.set_size(tauri::LogicalSize::new(460.0, 150.0));
    } else {
        let _ = w.set_always_on_top(false);
        let _ = w.set_min_size(Some(tauri::LogicalSize::new(960.0, 620.0)));
        if let Some((p, s, maxed)) = SAVED.lock().take() {
            let _ = w.set_size(s);
            let _ = w.set_position(p);
            if maxed {
                let _ = w.maximize();
            }
        } else {
            let _ = w.set_size(tauri::LogicalSize::new(1360.0, 860.0));
            let _ = w.center();
        }
    }
}

pub static LITE: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Lite Mode on/off: low-memory WebView2 target, no video view, and a periodic working-set trim.
pub fn set_lite(app: &AppHandle, on: bool) -> MemoryUsage {
    use std::sync::atomic::Ordering;
    static TRIMMER: std::sync::Once = std::sync::Once::new();
    let was = LITE.swap(on, Ordering::Relaxed);
    if was != on {
        mini_window(app, on);
    }
    set_low_memory(app, on);
    if on {
        close_video(app);
        TRIMMER.call_once(|| {
            std::thread::spawn(|| loop {
                std::thread::sleep(std::time::Duration::from_secs(45));
                if LITE.load(Ordering::Relaxed) {
                    let _ = memory(true);
                }
            });
        });
    }
    memory(on)
}
