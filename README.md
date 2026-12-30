<p align="center">
  <img src="docs/logo.png" alt="DriftKord logo" width="140">
</p>

<h1 align="center">DriftKord</h1>

<p align="center">
  <b>A bit-perfect, deeply customisable music player for Windows 11.</b><br>
  Local hi-res files, Dolby Atmos, DSD and your streaming services in one place, with a studio-grade EQ,
  synced lyrics, music videos and 70 complete themes.
</p>

<p align="center">
  <img alt="Windows 11" src="https://img.shields.io/badge/Windows-11-0078D6?logo=windows11&logoColor=white">
  <img alt="Built with Tauri" src="https://img.shields.io/badge/Tauri-v2-24C8DB?logo=tauri&logoColor=white">
  <img alt="Rust" src="https://img.shields.io/badge/Rust-engine-000000?logo=rust">
  <img alt="React" src="https://img.shields.io/badge/React-UI-61DAFB?logo=react&logoColor=black">
  <img alt="License: MIT" src="https://img.shields.io/badge/License-MIT-green">
</p>

<p align="center">
  <img src="docs/screenshots/liquid-violet.jpg" alt="DriftKord Home page in the Liquid Violet theme" width="99%">
</p>

<p align="center">
  <img src="docs/screenshots/eq-autoeq.png" alt="EQ Studio with AutoEQ" width="49%">
  <img src="docs/screenshots/time-machine.png" alt="Sonic Time-Machine" width="49%">
</p>

---

## Download

Go to **[Releases](../../releases/latest)** and download one of these:

| File | What it is |
|---|---|
| `DriftKord-Setup.exe` | Installer: Start-menu entry and uninstaller, per user, no admin needed |
| `DriftKord.exe` | Portable app: a single file, no install, run it from anywhere |

You need Windows 10 (version 1809 or later) or Windows 11, 64-bit. Windows 11 already includes the WebView2 runtime; the installer adds it if it's missing.

> Windows SmartScreen may warn that the app is unrecognised, because it isn't code-signed. Click **More info → Run anyway**.

---

## Why DriftKord?

- **It sounds exactly like the file.** WASAPI Exclusive and native ASIO switch your DAC to each track's own sample rate and bit depth. With DSP off, a **BIT-PERFECT** badge confirms that nothing touched the signal.
- **Everything is in one player.** Your FLAC/DSD library, Dolby Atmos files, and YouTube Music, Spotify, Apple Music, TIDAL and Amazon Music all share one queue, one player bar, the same lyrics and the same visualizers.
- **It looks the way you want.** 70 themes change the whole interface (layout, controls, window chrome, fonts and motion), not just the colours. A Vivaldi-style Custom theme lets you change every element yourself.

---

## Anime themes

Seven original scenes, painted by the app itself when you pick the theme. Each has its own fonts, play button, seek bar and cards: a cloud and a sun, a blossom and a petal, a glowing lantern, an ink burst.

<p align="center">
  <img src="docs/screenshots/anime-sakura-canal.jpg" alt="Sakura Canal: a red bridge under cherry trees" width="49%">
  <img src="docs/screenshots/anime-endless-summer.jpg" alt="Endless Summer: a steep street down to the sea" width="49%">
</p>
<p align="center">
  <img src="docs/screenshots/anime-starfall-lake.jpg" alt="Starfall Lake: a comet over still water" width="49%">
  <img src="docs/screenshots/anime-sky-mirror.jpg" alt="Sky Mirror: a railway halt standing in shallow water" width="49%">
</p>
<p align="center">
  <img src="docs/screenshots/anime-rainy-crossing.jpg" alt="Rainy Crossing: neon signs on a wet street" width="32%">
  <img src="docs/screenshots/anime-lantern-night.jpg" alt="Lantern Night: fireworks and floating lanterns" width="32%">
  <img src="docs/screenshots/anime-manga-page.jpg" alt="Manga Page: black and white panels with a splash of red" width="32%">
</p>

---

## Liquid themes

Slow, silky liquid flows behind the whole app in six colours. In Now Playing it also works as a visualizer that moves with the bass, in any theme.

<p align="center">
  <img src="docs/screenshots/liquid-gold.jpg" alt="Liquid Gold: Now Playing with the liquid visualizer and waveform" width="49%">
  <img src="docs/screenshots/liquid-emerald.jpg" alt="Liquid Emerald: album library" width="49%">
</p>
<p align="center">
  <img src="docs/screenshots/liquid-crimson.jpg" alt="Liquid Crimson: Your listening statistics" width="49%">
  <img src="docs/screenshots/liquid-silver.jpg" alt="Liquid Silver: Sound Lab" width="49%">
</p>
<p align="center">
  <img src="docs/screenshots/liquid-spectrum.jpg" alt="Liquid Spectrum, which cycles through every colour, on the Themes page" width="49%">
</p>

<p align="center"><sub>Liquid Gold · Emerald · Crimson · Silver · Spectrum. Violet is at the top of this page. Screenshots show a demo library.</sub></p>

---

## Features

### New in 2.1
- **New visualizers:** Gate, Balloon, Glow, Animal, Albums, Graffiti and Ink are redrawn from scratch at your screen's full resolution. **Constellation** draws a star figure worked out from each song, and **Random** switches between them for every song and as it plays.
- **Seven Anime themes:** Endless Summer, Sky Mirror, Sakura Canal, Starfall Lake, Rainy Crossing, Lantern Night and Manga Page. The scenes are original and painted by the app itself, and each theme has its own play button, seek bar, cards and fonts.
- **Bigger picture:** hide the waveform strip on Now Playing with one click, and the visualizer or music video takes its place.

### New in 2.0
- **Home:** pick up where you left off, one-tap mixes, recent albums and your last 7 days.
- **Quick search (Ctrl+K):** songs, albums, artists, playlists, pages, themes and actions from one box.
- **Sound Lab:** bass, clarity, width, night mode and a volume leveler in plain sliders, with one-tap presets and a limiter that prevents clipping.
- **Sound scenes:** save every sound setting under one name, and have it switch on by itself for a chosen output device.
- **Waveform** in Now Playing, with an **A–B loop** and **bookmarks** for each song.
- **Your listening:** time, top songs, artists and albums, and when you listen. Kept only on your PC, and you can switch it off or erase it.
- **SoundCloud, Bandcamp and your own website** in Streaming, through DriftKord's engine where the audio isn't protected.
- **Undo for the queue (Ctrl+Z)** and a list of all shortcuts (**?**).

### Playback engine (Rust)
- **Outputs:** WASAPI Exclusive (bit-perfect, automatic sample-rate and bit-depth switching), WASAPI Shared, and **native ASIO**. The ASIO host loads your DAC's driver directly, so no SDK is needed.
- **Gapless playback** with sample-accurate hand-over, or crossfades with tempo matching.
- **RAM playback:** each track, and the next one, is loaded fully into memory, so nothing is read from disk during playback.
- **High-precision resampler:** a polyphase windowed-sinc (Kaiser) resampler, used only when the device can't switch to the file's rate.
- **ReplayGain** for tracks and albums, with clipping protection, plus a ReplayGain scanner and tag writer.
- **Playback speed from 0.01× to 100×**, with optional **pitch preservation** (WSOLA time-stretch).
- **Mono** output and an **exponential (logarithmic) volume curve**.

### Formats
- **Lossless:** FLAC, WAV, ALAC, AIFF, APE (Monkey's Audio), WavPack, TTA.
- **Lossy:** MP3, AAC/M4A, Ogg Vorbis, Opus, WMA.
- **DSD:** `.dsf`, `.dff` and **SACD `.iso`** images (plain DSD), DSD64 to DSD512, sent as **DoP** to DSD-capable DACs or converted to PCM.
- **CUE sheets:** single-file album images appear as separate tracks with titles, artists and track numbers.
- **Dolby Atmos:** E-AC-3 (`.ec3`, `.mp4`, `.m4a`) through Windows' built-in Dolby decoder, and Dolby TrueHD (`.mka`, `.mkv`, `.thd`) through FFmpeg. Rendered to **binaural** for headphones or downmixed for speakers. Other multichannel files (5.1, 7.1, 7.1.4) are handled the same way.
- **DTS, Dolby Digital and more** are decoded by FFmpeg when it's installed (optional).

### EQ Studio
- **Legacy EQ:** a graphic EQ with any number of bands from 3 to 31 and a custom frequency range. It exports to Equalizer APO.
- **Parametric EQ:** peak, low and high shelf, low and high pass, band pass, notch and all-pass filters. Each filter can act on **both channels, left only, right only, mid or side**. You can drag filters on the graph, and choose from 22 presets and saved profiles.
- **AutoEQ:** upload *your own* headphone measurement, pick a target (Harman Over-Ear 2018, Harman In-Ear 2019, Diffuse Field, Flat or a custom one), and DriftKord fits the filters itself. You can also import a ready-made Equalizer APO, `ParametricEQ.txt` or `GraphicEQ.txt` file. No headphone database is bundled.
- **Speaker EQ (room correction):** import REW or CSV measurements per channel, or **measure with a microphone** (logarithmic sweep). Corrections apply only between a bass limit and a room limit, toward Harman In-Room or B&K targets.
- **Auto preamp** prevents clipping, and the response graph shows the original, target and corrected curves.
- **Sound bar:** jump between EQ, Time-Machine, Stem Isolator and Soundstage, see which ones you changed, and reset one page or all sound settings (with Undo).

### Sound design
- **Sonic Time-Machine:** 16 recreations of how music sounded in different eras: 1925 shellac gramophone, 1950s AM radio, 1962 diner jukebox, 1970s tube amp, 1974 8-track, 1989 Walkman tape, vinyl lathe, 1986 boombox, 1992 early CD, 1995 landline phone, 2001 128k MP3, 2008 loudness war, 2012 club PA, 2018 lo-fi beats, live stadium and concert hall. Each comes with animated VU meters.
- **Binaural Soundstage:** place virtual speakers around your head using a spherical-head model with room reflections.
- **Crossfeed** for headphones, and a real-time **Stem Isolator** for karaoke and remixing.

### Listening
- **Streaming tab:** YouTube Music, Spotify, Apple Music, TIDAL and Amazon Music each run inside the app and stay signed in. YouTube Music can be routed through DriftKord's own audio engine, so EQ and the other effects apply.
- **Music videos:** the official video plays in sync with any song, from any source, on Now Playing, in the full-screen player or in Cinema Mode. Use **Wrong video? Next** (endless: more results load as you go) or **Search again** if it picks the wrong one, and the **Quality** picker (Auto, 360p to 4K, Max; 1080p by default).
- **Artist biographies:** photo, origin, active years, genres and the full life story of whoever is playing (MusicBrainz + Wikipedia), on Now Playing and in the full-screen player.
- **Lyrics:** time-synced lyrics are found automatically (LRCLIB), and timing is corrected for streaming delay. You can also use `.lrc` files, embedded lyrics, tap-to-sync or a manual search.
- **Full-screen player** with large artwork or the video, lyrics and the queue. **Cinema Mode** shows the video full-screen with large synced lyrics.
- **Auto-Play and Auto-DJ:** smart shuffle that learns from skips, radio, mood flow, and harmonic (Camelot) mixing with beat-matching.
- **Soundscapes:** procedurally generated rain, fire, thunder, forest and more, with binaural beats and a sleep timer.
- **Cast to network players (UPnP/DLNA):** sends your files to network streamers and receivers. FLAC, WAV, ALAC, AIFF and MP3 are sent unchanged; everything else is sent as lossless 24-bit WAV.

### Library and tools
- A fast SQLite library: tracks, albums, artists, a **folder tree**, playlists, ratings and play history.
- **Album-first browsing:** an artist opens to their albums, an album opens to its tracks. **Recently added** and **Added by year** sections.
- **Your own Library sections:** drag them into order, hide any of them, or add sections grouped by genre, decade, format or a smart playlist. Drag column headers to reorder columns.
- **Right-click menus** for tracks, albums and artists, including **Show in File Explorer** and **Open album folder**.
- **Tag editor** with batch editing, including Composer, Conductor, Label, Catalog #, ISRC, Dynamic Range and more. Also cover art, tags from file names, and ReplayGain scanning.
- **Acoustic X-Ray:** spectrum, LUFS, dynamic range, phase correlation, and **fake-lossless detection**.
- **Mood-Terrain:** a 3D map of your library by energy and brightness.
- **Library Tools:**
  - **Auto-Tag:** looks up missing tags on MusicBrainz, plus album art, lyrics (.lrc) and artist photos. Matches are scored on title, artist, duration and album, and each album is matched to one release. It guesses from file names when tags are empty, and shows a preview with only confident matches ticked. Tools keep running in the background when you switch pages.
  - **Organize:** renames and moves files into `Artist\Album\Track` (or your own pattern, e.g. `{albumartist}\[{year} - ]{album}\{track:2} {title}`). Lyrics files and folder art move with them, and you can undo.
  - **Duplicates:** finds the same song or identical files and keeps the best copy (lossless, hi-res, rating, plays). Extras can be removed from the library or sent to the Recycle Bin.
  - **Missing files:** relinks moved files by name, keeping ratings, play counts and playlists, or removes them.
  - **Bulk convert:** FLAC, ALAC, WAV, MP3, AAC or Opus, with a bit depth and sample rate of your choice. Tags and covers are kept.
  - **CUE sheets:** splits album images into separate tagged tracks, and generates `.cue` sheets for albums.
- **Smart playlists:** build them from rules with nested all/any groups (e.g. rating ≥ 4 *and* played fewer than 3 times *and* FLAC). They support sorting and limits, update live and can be saved as a normal playlist. Playlists open in tabs.
- **Virtual tags:** fields calculated by formulas without touching your files, e.g. `if(year, decade(year) & "s", "")` or "album missing tracks". Use them as columns, in rules and in file-name patterns.
- **Inbox:** a staging area for new downloads, kept apart from the main library. Fix tags and art there, then move everything into the library in one click.
- **Custom columns** (including clickable star ratings) and **conditional colour-coding** of rows by rating, format, play count or any rule.

### Look and feel
- **70 themes in 14 families:** DriftKord (the default, Black and White), Liquid (a flowing silk background in six colours), Anime (seven painted scenes, each with its own controls), Gaming, Zen & Nature, Audiophile Hi-Fi, Synthwave, Minimalist, Cosmic & Sci-Fi, Brutalist, Luxury, Seasonal, Retro OS and Mobile OS.
- **Dark or light version of any theme** (Appearance on the Themes page), remembered per theme.
- **Custom theme:** a Vivaldi-style editor covering layout, navigation, controls, every colour, fonts, density, backgrounds and lyrics, with undo and redo.
- **Mods:** your own `.css` files, `.js` scripts (opt-in) and shareable theme presets.
- **Adaptive colours** taken from the album art.
- **9 visualizers** (Gate, Balloon, Glow, Animal, Albums, Graffiti, Ink, Constellation and **Liquid**, plus Random), a Focus HUD overlay for gaming, and automatic **ducking** for games and calls.
- **Modular layout:** the sidebar can be full, icons-only or hidden. Add a resizable right-hand panel (queue, lyrics, artist or now playing), reorder or hide the Now Playing sections, and use the compact mini player and full-screen **Theater Mode** (press T).

### Lite Mode and updates
- **Lite Mode** (Ctrl+L): a small player window that frees most of the app's memory (about 70–120 MB while playing, down from about 640 MB).
- **In-app updates:** DriftKord checks this repository's releases, shows what's new and can download and run the installer for you.

### Windows integration
- Media keys, the Windows 11 media flyout and lock-screen controls (SMTC).
- Explorer right-click menus ("Play with DriftKord", "Add to queue"), *Open with*, and default-app registration. All per user, no admin needed.
- **Integrations:** Discord Rich Presence, Last.fm, Libre.fm, ListenBrainz and Maloja scrobbling (with an offline queue).

---

## Build from source

**Easiest:** download the source, put it in a short path such as `C:\DriftKord`, and double-click **`setup_and_build.bat`**. It installs anything missing using `winget`: Visual Studio C++ Build Tools, Rust, Node.js LTS and WebView2. Then it builds and copies `DriftKord.exe` and `DriftKord-Setup.exe` to your Desktop. The first build takes 5–15 minutes.

**Manual:**

```bash
npm install
npx tauri dev                    # development build with hot reload
npx tauri build --bundles nsis   # release build + installer
```

You need Rust (stable), Node.js 18 or later, and the Visual Studio 2022 C++ Build Tools.

### Project layout

```
DriftKord/
├─ setup_and_build.bat     one-click setup and build
├─ src/                    React + TypeScript UI (themes, EQ Studio, library, player...)
│  └─ features/            pages: Now Playing, Library, EQ Studio, Time-Machine, Settings...
├─ src-tauri/              Rust backend
│  └─ src/
│     ├─ audio.rs          engine: gapless, crossfade, sinc resampler, WASAPI output
│     ├─ asio.rs           native ASIO host (no SDK)
│     ├─ decoder.rs        Symphonia decoders, DSF/DoP
│     ├─ formats.rs        RAM playback, DFF, SACD ISO, CUE, APE, Dolby/Atmos, FFmpeg, binaural renderer
│     ├─ dsp.rs            EQ, Time-Machine eras, crossfeed, soundstage, stems
│     ├─ stretch.rs        pitch-preserving time-stretch (WSOLA)
│     ├─ dlna.rs           UPnP/DLNA casting
│     ├─ library.rs        SQLite library
│     ├─ tools.rs          organize, duplicates/recycle, relink, convert, MusicBrainz auto-tag
│     └─ ...               analysis, metadata, lyrics/video, integrations, Windows shell
└─ docs/                   logo and screenshots
```

---

## Notes and limits

- **Bit-perfect** needs WASAPI Exclusive or ASIO, volume at 100%, and every effect off. The Signal Path HUD confirms it.
- **Spotify, Apple Music, TIDAL and Amazon Music** are DRM-protected. They play through their own web players, so DriftKord's EQ can't change them, and DriftKord does not try to bypass the protection. You need your own subscription to each service.
- **Dolby Atmos** is rendered from the channel bed. Dolby's object metadata isn't available outside licensed Dolby software. DST-compressed SACD images aren't supported (plain-DSD images are).
- **FFmpeg** is optional. It's only needed for TrueHD, DTS, WavPack, Opus and TTA, for example via `winget install ffmpeg`. DriftKord finds it automatically.
- **Route through DriftKord** works for YouTube Music and Vivaldi Radio. Radio stations whose servers don't allow their stream to be processed play directly, without EQ.
- **Lite Mode** can't reliably go below about 50 MB, because the Windows WebView2 runtime needs part of that memory.
- **Updates** come from this repository's GitHub releases. Each release needs a higher version tag (e.g. `v2.1.0`) and a `DriftKord-Setup.exe` asset.
- **YouTube** ad blocking depends on YouTube's site, which changes often. Check YouTube's terms for your region.

## Privacy

DriftKord has no account, no telemetry and no analytics. It only goes online for the things you use: streaming services, lyrics (LRCLIB, which receives the song title and artist; you can turn it off), artist biographies (MusicBrainz and Wikipedia receive the artist name; you can turn it off), Auto-Tag (only when you run it: MusicBrainz, the Cover Art Archive and iTunes receive the song's artist, title and album), music videos (YouTube), and the scrobblers or Discord integration you choose to connect.

## Credits

Built with [Tauri](https://tauri.app), [Symphonia](https://github.com/pdeljanov/Symphonia), [lofty](https://github.com/Serial-ATA/lofty-rs), [wasapi-rs](https://github.com/HEnquist/wasapi-rs), [ape-decoder](https://crates.io/crates/ape-decoder), [rusqlite](https://github.com/rusqlite/rusqlite), [React](https://react.dev) and [LRCLIB](https://lrclib.net).
Dolby, Dolby Atmos, Dolby Digital Plus and TrueHD are trademarks of Dolby Laboratories. Sony and Walkman are trademarks of Sony Group Corporation. All service names belong to their owners. DriftKord is not affiliated with any of them.

## License

[MIT](LICENSE)
