// Home: pick up where you left off, one-tap mixes, recent albums and your week.
import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useMemo, useState } from "react";
import { api, PlayEntry } from "../api";
import { playSmartMix, shuffleAll, SmartMix, SMART_MIXES } from "../autoplay";
import { Icon } from "../controls";
import { togglePlay } from "../player";
import { setState, toast, useStore } from "../store";
import { itemService, serviceById, SERVICES } from "../streaming";
import { AlbumCard, AlbumInfo, buildAlbums, goLibrary } from "./Library";
import { openQuick } from "./QuickSearch";

const MIX_ICON: Record<SmartMix, string> = { favorites: "heart", mostPlayed: "star", recentlyAdded: "plus", neverPlayed: "search", forgotten: "clock", hires: "chip", energetic: "bolt", chill: "leaf" };

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? "Up late" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}
export const fmtSpan = (secs: number) => { if (secs < 60) return `${Math.round(secs)} sec`; const m = Math.round(secs / 60); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };

export async function addMusicFolder() {
  const dir = await open({ directory: true, title: "Choose a music folder" });
  if (typeof dir !== "string") return;
  try { await api.libraryAddFolder(dir); toast("Folder added, scanning…"); } catch (e) { toast(String(e)); }
}

function Shelf({ title, albums, all }: { title: string; albums: AlbumInfo[]; all?: () => void }) {
  if (!albums.length) return null;
  return (
    <section className="home-shelf">
      <header><h2>{title}</h2>{all && <button className="btn small ghost" onClick={all}>Show all</button>}</header>
      <div className="home-row">{albums.map((a) => <AlbumCard key={a.key} a={a} onOpen={() => goLibrary({ album: a.key })} />)}</div>
    </section>
  );
}

export function Home() {
  const tracks = useStore((s) => s.tracks);
  const item = useStore((s) => s.queue[s.queueIndex]);
  const cover = useStore((s) => s.cover);
  const playing = useStore((s) => (s.ytActive ? !(s.yt?.paused ?? true) : s.status?.state === "playing"));
  const [week, setWeek] = useState<PlayEntry[]>([]);
  useEffect(() => { api.historySince(Date.now() / 1000 - 7 * 86400).then(setWeek).catch(() => {}); }, [item?.title]);
  const { recent, added } = useMemo(() => {
    const albums = buildAlbums(tracks).filter((a) => a.album);
    const last = (a: AlbumInfo) => a.tracks.reduce((m, t) => Math.max(m, t.lastPlayed ?? 0), 0);
    return {
      recent: albums.map((a) => ({ a, l: last(a) })).filter((x) => x.l > 0).sort((x, y) => y.l - x.l).slice(0, 12).map((x) => x.a),
      added: [...albums].sort((x, y) => y.added - x.added).slice(0, 12),
    };
  }, [tracks]);
  const secs = week.reduce((s, p) => s + p.secs, 0);
  const topArtist = useMemo(() => {
    const m = new Map<string, number>();
    week.forEach((p) => p.artist && m.set(p.artist, (m.get(p.artist) ?? 0) + p.secs));
    return [...m].sort((a, b) => b[1] - a[1])[0]?.[0];
  }, [week]);

  return (
    <div className="view home">
      <header className="home-head">
        <h1>{greeting()}</h1>
        <button className="home-search" onClick={() => openQuick("search")}><Icon name="search" size={16} /><span>Search songs, pages and actions</span><kbd>Ctrl K</kbd></button>
      </header>

      <div className="home-top">
        {item ? (
          <button className="home-continue" onClick={() => togglePlay()} aria-label={`${playing ? "Pause" : "Play"} ${item.title}`}>
            {cover ? <img src={cover} alt="" /> : <span className="home-noart"><Icon name="disc" size={44} /></span>}
            <span className="home-ctext">
              <small>{playing ? "Playing now" : "Pick up where you left off"}{item.kind === "youtube" ? ` · ${serviceById(itemService(item)).name}` : ""}</small>
              <strong>{item.title}</strong>
              <span>{item.artist}</span>
            </span>
            <span className="home-play"><Icon name={playing ? "pause" : "play"} size={24} /></span>
          </button>
        ) : (
          <div className="home-continue empty">
            <span className="home-noart"><Icon name="disc" size={44} /></span>
            <span className="home-ctext">
              <strong>{tracks.length ? "What do you want to hear?" : "Add your music to get started"}</strong>
              <span>{tracks.length ? "Shuffle everything, pick a mix below, or search." : "Choose the folder your songs are in, or open a streaming service below."}</span>
              <span className="home-cta">{tracks.length ? <button className="btn primary" onClick={shuffleAll}><Icon name="shuffle" size={15} /> Shuffle all {tracks.length.toLocaleString()} songs</button> : <button className="btn primary" onClick={addMusicFolder}><Icon name="folder" size={15} /> Add a music folder</button>}</span>
            </span>
          </div>
        )}
        <button className="home-week" onClick={() => setState({ view: "stats" })}>
          <small>Last 7 days</small>
          <strong>{secs ? fmtSpan(secs) : "Nothing yet"}</strong>
          <span>{secs ? <>{week.length} songs{topArtist && <> · mostly {topArtist}</>}</> : "Play something and it shows up here"}</span>
        </button>
      </div>

      {tracks.length > 0 && (
        <section className="home-shelf">
          <header><h2>Mixes from your library</h2></header>
          <div className="home-mixes">
            <button onClick={shuffleAll} title="Every song once, in random order"><Icon name="shuffle" size={18} /> Shuffle all</button>
            {SMART_MIXES.map((m) => <button key={m.id} onClick={() => playSmartMix(m.id)} title={m.desc}><Icon name={MIX_ICON[m.id]} size={18} /> {m.name}</button>)}
          </div>
        </section>
      )}
      <Shelf title="Jump back in" albums={recent} />
      <Shelf title="Recently added" albums={added} all={() => setState({ view: "library" })} />
      <section className="home-shelf">
        <header><h2>Streaming</h2></header>
        <div className="home-mixes">
          {SERVICES.map((s) => <button key={s.id} onClick={() => setState({ view: "youtube", streamService: s.id })} title={s.note}><i className="stream-dot" style={{ ["--svc" as string]: s.color }} /> {s.name}</button>)}
        </div>
      </section>
    </div>
  );
}
