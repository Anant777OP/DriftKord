// Quick search (Ctrl+K): songs, albums, artists, playlists, pages, sound scenes, themes and actions
// from one box. Also the keyboard shortcut sheet (?).
import { useEffect, useMemo, useRef, useState } from "react";
import { api, Playlist, Track, trackToItem } from "../api";
import { playSmartMix, setAutoPlay, setSleep, shuffleAll, SMART_MIXES, startRadio, toggleFavorite } from "../autoplay";
import { Icon } from "../controls";
import { addBookmark, canUndoQueue, undoQueue } from "../history";
import { NAV } from "../nav";
import { enqueue, next, playItems, prev, rescanLibrary, toggleHud, togglePlay, updateDsp } from "../player";
import { applyScene, getScenes } from "../scenes";
import { getState, setState, useStore } from "../store";
import { THEMES } from "../themes";
import { addMusicFolder } from "./Home";
import { albumArtistOf, albumKeyOf, goLibrary } from "./Library";

export function openQuick(q: "search" | "keys" | null) { setState({ quick: q }); }

interface Hit { id: string; group: string; icon: string; title: string; sub?: string; run: () => void; add?: () => void; hint?: string }

function actions(): Hit[] {
  const s = getState();
  const a = (id: string, icon: string, title: string, run: () => void, hint?: string): Hit => ({ id: "a:" + id, group: "Actions", icon, title, run, hint });
  const it = s.queue[s.queueIndex];
  const track = it?.trackId ? s.tracks.find((t) => t.id === it.trackId) : undefined;
  return [
    a("play", "play", "Play or pause", togglePlay, "Space"),
    a("next", "next", "Next song", next, "Ctrl →"),
    a("prev", "prev", "Previous song", () => { prev(); }, "Ctrl ←"),
    a("shuffle", "shuffle", "Shuffle all songs", shuffleAll),
    ...SMART_MIXES.map((m) => a("mix-" + m.id, "shuffle", `Play mix: ${m.name}`, () => playSmartMix(m.id))),
    ...(track ? [a("fav", "heart", track.rating >= 4 ? "Remove this song from favourites" : "Add this song to favourites", () => { toggleFavorite(track.id); }), a("radio", "infinity", "Start radio from this song", () => startRadio(track))] : []),
    a("endless", "infinity", s.autoPlay.enabled ? "Turn off endless Auto-Play" : "Turn on endless Auto-Play", () => setAutoPlay({ enabled: !s.autoPlay.enabled })),
    a("lab", "eq", s.dsp.enhance.on ? "Turn Sound Lab off" : "Turn Sound Lab on", () => updateDsp({ enhance: { ...s.dsp.enhance, on: !s.dsp.enhance.on } })),
    a("bookmark", "star", "Bookmark this moment", addBookmark, "B"),
    ...(canUndoQueue() ? [a("undo", "reset", "Undo the last queue change", undoQueue, "Ctrl Z")] : []),
    ...[15, 30, 45, 60].map((m) => a("sleep" + m, "moon", `Sleep timer: ${m} minutes`, () => setSleep(m))),
    a("sleepeot", "moon", "Stop after this song", () => setSleep("eot")),
    ...(s.sleep.endsAt || s.sleep.endOfTrack ? [a("sleepoff", "moon", "Turn the sleep timer off", () => setSleep(null))] : []),
    a("cinema", "cinema", "Cinema mode", () => setState({ cinema: true }), "C"),
    a("theater", "theater", "Theater mode", () => window.dispatchEvent(new Event("dk-theater")), "T"),
    a("mini", "hud", "Mini player", () => toggleHud()),
    a("folder", "folder", "Add a music folder", addMusicFolder),
    a("rescan", "refresh", "Rescan library", () => { rescanLibrary(); }),
    a("keys", "layout", "Keyboard shortcuts", () => openQuick("keys"), "?"),
  ];
}

let index: { tracks: Track[]; hay: string[] } | null = null;
function songIndex(tracks: Track[]) {
  if (index?.tracks !== tracks) index = { tracks, hay: tracks.map((t) => `${t.title} ${t.artist} ${t.album} ${t.albumArtist}`.toLowerCase()) };
  return index;
}

function search(raw: string, playlists: Playlist[]): Hit[] {
  const q = raw.trim().toLowerCase();
  const pages: Hit[] = NAV.map((n) => ({ id: "p:" + n.id, group: "Pages", icon: n.icon, title: n.label, sub: n.group, run: () => setState({ view: n.id }) }));
  if (!q) return [...pages.filter((p) => ["p:library", "p:queue", "p:lab", "p:youtube", "p:stats"].includes(p.id)), ...actions().slice(0, 6)];
  const words = q.split(/\s+/);
  const has = (t: string) => { const l = t.toLowerCase(); return words.every((w) => l.includes(w)); };
  const rank = (t: string) => { const l = t.toLowerCase(); return l === q ? 0 : l.startsWith(q) ? 1 : l.includes(" " + q) ? 2 : l.includes(q) ? 3 : 4; };
  const best = <T,>(l: T[], f: (x: T) => string, n: number) => l.map((x) => ({ x, r: rank(f(x)) })).sort((a, b) => a.r - b.r).slice(0, n).map((y) => y.x);
  const { tracks, hay } = songIndex(getState().tracks);
  const found = tracks.filter((_, i) => words.every((w) => hay[i].includes(w)));
  const albums = new Map<string, Track>(), artists = new Map<string, number>();
  for (const t of tracks) {
    if (t.album && has(`${t.album} ${albumArtistOf(t)}`) && words.some((w) => t.album.toLowerCase().includes(w))) { const k = albumKeyOf(t); if (!albums.has(k)) albums.set(k, t); }
    const n = albumArtistOf(t);
    if (has(n)) artists.set(n, (artists.get(n) ?? 0) + 1);
  }
  const songs: Hit[] = best(found, (t) => t.title, 8).map((t) => ({ id: "s:" + t.id, group: "Songs", icon: "play", title: t.title, sub: `${t.artist}${t.album ? " · " + t.album : ""}`, run: () => playItems([trackToItem(t)]), add: () => enqueue([trackToItem(t)], true) }));
  const groups: Hit[][] = [
    songs,
    best([...artists], (x) => x[0], 4).map(([n, c]) => ({ id: "r:" + n, group: "Artists", icon: "person", title: n, sub: `${c} songs`, run: () => goLibrary({ artist: n }) })),
    best([...albums], (x) => x[1].album, 4).map(([k, t]) => ({ id: "l:" + k, group: "Albums", icon: "disc", title: t.album, sub: albumArtistOf(t), run: () => goLibrary({ album: k }) })),
    playlists.filter((p) => has(p.name)).slice(0, 4).map((p) => ({ id: "y:" + p.id, group: "Playlists", icon: "playlists", title: p.name, sub: `${p.count} songs`, run: () => { api.playlistItems(p.id).then((i) => i.length && playItems(i)); }, add: () => { api.playlistItems(p.id).then((i) => i.length && enqueue(i, true)); } })),
    pages.filter((p) => has(p.title)),
    getScenes().filter((s) => has(`${s.name} sound scene`)).map((s) => ({ id: "c:" + s.id, group: "Sound scenes", icon: "eq", title: s.name, run: () => applyScene(s) })),
    actions().filter((x) => has(x.title)).slice(0, 7),
    THEMES.filter((t) => has(`${t.name} theme`)).slice(0, 5).map((t) => ({ id: "t:" + t.id, group: "Themes", icon: "themes", title: t.name, sub: t.category, run: () => setState({ themeId: t.id }) })),
  ];
  // whichever group holds the closest name comes first
  const score = (g: Hit[]) => Math.min(...g.map((h) => rank(h.title)));
  return groups.filter((g) => g.length).map((g, i) => ({ g, s: score(g), i })).sort((a, b) => a.s - b.s || a.i - b.i).flatMap((x) => x.g);
}

function Search() {
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const list = useRef<HTMLDivElement>(null);
  const tracks = useStore((s) => s.tracks);
  useEffect(() => { api.playlists().then(setPlaylists).catch(() => {}); }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const hits = useMemo(() => search(q, playlists), [q, playlists, tracks]);
  useEffect(() => { list.current?.querySelector(".on")?.scrollIntoView({ block: "nearest" }); }, [sel, hits]);
  const run = (h: Hit | undefined, add: boolean) => { if (!h) return; openQuick(null); if (add && h.add) h.add(); else h.run(); };
  return (
    <>
      <div className="qs-box">
        <Icon name="search" size={18} />
        <input autoFocus value={q} placeholder="Search songs, pages and actions" aria-label="Quick search" role="combobox" aria-expanded aria-controls="qs-list" aria-activedescendant={hits[sel] ? `qs-${sel}` : undefined} spellCheck={false}
          onChange={(e) => { setQ(e.target.value); setSel(0); }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setSel((x) => (hits.length ? (x + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % hits.length : 0)); }
            else if (e.key === "Enter") { e.preventDefault(); run(hits[sel], e.shiftKey); }
          }} />
      </div>
      <div className="qs-list" id="qs-list" role="listbox" ref={list}>
        {hits.map((h, i) => (
          <div key={h.id}>
            {(i === 0 || hits[i - 1].group !== h.group) && <div className="qs-group">{h.group}</div>}
            <button id={`qs-${i}`} role="option" aria-selected={i === sel} tabIndex={-1} className={`qs-hit ${i === sel ? "on" : ""}`} onPointerMove={() => setSel(i)} onClick={(e) => run(h, e.shiftKey)}>
              <Icon name={h.icon} size={16} /><span className="qs-t">{h.title}</span>{h.sub && <span className="qs-s">{h.sub}</span>}{h.hint && <kbd>{h.hint}</kbd>}
            </button>
          </div>
        ))}
        {!hits.length && <p className="muted pad">Nothing matches “{q}”.</p>}
      </div>
      <footer className="qs-foot"><span><kbd>↑</kbd><kbd>↓</kbd> choose</span><span><kbd>Enter</kbd> play or open</span><span><kbd>Shift Enter</kbd> play next</span><span><kbd>Esc</kbd> close</span></footer>
    </>
  );
}

const KEYS: { group: string; keys: [string, string][] }[] = [
  { group: "Playback", keys: [["Space", "Play or pause"], ["Ctrl →", "Next song"], ["Ctrl ←", "Previous song"], ["Shift → / ←", "Jump 10 seconds"], ["↑ / ↓", "Volume"], ["M", "Mute"]] },
  { group: "Practise and find your place", keys: [["[", "Loop starts here"], ["]", "Loop ends here"], ["\\", "Stop looping"], ["B", "Bookmark this moment"]] },
  { group: "Get around", keys: [["Ctrl K or /", "Quick search"], ["Alt 1 to 9", "Open a page from the menu"], ["Ctrl Z", "Undo a queue change"], ["?", "This list"]] },
  { group: "Views", keys: [["C", "Cinema mode"], ["T", "Theater mode"], ["Ctrl L", "Lite Mode"], ["Esc", "Close or leave"]] },
];

export function Quick() {
  const mode = useStore((s) => s.quick);
  useEffect(() => {
    if (!mode) return;
    const back = document.activeElement as HTMLElement | null;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); openQuick(null); } };
    window.addEventListener("keydown", k, true);
    return () => { window.removeEventListener("keydown", k, true); back?.focus?.(); };
  }, [mode]);
  if (!mode) return null;
  return (
    <div className="qs-back" onPointerDown={(e) => { if (e.target === e.currentTarget) openQuick(null); }}>
      <div className={`qs qs-${mode}`} role="dialog" aria-modal aria-label={mode === "search" ? "Quick search" : "Keyboard shortcuts"}>
        {mode === "search" ? <Search /> : (
          <>
            <header className="keys-head"><h2>Keyboard shortcuts</h2><button autoFocus className="icon-btn" onClick={() => openQuick(null)} aria-label="Close"><Icon name="close" size={16} /></button></header>
            <div className="keys-grid">{KEYS.map((g) => <section key={g.group}><h3>{g.group}</h3><dl>{g.keys.map(([k, d]) => <div key={k}><dt><kbd>{k}</kbd></dt><dd>{d}</dd></div>)}</dl></section>)}</div>
          </>
        )}
      </div>
    </div>
  );
}
