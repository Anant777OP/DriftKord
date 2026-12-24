// Waveform seek bar with A–B loop and bookmarks (Now Playing).
import { useEffect, useRef, useState } from "react";
import { api, fmtTime } from "../api";
import { Icon, IconButton } from "../controls";
import { addBookmark, clearLoop, saveBookmarks, setLoopPoint, songKey, useMarks } from "../history";
import { seek } from "../player";
import { livePosition, useStore } from "../store";

const cache = new Map<string, number[]>();

export function WaveformPanel() {
  const item = useStore((s) => s.queue[s.queueIndex]);
  const ytActive = useStore((s) => s.ytActive);
  const dur = useStore((s) => (s.ytActive ? s.yt?.duration : s.status?.duration) ?? 0);
  const themeId = useStore((s) => s.themeId);
  const m = useMarks();
  const path = !ytActive && item?.kind === "local" ? item.path ?? null : null;
  const [peaks, setPeaks] = useState<number[] | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<number | null>(null);
  const key = songKey(item);
  const loop = m.loopKey === key ? m : { a: null, b: null };
  const marks = m.bookmarks[key] ?? [];

  useEffect(() => {
    setPeaks(path ? cache.get(path) ?? null : null);
    if (!path || cache.has(path)) return;
    let alive = true;
    api.trackWaveform(path).then((p) => {
      cache.set(path, p);
      if (cache.size > 200) cache.delete(cache.keys().next().value!);
      if (alive) setPeaks(p);
    }).catch(() => {});
    return () => { alive = false; };
  }, [path]);

  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const ctx = c.getContext("2d")!;
    let color = "", idle = "", last = "";
    const css = getComputedStyle(document.documentElement);
    const draw = () => {
      if (document.hidden) return;
      const w = c.clientWidth, h = c.clientHeight, dpr = Math.min(2, devicePixelRatio || 1);
      const f = dur ? Math.min(1, (drag.current ?? livePosition() / dur)) : 0;
      const acc = css.getPropertyValue("--accent").trim(), mut = css.getPropertyValue("--muted").trim();
      const sig = [w, h, Math.round(f * w * 2), acc, mut, peaks?.length].join();
      if (sig === last || !w) return;
      last = sig; color = acc; idle = mut;
      if (c.width !== w * dpr) c.width = w * dpr;
      if (c.height !== h * dpr) c.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const n = Math.floor(w / 4);
      for (let i = 0; i < n; i++) {
        const v = peaks ? peaks[Math.floor((i / n) * peaks.length)] / 255 : 0.04;
        const bh = Math.max(2, v * (h - 4));
        const played = i / n < f;
        ctx.globalAlpha = played ? 1 : 0.38;
        ctx.fillStyle = played ? color : idle;
        ctx.beginPath();
        ctx.roundRect(i * 4 + 0.5, (h - bh) / 2, 2.6, bh, 1.3);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };
    draw();
    const id = window.setInterval(draw, 66);
    return () => window.clearInterval(id);
  }, [peaks, dur, themeId]);

  if (!item || dur <= 0) return null;
  const frac = (e: { clientX: number }) => { const r = box.current!.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); };
  const pc = (t: number) => `${Math.min(100, (t / dur) * 100)}%`;
  return (
    <section className="wave" aria-label="Waveform">
      <div className="wave-box" ref={box} role="slider" tabIndex={0} aria-label="Song position" aria-valuemin={0} aria-valuemax={Math.round(dur)} aria-valuenow={Math.round(livePosition())} aria-valuetext={fmtTime(livePosition())}
        onPointerDown={(e) => { if (e.button) return; e.currentTarget.setPointerCapture(e.pointerId); drag.current = frac(e); }}
        onPointerMove={(e) => { const f = frac(e); setHover(f); if (drag.current !== null) drag.current = f; }}
        onPointerUp={() => { if (drag.current !== null) { seek(drag.current * dur); drag.current = null; } }}
        onPointerCancel={() => { drag.current = null; }}
        onPointerLeave={() => setHover(null)}
        onKeyDown={(e) => { const d = e.key === "ArrowRight" ? 5 : e.key === "ArrowLeft" ? -5 : 0; if (d && !e.ctrlKey && !e.shiftKey) { e.preventDefault(); seek(Math.max(0, Math.min(dur, livePosition() + d))); } }}>
        {loop.a !== null && <span className="wave-loop" style={{ left: pc(loop.a), right: `calc(100% - ${pc(loop.b ?? dur)})` }} data-open={loop.b === null || undefined} />}
        <canvas ref={canvas} />
        {marks.map((b) => <button key={b.t} className="wave-mark" style={{ left: pc(b.t) }} title={`${b.label || "Bookmark"} · ${fmtTime(b.t)}`} aria-label={`Go to bookmark at ${fmtTime(b.t)}`} onPointerDown={(e) => e.stopPropagation()} onClick={() => seek(b.t)} />)}
        {hover !== null && <span className="wave-tip" style={{ left: `${hover * 100}%` }}>{fmtTime(hover * dur)}</span>}
      </div>
      <div className="wave-tools">
        <div className="wave-ab" role="group" aria-label="Loop a part">
          <button className={`btn small ${loop.a !== null ? "on" : ""}`} onClick={() => setLoopPoint("a")} title="Loop start = here ( [ )">A{loop.a !== null && ` ${fmtTime(loop.a)}`}</button>
          <button className={`btn small ${loop.b !== null ? "on" : ""}`} onClick={() => setLoopPoint("b")} title="Loop end = here ( ] )">B{loop.b !== null && ` ${fmtTime(loop.b)}`}</button>
          {loop.a !== null ? <button className="btn small ghost" onClick={clearLoop} title="Stop looping ( \ )">Stop loop</button> : <span className="muted small">Loop a part</span>}
        </div>
        <span className="spacer" />
        {marks.map((b, i) => (
          <span key={b.t} className="wave-chip">
            <button onClick={() => seek(b.t)}>{fmtTime(b.t)}</button>
            <input value={b.label} placeholder="Name it" maxLength={40} aria-label={`Name of bookmark at ${fmtTime(b.t)}`} onChange={(e) => saveBookmarks(key, marks.map((x, k) => (k === i ? { ...x, label: e.target.value } : x)))} />
            <IconButton icon="close" size={11} title="Remove bookmark" onClick={() => saveBookmarks(key, marks.filter((_, k) => k !== i))} />
          </span>
        ))}
        <button className="btn small" onClick={addBookmark} title="Bookmark this moment (B)"><Icon name="plus" size={13} /> Bookmark</button>
      </div>
    </section>
  );
}
