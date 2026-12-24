// Your Listening: what you played, when, and for how long. Everything stays on this PC.
import { useEffect, useMemo, useState } from "react";
import { api, PlayEntry, Track, trackToItem } from "../api";
import { Icon, Panel, Segmented, Toggle } from "../controls";
import { historyOn, setHistoryOn } from "../history";
import { playItems } from "../player";
import { getState, toast, useStore } from "../store";
import { SERVICES } from "../streaming";
import { fmtSpan } from "./Home";

type Range = "7" | "30" | "365" | "0";
const DAY = 86400_000;
const dayStart = (ms: number) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };

/** One-series bar chart: thin bars from a baseline, value on hover or focus, sparse axis labels. */
function Bars({ data, label }: { data: { k: string; tip: string; v: number; axis?: string }[]; label: string }) {
  const [at, setAt] = useState<number | null>(null);
  const max = Math.max(1, ...data.map((d) => d.v));
  const cur = at !== null ? data[at] : null;
  return (
    <figure className="bars" aria-label={label} onPointerLeave={() => setAt(null)}>
      <div className="bars-plot">
        {data.map((d, i) => (
          <div key={d.k} className={`bars-col ${at === i ? "on" : ""}`} tabIndex={0} role="img" aria-label={`${d.tip}: ${fmtSpan(d.v)}`} onPointerEnter={() => setAt(i)} onFocus={() => setAt(i)} onBlur={() => setAt(null)}>
            <span style={{ height: d.v ? `max(3px, ${(d.v / max) * 100}%)` : 0 }} />
          </div>
        ))}
        {cur && <div className="bars-tip" style={{ left: `${((at! + 0.5) / data.length) * 100}%` }}><strong>{fmtSpan(cur.v)}</strong><span>{cur.tip}</span></div>}
      </div>
      <div className="bars-axis" aria-hidden>{data.map((d) => <span key={d.k}>{d.axis ?? ""}</span>)}</div>
    </figure>
  );
}

function Top({ title, rows, empty }: { title: string; rows: { name: string; sub?: string; secs: number; n: number; play?: () => void }[]; empty: string }) {
  const max = rows[0]?.secs || 1;
  return (
    <Panel title={title}>
      {rows.length ? <ol className="top-list">
        {rows.map((r, i) => (
          <li key={r.name + r.sub}>
            <span className="top-n">{i + 1}</span>
            <span className="top-name"><strong title={r.name}>{r.name}</strong>{r.sub && <small>{r.sub}</small>}<i style={{ width: `${(r.secs / max) * 100}%` }} /></span>
            <span className="top-v">{fmtSpan(r.secs)}<small>{r.n} {r.n === 1 ? "play" : "plays"}</small></span>
            {r.play ? <button className="icon-btn" onClick={r.play} title={`Play ${r.name}`} aria-label={`Play ${r.name}`}><Icon name="play" size={14} /></button> : <span />}
          </li>
        ))}
      </ol> : <p className="muted">{empty}</p>}
    </Panel>
  );
}

export function Stats() {
  const [range, setRange] = useState<Range>("30");
  const [rows, setRows] = useState<PlayEntry[] | null>(null);
  const [on, setOn] = useState(historyOn());
  const [confirm, setConfirm] = useState(false);
  const tracks = useStore((s) => s.tracks);
  const load = () => api.historySince(0).then(setRows).catch(() => setRows([]));
  useEffect(() => { load(); const id = window.setInterval(load, 30_000); return () => window.clearInterval(id); }, []);

  const d = useMemo(() => {
    const today = dayStart(Date.now());
    const from = range === "0" ? 0 : dayStart(today - (+range - 1) * DAY + DAY / 2);
    const list = (rows ?? []).filter((p) => p.at * 1000 >= from);
    const secs = list.reduce((s, p) => s + p.secs, 0);
    const sum = (key: (p: PlayEntry) => string) => {
      const m = new Map<string, { secs: number; n: number; p: PlayEntry }>();
      for (const p of list) { const k = key(p); if (!k) continue; const x = m.get(k) ?? { secs: 0, n: 0, p }; x.secs += p.secs; x.n++; m.set(k, x); }
      return [...m].sort((a, b) => b[1].secs - a[1].secs);
    };
    // over time: days for a week or month, months beyond that
    const byDay = range === "7" || range === "30";
    const keyOf = (ms: number) => { const t = new Date(ms); return byDay ? String(dayStart(ms)) : `${t.getFullYear()}-${t.getMonth()}`; };
    const tot = new Map<string, number>();
    for (const p of list) { const k = keyOf(p.at * 1000); tot.set(k, (tot.get(k) ?? 0) + p.secs); }
    const time: { k: string; tip: string; v: number; axis?: string }[] = [];
    if (byDay) {
      const n = +range;
      for (let i = n - 1; i >= 0; i--) {
        const t = dayStart(today - i * DAY + DAY / 2), dt = new Date(t);
        time.push({ k: String(t), v: tot.get(String(t)) ?? 0, tip: dt.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" }), axis: n === 7 ? dt.toLocaleDateString(undefined, { weekday: "short" }) : i % 7 === 0 ? dt.toLocaleDateString(undefined, { day: "numeric", month: "short" }) : undefined });
      }
    } else {
      const now = new Date();
      const first = list.length ? new Date(list[0].at * 1000) : now;
      const n = range === "365" ? 12 : Math.max(6, Math.min(36, (now.getFullYear() - first.getFullYear()) * 12 + now.getMonth() - first.getMonth() + 1));
      for (let i = n - 1; i >= 0; i--) {
        const t = new Date(now.getFullYear(), now.getMonth() - i, 1);
        time.push({ k: `${t.getFullYear()}-${t.getMonth()}`, v: tot.get(`${t.getFullYear()}-${t.getMonth()}`) ?? 0, tip: t.toLocaleDateString(undefined, { month: "long", year: "numeric" }), axis: n <= 12 || i % 6 === 0 ? t.toLocaleDateString(undefined, { month: "short" }) : undefined });
      }
    }
    const hours = Array.from({ length: 24 }, () => 0);
    for (const p of list) hours[new Date(p.at * 1000).getHours()] += p.secs;
    const hour = hours.map((v, h) => ({ k: String(h), v, tip: `${String(h).padStart(2, "0")}:00 to ${String((h + 1) % 24).padStart(2, "0")}:00`, axis: h % 6 === 0 ? `${String(h).padStart(2, "0")}:00` : undefined }));
    // streak of days in a row, ending today or yesterday (all history, not just the range)
    const days = new Set((rows ?? []).map((p) => dayStart(p.at * 1000)));
    let streak = 0, t = days.has(today) ? today : dayStart(today - DAY / 2);
    while (days.has(t)) { streak++; t = dayStart(t - DAY / 2); }
    return {
      list, secs, time, hour, streak,
      songs: sum((p) => `${p.title.toLowerCase()}|${p.artist.toLowerCase()}`).slice(0, 10),
      artists: sum((p) => p.artist).slice(0, 10),
      albums: sum((p) => (p.album ? `${p.album}|${p.source}` : "")).slice(0, 10),
      sources: sum((p) => p.source),
      artistCount: new Set(list.map((p) => p.artist).filter(Boolean)).size,
    };
  }, [rows, range]);

  const playSome = (list: Track[]) => () => { if (list.length) playItems(list.map(trackToItem)); };
  const local = (pred: (t: Track) => boolean) => { const l = tracks.filter(pred); return l.length ? playSome(l) : undefined; };
  const nameOf = (src: string) => (src === "local" ? "Your library" : SERVICES.find((s) => s.id === src)?.name ?? src);
  const activeDays = new Set(d.list.map((p) => dayStart(p.at * 1000))).size;

  return (
    <div className="view stats">
      <div className="toolbar">
        <h2 className="view-title">Your listening</h2>
        <span className="spacer" />
        <Segmented<Range> value={range} onChange={setRange} options={[{ value: "7", label: "7 days" }, { value: "30", label: "30 days" }, { value: "365", label: "Year" }, { value: "0", label: "All time" }]} />
      </div>
      {rows && !rows.length ? (
        <div className="empty-state"><Icon name="clock" size={40} /><h2>Your listening history starts now</h2><p className="muted">Songs appear here after 15 seconds of listening, from your library and from streaming services. It never leaves this PC.</p></div>
      ) : (
        <>
          <div className="tiles">
            <div><small>Listening time</small><strong>{fmtSpan(d.secs)}</strong><span>{activeDays ? `${fmtSpan(d.secs / activeDays)} on days you listen` : "in this period"}</span></div>
            <div><small>Songs played</small><strong>{d.list.length.toLocaleString()}</strong><span>{d.songs.length ? `${new Set(d.list.map((p) => p.title + p.artist)).size.toLocaleString()} different` : "in this period"}</span></div>
            <div><small>Artists</small><strong>{d.artistCount.toLocaleString()}</strong><span>in this period</span></div>
            <div><small>Current streak</small><strong>{d.streak} {d.streak === 1 ? "day" : "days"}</strong><span>with music every day</span></div>
          </div>
          <div className="stats-grid two">
            <Panel title={range === "7" || range === "30" ? "Listening per day" : "Listening per month"}><Bars data={d.time} label="Listening time over the period" /></Panel>
            <Panel title="Time of day"><Bars data={d.hour} label="Listening time by hour of the day" /></Panel>
          </div>
          <div className="stats-grid">
            <Top title="Top songs" empty="Nothing in this period." rows={d.songs.map(([, x]) => ({ name: x.p.title, sub: x.p.artist, secs: x.secs, n: x.n, play: x.p.trackId ? local((t) => t.id === x.p.trackId) : undefined }))} />
            <Top title="Top artists" empty="Nothing in this period." rows={d.artists.map(([k, x]) => ({ name: k, secs: x.secs, n: x.n, play: local((t) => t.artist === k || t.albumArtist === k) }))} />
            <Top title="Top albums" empty="Nothing in this period." rows={d.albums.map(([, x]) => ({ name: x.p.album, sub: x.p.artist, secs: x.secs, n: x.n, play: x.p.source === "local" ? local((t) => t.album === x.p.album) : undefined }))} />
            <Top title="Where you listened" empty="Nothing in this period." rows={d.sources.map(([k, x]) => ({ name: nameOf(k), secs: x.secs, n: x.n }))} />
          </div>
        </>
      )}
      <div className="stats-foot">
        <Toggle on={on} onChange={(v) => { setHistoryOn(v); setOn(v); }} label="Keep a listening history on this PC" />
        <span className="spacer" />
        {!!rows?.length && <button className={`btn small ${confirm ? "danger" : "ghost"}`} onBlur={() => setConfirm(false)} onClick={async () => {
          if (!confirm) { setConfirm(true); return; }
          await api.historyClear(); setConfirm(false); setRows([]); toast("Listening history erased"); getState();
        }}>{confirm ? "Erase for good? This can't be undone" : "Erase history"}</button>}
      </div>
    </div>
  );
}
