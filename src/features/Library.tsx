// Library (tracks / albums / artists / folders), Queue and Playlists.
import { open } from "@tauri-apps/plugin-dialog";
import { itemService, serviceById } from "../streaming";
import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { api, fmtRate, fmtTime, Playlist, QueueItem, Track, trackToItem } from "../api";
import { Icon, IconButton, MenuItem, openMenu, Panel, Segmented } from "../controls";
import { enqueue, playIndex, playItems, rescanLibrary } from "../player";
import { shuffleAll, startRadio } from "../autoplay";
import { canUndoQueue, snapshotQueue, undoQueue } from "../history";
import { getState, setState, toast, useStore } from "../store";
import {
  allFields, BUILTIN_SECTIONS, buildCtx, cmp, colorFor, Ctx, DEFAULT_COLUMNS, fieldById, folderOf, formatValue, GROUP_FIELDS, inInbox, isHires, LibSection, setPrefs, usePrefs,
} from "../rules";
import { InboxView } from "./LibraryTools";
import { describe, evaluateSmart, newSmart, SmartPlaylist } from "../rules";
import { FieldSelect, GroupEditor } from "./RuleEditor";

const coverCache = new Map<string, string | null>();
function useCover(path?: string) {
  const [c, setC] = useState<string | null>(path ? coverCache.get(path) ?? null : null);
  useEffect(() => {
    if (!path) return;
    if (coverCache.has(path)) {
      setC(coverCache.get(path) ?? null);
      return;
    }
    let alive = true;
    api.getCover(path).then((x) => {
      coverCache.set(path, x);
      if (alive) setC(x);
    });
    return () => {
      alive = false;
    };
  }, [path]);
  return c;
}

type SortKey = string;

function matches(t: Track, q: string) {
  if (!q) return true;
  const hay = `${t.title} ${t.artist} ${t.album} ${t.albumArtist} ${t.genre} ${t.codec} ${t.camelot ?? ""} ${t.year ?? ""}`.toLowerCase();
  return q.toLowerCase().split(/\s+/).every((w) => hay.includes(w));
}

function formatOf(t: Track) {
  if (t.bitDepth === 1) return `${t.codec}`;
  return `${t.codec} ${t.bitDepth ? t.bitDepth + "/" : ""}${fmtRate(t.sampleRate).replace(" kHz", "")}`;
}

// ------------------------------------------------------------------ library navigation (kept between visits)
interface LibNav { section: string; artist?: string; album?: string }
let navMem: LibNav = { section: "tracks" };
const navSubs = new Set<() => void>();
function setNav(n: LibNav) { navMem = n; navSubs.forEach((f) => f()); }
function useLibNav(): LibNav { return useSyncExternalStore((l) => { navSubs.add(l); return () => navSubs.delete(l); }, () => navMem); }
/** Open the Library at an artist or album (used by right-click menus anywhere in the app). */
export function goLibrary(n: { artist?: string; album?: string }) {
  setNav({ section: n.album ? navMem.section : "artists", ...n });
  setState({ view: "library" });
}

// ------------------------------------------------------------------ albums
export interface AlbumInfo { key: string; album: string; artist: string; year?: number | null; added: number; genre: string; tracks: Track[] }
export const albumArtistOf = (t: Track) => t.albumArtist || t.artist || "Unknown artist";
/** Albums are told apart by album artist; without one, by the folder they live in. */
export const albumKeyOf = (t: Track) => `${(t.albumArtist || "").toLowerCase()}\u0000${t.album.toLowerCase()}\u0000${t.albumArtist ? "" : folderOf(t.path).toLowerCase()}`;
export function buildAlbums(tracks: Track[]): AlbumInfo[] {
  const m = new Map<string, Track[]>();
  for (const t of tracks) {
    const k = albumKeyOf(t);
    let a = m.get(k);
    if (!a) m.set(k, (a = []));
    a.push(t);
  }
  return [...m.entries()].map(([key, ts]) => {
    ts.sort((a, b) => (a.discNo ?? 0) - (b.discNo ?? 0) || (a.trackNo ?? 0) - (b.trackNo ?? 0) || a.title.localeCompare(b.title));
    const artists = new Set(ts.map((t) => t.albumArtist || t.artist));
    const added = ts.reduce((mn, t) => (t.addedAt > 0 && (mn === 0 || t.addedAt < mn) ? t.addedAt : mn), 0);
    return {
      key, album: ts[0].album, artist: ts[0].albumArtist || (artists.size > 1 ? "Various artists" : ts[0].artist) || "Unknown artist",
      year: ts.find((t) => t.year)?.year ?? null, added, genre: ts.find((t) => t.genre)?.genre ?? "", tracks: ts,
    };
  });
}
const byName = (a: AlbumInfo, b: AlbumInfo) => a.artist.localeCompare(b.artist) || a.album.localeCompare(b.album);
const fmtAdded = (s: number) => (s > 0 ? new Date(s * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "");
const totalTime = (ts: Track[]) => { const s = ts.reduce((a, t) => a + (t.duration || 0), 0); const h = Math.floor(s / 3600); return h ? `${h} h ${Math.round((s % 3600) / 60)} min` : `${Math.round(s / 60)} min`; };

function groupLabel(a: AlbumInfo, field: string): string {
  const t = a.tracks[0];
  switch (field) {
    case "addedYear": return a.added > 0 ? String(new Date(a.added * 1000).getFullYear()) : "Unknown";
    case "year": return a.year ? String(a.year) : "Unknown";
    case "decade": return a.year ? `${Math.floor(a.year / 10) * 10}s` : "Unknown";
    case "genre": return a.genre || "Unknown";
    case "format": return t ? (isHires(t) ? `Hi-Res ${t.codec}` : t.codec || "Unknown") : "Unknown";
    case "albumArtist": return a.artist;
    default: return "All";
  }
}

// ------------------------------------------------------------------ right-click menus
let plCache: Playlist[] = [];
const refreshPl = () => api.playlists().then((p) => { plCache = p; }).catch(() => {});
async function addToPlaylist(id: number, items: QueueItem[]) {
  const cur = await api.playlistItems(id);
  await api.playlistSetItems(id, [...cur, ...items]);
  toast(`Added ${items.length} to playlist`);
}
function playlistItems(items: QueueItem[]): MenuItem[] {
  refreshPl();
  return plCache.slice(0, 8).map((p) => ({ label: `Add to “${p.name}”`, icon: "playlists", onClick: () => addToPlaylist(p.id, items) }));
}
export function trackMenu(tracks: Track[]): MenuItem[] {
  if (!tracks.length) return [];
  const t = tracks[0];
  const items = tracks.map(trackToItem);
  const one = tracks.length === 1;
  return [
    { label: one ? "Play" : `Play ${tracks.length} tracks`, icon: "play", onClick: () => playItems(items, 0) },
    { label: "Play next", icon: "next", onClick: () => enqueue(items, true) },
    { label: "Add to queue", icon: "queue", onClick: () => enqueue(items) },
    ...(one ? [{ label: "Start radio", icon: "shuffle", onClick: () => startRadio(t) }] : []),
    { sep: true },
    ...playlistItems(items),
    { sep: true },
    { label: "Show in File Explorer", icon: "folder", onClick: () => api.revealInExplorer(t.path).catch((e) => toast(String(e))) },
    { label: "Open album folder", icon: "external", onClick: () => api.openFolder(t.path).catch((e) => toast(String(e))) },
    ...(one && t.album ? [{ label: "Go to album", icon: "disc", onClick: () => goLibrary({ artist: albumArtistOf(t), album: albumKeyOf(t) }) }] : []),
    ...(one ? [{ label: "Go to artist", icon: "person", onClick: () => goLibrary({ artist: albumArtistOf(t) }) }] : []),
    { sep: true },
    { label: "Edit tags…", icon: "edit", onClick: () => setState({ selection: tracks.map((x) => x.id), view: "metadata" }) },
    { label: "Library tools…", icon: "tools", onClick: () => setState({ selection: tracks.map((x) => x.id), view: "tools" }) },
    { label: "Re-analyse", icon: "refresh", onClick: () => Promise.all(tracks.slice(0, 50).map((x) => api.analyzeTrack(x.id))).then(() => toast("Analysis complete")) },
  ];
}
function albumMenu(a: AlbumInfo, open?: () => void): MenuItem[] {
  const items = a.tracks.map(trackToItem);
  return [
    ...(open ? [{ label: "Open album", icon: "disc", onClick: open }] : []),
    { label: "Play album", icon: "play", onClick: () => playItems(items) },
    { label: "Shuffle album", icon: "shuffle", onClick: () => playItems([...items].sort(() => Math.random() - 0.5)) },
    { label: "Play next", icon: "next", onClick: () => enqueue(items, true) },
    { label: "Add to queue", icon: "queue", onClick: () => enqueue(items) },
    { sep: true },
    ...playlistItems(items),
    { sep: true },
    { label: "Open album folder in File Explorer", icon: "folder", onClick: () => api.openFolder(a.tracks[0].path).catch((e) => toast(String(e))) },
    { label: "Go to artist", icon: "person", onClick: () => goLibrary({ artist: a.artist }) },
    { sep: true },
    { label: "Edit album tags…", icon: "edit", onClick: () => setState({ selection: a.tracks.map((x) => x.id), view: "metadata" }) },
    { label: "Auto-tag / tools…", icon: "tools", onClick: () => setState({ selection: a.tracks.map((x) => x.id), view: "tools" }) },
  ];
}
function commonFolder(paths: string[]): string {
  if (!paths.length) return "";
  let p = folderOf(paths[0]);
  for (const x of paths) while (p && !(folderOf(x) + "\\").toLowerCase().startsWith(p.toLowerCase() + "\\")) p = p.slice(0, Math.max(0, p.lastIndexOf("\\")));
  return p.length > 3 ? p : folderOf(paths[0]);
}
function artistMenu(name: string, tracks: Track[], open?: () => void): MenuItem[] {
  const items = tracks.map(trackToItem);
  return [
    ...(open ? [{ label: "Open artist", icon: "person", onClick: open }] : []),
    { label: "Play all", icon: "play", onClick: () => playItems(items) },
    { label: "Shuffle", icon: "shuffle", onClick: () => playItems([...items].sort(() => Math.random() - 0.5)) },
    { label: "Add to queue", icon: "queue", onClick: () => enqueue(items) },
    { sep: true },
    { label: "Open artist folder in File Explorer", icon: "folder", onClick: () => api.openFolder(commonFolder(tracks.map((t) => t.path)) + "\\").catch((e) => toast(String(e))) },
    { label: "Edit tags…", icon: "edit", onClick: () => setState({ selection: tracks.map((x) => x.id), view: "metadata" }) },
  ];
}

// ------------------------------------------------------------------ Library view
export function Library() {
  const allTracks = useStore((s) => s.tracks);
  const inbox = usePrefs((p) => p.inboxFolders);
  const vts = usePrefs((p) => p.virtualTags);
  const sections = usePrefs((p) => p.sections);
  const smarts = usePrefs((p) => p.smartPlaylists);
  const tracks = useMemo(() => (inbox.length ? allTracks.filter((t) => !inInbox(t, inbox)) : allTracks), [allTracks, inbox]);
  const inboxCount = allTracks.length - tracks.length;
  const scan = useStore((s) => s.scan);
  const analysis = useStore((s) => s.analysis);
  const nav = useLibNav();
  const visible = sections.filter((s) => !s.hidden);
  const section = sections.find((s) => s.id === nav.section && !s.hidden) ?? visible[0] ?? BUILTIN_SECTIONS[0];
  const [colsOpen, setColsOpen] = useState(false);
  const [secOpen, setSecOpen] = useState(false);
  const ctx = useMemo(() => buildCtx(allTracks), [allTracks, vts]);
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "artist", dir: 1 });
  const [sel, setSel] = useState<Set<number>>(new Set());
  const found = useMemo(() => tracks.filter((t) => matches(t, q)), [tracks, q]);
  const albums = useMemo(() => buildAlbums(found), [found]);

  const smart = section.kind === "smart" ? smarts.find((s) => s.id === section.smartId) : undefined;
  const list = useMemo(() => {
    if (nav.album) return sortTracks(found.filter((t) => albumKeyOf(t) === nav.album), sort.key === "artist" ? { key: "artist", dir: 1 } : sort, ctx);
    if (smart) return evaluateSmart(smart, found, ctx);
    return sortTracks(found, sort, ctx);
  }, [found, sort, ctx, nav.album, smart]);

  const selected = list.filter((t) => sel.has(t.id));
  const playSel = (start?: Track) => {
    const items = (selected.length > 1 ? selected : list).map(trackToItem);
    const idx = start ? items.findIndex((i) => i.trackId === start.id) : 0;
    playItems(items, Math.max(0, idx));
  };
  const go = (n: Partial<LibNav>) => { setSel(new Set()); setNav({ section: section.id, ...n }); };

  const addFolder = async () => {
    const dir = await open({ directory: true, multiple: false, title: "Add music folder" });
    if (typeof dir === "string") {
      await api.libraryAddFolder(dir);
      toast("Scanning folder…");
    }
  };
  const label = (s: LibSection) => (s.kind === "tracks" ? `${s.label} (${tracks.length})` : s.kind === "inbox" && inboxCount ? `${s.label} (${inboxCount})` : s.label);
  const album = nav.album ? albums.find((a) => a.key === nav.album) ?? buildAlbums(tracks).find((a) => a.key === nav.album) : undefined;
  const table = (
    <>
      {selected.length > 0 && <SelectionBar tracks={selected} clear={() => setSel(new Set())} />}
      <TrackTable list={list} sel={sel} setSel={setSel} sort={sort} setSort={setSort} onPlay={playSel} ctx={ctx} />
    </>
  );

  let body: React.ReactNode;
  if (nav.album) {
    body = album ? <><AlbumHeader a={album} onArtist={() => go({ artist: album.artist })} />{table}</> : <div className="empty-state"><p>This album is no longer in the library.</p></div>;
  } else if (nav.artist) {
    body = <ArtistView name={nav.artist} tracks={found} all={tracks} onAlbum={(k) => go({ artist: nav.artist, album: k })} />;
  } else {
    switch (section.kind) {
      case "inbox": body = <InboxView />; break;
      case "folders": body = <Folders />; break;
      case "albums": body = <AlbumGrid albums={[...albums].sort(byName)} onOpen={(a) => go({ artist: a.artist, album: a.key })} />; break;
      case "recent": body = <AlbumGrid albums={[...albums].filter((a) => a.added > 0).sort((a, b) => b.added - a.added || byName(a, b))} sub={(a) => `${a.artist} · added ${fmtAdded(a.added)}`} onOpen={(a) => go({ artist: a.artist, album: a.key })} />; break;
      case "years": body = <AlbumGroups albums={albums} field="addedYear" onOpen={(a) => go({ artist: a.artist, album: a.key })} />; break;
      case "group": body = <AlbumGroups albums={albums} field={section.field ?? "genre"} onOpen={(a) => go({ artist: a.artist, album: a.key })} />; break;
      case "artists": body = <ArtistList tracks={found} onOpen={(artist) => go({ artist })} />; break;
      case "smart": body = smart ? <>{<div className="sec-note muted small"><Icon name="bolt" size={14} /> {describe(smart.cond)} · {list.length} tracks</div>}{table}</> : <div className="empty-state"><p>The smart playlist for this section was deleted. Pick another in Sections.</p></div>; break;
      default: body = table;
    }
  }

  return (
    <div className="library view">
      <div className="toolbar">
        <div className="lib-tabs">
          <Segmented value={section.id} onChange={(v) => { setSel(new Set()); setNav({ section: v }); }} options={visible.map((s) => ({ value: s.id, label: label(s) }))} />
          <div className="pop-anchor">
            <IconButton icon="grid" title="Arrange sections: drag to reorder, hide or add your own" size={16} active={secOpen} onClick={() => setSecOpen(!secOpen)} />
            {secOpen && <SectionEditor onClose={() => setSecOpen(false)} />}
          </div>
        </div>
        <div className="search">
          <Icon name="search" size={16} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search title, artist, album, key, format…" />
        </div>
        <button className="btn primary" onClick={shuffleAll} disabled={!tracks.length}><Icon name="shuffle" size={16} /> Shuffle all</button>
        <button className="btn" onClick={addFolder}><Icon name="folder" size={16} /> Add folder</button>
        <button className="btn" onClick={rescanLibrary} title="Find new files, update changed ones and remove tracks whose files were deleted"><Icon name="refresh" size={16} /> Rescan</button>
        <div className="pop-anchor">
          <button className={`btn ${colsOpen ? "on" : ""}`} onClick={() => setColsOpen(!colsOpen)} title="Choose and arrange columns"><Icon name="columns" size={16} /> Columns</button>
          {colsOpen && <ColumnChooser onClose={() => setColsOpen(false)} />}
        </div>
        <button className="btn" onClick={() => setState({ selection: selected.map((t) => t.id), view: "tools" })} title="Auto-tag, organize, duplicates, convert, CUE"><Icon name="tools" size={16} /> Tools</button>
      </div>
      {(scan || analysis) && (
        <div className="progress-line">
          {scan && <span>Scanning {scan.done}/{scan.total} · +{scan.added}</span>}
          {analysis && <span>Analysing BPM / key / DR {analysis.done}/{analysis.total}</span>}
          <div className="bar"><div style={{ width: `${scan ? (scan.done / Math.max(1, scan.total)) * 100 : ((analysis?.done ?? 0) / Math.max(1, analysis?.total ?? 1)) * 100}%` }} /></div>
        </div>
      )}
      {(nav.artist || nav.album) && (
        <nav className="crumbs" aria-label="Library path">
          <button onClick={() => go({})}>{section.label}</button>
          {nav.artist && <><Icon name="right" size={14} /><button onClick={() => go({ artist: nav.artist })} disabled={!nav.album}>{nav.artist}</button></>}
          {album && <><Icon name="right" size={14} /><span>{album.album || "Unknown album"}</span></>}
        </nav>
      )}
      {body}
      {tracks.length === 0 && section.kind !== "folders" && section.kind !== "inbox" && (
        <div className="empty-state">
          <Icon name="library" size={48} />
          <h3>Your library is empty</h3>
          <p>Add a music folder, drag files onto the window, or right-click files in Explorer after enabling shell integration in Settings.</p>
          <button className="btn primary" onClick={addFolder}>Add music folder</button>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ section editor
function SectionEditor({ onClose }: { onClose: () => void }) {
  const sections = usePrefs((p) => p.sections);
  const smarts = usePrefs((p) => p.smartPlaylists);
  const [drag, setDrag] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const [adding, setAdding] = useState<{ label: string; kind: "group" | "smart"; field: string; smartId: string } | null>(null);
  const set = (n: LibSection[]) => setPrefs({ sections: n });
  const move = (from: number, to: number) => {
    if (from === to) return;
    const n = [...sections];
    const [x] = n.splice(from, 1);
    n.splice(to > from ? to - 1 : to, 0, x);
    set(n);
  };
  const builtin = (id: string) => BUILTIN_SECTIONS.some((b) => b.id === id);
  const shown = sections.filter((s) => !s.hidden).length;
  return (
    <div className="popover sec-editor">
      <div className="popover-head"><b>Library sections</b><span className="spacer" />
        <button className="btn small" onClick={() => set(BUILTIN_SECTIONS.map((x) => ({ ...x })))}>Reset</button>
        <IconButton icon="close" title="Close" size={14} onClick={onClose} />
      </div>
      <p className="muted small">Drag to reorder. Untick to hide. Rename by editing the name.</p>
      <div className="sec-list" onDragLeave={() => setOver(null)}>
        {sections.map((s, i) => (
          <div key={s.id} className={`sec-item ${drag === i ? "dragging" : ""} ${over === i && drag !== null && drag !== i ? "drop-before" : ""}`}
            draggable onDragStart={(e) => { setDrag(i); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", s.id); }}
            onDragOver={(e) => { if (drag !== null) { e.preventDefault(); setOver(i); } }}
            onDrop={(e) => { e.preventDefault(); if (drag !== null) move(drag, i); setDrag(null); setOver(null); }}
            onDragEnd={() => { setDrag(null); setOver(null); }}>
            <span className="drag-handle" title="Drag to reorder"><Icon name="drag" size={14} /></span>
            <input type="checkbox" checked={!s.hidden} disabled={!s.hidden && shown <= 1} onChange={(e) => set(sections.map((x) => (x.id === s.id ? { ...x, hidden: !e.target.checked } : x)))} title={s.hidden ? "Show" : "Hide"} />
            <input className="sec-name" value={s.label} onChange={(e) => set(sections.map((x) => (x.id === s.id ? { ...x, label: e.target.value } : x)))} onBlur={(e) => { if (!e.target.value.trim()) set(sections.map((x) => (x.id === s.id ? { ...x, label: BUILTIN_SECTIONS.find((b) => b.id === s.id)?.label ?? "Section" } : x))); }} />
            <span className="muted small sec-kind">{s.kind === "group" ? `by ${GROUP_FIELDS.find((f) => f.id === s.field)?.label.toLowerCase() ?? s.field}` : s.kind === "smart" ? "smart playlist" : ""}</span>
            {!builtin(s.id) ? <IconButton icon="trash" title="Delete section" size={13} onClick={() => set(sections.filter((x) => x.id !== s.id))} /> : <span className="sec-pad" />}
          </div>
        ))}
        <div className={`sec-end ${over === sections.length ? "drop-before" : ""}`} onDragOver={(e) => { if (drag !== null) { e.preventDefault(); setOver(sections.length); } }} onDrop={(e) => { e.preventDefault(); if (drag !== null) move(drag, sections.length); setDrag(null); setOver(null); }} />
      </div>
      {adding ? (
        <div className="sec-add">
          <input value={adding.label} onChange={(e) => setAdding({ ...adding, label: e.target.value })} placeholder="Section name" autoFocus />
          <select className="btn" value={adding.kind} onChange={(e) => setAdding({ ...adding, kind: e.target.value as "group" | "smart" })}>
            <option value="group">Albums grouped by…</option>
            <option value="smart">Tracks from a smart playlist</option>
          </select>
          {adding.kind === "group" ? (
            <select className="btn" value={adding.field} onChange={(e) => setAdding({ ...adding, field: e.target.value })}>
              {GROUP_FIELDS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
            </select>
          ) : (
            <select className="btn" value={adding.smartId} onChange={(e) => setAdding({ ...adding, smartId: e.target.value })}>
              {smarts.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          )}
          <div className="row-btns">
            <button className="btn small primary" disabled={!adding.label.trim() || (adding.kind === "smart" && !adding.smartId)} onClick={() => {
              const id = "c" + Math.random().toString(36).slice(2, 8);
              set([...sections, adding.kind === "group" ? { id, label: adding.label.trim(), kind: "group", field: adding.field } : { id, label: adding.label.trim(), kind: "smart", smartId: adding.smartId }]);
              setNav({ section: id });
              setAdding(null);
            }}>Add</button>
            <button className="btn small ghost" onClick={() => setAdding(null)}>Cancel</button>
          </div>
        </div>
      ) : (
        <button className="btn small" onClick={() => setAdding({ label: "", kind: "group", field: "genre", smartId: smarts[0]?.id ?? "" })}><Icon name="plus" size={14} /> New section</button>
      )}
    </div>
  );
}

function SelectionBar({ tracks, clear }: { tracks: Track[]; clear: () => void }) {
  const [pls, setPls] = useState<Playlist[]>([]);
  useEffect(() => {
    api.playlists().then(setPls).catch(() => {});
  }, []);
  const items = tracks.map(trackToItem);
  const addTo = async (id: number) => {
    const cur = await api.playlistItems(id);
    await api.playlistSetItems(id, [...cur, ...items]);
    toast(`Added ${items.length} to playlist`);
  };
  return (
    <div className="selection-bar">
      <strong>{tracks.length} selected</strong>
      <button className="btn" onClick={() => playItems(items, 0)}><Icon name="play" size={14} /> Play</button>
      <button className="btn" onClick={() => enqueue(items, true)}>Play next</button>
      <button className="btn" onClick={() => enqueue(items)}>Add to queue</button>
      <select className="btn" defaultValue="" onChange={(e) => { if (e.target.value) addTo(+e.target.value); e.target.value = ""; }}>
        <option value="">Add to playlist…</option>
        {pls.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      <button className="btn" onClick={() => setState({ selection: tracks.map((t) => t.id), view: "metadata" })}><Icon name="edit" size={14} /> Edit tags</button>
      {tracks.length === 1 && <button className="btn" onClick={() => startRadio(tracks[0])}>Start radio</button>}
      {tracks.length === 1 && <button className="btn" onClick={() => api.revealInExplorer(tracks[0].path)}>Show in Explorer</button>}
      <button className="btn" onClick={() => Promise.all(tracks.slice(0, 50).map((t) => api.analyzeTrack(t.id))).then(() => toast("Analysis complete"))}>Re-analyse</button>
      <button className="btn" onClick={() => setState({ selection: tracks.map((t) => t.id), view: "tools" })}><Icon name="tools" size={14} /> Tools…</button>
      <button className="btn ghost" onClick={clear}>Clear</button>
    </div>
  );
}

export function TrackTable({ list, sel, setSel, sort, setSort, onPlay, ctx }: {
  list: Track[]; sel: Set<number>; setSel: (s: Set<number>) => void; sort: { key: SortKey; dir: 1 | -1 };
  setSort: (s: { key: SortKey; dir: 1 | -1 }) => void; onPlay: (t: Track) => void; ctx: Ctx;
}) {
  const colIds = usePrefs((p) => p.columns);
  const colorRules = usePrefs((p) => p.colorRules);
  const compact = usePrefs((p) => p.layout.compactRows);
  usePrefs((p) => p.virtualTags);
  const ROW = compact ? 27 : 34;
  const cols = colIds.map(colDef).filter((c): c is ColDef => !!c);
  const grid = cols.map((c) => c.width).join(" ");
  const anyColor = colorRules.some((r) => r.enabled);
  const ref = useRef<HTMLDivElement>(null);
  const [scroll, setScroll] = useState(0);
  const [height, setHeight] = useState(600);
  const lastClick = useRef<number>(-1);
  const playingId = useStore((s) => s.queue[s.queueIndex]?.trackId);
  useEffect(() => {
    const el = ref.current!;
    const ro = new ResizeObserver(() => setHeight(el.clientHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const first = Math.max(0, Math.floor(scroll / ROW) - 5);
  const last = Math.min(list.length, Math.ceil((scroll + height) / ROW) + 5);
  // drag a column header onto another to move it there
  const [dragCol, setDragCol] = useState<string | null>(null);
  const [overCol, setOverCol] = useState<string | null>(null);
  const dropCol = (target: string) => {
    if (!dragCol || dragCol === target) return;
    const n = colIds.filter((c) => c !== dragCol);
    const from = colIds.indexOf(dragCol), to = colIds.indexOf(target);
    n.splice(n.indexOf(target) + (from < to ? 1 : 0), 0, dragCol);
    setPrefs({ columns: n });
  };
  const head = (k: SortKey, label: string, cls = "") => (
    <div className={`th ${cls} ${sort.key === k ? "sorted" : ""} ${dragCol === k ? "dragging" : ""} ${overCol === k && dragCol && dragCol !== k ? (colIds.indexOf(dragCol) < colIds.indexOf(k) ? "drop-after" : "drop-before") : ""}`}
      onClick={() => setSort({ key: k, dir: sort.key === k ? (sort.dir === 1 ? -1 : 1) : 1 })}
      draggable title="Click to sort · drag to move"
      onDragStart={(e) => { setDragCol(k); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("application/x-dk-col", k); }}
      onDragOver={(e) => { if (dragCol) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; if (overCol !== k) setOverCol(k); } }}
      onDrop={(e) => { e.preventDefault(); dropCol(k); setDragCol(null); setOverCol(null); }}
      onDragEnd={() => { setDragCol(null); setOverCol(null); }}>
      <span className="th-label">{label}</span>{sort.key === k ? <span className="th-sort">{sort.dir === 1 ? "▲" : "▼"}</span> : null}
    </div>
  );
  const click = (e: React.MouseEvent, i: number, t: Track) => {
    const n = new Set(e.ctrlKey ? sel : []);
    if (e.shiftKey && lastClick.current >= 0) {
      const [a, b] = [Math.min(lastClick.current, i), Math.max(lastClick.current, i)];
      for (let k = a; k <= b; k++) n.add(list[k].id);
    } else if (e.ctrlKey && sel.has(t.id)) n.delete(t.id);
    else n.add(t.id);
    lastClick.current = i;
    setSel(n);
  };
  return (
    <div className={`track-table ${compact ? "compact" : ""}`} style={{ ["--cols" as string]: grid }}>
      <div className="tr thead">
        {cols.map((c) => <React.Fragment key={c.id}>{head(c.id, c.label, c.cls)}</React.Fragment>)}
      </div>
      <div className="tbody" ref={ref} onScroll={(e) => setScroll((e.target as HTMLDivElement).scrollTop)}>
        <div style={{ height: list.length * ROW, position: "relative" }}>
          {list.slice(first, last).map((t, k) => {
            const i = first + k;
            const rc = anyColor ? colorFor(t, ctx, colorRules) : null;
            return (
              <div key={t.id} className={`tr ${sel.has(t.id) ? "selected" : ""} ${playingId === t.id ? "playing" : ""} ${rc ? "rc-" + rc.style : ""}`}
                style={{ position: "absolute", top: i * ROW, height: ROW, left: 0, right: 0, ...(rc ? { ["--rc" as string]: rc.color } : {}) }}
                onClick={(e) => click(e, i, t)} onDoubleClick={() => onPlay(t)}
                onContextMenu={(e) => {
                  const inSel = sel.has(t.id);
                  if (!inSel) { setSel(new Set([t.id])); lastClick.current = i; }
                  openMenu(e, trackMenu(inSel ? list.filter((x) => sel.has(x.id)) : [t]));
                }}
                draggable onDragStart={(e) => e.dataTransfer.setData("application/x-wa-items", JSON.stringify([trackToItem(t)]))}>
                {cols.map((c) => <div key={c.id} className={`td ${c.cls}`}>{c.render(t, ctx, playingId === t.id)}</div>)}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ columns
export interface ColDef { id: string; label: string; width: string; cls: string; render: (t: Track, ctx: Ctx, playing: boolean) => React.ReactNode }
const NUMERIC = new Set(["year", "decade", "trackNo", "discNo", "duration", "sampleRate", "bitDepth", "bitrate", "channels", "fileSize", "playCount", "bpm", "key", "musicalKey", "energy", "lufs", "dr", "albumTracks", "albumMissing", "lastPlayed", "addedAt"]);
const SPECIAL: Record<string, Omit<ColDef, "id">> = {
  title: { label: "Title", width: "minmax(140px, 2.2fr)", cls: "c-title", render: (t, _c, p) => <>{p && <Icon name="play" size={12} />} {t.title}</> },
  artist: { label: "Artist", width: "minmax(90px, 1.4fr)", cls: "c-artist", render: (t) => t.artist },
  album: { label: "Album", width: "minmax(90px, 1.6fr)", cls: "c-album", render: (t) => t.album },
  format: {
    label: "Format", width: "120px", cls: "c-fmt", render: (t) => {
      const fake = t.verdict?.startsWith("FAKE") || t.verdict?.startsWith("Suspicious");
      return <><span className={`fmt ${isHires(t) ? "hires" : ""}`}>{formatOf(t)}</span>{fake && <span className="fmt warn" title={t.verdict ?? ""}>!</span>}</>;
    },
  },
  rating: { label: "Rating", width: "92px", cls: "c-rating", render: (t) => <Stars t={t} /> },
  duration: { label: "Time", width: "56px", cls: "c-num", render: (t) => fmtTime(t.duration) },
  key: { label: "Key", width: "50px", cls: "c-num", render: (t) => t.camelot ?? "" },
  playCount: { label: "Plays", width: "50px", cls: "c-num", render: (t) => t.playCount || "" },
  path: { label: "Path", width: "minmax(140px, 2fr)", cls: "c-path", render: (t) => t.path.split("?")[0] },
};
export function colDef(id: string): ColDef | null {
  const s = SPECIAL[id];
  if (s) return { id, ...s };
  const f = fieldById(id);
  if (!f) return null;
  const num = NUMERIC.has(id);
  const width = f.type === "date" ? "92px" : f.type === "bool" ? "64px" : num ? (["sampleRate", "lufs", "fileSize", "bitrate"].includes(id) ? "76px" : "54px") : f.virtual ? "minmax(80px, 1.1fr)" : "minmax(80px, 1.2fr)";
  return { id, label: f.label, width, cls: num || f.type === "bool" || f.type === "date" ? "c-num" : "c-text", render: (t, c) => formatValue(f, f.get(t, c)) };
}

function Stars({ t }: { t: Track }) {
  const [hover, setHover] = useState(0);
  const set = async (n: number) => {
    const r = t.rating === n ? 0 : n;
    await api.setRating(t.id, r);
    setState((s) => ({ tracks: s.tracks.map((x) => (x.id === t.id ? { ...x, rating: r } : x)) }));
  };
  const shown = hover || t.rating;
  return (
    <span className="stars" onMouseLeave={() => setHover(0)} onDoubleClick={(e) => e.stopPropagation()}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} className={n <= shown ? "on" : ""} onMouseEnter={() => setHover(n)} onClick={(e) => { e.stopPropagation(); set(n); }} aria-label={`${n} stars`}>★</button>
      ))}
    </span>
  );
}

export function sortTracks(l: Track[], sort: { key: string; dir: 1 | -1 }, ctx: Ctx): Track[] {
  const k = sort.key;
  if (k === "artist") {
    const v = (t: Track) => `${t.albumArtist || t.artist} ${t.album} ${String(t.discNo ?? 0).padStart(2, "0")}${String(t.trackNo ?? 0).padStart(3, "0")}`.toLowerCase();
    return l.map((t) => [v(t), t] as const).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0) * sort.dir).map((x) => x[1]);
  }
  if (k === "format") return [...l].sort((a, b) => (a.sampleRate * 100 + a.bitDepth - (b.sampleRate * 100 + b.bitDepth)) * sort.dir);
  const f = fieldById(k === "camelot" ? "key" : k);
  if (!f) return l;
  return l.map((t) => [f.get(t, ctx), t] as const).sort((a, b) => cmp(a[0], b[0]) * sort.dir).map((x) => x[1]);
}

function ColumnChooser({ onClose }: { onClose: () => void }) {
  const cols = usePrefs((p) => p.columns);
  const [dragId, setDragId] = useState<string | null>(null);
  usePrefs((p) => p.virtualTags);
  const fields = [...new Set(["title", "artist", "album", "format", "rating", ...allFields().map((f) => f.id)])];
  const label = (id: string) => colDef(id)?.label ?? id;
  const toggle = (id: string) => setPrefs({ columns: cols.includes(id) ? cols.filter((c) => c !== id) : [...cols, id] });
  const move = (id: string, d: number) => {
    const i = cols.indexOf(id), j = i + d;
    if (i < 0 || j < 0 || j >= cols.length) return;
    const n = [...cols]; [n[i], n[j]] = [n[j], n[i]]; setPrefs({ columns: n });
  };
  return (
    <div className="popover col-chooser" onMouseLeave={() => { if (!dragId) onClose(); }}>
      <div className="popover-head"><b>Columns</b><span className="muted small">drag to arrange</span><span className="spacer" /><button className="btn small" onClick={() => setPrefs({ columns: DEFAULT_COLUMNS })}>Reset</button></div>
      <div className="col-shown">
        {cols.map((id) => (
          <div key={id} className={`col-item on ${dragId === id ? "dragging" : ""}`} draggable
            onDragStart={(e) => { setDragId(id); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", id); }}
            onDragOver={(e) => { if (dragId) e.preventDefault(); }}
            onDrop={(e) => { e.preventDefault(); if (dragId && dragId !== id) { const n = cols.filter((c) => c !== dragId); n.splice(n.indexOf(id) + (cols.indexOf(dragId) < cols.indexOf(id) ? 1 : 0), 0, dragId); setPrefs({ columns: n }); } setDragId(null); }}
            onDragEnd={() => setDragId(null)}>
            <span className="drag-handle"><Icon name="drag" size={12} /></span>
            <input type="checkbox" checked onChange={() => toggle(id)} disabled={id === "title"} />
            <span>{label(id)}</span>
            <IconButton icon="up" title="Move left" size={12} onClick={() => move(id, -1)} />
            <IconButton icon="down" title="Move right" size={12} onClick={() => move(id, 1)} />
          </div>
        ))}
      </div>
      <div className="col-more">
        {fields.filter((id) => !cols.includes(id)).map((id) => (
          <label key={id} className="col-item"><input type="checkbox" checked={false} onChange={() => toggle(id)} /> <span>{label(id)}</span>{id.startsWith("v:") && <span className="muted small"> virtual</span>}</label>
        ))}
      </div>
    </div>
  );
}

function useVisible<T extends Element>(): [React.RefObject<T>, boolean] {
  const ref = useRef<T>(null);
  const [v, setV] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || v) return;
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { setV(true); io.disconnect(); } }, { rootMargin: "300px" });
    io.observe(el);
    return () => io.disconnect();
  }, [v]);
  return [ref, v];
}

export function AlbumCard({ a, onOpen, sub }: { a: AlbumInfo; onOpen: () => void; sub?: string }) {
  const [ref, vis] = useVisible<HTMLDivElement>();
  const cover = useCover(vis ? a.tracks[0]?.path : undefined);
  const items = () => a.tracks.map(trackToItem);
  return (
    <div ref={ref} className="album-card" onClick={onOpen} onDoubleClick={() => playItems(items())} onContextMenu={(e) => openMenu(e, albumMenu(a, onOpen))}
      tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter") onOpen(); }}>
      <div className="album-art">{cover ? <img src={cover} alt="" loading="lazy" /> : <Icon name="disc" size={42} />}
        <button className="album-play" onClick={(e) => { e.stopPropagation(); playItems(items()); }} aria-label={`Play ${a.album}`}><Icon name="play" size={18} /></button>
      </div>
      <div className="album-name" title={a.album}>{a.album || "Unknown album"}</div>
      <div className="album-artist">{sub ?? <>{a.artist}{a.year ? ` · ${a.year}` : ""}</>}</div>
    </div>
  );
}

function AlbumGrid({ albums, onOpen, sub }: { albums: AlbumInfo[]; onOpen: (a: AlbumInfo) => void; sub?: (a: AlbumInfo) => string }) {
  const [limit, setLimit] = useState(120);
  if (!albums.length) return <div className="empty-state small"><p className="muted">No albums here yet.</p></div>;
  return (
    <div className="album-grid" onScroll={(e) => {
      const el = e.target as HTMLDivElement;
      if (el.scrollTop + el.clientHeight > el.scrollHeight - 400) setLimit((l) => l + 120);
    }}>
      {albums.slice(0, limit).map((a) => <AlbumCard key={a.key} a={a} sub={sub?.(a)} onOpen={() => onOpen(a)} />)}
    </div>
  );
}

function AlbumGroups({ albums, field, onOpen }: { albums: AlbumInfo[]; field: string; onOpen: (a: AlbumInfo) => void }) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const groups = useMemo(() => {
    const m = new Map<string, AlbumInfo[]>();
    for (const a of albums) {
      const g = groupLabel(a, field);
      let l = m.get(g);
      if (!l) m.set(g, (l = []));
      l.push(a);
    }
    const numeric = ["addedYear", "year", "decade"].includes(field);
    const arr = [...m.entries()].sort((a, b) => (a[0] === "Unknown" ? 1 : b[0] === "Unknown" ? -1 : numeric ? b[0].localeCompare(a[0], undefined, { numeric: true }) : a[0].localeCompare(b[0])));
    for (const [, l] of arr) l.sort(field === "addedYear" ? (x, y) => y.added - x.added || byName(x, y) : byName);
    return arr;
  }, [albums, field]);
  const toggle = (set: Set<string>, k: string, f: (s: Set<string>) => void) => { const n = new Set(set); if (n.has(k)) n.delete(k); else n.add(k); f(n); };
  if (!groups.length) return <div className="empty-state small"><p className="muted">No albums here yet.</p></div>;
  return (
    <div className="album-groups">
      {groups.map(([g, l]) => {
        const open = !collapsed.has(g);
        const all = expanded.has(g);
        return (
          <section key={g} className="album-group">
            <header>
              <button className="ag-title" onClick={() => toggle(collapsed, g, setCollapsed)} aria-expanded={open}>
                <Icon name={open ? "down" : "right"} size={14} /> <b>{g}</b> <span className="muted">{l.length} album{l.length === 1 ? "" : "s"}</span>
              </button>
              <span className="spacer" />
              <button className="btn small" onClick={() => playItems(l.flatMap((a) => a.tracks).map(trackToItem))}><Icon name="play" size={12} /> Play</button>
              {l.length > 12 && open && <button className="btn small ghost" onClick={() => toggle(expanded, g, setExpanded)}>{all ? "Show less" : `Show all ${l.length}`}</button>}
            </header>
            {open && <div className="album-grid inline">{(all ? l : l.slice(0, 12)).map((a) => <AlbumCard key={a.key} a={a} onOpen={() => onOpen(a)} sub={field === "addedYear" ? `${a.artist} · added ${fmtAdded(a.added)}` : undefined} />)}</div>}
          </section>
        );
      })}
    </div>
  );
}

function AlbumHeader({ a, onArtist }: { a: AlbumInfo; onArtist: () => void }) {
  const cover = useCover(a.tracks[0]?.path);
  const items = a.tracks.map(trackToItem);
  const t0 = a.tracks[0];
  return (
    <div className="album-header" onContextMenu={(e) => openMenu(e, albumMenu(a))}>
      <div className="ah-art">{cover ? <img src={cover} alt="" /> : <Icon name="disc" size={56} />}</div>
      <div className="ah-info">
        <div className="ah-kind muted small">Album</div>
        <h2 className="ah-title">{a.album || "Unknown album"}</h2>
        <div className="ah-meta">
          <button className="link" onClick={onArtist}>{a.artist}</button>
          {a.year ? <span>· {a.year}</span> : null}
          <span>· {a.tracks.length} track{a.tracks.length === 1 ? "" : "s"}, {totalTime(a.tracks)}</span>
          {t0 && <span className={`fmt ${isHires(t0) ? "hires" : ""}`}>{formatOf(t0)}</span>}
          {a.added > 0 && <span className="muted">· added {fmtAdded(a.added)}</span>}
        </div>
        <div className="ah-actions">
          <button className="btn primary" onClick={() => playItems(items)}><Icon name="play" size={14} /> Play</button>
          <button className="btn" onClick={() => playItems([...items].sort(() => Math.random() - 0.5))}><Icon name="shuffle" size={14} /> Shuffle</button>
          <button className="btn" onClick={() => enqueue(items)}><Icon name="queue" size={14} /> Add to queue</button>
          <button className="btn" onClick={() => api.openFolder(a.tracks[0].path).catch((e) => toast(String(e)))}><Icon name="folder" size={14} /> Open folder</button>
          <button className="btn" onClick={() => setState({ selection: a.tracks.map((x) => x.id), view: "metadata" })}><Icon name="edit" size={14} /> Edit tags</button>
        </div>
      </div>
    </div>
  );
}

function ArtistView({ name, tracks, all, onAlbum }: { name: string; tracks: Track[]; all: Track[]; onAlbum: (key: string) => void }) {
  const lname = name.toLowerCase();
  const { own, appears, mine } = useMemo(() => {
    const mineT = all.filter((t) => albumArtistOf(t).toLowerCase() === lname || t.artist.toLowerCase() === lname);
    const shown = new Set(tracks.map((t) => t.id));
    const albums = buildAlbums(mineT.filter((t) => shown.has(t.id) || !tracks.length));
    const isOwn = (a: AlbumInfo) => a.artist.toLowerCase() === lname;
    const newest = (x: AlbumInfo, y: AlbumInfo) => (y.year ?? 0) - (x.year ?? 0) || x.album.localeCompare(y.album);
    return { own: albums.filter(isOwn).sort(newest), appears: albums.filter((a) => !isOwn(a)).sort(newest), mine: mineT };
  }, [all, tracks, lname]);
  const items = mine.map(trackToItem);
  return (
    <div className="artist-view">
      <div className="artist-head" onContextMenu={(e) => openMenu(e, artistMenu(name, mine))}>
        <span className="artist-initial big">{name.slice(0, 1).toUpperCase()}</span>
        <div className="ah-info">
          <div className="ah-kind muted small">Artist</div>
          <h2 className="ah-title">{name}</h2>
          <div className="ah-meta"><span>{own.length} album{own.length === 1 ? "" : "s"}</span>{appears.length > 0 && <span>· appears on {appears.length}</span>}<span>· {mine.length} tracks, {totalTime(mine)}</span></div>
          <div className="ah-actions">
            <button className="btn primary" onClick={() => playItems(items)}><Icon name="play" size={14} /> Play all</button>
            <button className="btn" onClick={() => playItems([...items].sort(() => Math.random() - 0.5))}><Icon name="shuffle" size={14} /> Shuffle</button>
            <button className="btn" onClick={() => api.openFolder(commonFolder(mine.map((t) => t.path)) + "\\").catch((e) => toast(String(e)))}><Icon name="folder" size={14} /> Open folder</button>
          </div>
        </div>
      </div>
      <div className="artist-scroll">
        {own.length > 0 && <><h3 className="sec-h">Albums</h3><div className="album-grid inline">{own.map((a) => <AlbumCard key={a.key} a={a} onOpen={() => onAlbum(a.key)} sub={`${a.year ?? "—"} · ${a.tracks.length} tracks`} />)}</div></>}
        {appears.length > 0 && <><h3 className="sec-h">Appears on</h3><div className="album-grid inline">{appears.map((a) => <AlbumCard key={a.key} a={a} onOpen={() => onAlbum(a.key)} />)}</div></>}
        {!own.length && !appears.length && <p className="muted">No albums match the search.</p>}
      </div>
    </div>
  );
}

function ArtistList({ tracks, onOpen }: { tracks: Track[]; onOpen: (a: string) => void }) {
  const artists = useMemo(() => {
    const m = new Map<string, { tracks: Track[]; albums: Set<string> }>();
    for (const t of tracks) {
      const a = albumArtistOf(t);
      let e = m.get(a);
      if (!e) m.set(a, (e = { tracks: [], albums: new Set() }));
      e.tracks.push(t);
      e.albums.add(albumKeyOf(t));
    }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [tracks]);
  const [limit, setLimit] = useState(300);
  return (
    <div className="artist-list" onScroll={(e) => {
      const el = e.target as HTMLDivElement;
      if (el.scrollTop + el.clientHeight > el.scrollHeight - 400) setLimit((l) => l + 300);
    }}>
      {artists.slice(0, limit).map(([a, e]) => (
        <button key={a} className="artist-row" onClick={() => onOpen(a)} onContextMenu={(ev) => openMenu(ev, artistMenu(a, e.tracks, () => onOpen(a)))}>
          <span className="artist-initial">{a.slice(0, 1).toUpperCase()}</span>
          <span className="artist-name">{a}</span>
          <span className="muted">{e.albums.size} album{e.albums.size === 1 ? "" : "s"} · {e.tracks.length} tracks</span>
          <Icon name="right" size={14} className="muted" />
        </button>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ folder tree
interface Dir { name: string; path: string; dirs: Map<string, Dir>; tracks: Track[]; count: number }
const realPath = (p: string) => p.split("?")[0];
function buildTree(tracks: Track[], roots: string[]): Dir[] {
  const top: Dir[] = [];
  const norm = (p: string) => p.replace(/\//g, "\\").replace(/\\+$/, "");
  const rootList = roots.map(norm).sort((a, b) => b.length - a.length);
  const byRoot = new Map<string, Dir>();
  const other: Dir = { name: "Other locations", path: "", dirs: new Map(), tracks: [], count: 0 };
  for (const t of tracks) {
    const file = norm(realPath(t.path));
    const dir = file.slice(0, file.lastIndexOf("\\"));
    const root = rootList.find((r) => dir === r || dir.startsWith(r + "\\"));
    let node: Dir;
    let rel: string[];
    if (root) {
      node = byRoot.get(root) ?? { name: root, path: root, dirs: new Map(), tracks: [], count: 0 };
      byRoot.set(root, node);
      rel = dir.slice(root.length).split("\\").filter(Boolean);
    } else {
      node = other;
      rel = dir.split("\\").filter(Boolean);
    }
    node.count++;
    let path = node.path;
    for (const part of rel) {
      path = path ? path + "\\" + part : part;
      let next = node.dirs.get(part);
      if (!next) { next = { name: part, path, dirs: new Map(), tracks: [], count: 0 }; node.dirs.set(part, next); }
      next.count++;
      node = next;
    }
    node.tracks.push(t);
  }
  for (const r of rootList) { const d = byRoot.get(r); if (d) top.push(d); }
  if (other.count) top.push(other);
  return top;
}
function collect(d: Dir): Track[] {
  const sortT = (a: Track, b: Track) => (a.discNo ?? 0) - (b.discNo ?? 0) || (a.trackNo ?? 0) - (b.trackNo ?? 0) || a.path.localeCompare(b.path);
  return [...[...d.tracks].sort(sortT), ...[...d.dirs.values()].sort((a, b) => a.name.localeCompare(b.name)).flatMap(collect)];
}
function TreeNode({ d, depth, open, toggle }: { d: Dir; depth: number; open: Set<string>; toggle: (p: string) => void }) {
  const key = d.path || d.name;
  const isOpen = open.has(key);
  const kids = [...d.dirs.values()].sort((a, b) => a.name.localeCompare(b.name));
  const files = [...d.tracks].sort((a, b) => (a.trackNo ?? 0) - (b.trackNo ?? 0) || a.path.localeCompare(b.path));
  return (
    <>
      <div className="ftree-row" style={{ paddingLeft: 6 + depth * 16 }} onClick={() => toggle(key)} onDoubleClick={() => playItems(collect(d).map(trackToItem))}>
        <span className="ftree-tw"><Icon name={isOpen ? "down" : "right"} size={12} /></span>
        <Icon name="folder" size={15} />
        <span className="ftree-name" title={d.path}>{d.name}</span>
        <span className="ftree-actions" onClick={(e) => e.stopPropagation()}>
          <button className="btn small" onClick={() => playItems(collect(d).map(trackToItem))}>Play</button>
          <button className="btn small" onClick={() => { enqueue(collect(d).map(trackToItem)); toast(`Queued ${d.count} tracks`); }}>Queue</button>
          {d.path && <button className="btn small" onClick={() => api.revealInExplorer(d.path)}>Open</button>}
        </span>
        <span className="ftree-count">{d.count}</span>
      </div>
      {isOpen && kids.map((k) => <TreeNode key={k.path} d={k} depth={depth + 1} open={open} toggle={toggle} />)}
      {isOpen && files.map((t) => (
        <div key={t.id} className="ftree-row ftree-track" style={{ paddingLeft: 26 + (depth + 1) * 16 }} onDoubleClick={() => playItems(files.map(trackToItem), files.indexOf(t))} title={t.path}>
          <Icon name="disc" size={13} />
          <span className="ftree-name">{t.trackNo ? `${String(t.trackNo).padStart(2, "0")}. ` : ""}{t.title}{t.artist ? ` — ${t.artist}` : ""}</span>
          <span className="ftree-count">{fmtTime(t.duration)}</span>
        </div>
      ))}
    </>
  );
}
function FolderTree({ roots }: { roots: string[] }) {
  const tracks = useStore((s) => s.tracks);
  const tree = useMemo(() => buildTree(tracks, roots), [tracks, roots]);
  const [open, setOpen] = useState<Set<string>>(() => new Set(roots));
  const toggle = (p: string) => setOpen((o) => { const n = new Set(o); if (n.has(p)) n.delete(p); else n.add(p); return n; });
  return (
    <Panel title="Browse by folder" actions={<span className="muted small">double-click a folder or song to play</span>}>
      {tree.length === 0 ? <p className="muted">No tracks yet.</p> : <div className="ftree">{tree.map((d) => <TreeNode key={d.path || d.name} d={d} depth={0} open={open} toggle={toggle} />)}</div>}
    </Panel>
  );
}

function Folders() {
  const [folders, setFolders] = useState<string[]>([]);
  const reload = () => api.libraryFolders().then(setFolders);
  useEffect(() => {
    reload();
  }, []);
  return (
    <>
    <Panel title="Watched folders" actions={<button className="btn" onClick={async () => {
      const d = await open({ directory: true, title: "Add music folder" });
      if (typeof d === "string") { await api.libraryAddFolder(d); reload(); }
    }}>Add folder</button>}>
      {folders.length === 0 && <p className="muted">No folders yet.</p>}
      {folders.map((f) => (
        <div key={f} className="folder-row">
          <Icon name="folder" size={16} /> <span>{f}</span>
          <button className="btn small" onClick={() => api.revealInExplorer(f)}>Open</button>
          <button className="btn small danger" onClick={async () => { await api.libraryRemoveFolder(f); reload(); }}>Remove</button>
        </div>
      ))}
    </Panel>
    <FolderTree roots={folders} />
    </>
  );
}

// ------------------------------------------------------------------ Queue
export function Queue() {
  const queue = useStore((s) => s.queue);
  const qi = useStore((s) => s.queueIndex);
  const [drag, setDrag] = useState<number | null>(null);
  const move = (from: number, to: number) => {
    snapshotQueue("moved a song");
    const q = [...queue];
    const [it] = q.splice(from, 1);
    q.splice(to, 0, it);
    let idx = qi;
    if (from === qi) idx = to;
    else if (from < qi && to >= qi) idx--;
    else if (from > qi && to <= qi) idx++;
    setState({ queue: q, queueIndex: idx });
  };
  const remove = (i: number) => {
    snapshotQueue(`removed “${queue[i].title}”`);
    const q = queue.filter((_, k) => k !== i);
    setState({ queue: q, queueIndex: i < qi ? qi - 1 : i === qi ? Math.min(qi, q.length - 1) : qi });
  };
  const saveAs = async () => {
    const name = prompt("Playlist name", `Queue ${new Date().toLocaleDateString()}`);
    if (!name) return;
    const id = await api.playlistCreate(name);
    await api.playlistSetItems(id, queue);
    toast(`Saved playlist “${name}”`);
  };
  const total = queue.reduce((s, q) => s + (q.duration ?? 0), 0);
  return (
    <div className="view">
      <div className="toolbar">
        <h2 className="view-title">Queue <span className="muted">· {queue.length} items · {fmtTime(total)}</span></h2>
        <button className="btn" onClick={saveAs} disabled={!queue.length}>Save as playlist</button>
        <button className="btn" onClick={undoQueue} disabled={!canUndoQueue()} title="Undo the last queue change (Ctrl+Z)">Undo</button>
        <button className="btn danger" disabled={!queue.length} onClick={() => { snapshotQueue("cleared the queue"); setState({ queue: [], queueIndex: -1 }); toast("Queue cleared. Ctrl+Z brings it back"); }}>Clear</button>
      </div>
      <div className="queue-list" onDragOver={(e) => e.preventDefault()} onDrop={(e) => {
        const raw = e.dataTransfer.getData("application/x-wa-items");
        if (raw && drag === null) enqueue(JSON.parse(raw));
      }}>
        {queue.map((it, i) => (
          <div key={i} className={`queue-row ${i === qi ? "current" : ""} ${i < qi ? "played" : ""}`} draggable
            onDragStart={() => setDrag(i)} onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.stopPropagation(); if (drag !== null && drag !== i) move(drag, i); setDrag(null); }}
            onDoubleClick={() => playIndex(i)}>
            <span className="grip"><Icon name="drag" size={14} /></span>
            <span className="qi-n">{i === qi ? <Icon name="play" size={12} /> : i + 1}</span>
            <span className={`src-badge ${it.kind}`}>{it.kind === "youtube" ? serviceById(itemService(it)).short.toUpperCase() : "LOCAL"}</span>
            <span className="qi-title">{it.title}</span>
            <span className="qi-artist">{it.artist}</span>
            <span className="qi-time">{it.duration ? fmtTime(it.duration) : ""}</span>
            <IconButton icon="close" title="Remove" size={14} onClick={() => remove(i)} />
          </div>
        ))}
        {!queue.length && <p className="muted pad">Queue is empty. Double-click tracks in the library or add songs from the Streaming tab.</p>}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ Playlists (static + smart, tabbed)
type PlTab = { kind: "static"; id: number } | { kind: "smart"; id: string };
const tabKey = (t: PlTab) => `${t.kind}:${t.id}`;
// keep open tabs while switching views
let openTabsMem: PlTab[] = [];
let activeMem: string | null = null;

export function Playlists() {
  const [pls, setPls] = useState<Playlist[]>([]);
  const smart = usePrefs((p) => p.smartPlaylists);
  const tabbed = usePrefs((p) => p.layout.tabbedPlaylists);
  const vts = usePrefs((p) => p.virtualTags);
  const tracks = useStore((s) => s.tracks);
  const ctx = useMemo(() => buildCtx(tracks), [tracks, vts]);
  const [tabs, setTabsRaw] = useState<PlTab[]>(openTabsMem);
  const [active, setActiveRaw] = useState<string | null>(activeMem);
  const setTabs = (t: PlTab[]) => { openTabsMem = t; setTabsRaw(t); };
  const setActive = (k: string | null) => { activeMem = k; setActiveRaw(k); };
  const reload = () => api.playlists().then(setPls);
  useEffect(() => {
    reload();
  }, []);
  // drop tabs whose playlist was deleted
  const valid = tabs.filter((t) => (t.kind === "static" ? pls.some((p) => p.id === t.id) || !pls.length : smart.some((s) => s.id === t.id)));
  const openTab = (t: PlTab) => {
    const k = tabKey(t);
    if (!tabbed) setTabs([t]);
    else if (!valid.some((x) => tabKey(x) === k)) setTabs([...valid, t]);
    setActive(k);
  };
  const closeTab = (k: string) => {
    const i = valid.findIndex((t) => tabKey(t) === k);
    const n = valid.filter((t) => tabKey(t) !== k);
    setTabs(n);
    if (active === k) setActive(n.length ? tabKey(n[Math.max(0, i - 1)]) : null);
  };
  const cur = valid.find((t) => tabKey(t) === active) ?? null;
  const smartCount = (sp: SmartPlaylist) => evaluateSmart(sp, tracks, ctx).length;
  const tabLabel = (t: PlTab) => (t.kind === "static" ? pls.find((p) => p.id === t.id)?.name : smart.find((s) => s.id === t.id)?.name) ?? "…";

  return (
    <div className="view playlists">
      <div className="pl-side">
        <button className="btn primary" onClick={async () => {
          const name = prompt("New playlist name");
          if (name) { const id = await api.playlistCreate(name); await reload(); openTab({ kind: "static", id }); }
        }}><Icon name="plus" size={14} /> New playlist</button>
        <button className="btn" onClick={() => { const sp = newSmart(); setPrefs((p) => ({ smartPlaylists: [...p.smartPlaylists, sp] })); openTab({ kind: "smart", id: sp.id }); }}>
          <Icon name="bolt" size={14} /> New smart playlist
        </button>
        <div className="pl-section">Smart playlists</div>
        {smart.map((sp) => (
          <button key={sp.id} className={`pl-row ${active === "smart:" + sp.id ? "on" : ""}`} onClick={() => openTab({ kind: "smart", id: sp.id })}>
            <Icon name="bolt" size={16} /> <span>{sp.name}</span> <span className="muted">{smartCount(sp)}</span>
          </button>
        ))}
        <div className="pl-section">Playlists</div>
        {pls.map((p) => (
          <button key={p.id} className={`pl-row ${active === "static:" + p.id ? "on" : ""}`} onClick={() => openTab({ kind: "static", id: p.id })}>
            <Icon name="playlists" size={16} /> <span>{p.name}</span> <span className="muted">{p.count}</span>
          </button>
        ))}
      </div>
      <div className="pl-main">
        {tabbed && valid.length > 0 && (
          <div className="pl-tabs" role="tablist">
            {valid.map((t) => {
              const k = tabKey(t);
              return (
                <div key={k} role="tab" aria-selected={k === active} className={`pl-tab ${k === active ? "on" : ""}`} onClick={() => setActive(k)}
                  onAuxClick={(e) => { if (e.button === 1) closeTab(k); }}>
                  <Icon name={t.kind === "smart" ? "bolt" : "playlists"} size={13} />
                  <span>{tabLabel(t)}</span>
                  <button className="pl-tab-x" onClick={(e) => { e.stopPropagation(); closeTab(k); }} aria-label="Close tab">×</button>
                </div>
              );
            })}
          </div>
        )}
        {cur?.kind === "static" ? (
          <StaticPlaylist key={tabKey(cur)} pl={pls.find((p) => p.id === cur.id)} reload={reload} onDeleted={() => closeTab(tabKey(cur))} />
        ) : cur?.kind === "smart" && smart.find((s) => s.id === cur.id) ? (
          <SmartPlaylistView key={tabKey(cur)} sp={smart.find((s) => s.id === cur.id)!} ctx={ctx} reloadStatic={reload} onDeleted={() => closeTab(tabKey(cur))} />
        ) : (
          <p className="muted pad">Select a playlist. Playlists can mix local files and streaming tracks. Smart playlists update themselves from rules (for example: rating ≥ 4, played fewer than 3 times, FLAC).</p>
        )}
      </div>
    </div>
  );
}

function StaticPlaylist({ pl, reload, onDeleted }: { pl?: Playlist; reload: () => void; onDeleted: () => void }) {
  const [items, setItems] = useState<QueueItem[]>([]);
  useEffect(() => {
    if (pl) api.playlistItems(pl.id).then(setItems);
  }, [pl?.id]);
  if (!pl) return <p className="muted pad">Loading…</p>;
  return (
    <Panel title={pl.name} actions={<>
      <button className="btn" onClick={() => playItems(items)}><Icon name="play" size={14} /> Play</button>
      <button className="btn" onClick={() => enqueue(items)}>Enqueue</button>
      <button className="btn" onClick={async () => { const n = prompt("Rename playlist", pl.name); if (n) { await api.playlistRename(pl.id, n); reload(); } }}>Rename</button>
      <button className="btn danger" onClick={async () => { if (confirm(`Delete playlist “${pl.name}”?`)) { await api.playlistDelete(pl.id); onDeleted(); reload(); } }}>Delete</button>
    </>}>
      {items.map((it, i) => (
        <div key={i} className="queue-row" onDoubleClick={() => playItems(items, i)}>
          <span className="qi-n">{i + 1}</span>
          <span className={`src-badge ${it.kind}`}>{it.kind === "youtube" ? serviceById(itemService(it)).short.toUpperCase() : "LOCAL"}</span>
          <span className="qi-title">{it.title}</span>
          <span className="qi-artist">{it.artist}</span>
          <IconButton icon="close" title="Remove from playlist" size={14} onClick={async () => {
            const n = items.filter((_, k) => k !== i);
            await api.playlistSetItems(pl.id, n);
            setItems(n);
            reload();
          }} />
        </div>
      ))}
      {!items.length && <p className="muted">Empty playlist. Select tracks in the library and choose “Add to playlist”.</p>}
    </Panel>
  );
}

function SmartPlaylistView({ sp, ctx, reloadStatic, onDeleted }: { sp: SmartPlaylist; ctx: Ctx; reloadStatic: () => void; onDeleted: () => void }) {
  const tracks = useStore((s) => s.tracks);
  const [editing, setEditing] = useState(sp.cond.rules.length <= 1 && sp.name === "New smart playlist");
  const list = useMemo(() => evaluateSmart(sp, tracks, ctx), [sp, tracks, ctx]);
  const update = (p: Partial<SmartPlaylist>) => setPrefs((x) => ({ smartPlaylists: x.smartPlaylists.map((s) => (s.id === sp.id ? { ...s, ...p } : s)) }));
  const total = list.reduce((s, t) => s + t.duration, 0);
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null);
  const shown = sort ? sortTracks(list, sort, ctx) : list;
  return (
    <div className="smart-pl">
      <Panel title={<span className="smart-title"><Icon name="bolt" size={16} /> <input value={sp.name} onChange={(e) => update({ name: e.target.value })} aria-label="Smart playlist name" /></span>} actions={<>
        <button className="btn primary" onClick={() => playItems(list.map(trackToItem))} disabled={!list.length}><Icon name="play" size={14} /> Play</button>
        <button className="btn" onClick={() => enqueue(list.map(trackToItem))} disabled={!list.length}>Enqueue</button>
        <button className={`btn ${editing ? "on" : ""}`} onClick={() => setEditing(!editing)}><Icon name="edit" size={14} /> {editing ? "Done" : "Edit rules"}</button>
        <button className="btn" title="Save the current result as a normal playlist" onClick={async () => {
          const id = await api.playlistCreate(`${sp.name} (snapshot)`);
          await api.playlistSetItems(id, list.map(trackToItem));
          reloadStatic();
          toast("Saved as a normal playlist");
        }}>Snapshot</button>
        <button className="btn danger" onClick={() => { if (confirm(`Delete smart playlist “${sp.name}”?`)) { onDeleted(); setPrefs((x) => ({ smartPlaylists: x.smartPlaylists.filter((s) => s.id !== sp.id) })); } }}>Delete</button>
      </>}>
        {editing ? (
          <>
            <GroupEditor g={sp.cond} onChange={(cond) => update({ cond })} />
            <div className="smart-opts">
              <span>Sort by</span>
              <FieldSelect value={sp.sort} onChange={(v) => update({ sort: v })} includeRandom />
              {sp.sort !== "random" && (
                <select className="btn" value={sp.dir} onChange={(e) => update({ dir: +e.target.value as 1 | -1 })}>
                  <option value={1}>ascending</option><option value={-1}>descending</option>
                </select>
              )}
              <span>Limit to</span>
              <input type="number" min={0} value={sp.limit} onChange={(e) => update({ limit: Math.max(0, +e.target.value || 0) })} className="rule-val small" />
              <select className="btn" value={sp.limitBy} onChange={(e) => update({ limitBy: e.target.value as SmartPlaylist["limitBy"] })}>
                <option value="tracks">tracks</option><option value="minutes">minutes</option>
              </select>
              <span className="muted small">(0 = no limit)</span>
            </div>
          </>
        ) : (
          <p className="muted small smart-desc">{describe(sp.cond) || "All tracks"}{sp.limit ? ` · first ${sp.limit} ${sp.limitBy}` : ""}</p>
        )}
        <p className="muted small">{list.length} tracks · {fmtTime(total)} · updates automatically as your library changes</p>
      </Panel>
      <TrackTable list={shown} sel={sel} setSel={setSel} sort={sort ?? { key: "", dir: 1 }} setSort={setSort}
        onPlay={(t) => { const items = shown.map(trackToItem); playItems(items, Math.max(0, shown.indexOf(t))); }} ctx={ctx} />
    </div>
  );
}

export { useCover };
