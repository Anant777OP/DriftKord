// Library (tracks / albums / artists / folders), Queue and Playlists.
import { open } from "@tauri-apps/plugin-dialog";
import { itemService, serviceById } from "../streaming";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { api, fmtRate, fmtTime, Playlist, QueueItem, Track, trackToItem } from "../api";
import { Icon, IconButton, Panel, Segmented } from "../controls";
import { enqueue, playIndex, playItems } from "../player";
import { shuffleAll, startRadio } from "../autoplay";
import { getState, setState, toast, useStore } from "../store";
import {
  allFields, buildCtx, cmp, colorFor, Ctx, DEFAULT_COLUMNS, fieldById, formatValue, inInbox, isHires, setPrefs, usePrefs,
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

export function Library() {
  const allTracks = useStore((s) => s.tracks);
  const inbox = usePrefs((p) => p.inboxFolders);
  const vts = usePrefs((p) => p.virtualTags);
  const tracks = useMemo(() => (inbox.length ? allTracks.filter((t) => !inInbox(t, inbox)) : allTracks), [allTracks, inbox]);
  const inboxCount = allTracks.length - tracks.length;
  const scan = useStore((s) => s.scan);
  const analysis = useStore((s) => s.analysis);
  const [tab, setTab] = useState<"tracks" | "albums" | "artists" | "folders" | "inbox">("tracks");
  const [colsOpen, setColsOpen] = useState(false);
  const ctx = useMemo(() => buildCtx(allTracks), [allTracks, vts]);
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "artist", dir: 1 });
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [filter, setFilter] = useState<{ album?: string; artist?: string } | null>(null);

  const list = useMemo(() => {
    let l = tracks.filter((t) => matches(t, q));
    if (filter?.album) l = l.filter((t) => t.album === filter.album);
    if (filter?.artist) l = l.filter((t) => t.artist === filter.artist || t.albumArtist === filter.artist);
    return sortTracks(l, sort, ctx);
  }, [tracks, q, sort, filter, ctx]);

  const selected = list.filter((t) => sel.has(t.id));
  const playSel = (start?: Track) => {
    const items = (selected.length > 1 ? selected : list).map(trackToItem);
    const idx = start ? items.findIndex((i) => i.trackId === start.id) : 0;
    playItems(items, Math.max(0, idx));
  };

  const addFolder = async () => {
    const dir = await open({ directory: true, multiple: false, title: "Add music folder" });
    if (typeof dir === "string") {
      await api.libraryAddFolder(dir);
      toast("Scanning folder…");
    }
  };

  return (
    <div className="library view">
      <div className="toolbar">
        <Segmented value={tab} onChange={(v) => { setTab(v); setFilter(null); }} options={[
          { value: "tracks", label: `Tracks (${tracks.length})` }, { value: "albums", label: "Albums" },
          { value: "artists", label: "Artists" }, { value: "folders", label: "Folders" },
          { value: "inbox", label: inboxCount ? `Inbox (${inboxCount})` : "Inbox" },
        ]} />
        <div className="search">
          <Icon name="search" size={16} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search title, artist, album, key, format…" />
        </div>
        <button className="btn primary" onClick={shuffleAll} disabled={!tracks.length}><Icon name="shuffle" size={16} /> Shuffle all</button>
        <button className="btn" onClick={addFolder}><Icon name="folder" size={16} /> Add folder</button>
        <button className="btn" onClick={() => api.libraryRescan().then(() => toast("Rescanning…"))}><Icon name="refresh" size={16} /> Rescan</button>
        <div className="pop-anchor">
          <button className={`btn ${colsOpen ? "on" : ""}`} onClick={() => setColsOpen(!colsOpen)} title="Choose columns"><Icon name="columns" size={16} /> Columns</button>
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
      {filter && (
        <div className="filter-chip">
          {filter.album ? `Album: ${filter.album}` : `Artist: ${filter.artist}`}
          <button onClick={() => setFilter(null)} aria-label="Clear filter">×</button>
        </div>
      )}
      {tab === "inbox" ? (
        <InboxView />
      ) : tab === "tracks" || filter ? (
        <>
          {selected.length > 0 && <SelectionBar tracks={selected} clear={() => setSel(new Set())} />}
          <TrackTable list={list} sel={sel} setSel={setSel} sort={sort} setSort={setSort} onPlay={playSel} ctx={ctx} />
        </>
      ) : tab === "albums" ? (
        <AlbumGrid tracks={tracks.filter((t) => matches(t, q))} onOpen={(album) => setFilter({ album })} />
      ) : tab === "artists" ? (
        <ArtistList tracks={tracks.filter((t) => matches(t, q))} onOpen={(artist) => setFilter({ artist })} />
      ) : (
        <Folders />
      )}
      {tracks.length === 0 && tab !== "folders" && tab !== "inbox" && (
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
  const head = (k: SortKey, label: string, cls = "") => (
    <div className={`th ${cls} ${sort.key === k ? "sorted" : ""}`} onClick={() => setSort({ key: k, dir: sort.key === k ? (sort.dir === 1 ? -1 : 1) : 1 })}>
      {label}{sort.key === k ? (sort.dir === 1 ? " ▲" : " ▼") : ""}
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
    <div className="popover col-chooser" onMouseLeave={onClose}>
      <div className="popover-head"><b>Columns</b><span className="spacer" /><button className="btn small" onClick={() => setPrefs({ columns: DEFAULT_COLUMNS })}>Reset</button></div>
      <div className="col-shown">
        {cols.map((id) => (
          <div key={id} className="col-item on">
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

function AlbumCard({ album, tracks, onOpen }: { album: string; tracks: Track[]; onOpen: () => void }) {
  const cover = useCover(tracks[0]?.path);
  const t0 = tracks[0];
  return (
    <div className="album-card" onClick={onOpen} onDoubleClick={() => playItems(tracks.map(trackToItem))}>
      <div className="album-art">{cover ? <img src={cover} alt="" loading="lazy" /> : <Icon name="disc" size={42} />}
        <button className="album-play" onClick={(e) => { e.stopPropagation(); playItems(tracks.map(trackToItem)); }} aria-label={`Play ${album}`}><Icon name="play" size={18} /></button>
      </div>
      <div className="album-name">{album || "Unknown album"}</div>
      <div className="album-artist">{t0?.albumArtist || t0?.artist} {t0?.year ? `· ${t0.year}` : ""}</div>
    </div>
  );
}

function AlbumGrid({ tracks, onOpen }: { tracks: Track[]; onOpen: (album: string) => void }) {
  const albums = useMemo(() => {
    const m = new Map<string, Track[]>();
    for (const t of tracks) {
      const k = `${t.albumArtist}\u0000${t.album}`;
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(t);
    }
    return [...m.entries()].map(([k, ts]) => ({ key: k, album: ts[0].album, tracks: ts.sort((a, b) => (a.discNo ?? 0) - (b.discNo ?? 0) || (a.trackNo ?? 0) - (b.trackNo ?? 0)) }))
      .sort((a, b) => a.key.localeCompare(b.key));
  }, [tracks]);
  const [limit, setLimit] = useState(120);
  return (
    <div className="album-grid" onScroll={(e) => {
      const el = e.target as HTMLDivElement;
      if (el.scrollTop + el.clientHeight > el.scrollHeight - 400) setLimit((l) => l + 120);
    }}>
      {albums.slice(0, limit).map((a) => <AlbumCard key={a.key} album={a.album} tracks={a.tracks} onOpen={() => onOpen(a.album)} />)}
    </div>
  );
}

function ArtistList({ tracks, onOpen }: { tracks: Track[]; onOpen: (a: string) => void }) {
  const artists = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of tracks) {
      const a = t.albumArtist || t.artist || "Unknown artist";
      m.set(a, (m.get(a) ?? 0) + 1);
    }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [tracks]);
  return (
    <div className="artist-list">
      {artists.map(([a, n]) => (
        <button key={a} className="artist-row" onClick={() => onOpen(a)}>
          <span className="artist-initial">{a.slice(0, 1).toUpperCase()}</span>
          <span className="artist-name">{a}</span>
          <span className="muted">{n} tracks</span>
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
        <button className="btn danger" onClick={() => setState({ queue: [], queueIndex: -1 })}>Clear</button>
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
