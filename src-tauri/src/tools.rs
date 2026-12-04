//! Library tools: file organizer (rename/move by tags, with sidecars and undo), Recycle Bin,
//! missing-file finder, bulk converter (FFmpeg, or built-in WAV), and online tag / cover lookup
//! (MusicBrainz, Cover Art Archive, iTunes artwork fallback).

use crate::library::Library;
use crate::metadata;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Emitter};

fn real(p: &str) -> &str {
    p.split('?').next().unwrap_or(p)
}

// ---------------------------------------------------------------------------------------------
// Library edits
// ---------------------------------------------------------------------------------------------

/// Which of these files exist (virtual CUE/ISO tracks are checked by their image file).
pub fn exists(paths: &[String]) -> Vec<bool> {
    paths.iter().map(|p| Path::new(real(p)).is_file()).collect()
}

pub fn remove_tracks(lib: &Library, paths: &[String]) -> Result<usize, String> {
    let c = lib.conn.lock();
    let mut n = 0;
    for p in paths {
        n += c.execute("DELETE FROM tracks WHERE path = ?1", params![p]).map_err(|e| e.to_string())?;
    }
    Ok(n)
}

/// Point library rows and playlist entries at a file's new location.
pub fn repath(lib: &Library, pairs: &[(String, String)]) -> Result<(), String> {
    let c = lib.conn.lock();
    let map: HashMap<&str, &str> = pairs.iter().map(|(a, b)| (a.as_str(), b.as_str())).collect();
    for (old, new) in pairs {
        // a stale row at the destination (re-scanned earlier) would block the unique path
        let _ = c.execute("DELETE FROM tracks WHERE path = ?1 AND ?1 <> ?2", params![new, old]);
        c.execute("UPDATE tracks SET path = ?2 WHERE path = ?1", params![old, new]).map_err(|e| e.to_string())?;
    }
    let rows: Vec<(i64, String)> = {
        let mut st = c.prepare("SELECT rowid, item_json FROM playlist_items").map_err(|e| e.to_string())?;
        let r = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?))).map_err(|e| e.to_string())?;
        r.filter_map(Result::ok).collect()
    };
    for (id, json) in rows {
        let Ok(mut v) = serde_json::from_str::<Value>(&json) else { continue };
        if let Some(p) = v.get("path").and_then(|p| p.as_str()).and_then(|p| map.get(p)).map(|s| s.to_string()) {
            v["path"] = Value::String(p);
            let _ = c.execute("UPDATE playlist_items SET item_json = ?2 WHERE rowid = ?1", params![id, v.to_string()]);
        }
    }
    Ok(())
}

/// Look for missing files by name (and size where known) under the given folders.
pub fn relocate(missing: &[String], roots: &[String]) -> Vec<Option<String>> {
    let mut want: HashMap<String, Vec<usize>> = HashMap::new();
    for (i, p) in missing.iter().enumerate() {
        if let Some(n) = Path::new(real(p)).file_name() {
            want.entry(n.to_string_lossy().to_lowercase()).or_default().push(i);
        }
    }
    let mut found: Vec<Option<String>> = vec![None; missing.len()];
    for root in roots {
        for e in walkdir::WalkDir::new(root).follow_links(true).into_iter().flatten() {
            if !e.file_type().is_file() {
                continue;
            }
            let name = e.file_name().to_string_lossy().to_lowercase();
            if let Some(idx) = want.get(&name) {
                for &i in idx {
                    if found[i].is_none() {
                        let base = e.path().to_string_lossy().to_string();
                        // keep the virtual-track suffix (CUE ranges, SACD track numbers)
                        let suffix = missing[i].split_once('?').map(|(_, q)| format!("?{q}")).unwrap_or_default();
                        found[i] = Some(format!("{base}{suffix}"));
                    }
                }
            }
        }
    }
    found
}

// ---------------------------------------------------------------------------------------------
// Organizer
// ---------------------------------------------------------------------------------------------

#[derive(Deserialize, Clone)]
pub struct Move {
    pub from: String,
    pub to: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MoveResult {
    pub from: String,
    pub to: String,
    pub ok: bool,
    pub error: String,
}

fn move_file(from: &Path, to: &Path) -> std::io::Result<()> {
    if let Some(d) = to.parent() {
        std::fs::create_dir_all(d)?;
    }
    match std::fs::rename(from, to) {
        Ok(()) => Ok(()),
        Err(_) => {
            // different drive: copy, then remove the original
            std::fs::copy(from, to)?;
            std::fs::remove_file(from)
        }
    }
}

const ART: [&str; 8] = ["cover.jpg", "cover.png", "folder.jpg", "folder.png", "front.jpg", "front.png", "albumart.jpg", "artist.jpg"];

/// Move/rename audio files; same-name .lrc sidecars follow, folder art follows when a folder is
/// emptied of music, empty folders are removed, and the library + playlists are updated.
pub fn organize(lib: &Library, moves: &[Move]) -> Vec<MoveResult> {
    let mut out = Vec::new();
    let mut done: Vec<(String, String)> = Vec::new();
    let mut touched_dirs: HashMap<PathBuf, PathBuf> = HashMap::new();
    for m in moves {
        let mut r = MoveResult { from: m.from.clone(), to: m.to.clone(), ok: false, error: String::new() };
        if m.from.contains('?') {
            r.error = "Album image track (CUE/SACD) — not moved".into();
            out.push(r);
            continue;
        }
        let (from, to) = (Path::new(&m.from), Path::new(&m.to));
        if from == to {
            r.ok = true;
            out.push(r);
            continue;
        }
        if !from.is_file() {
            r.error = "File not found".into();
        } else if to.exists() && !to.to_string_lossy().eq_ignore_ascii_case(&from.to_string_lossy()) {
            r.error = "A file with that name already exists".into();
        } else {
            let res = if to.to_string_lossy().eq_ignore_ascii_case(&from.to_string_lossy()) {
                // only the letter case changes: go through a temporary name
                let tmp = from.with_extension("dkmove");
                std::fs::rename(from, &tmp).and_then(|_| std::fs::rename(&tmp, to))
            } else {
                move_file(from, to)
            };
            match res {
                Ok(()) => {
                    r.ok = true;
                    done.push((m.from.clone(), m.to.clone()));
                    let lrc = from.with_extension("lrc");
                    if lrc.is_file() {
                        let _ = move_file(&lrc, &to.with_extension("lrc"));
                    }
                    if let (Some(a), Some(b)) = (from.parent(), to.parent()) {
                        touched_dirs.insert(a.to_path_buf(), b.to_path_buf());
                    }
                }
                Err(e) => r.error = e.to_string(),
            }
        }
        out.push(r);
    }
    // folders that no longer hold music: take their artwork along, then remove them if empty
    for (src, dst) in touched_dirs {
        let has_audio = std::fs::read_dir(&src)
            .map(|rd| rd.flatten().any(|e| crate::decoder::is_audio_file(&e.path())))
            .unwrap_or(true);
        if has_audio || src == dst {
            continue;
        }
        if let Ok(rd) = std::fs::read_dir(&src) {
            for e in rd.flatten() {
                let name = e.file_name().to_string_lossy().to_lowercase();
                if ART.contains(&name.as_str()) || name.starts_with("albumart") {
                    let t = dst.join(e.file_name());
                    if !t.exists() {
                        let _ = move_file(&e.path(), &t);
                    }
                }
            }
        }
        let _ = std::fs::remove_dir(&src);
        if let Some(parent) = src.parent() {
            let _ = std::fs::remove_dir(parent); // the artist folder, when it's now empty
        }
    }
    let _ = repath(lib, &done);
    out
}

// ---------------------------------------------------------------------------------------------
// Recycle Bin
// ---------------------------------------------------------------------------------------------

/// Move files to the Recycle Bin (recoverable), then forget them in the library.
pub fn recycle(lib: &Library, paths: &[String]) -> Result<usize, String> {
    use windows::core::PCWSTR;
    use windows::Win32::UI::Shell::{SHFileOperationW, FOF_ALLOWUNDO, FOF_NOCONFIRMATION, FOF_NOERRORUI, FOF_SILENT, FO_DELETE, SHFILEOPSTRUCTW};
    let files: Vec<String> = paths.iter().map(|p| real(p).to_string()).filter(|p| Path::new(p).is_file()).collect();
    if files.is_empty() {
        return Ok(0);
    }
    let mut buf: Vec<u16> = Vec::new();
    for f in &files {
        buf.extend(f.encode_utf16());
        buf.push(0);
    }
    buf.push(0);
    let mut op = SHFILEOPSTRUCTW {
        wFunc: FO_DELETE,
        pFrom: PCWSTR(buf.as_ptr()),
        fFlags: (FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_SILENT | FOF_NOERRORUI).0 as u16,
        ..Default::default()
    };
    let r = unsafe { SHFileOperationW(&mut op) };
    if r != 0 {
        return Err(format!("Windows couldn't move the files to the Recycle Bin (code {r})"));
    }
    remove_tracks(lib, paths)?;
    Ok(files.len())
}

// ---------------------------------------------------------------------------------------------
// Converter
// ---------------------------------------------------------------------------------------------

#[derive(Deserialize, Clone)]
pub struct ConvertJob {
    pub src: String,
    pub dest: String,
    pub tags: Option<metadata::TagPatch>,
}

#[derive(Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ConvertOpts {
    /// flac | alac | mp3 | aac | opus | wav
    pub format: String,
    /// mp3: "320" | "v0"; aac/opus: kbps
    pub quality: String,
    /// 0 = keep
    pub bit_depth: u32,
    /// 0 = keep
    pub sample_rate: u32,
    pub overwrite: bool,
}

#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct ConvertProgress {
    pub done: usize,
    pub total: usize,
    pub ok: usize,
    pub skipped: usize,
    pub failed: usize,
    pub current: String,
    pub errors: Vec<String>,
    pub outputs: Vec<String>,
    pub finished: bool,
}

pub static CONVERT_STOP: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// 24/16-bit WAV from anything the player can decode (no FFmpeg needed).
fn write_wav(src: &str, dest: &Path, bits: u32) -> Result<(), String> {
    use std::io::Write;
    let mut s = crate::formats::probing(|| crate::decoder::open(Path::new(src), false))?;
    let rate = s.info().sample_rate;
    let bits = if bits == 16 { 16 } else { 24 };
    let bps = (bits / 8) as usize;
    let mut f = std::io::BufWriter::new(std::fs::File::create(dest).map_err(|e| e.to_string())?);
    let mut data: u32 = 0;
    f.write_all(&[0u8; 44]).map_err(|e| e.to_string())?;
    let mut buf = Vec::new();
    let mut bytes = Vec::new();
    loop {
        buf.clear();
        if !s.decode_more(&mut buf) {
            break;
        }
        bytes.clear();
        for &x in &buf {
            if bits == 16 {
                let v = (x as f64 * 32_768.0).round().clamp(-32_768.0, 32_767.0) as i16;
                bytes.extend_from_slice(&v.to_le_bytes());
            } else {
                let v = (x as f64 * 8_388_608.0).round().clamp(-8_388_608.0, 8_388_607.0) as i32;
                bytes.extend_from_slice(&v.to_le_bytes()[0..3]);
            }
        }
        f.write_all(&bytes).map_err(|e| e.to_string())?;
        data = data.saturating_add(bytes.len() as u32);
    }
    let mut h = Vec::with_capacity(44);
    h.extend_from_slice(b"RIFF");
    h.extend_from_slice(&(data + 36).to_le_bytes());
    h.extend_from_slice(b"WAVEfmt ");
    h.extend_from_slice(&16u32.to_le_bytes());
    h.extend_from_slice(&1u16.to_le_bytes());
    h.extend_from_slice(&2u16.to_le_bytes());
    h.extend_from_slice(&rate.to_le_bytes());
    h.extend_from_slice(&(rate * 2 * bps as u32).to_le_bytes());
    h.extend_from_slice(&((2 * bps) as u16).to_le_bytes());
    h.extend_from_slice(&(bits as u16).to_le_bytes());
    h.extend_from_slice(b"data");
    h.extend_from_slice(&data.to_le_bytes());
    let mut f = f.into_inner().map_err(|e| e.to_string())?;
    use std::io::{Seek, SeekFrom};
    f.seek(SeekFrom::Start(0)).map_err(|e| e.to_string())?;
    f.write_all(&h).map_err(|e| e.to_string())
}

fn ffmpeg_convert(exe: &Path, src: &str, dest: &Path, o: &ConvertOpts) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    let mut cmd = std::process::Command::new(exe);
    cmd.args(["-hide_banner", "-nostdin", "-loglevel", "error", "-y"]);
    let (base, q) = src.split_once('?').unwrap_or((src, ""));
    // CUE track: a time range of the image
    if let Some(t) = q.strip_prefix("t=") {
        let (a, b) = t.split_once('-').unwrap_or((t, ""));
        cmd.args(["-ss", a]);
        if !b.is_empty() {
            cmd.args(["-to", b]);
        }
    }
    cmd.arg("-i").arg(base).args(["-map", "0:a:0", "-map_metadata", "0"]);
    let depth = |cmd: &mut std::process::Command, sixteen: &str, more: &str| {
        match o.bit_depth {
            16 => {
                cmd.args(["-sample_fmt", sixteen]);
            }
            24 | 32 => {
                cmd.args(["-sample_fmt", more]);
            }
            _ => {}
        }
    };
    match o.format.as_str() {
        "flac" => {
            cmd.args(["-c:a", "flac", "-compression_level", "8"]);
            depth(&mut cmd, "s16", "s32");
        }
        "alac" => {
            cmd.args(["-c:a", "alac"]);
            depth(&mut cmd, "s16p", "s32p");
        }
        "mp3" => {
            cmd.args(["-c:a", "libmp3lame"]);
            if o.quality == "v0" { cmd.args(["-q:a", "0"]) } else { cmd.args(["-b:a", &format!("{}k", o.quality.parse::<u32>().unwrap_or(320))]) };
        }
        "aac" => {
            cmd.args(["-c:a", "aac", "-b:a", &format!("{}k", o.quality.parse::<u32>().unwrap_or(256))]);
        }
        "opus" => {
            cmd.args(["-c:a", "libopus", "-b:a", &format!("{}k", o.quality.parse::<u32>().unwrap_or(160))]);
        }
        _ => {
            cmd.args(["-c:a", if o.bit_depth == 16 { "pcm_s16le" } else { "pcm_s24le" }]);
        }
    }
    if o.sample_rate > 0 {
        cmd.args(["-ar", &o.sample_rate.to_string()]);
    }
    if o.format == "opus" {
        cmd.args(["-ar", "48000"]);
    }
    cmd.arg(dest);
    let out = cmd.creation_flags(0x0800_0000).stdin(std::process::Stdio::null()).output().map_err(|e| e.to_string())?;
    if out.status.success() && dest.is_file() {
        Ok(())
    } else {
        Err(String::from_utf8_lossy(&out.stderr).lines().last().unwrap_or("FFmpeg failed").to_string())
    }
}

pub fn convert(app: AppHandle, jobs: Vec<ConvertJob>, o: ConvertOpts) {
    use std::sync::atomic::Ordering;
    CONVERT_STOP.store(false, Ordering::SeqCst);
    std::thread::spawn(move || {
        let ff = crate::formats::find_ffmpeg();
        let mut p = ConvertProgress { total: jobs.len(), ..Default::default() };
        for j in &jobs {
            if CONVERT_STOP.load(Ordering::SeqCst) {
                p.errors.push("Stopped".into());
                break;
            }
            p.current = j.dest.clone();
            let _ = app.emit("convert-progress", p.clone());
            let dest = PathBuf::from(&j.dest);
            if dest.exists() && !o.overwrite {
                p.skipped += 1;
                p.done += 1;
                continue;
            }
            if let Some(d) = dest.parent() {
                let _ = std::fs::create_dir_all(d);
            }
            let sacd = j.src.contains("?sacd=");
            let res = match (&ff, o.format.as_str()) {
                (_, "wav") if ff.is_none() || sacd => write_wav(&j.src, &dest, o.bit_depth),
                (Some(exe), _) if sacd => {
                    // SACD tracks: decode here first, then encode
                    let tmp = std::env::temp_dir().join(format!("driftkord-{}.wav", std::process::id()));
                    let r = write_wav(&j.src, &tmp, 24).and_then(|_| ffmpeg_convert(exe, &tmp.to_string_lossy(), &dest, &o));
                    let _ = std::fs::remove_file(&tmp);
                    r
                }
                (Some(exe), _) => ffmpeg_convert(exe, &j.src, &dest, &o),
                (None, f) => Err(format!("Converting to {} needs FFmpeg (Settings → Playback engine). WAV works without it.", f.to_uppercase())),
            };
            match res {
                Ok(()) => {
                    // tags (CUE track titles etc.) and the cover art
                    if let Some(t) = &j.tags {
                        let _ = metadata::write_tags(&[j.dest.clone()], t);
                    }
                    if let Some(c) = metadata::get_cover(&j.src) {
                        let _ = metadata::set_cover_data(&[j.dest.clone()], &c);
                    }
                    p.ok += 1;
                    p.outputs.push(j.dest.clone());
                }
                Err(e) => {
                    p.failed += 1;
                    if p.errors.len() < 50 {
                        p.errors.push(format!("{}: {e}", Path::new(real(&j.src)).file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default()));
                    }
                }
            }
            p.done += 1;
        }
        p.finished = true;
        p.current.clear();
        let _ = app.emit("convert-progress", p);
    });
}

// ---------------------------------------------------------------------------------------------
// Online tag lookup
// ---------------------------------------------------------------------------------------------

#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct TagMatch {
    pub recording_id: String,
    pub release_id: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub album_artist: String,
    pub year: Option<u32>,
    pub track_no: Option<u32>,
    pub track_total: Option<u32>,
    pub disc_no: Option<u32>,
    pub genre: String,
    pub duration: f64,
    pub score: i64,
    pub release_type: String,
}

fn credit(v: &Value) -> String {
    v.as_array()
        .map(|a| a.iter().map(|c| format!("{}{}", c["name"].as_str().unwrap_or(""), c["joinphrase"].as_str().unwrap_or(""))).collect::<String>())
        .unwrap_or_default()
}

/// Search MusicBrainz for a recording; one match per release, best first.
pub fn lookup(artist: &str, title: &str, album: &str) -> Vec<TagMatch> {
    let esc = |s: &str| s.replace('\\', "").replace('"', "");
    let mut q = format!("recording:\"{}\"", esc(title));
    if !artist.trim().is_empty() {
        q.push_str(&format!(" AND artist:\"{}\"", esc(artist)));
    }
    if !album.trim().is_empty() {
        q.push_str(&format!(" AND (release:\"{}\" OR status:official)", esc(album)));
    }
    let first = search_ranked(&q, artist, title, album);
    // popular songs have hundreds of same-named live / compilation recordings; when nothing points
    // at an album, ask once more for studio-album releases only and prefer those
    let clean = |m: &TagMatch| m.release_type == "Album";
    if album.trim().is_empty() && !first.first().map(clean).unwrap_or(false) {
        let q2 = format!("{q} AND primarytype:album AND status:official AND NOT secondarytype:compilation AND NOT secondarytype:live AND NOT secondarytype:soundtrack");
        let studio: Vec<TagMatch> = search_ranked(&q2, artist, title, album).into_iter().filter(clean).collect();
        if !studio.is_empty() {
            let mut seen: std::collections::HashSet<String> = studio.iter().map(|m| m.release_id.clone()).collect();
            let rest: Vec<TagMatch> = first.into_iter().filter(|m| seen.insert(m.release_id.clone())).collect();
            return studio.into_iter().chain(rest).take(8).collect();
        }
    }
    first
}

fn search_ranked(q: &str, artist: &str, title: &str, album: &str) -> Vec<TagMatch> {
    let url = format!("https://musicbrainz.org/ws/2/recording?query={}&limit=25&fmt=json", crate::bio::enc(q));
    let Some(res) = crate::bio::mb_json(&url) else { return Vec::new() };
    let album_l = album.trim().to_lowercase();
    // every (recording, release) pair, ranked together: the studio album version of the song
    // beats live takes, compilations and bootlegs that share its title
    // (bucket, first release of the recording, release date): the original recording is nearly
    // always the earliest one, so among equally good candidates the oldest wins
    let mut ranked: Vec<((i64, String, String), TagMatch)> = Vec::new();
    let norm = |s: &str| s.to_lowercase().chars().filter(|c| c.is_alphanumeric()).collect::<String>();
    let want_artist = norm(artist);
    let want_title = norm(title);
    for r in res["recordings"].as_array().cloned().unwrap_or_default() {
        let score = r["score"].as_i64().unwrap_or(0);
        if score < 50 {
            continue;
        }
        let first_date = r["first-release-date"].as_str().filter(|d| !d.is_empty()).unwrap_or("9999").to_string();
        let dis = r["disambiguation"].as_str().unwrap_or("").to_lowercase();
        let live_rec = dis.contains("live") || dis.contains("demo") || dis.contains("remix") || dis.contains("instrumental");
        let first_year: Option<u32> = r["first-release-date"].as_str().and_then(|d| d.get(0..4)).and_then(|y| y.parse().ok());
        let genre = {
            let mut t: Vec<(i64, String)> = r["tags"].as_array().map(|a| a.iter().map(|x| (x["count"].as_i64().unwrap_or(0), x["name"].as_str().unwrap_or("").to_string())).collect()).unwrap_or_default();
            t.sort_by(|a, b| b.0.cmp(&a.0));
            t.first().map(|x| x.1.clone()).unwrap_or_default()
        };
        let rec_artist = credit(&r["artist-credit"]);
        let mut base: i64 = 0;
        if !want_artist.is_empty() && !norm(&rec_artist).contains(&want_artist) {
            base += 8;
        }
        if norm(r["title"].as_str().unwrap_or("")) != want_title {
            base += 8;
        }
        for rel in r["releases"].as_array().cloned().unwrap_or_default() {
            let typ = rel["release-group"]["primary-type"].as_str().unwrap_or("");
            let secs: Vec<String> = rel["release-group"]["secondary-types"].as_array().map(|a| a.iter().filter_map(|s| s.as_str().map(|x| x.to_lowercase())).collect()).unwrap_or_default();
            let official = rel["status"].as_str() == Some("Official");
            let mut rank: i64 = base + match (typ, secs.is_empty()) { ("Album", true) => 0, ("Single", true) | ("EP", true) => 2, ("Album", false) => 5, _ => 4 };
            if !official { rank += 4; }
            if live_rec || secs.iter().any(|s| s == "live") { rank += 6; }
            let rel_title = rel["title"].as_str().unwrap_or("");
            if !album_l.is_empty() && rel_title.to_lowercase() == album_l { rank -= 10; }
            let date = rel["date"].as_str().unwrap_or("").to_string();
            if date.is_empty() { rank += 1; }
            let media = rel["media"].as_array().and_then(|m| m.first()).cloned().unwrap_or(Value::Null);
            let track = media["track"].as_array().and_then(|t| t.first()).cloned().unwrap_or(Value::Null);
            let m = TagMatch {
                recording_id: r["id"].as_str().unwrap_or("").to_string(),
                release_id: rel["id"].as_str().unwrap_or("").to_string(),
                title: r["title"].as_str().unwrap_or("").to_string(),
                artist: rec_artist.clone(),
                album: rel_title.to_string(),
                album_artist: {
                    let a = credit(&rel["artist-credit"]);
                    if a.is_empty() { rec_artist.clone() } else { a }
                },
                year: date.get(0..4).and_then(|y| y.parse().ok()).or(first_year),
                track_no: track["number"].as_str().and_then(|n| n.parse().ok()),
                track_total: media["track-count"].as_u64().map(|n| n as u32),
                disc_no: media["position"].as_u64().map(|n| n as u32),
                genre: genre.clone(),
                duration: r["length"].as_f64().unwrap_or(0.0) / 1000.0,
                score,
                release_type: if secs.is_empty() { typ.to_string() } else { format!("{typ} ({})", secs.join(", ")) },
            };
            ranked.push(((rank, first_date.clone(), if date.is_empty() { "9999".into() } else { date }), m));
        }
    }
    ranked.sort_by(|a, b| a.0.cmp(&b.0));
    let mut seen = std::collections::HashSet::new();
    let out: Vec<TagMatch> = ranked.into_iter().map(|x| x.1).filter(|m| seen.insert(m.release_id.clone())).take(8).collect();
    out
}

fn data_url(bytes: &[u8], mime: &str) -> String {
    use base64::Engine as _;
    format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes))
}

fn fetch_image(url: &str) -> Option<String> {
    let r = ureq::AgentBuilder::new()
        .timeout(std::time::Duration::from_secs(15))
        .user_agent("DriftKord/1.0 (open-source music player)")
        .build()
        .get(url)
        .call()
        .ok()?;
    let mime = r.content_type().to_string();
    if !mime.starts_with("image/") {
        return None;
    }
    let mut b = Vec::new();
    std::io::Read::read_to_end(&mut std::io::Read::take(r.into_reader(), 8 << 20), &mut b).ok()?;
    (b.len() > 1000).then(|| data_url(&b, &mime))
}

/// Album art: the release's front cover (Cover Art Archive), else the iTunes store artwork.
pub fn cover(release_id: &str, artist: &str, album: &str) -> Option<String> {
    if !release_id.is_empty() {
        if let Some(c) = fetch_image(&format!("https://coverartarchive.org/release/{release_id}/front-500")) {
            return Some(c);
        }
    }
    if album.trim().is_empty() {
        return None;
    }
    let term = crate::bio::enc(&format!("{artist} {album}"));
    let j = crate::bio::get_json(&format!("https://itunes.apple.com/search?term={term}&entity=album&limit=5"))?;
    let norm = |s: &str| s.to_lowercase().chars().filter(|c| c.is_alphanumeric()).collect::<String>();
    let hit = j["results"].as_array()?.iter().find(|r| {
        let a = norm(r["collectionName"].as_str().unwrap_or(""));
        let target = norm(album);
        a.starts_with(&target) || target.starts_with(&a)
    })?;
    let art = hit["artworkUrl100"].as_str()?.replace("100x100bb", "600x600bb");
    fetch_image(&art)
}

/// Save a data: URL (or base64) to a file — used for artist.jpg / cover.jpg.
pub fn save_data(path: &str, data: &str) -> Result<(), String> {
    use base64::Engine as _;
    let b64 = data.split_once(',').map(|(_, b)| b).unwrap_or(data);
    let bytes = base64::engine::general_purpose::STANDARD.decode(b64).map_err(|e| e.to_string())?;
    if let Some(d) = Path::new(path).parent() {
        std::fs::create_dir_all(d).map_err(|e| e.to_string())?;
    }
    std::fs::write(path, bytes).map_err(|e| e.to_string())
}
