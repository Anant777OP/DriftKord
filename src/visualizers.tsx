// The visualizers: eight stages (see vizstages.ts) plus Liquid, driven by the Rust FFT stream
// (`live.frame`), and Lyric-Reactive rendering: the current lyric line is drawn *by the visualizer
// itself*, so the words drift like ink, bob like balloons or get sprayed on the wall.
import { useEffect, useRef } from "react";
import { api, Track } from "./api";
import { LiquidCanvas } from "./liquid";
import { getState, live, livePosition, LyricLine, useStore, VizId } from "./store";
import { clamp, DrawArgs, ease, extractPalette, hslHex, hslOfColor, makeFx, makePal, readColors, rgba, stageColors } from "./vizkit";
import { StageId, stages } from "./vizstages";

export { extractPalette } from "./vizkit";

export const VISUALIZERS: { id: VizId; name: string; desc: string }[] = [
  { id: "random", name: "Random", desc: "A different visualizer for every song, changing as it plays" },
  { id: "gate", name: "Gate", desc: "Fly through a bending tunnel of light hoops while a beam sweeps round them" },
  { id: "balloon", name: "Balloon", desc: "A bouquet of translucent balloons that slip loose on the beat and float past you" },
  { id: "glow", name: "Glow", desc: "Hundreds of lights that form a globe, a galaxy and the words of the song's title" },
  { id: "animal", name: "Animal", desc: "A swarm of lights that gathers into a crane, a whale, a butterfly or a jellyfish" },
  { id: "albumart", name: "Albums", desc: "Sleeves and records from your queue, flying from one figure to the next" },
  { id: "graffiti", name: "Graffiti", desc: "The song paints a wall: splats on the beat, spray on the hi-hats, and its own name" },
  { id: "ink", name: "Ink", desc: "Ink on wet paper, with a brush line as thick as the music is loud" },
  { id: "constellation", name: "Constellation", desc: "Every song has its own constellation, worked out from its name, tempo, key and energy" },
  { id: "liquid", name: "Liquid", desc: "Silky liquid that flows with the bass and takes on your accent or album colours" },
];

/** Visualizers from earlier versions, and what they become (saved settings and custom themes). */
export function knownViz(id: unknown): VizId {
  if (VISUALIZERS.some((v) => v.id === id)) return id as VizId;
  return id === "orbit" || id === "horizon" ? "gate" : "glow";
}

// ------------------------------------------------------------------ lyrics model
/**
 * Parse LRC. Accepts [mm:ss], [mm:ss.xx], [mm:ss:xx], [hh:mm:ss.xx], several stamps per line,
 * enhanced-LRC word stamps <mm:ss.xx> (removed) and the [offset:±ms] tag.
 * Lyrics without any timestamps are returned with negative times = "unsynced" (never auto-timed).
 */
export function parseLrc(text: string): LyricLine[] {
  const out: LyricLine[] = [];
  let offset = 0;
  const src = text.replace(/^﻿/, "").normalize("NFC");
  // [mm:ss], [mm:ss.xx] and the common [mm:ss:xx] variant (colon before hundredths)
  const stamp = /\[()(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
  for (const raw of src.split(/\r?\n/)) {
    const off = /^\s*\[offset:\s*([+-]?\d+)\s*\]/i.exec(raw);
    if (off) {
      offset = parseInt(off[1], 10) / 1000;
      continue;
    }
    const tags = [...raw.matchAll(stamp)];
    if (!tags.length) continue;
    const lyric = raw
      .replace(/\[[^\]]*\]/g, "")
      .replace(/<\d+:\d{1,2}(?:[.:]\d{1,3})?>/g, "")
      .replace(/\s+/g, " ")
      .trim();
    for (const m of tags) {
      const hh = m[1] ? parseInt(m[1], 10) : 0;
      const frac = m[4] ? parseInt(m[4], 10) / Math.pow(10, m[4].length) : 0;
      out.push({ time: hh * 3600 + parseInt(m[2], 10) * 60 + parseInt(m[3], 10) + frac - offset, text: lyric });
    }
  }
  if (!out.length) {
    const lines = src.split(/\r?\n/).map((l) => l.replace(/\[[a-z]+:[^\]]*\]/gi, "").trim()).filter(Boolean);
    return lines.map((l, i) => ({ time: -1 - i, text: l }));
  }
  return out.sort((a, b) => a.time - b.time);
}

export function isSynced(lines: LyricLine[] | null): boolean {
  // unsynced lyrics are stored with times -1, -2, -3…; real stamps can be slightly negative after an [offset:] tag
  return !!lines && lines.length > 0 && lines.some((l) => l.time >= 0);
}

export interface LyricView { text: string; next: string; progress: number; age: number; index: number }

export function lyricAt(lines: LyricLine[] | null, pos: number, duration: number): LyricView | null {
  // Lyrics without timestamps are never guessed — showing them at the wrong moment is worse than not at all.
  if (!lines || !lines.length || !isSynced(lines)) return null;
  void duration;
  const times = lines.map((l) => l.time);
  let i = -1;
  for (let k = 0; k < times.length; k++) if (times[k] <= pos) i = k;
  if (i < 0) return { text: "", next: lines[0].text, progress: 0, age: 0, index: -1 };
  const start = times[i];
  const end = i + 1 < times.length ? times[i + 1] : start + 6;
  return {
    text: lines[i].text,
    next: i + 1 < lines.length ? lines[i + 1].text : "",
    progress: Math.max(0, Math.min(1, (pos - start) / Math.max(0.1, end - start))),
    age: pos - start,
    index: i,
  };
}

// ------------------------------------------------------------------ lyric-reactive rendering
// Scripts whose letters join/combine (Devanagari & other Indic, Thai, Lao, Myanmar, Khmer…):
// animating single code points breaks matras and conjuncts, so these animate per word.
const SHAPED = /[ऀ-෿฀-໿က-႟ក-៿꣠-ꣿ]/;
// Right-to-left scripts keep the whole line as one unit so word order stays correct.
const RTL = /[֐-׿؀-ۿݐ-ݿࢠ-ࣿיִ-﷿ﹰ-﻿]/;
const graphemes: { segment: (s: string) => Iterable<{ segment: string }> } | null =
  typeof Intl !== "undefined" && (Intl as any).Segmenter ? new (Intl as any).Segmenter(undefined, { granularity: "grapheme" }) : null;

/** Split a lyric line into units that can be animated independently without breaking the script. */
export function lyricUnits(text: string): string[] {
  if (RTL.test(text)) return [text];
  if (SHAPED.test(text)) return text.split(/(\s+)/).filter((s) => s.length).map((s) => (/^\s+$/.test(s) ? " " : s));
  if (graphemes) return Array.from(graphemes.segment(text), (s) => s.segment);
  return [...text];
}

function drawLyrics(viz: VizId, a: DrawArgs, ly: LyricView, big: boolean) {
  const { ctx, w, h, t, col, st } = a;
  if (!ly.text) return;
  const size = Math.round(Math.min(w * 0.05, h * 0.075) * (big ? 1 : 0.7));
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  // Indic scripts need a font with those glyphs; Nirmala UI ships with Windows.
  const font = `${col.font}, "Nirmala UI", "Segoe UI", sans-serif`;
  ctx.font = `700 ${size}px ${font}`;
  const chars = lyricUnits(ly.text);
  let widths = chars.map((c) => ctx.measureText(c).width);
  let total = widths.reduce((s, v) => s + v, 0);
  // shrink long lines so they always fit on screen
  const maxW = w * 0.9;
  if (total > maxW) {
    const k = Math.max(0.45, maxW / total);
    ctx.font = `700 ${Math.round(size * k)}px ${font}`;
    widths = chars.map((c) => ctx.measureText(c).width);
    total = widths.reduce((s, v) => s + v, 0);
  }
  const sung = Math.floor(chars.length * Math.min(1, ly.progress * 1.25));
  let x0 = w / 2 - total / 2;
  const baseY = h * 0.72;
  // on a light stage the words turn dark
  const light = (st.light ?? 0) > 0.5, A = hslOfColor(col.accent);
  const accent = light ? hslHex(A[0], Math.min(85, A[1] * 100), A[1] < 0.15 ? 8 : 34) : col.accent;
  const plain = light ? "#1c1d22" : col.text, halo = light ? "#ffffff" : col.bg;
  const colorFor = (i: number) => (i < sung ? accent : rgba(plain, light ? 0.5 : 0.88));

  chars.forEach((ch, i) => {
    const cw = widths[i];
    let x = x0 + cw / 2, y = baseY, rot = 0, alpha = 1, blur = 0, scale = 1;
    switch (viz) {
      case "ink": {
        // soaks in: each letter settles into the paper, then its edge softens
        const age = Math.max(0, ly.age - i * 0.02), seed = i * 12.9898;
        y += Math.sin(seed) * size * 0.05;
        rot = Math.sin(seed * 1.7) * 0.03;
        blur = Math.max(0, 1.6 - age * 4) + Math.min(0.7, age * 0.06);
        alpha = Math.min(1, age * 3);
        break;
      }
      case "balloon":
        y = baseY - Math.sin(t * 1.6 + i * 0.5) * size * 0.14 - a.kick * size * 0.18;
        rot = Math.sin(t * 1.3 + i * 0.5) * 0.05;
        break;
      case "gate":
        // each line comes up the tunnel towards you
        scale = 0.72 + 0.28 * Math.min(1, ly.age * 2.4) + a.kick * 0.03;
        x = w / 2 + (x - w / 2) * scale;
        alpha = Math.min(1, 0.15 + ly.age * 2.4);
        break;
      case "glow":
        ctx.shadowColor = col.glow;
        ctx.shadowBlur = 8 + a.kick * 22 + (i < sung ? 12 : 0);
        break;
      case "constellation":
        // written small and wide above the figure's name
        y = h * 0.8;
        alpha = Math.min(1, ly.age * 2.2 - i * 0.02);
        break;
      case "albumart":
        x += (a.pointer.x - 0.5) * -18;
        y = h * 0.86 + (a.pointer.y - 0.5) * -10;
        break;
      case "animal":
        // the line swims past like a shoal
        y = baseY + Math.sin(t * 2.2 - i * 0.42) * size * 0.13;
        rot = Math.cos(t * 2.2 - i * 0.42) * 0.05;
        break;
      case "graffiti":
        rot = Math.sin(i * 1.7) * 0.13;
        y = baseY + Math.sin(i * 2.3) * 5;
        if (i < sung && ch !== " ") {
          ctx.fillStyle = rgba(accent, 0.7);
          ctx.fillRect(x - 1.2, y + size * 0.3, 2.4, (Math.sin(i * 3.1) * 0.5 + 0.5) * size * 0.9 * Math.min(1, ly.age));
        }
        break;
    }
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.scale(scale, scale);
    ctx.globalAlpha = alpha;
    if (blur > 0.2) ctx.filter = `blur(${blur.toFixed(1)}px)`;
    if (viz === "graffiti") {
      ctx.lineWidth = 5;
      ctx.lineJoin = "round";
      ctx.strokeStyle = light ? "#fbfaf7" : "#000";
      ctx.strokeText(ch, 0, 0);
    } else if (viz !== "glow") {
      ctx.shadowColor = rgba(halo, 0.8);
      ctx.shadowBlur = 8;
    }
    ctx.fillStyle = colorFor(i);
    ctx.fillText(ch, 0, 0);
    ctx.restore();
    x0 += cw;
  });
  if (big && ly.next) {
    ctx.font = `500 ${Math.round(size * 0.5)}px ${font}`;
    ctx.globalAlpha = 0.45;
    ctx.fillStyle = plain;
    ctx.fillText(ly.next, w / 2, baseY + size * 1.4);
  }
  ctx.restore();
}

// ------------------------------------------------------------------ React component
export function Visualizer(p: Parameters<typeof Visualizer2D>[0]) {
  if (p.viz === "liquid") return <LiquidCanvas className={`visualizer ${p.className ?? ""}`} audio fps={Math.min(p.fps ?? 60, 45)} scale={0.6} />;
  return <Visualizer2D {...p} />;
}

function Visualizer2D({
  viz, cover, lyrics, duration = 0, showLyrics = false, bigLyrics = false, className, fps = 60, lyricOffset = 0, ambient = false,
}: {
  viz: VizId; cover: string | null; lyrics?: LyricLine[] | null; duration?: number; showLyrics?: boolean;
  bigLyrics?: boolean; className?: string; fps?: number; lyricOffset?: number;
  /** behind the app's own text: always a dark stage */
  ambient?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  viz = knownViz(viz);
  const props = useRef({ viz, lyrics, duration, showLyrics, bigLyrics, fps, lyricOffset, ambient });
  props.current = { viz, lyrics, duration, showLyrics, bigLyrics, fps, lyricOffset, ambient };
  const coverImg = useRef<HTMLImageElement | null>(null);
  const palette = useRef<string[]>([]);

  useEffect(() => {
    if (!cover) {
      coverImg.current = null;
      palette.current = [];
      return;
    }
    const img = new Image();
    img.onload = () => {
      coverImg.current = img;
      palette.current = extractPalette(img);
    };
    img.src = cover;
  }, [cover]);

  // Albums: sleeves of the songs around this one in the queue
  const covers = useRef<HTMLImageElement[]>([]);
  const sleeves = viz === "albumart" || viz === "random";
  const queue = useStore((s) => s.queue), qi = useStore((s) => s.queueIndex);
  useEffect(() => {
    if (!sleeves) return;
    let alive = true;
    (async () => {
      const seen = new Set<string>([queue[qi]?.album || ""]), out: HTMLImageElement[] = [];
      for (const d of [1, 2, 3, 4, 5, 6, 7, 8, -1, -2, -3, -4]) {
        const it = queue[qi + d];
        if (!it || out.length >= 6 || seen.has(it.album || it.title)) continue;
        seen.add(it.album || it.title);
        const src = it.artUrl || (it.path ? await api.getCover(it.path).catch(() => null) : null);
        if (!alive) return;
        if (!src) continue;
        const img = new Image();
        img.src = src;
        if (await img.decode().then(() => true, () => false)) out.push(img);
        if (!alive) return;
      }
      covers.current = out;
    })();
    return () => { alive = false; };
  }, [sleeves, queue, qi]);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext("2d", { alpha: false })!;
    let raf = 0;
    let last = performance.now();
    let lastDraw = 0;
    let quality = 1; // share of the screen's real pixels, lowered automatically on slow machines
    let slow = 0;
    let state: any = {};
    let shown = 0; // seconds this visualizer has been on screen (it fades up from black)
    let kick = 0, loud = 0;
    let dice: StageId | null = null, diceFor = "", diceAt = 0;
    const names = Object.keys(stages) as StageId[];
    const pick = (title: string, now: number): StageId => {
      const v = props.current.viz;
      if (v !== "random") return (v in stages ? v : "glow") as StageId;
      if (!dice || title !== diceFor || now - diceAt > 40000) { // a new song, or 40 seconds on
        const rest = names.filter((n) => n !== dice);
        dice = rest[(Math.random() * rest.length) | 0];
        diceFor = title; diceAt = now;
      }
      return dice;
    };
    let songId: number | null | undefined, library = getState().tracks, song: Track | null = null;
    let curViz: StageId | null = null;
    let colors = readColors();
    let stage = stageColors(colors);
    let pal = makePal(colors);
    const fx = makeFx();
    let colorTick = 0;
    const pointer = { x: 0.5, y: 0.5 };
    let lastBeats = live.beats;
    const onMove = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      pointer.x = (e.clientX - r.left) / Math.max(1, r.width);
      pointer.y = (e.clientY - r.top) / Math.max(1, r.height);
    };
    window.addEventListener("pointermove", onMove);
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const minDt = 1000 / props.current.fps;
      if (now - lastDraw < minDt - 1) return;
      const gap = now - lastDraw;
      lastDraw = now;
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      // draw at the screen's own resolution (Windows scaling included), up to 4K
      const full = Math.min(Math.max(1, window.devicePixelRatio || 1), Math.max(1, 3840 / Math.max(1, canvas.clientWidth)));
      const dpr = full * quality;
      const cw = Math.max(1, Math.floor(canvas.clientWidth * dpr)), ch = Math.max(1, Math.floor(canvas.clientHeight * dpr));
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
      }
      const gs = getState(), it = gs.queue[gs.queueIndex];
      const title = (gs.ytActive ? gs.yt?.title : "") || it?.title || "", artist = (gs.ytActive ? gs.yt?.artist : "") || it?.artist || "";
      const next = pick(title, now);
      if (it?.trackId !== songId || gs.tracks !== library) { // looked up once per song, not once per frame
        songId = it?.trackId; library = gs.tracks;
        song = songId ? library.find((x) => x.id === songId) ?? null : null;
      }
      if (next !== curViz) {
        curViz = next;
        state = {};
        shown = 0;
        quality = 1; slow = 0; // each one gets a fresh chance at full resolution
      }
      shown += dt;
      if (++colorTick % 30 === 0) {
        colors = readColors();
        stage = stageColors(colors);
        pal = makePal(colors);
      }
      const beat = live.beats !== lastBeats;
      lastBeats = live.beats;
      const f = live.frame;
      kick = Math.max(kick * Math.exp(-dt * 5.5), beat ? 1 : 0);
      loud = ease(loud, clamp(((f.rms[0] + f.rms[1]) / 2) * 0.9 + f.bass * 0.55), Math.min(1, dt * 5));
      const args: DrawArgs = {
        ctx, w: cw, h: ch, f, t: now / 1000, dt, beat, col: stage, st: state, cover: coverImg.current, palette: palette.current, pointer, P: pal, fx, q: dpr,
        covers: covers.current, title, artist, album: it?.album || "", track: song, kick, loud, ambient: props.current.ambient,
      };
      try {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = "source-over";
        stages[curViz](args);
        if (shown < 0.7) {
          ctx.fillStyle = `rgba(0,0,0,${1 - shown / 0.7})`;
          ctx.fillRect(0, 0, cw, ch);
        }
        const tone = (state.light ?? 0) > 0.5 ? "light" : "dark";
        if (canvas.dataset.tone !== tone) canvas.dataset.tone = tone; // the title over the stage follows it
        if (props.current.showLyrics && props.current.lyrics) {
          const ly = lyricAt(props.current.lyrics, livePosition() + props.current.lyricOffset - live.lyricLatency, props.current.duration);
          if (ly) drawLyrics(curViz, args, ly, props.current.bigLyrics);
        }
      } catch (e) {
        console.warn("visualizer", curViz, e);
        state = {};
      }
      // too slow on the processor, or the graphics chip keeps missing the frame it was asked for
      const cost = performance.now() - now, late = gap > Math.max(minDt, 1000 / 60) * 1.75 && gap < 400;
      if (cost > 12 || late) {
        if (++slow > 30 && quality > 0.5) { quality = Math.max(0.5, quality - 0.25); slow = 0; }
      } else slow = Math.max(0, slow - 1);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onMove);
    };
  }, []);

  return <canvas ref={canvasRef} className={`visualizer ${className ?? ""}`} />;
}

// ------------------------------------------------------------------ Ambient particle layer (theme surfaces)
export function Particles({ kind }: { kind: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (kind === "none" || kind.startsWith("liquid")) return;
    const c = ref.current!;
    const ctx = c.getContext("2d")!;
    let raf = 0;
    const N = { rain: 140, snow: 90, petals: 36, leaves: 26, stars: 160, bubbles: 40, embers: 60, fireflies: 40 }[kind] ?? 50;
    const ps = Array.from({ length: N }, () => ({ x: Math.random(), y: Math.random(), s: Math.random(), p: Math.random() * 6 }));
    let last = performance.now();
    const col = readColors();
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (now - last < 32) return; // ambient particles at ~30 fps
      const dt = Math.min(0.06, (now - last) / 1000);
      last = now;
      const w = c.clientWidth, h = c.clientHeight;
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } else ctx.clearRect(0, 0, w, h);
      const energy = live.frame.bass;
      for (const p of ps) {
        switch (kind) {
          case "rain":
            p.y += dt * (1.4 + p.s);
            p.x += dt * 0.05;
            ctx.strokeStyle = rgba(col.text, 0.12 + p.s * 0.15);
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(p.x * w, p.y * h);
            ctx.lineTo(p.x * w + 3, p.y * h + 14 + p.s * 10);
            ctx.stroke();
            break;
          case "snow":
            p.y += dt * (0.04 + p.s * 0.06);
            p.x += Math.sin(now / 1000 + p.p) * dt * 0.02;
            ctx.fillStyle = rgba("#ffffff", 0.5 + p.s * 0.4);
            ctx.beginPath();
            ctx.arc(p.x * w, p.y * h, 1 + p.s * 2.5, 0, Math.PI * 2);
            ctx.fill();
            break;
          case "petals":
          case "leaves": {
            p.y += dt * (0.05 + p.s * 0.05);
            p.x += Math.sin(now / 900 + p.p) * dt * 0.05 + dt * 0.02;
            ctx.save();
            ctx.translate(p.x * w, p.y * h);
            ctx.rotate(now / 1000 * (0.5 + p.s) + p.p);
            ctx.fillStyle = kind === "petals" ? rgba("#ffb7c9", 0.75) : rgba(["#e8692a", "#c9452a", "#ffbf3f", "#7a9a5a"][Math.floor(p.p) % 4], 0.8);
            ctx.beginPath();
            ctx.ellipse(0, 0, 6 + p.s * 4, 3 + p.s * 2, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
            break;
          }
          case "stars": {
            const tw = 0.4 + 0.6 * Math.abs(Math.sin(now / 700 * (0.3 + p.s) + p.p));
            ctx.fillStyle = rgba("#ffffff", tw * (0.35 + p.s * 0.5));
            ctx.fillRect(p.x * w, p.y * h, 1 + p.s * 1.5, 1 + p.s * 1.5);
            break;
          }
          case "bubbles":
            p.y -= dt * (0.03 + p.s * 0.05 + energy * 0.1);
            p.x += Math.sin(now / 800 + p.p) * dt * 0.01;
            ctx.strokeStyle = rgba(col.accent, 0.35);
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.arc(p.x * w, p.y * h, 3 + p.s * 8, 0, Math.PI * 2);
            ctx.stroke();
            break;
          case "embers":
            p.y -= dt * (0.04 + p.s * 0.08 + energy * 0.15);
            p.x += Math.sin(now / 600 + p.p) * dt * 0.02;
            ctx.fillStyle = rgba(col.accent, 0.3 + 0.5 * Math.abs(Math.sin(now / 300 + p.p)));
            ctx.beginPath();
            ctx.arc(p.x * w, p.y * h, 1 + p.s * 2, 0, Math.PI * 2);
            ctx.fill();
            break;
          case "fireflies":
            p.x += Math.sin(now / 1500 + p.p) * dt * 0.03;
            p.y += Math.cos(now / 1700 + p.p * 2) * dt * 0.03;
            ctx.fillStyle = rgba("#fff7a0", 0.2 + 0.7 * Math.abs(Math.sin(now / 500 + p.p)));
            ctx.beginPath();
            ctx.arc(p.x * w, p.y * h, 2, 0, Math.PI * 2);
            ctx.fill();
            break;
        }
        if (p.y > 1.05) { p.y = -0.05; p.x = Math.random(); }
        if (p.y < -0.05) { p.y = 1.05; p.x = Math.random(); }
        if (p.x > 1.05) p.x = -0.05;
        if (p.x < -0.05) p.x = 1.05;
      }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [kind]);
  if (kind === "none") return null;
  return <canvas ref={ref} className="particles" aria-hidden />;
}
