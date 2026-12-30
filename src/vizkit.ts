// Shared drawing kit for the visualizers: colours, album palettes, the drawing context every stage
// receives, small maths helpers and the finishing pass (bloom, vignette, grain).
import type { Frame } from "./api";

// ------------------------------------------------------------------ colour helpers
export interface Colors { accent: string; accent2: string; glow: string; text: string; bg: string; bg2: string; font: string }
export function readColors(): Colors {
  const cs = getComputedStyle(document.documentElement);
  const g = (n: string, d: string) => cs.getPropertyValue(n).trim() || d;
  return { accent: g("--accent", "#ff6a00"), accent2: g("--accent2", "#00e0ff"), glow: g("--glow", "#ff6a00"), text: g("--text", "#fff"), bg: g("--bg", "#000"), bg2: g("--bg2", "#111"), font: g("--font-display", "sans-serif") };
}
export function hexToRgb(c: string): [number, number, number] {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c.trim());
  if (!m) {
    const r = /rgba?\(([^)]+)\)/.exec(c);
    if (r) {
      const p = r[1].split(",").map((x) => parseFloat(x));
      return [p[0] || 0, p[1] || 0, p[2] || 0];
    }
    return [255, 255, 255];
  }
  let h = m[1];
  if (h.length === 3) h = h.split("").map((x) => x + x).join("");
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export const rgba = (c: string, a: number) => {
  const [r, g, b] = hexToRgb(c);
  return `rgba(${r},${g},${b},${a})`;
};
export const hsl = (h: number, s: number, l: number, a = 1) => `hsla(${((h % 360) + 360) % 360},${s}%,${l}%,${a})`;
export function hueOf(c: string): number {
  const [r, g, b] = hexToRgb(c).map((v) => v / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  if (mx === mn) return 0;
  const d = mx - mn;
  let h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return h * 60;
}

/** Dominant colours from a cover image (coarse hue buckets weighted by saturation). */
export function extractPalette(img: HTMLImageElement): string[] {
  try {
    const c = document.createElement("canvas");
    c.width = c.height = 32;
    const x = c.getContext("2d")!;
    x.drawImage(img, 0, 0, 32, 32);
    const d = x.getImageData(0, 0, 32, 32).data;
    const buckets = new Map<number, { r: number; g: number; b: number; w: number }>();
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], g = d[i + 1], b = d[i + 2];
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      const sat = mx ? (mx - mn) / mx : 0;
      const w = 0.2 + sat * (mx / 255);
      const key = Math.round(hueOf(`#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`) / 30) * 4 + Math.round((mx / 255) * 3);
      const e = buckets.get(key) ?? { r: 0, g: 0, b: 0, w: 0 };
      e.r += r * w; e.g += g * w; e.b += b * w; e.w += w;
      buckets.set(key, e);
    }
    return [...buckets.values()].sort((a, b) => b.w - a.w).slice(0, 4)
      .map((e) => `#${[e.r / e.w, e.g / e.w, e.b / e.w].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`);
  } catch {
    return [];
  }
}

// ------------------------------------------------------------------ visualizer implementations
// Shared modern look: a dark "stage" with slow aurora light, a two-colour palette derived from
// the theme (or album art in adaptive mode), cheap bloom, vignette and film grain.
export type Ctx = CanvasRenderingContext2D;
export type HSLc = [number, number, number];

export function hslOfColor(c: string): HSLc {
  const [r0, g0, b0] = hexToRgb(c);
  const r = r0 / 255, g = g0 / 255, b = b0 / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  const l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn;
  const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}

export function hslHex(h: number, s: number, l: number): string {
  s /= 100; l /= 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return `#${[f(0), f(8), f(4)].map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join("")}`;
}

export interface Pal { ha: number; dh: number; sat: number; c: (t: number, l?: number, alpha?: number) => string }

export function makePal(col: Colors): Pal {
  const A = hslOfColor(col.accent), B = hslOfColor(col.accent2);
  const ha = A[0];
  const hb = B[1] > 0.3 ? B[0] : ha - 50; // analogous partner (e.g. orange → pink) when the theme's 2nd accent is grey
  let dh = ((hb - ha + 540) % 360) - 180; // shortest way round the wheel
  if (Math.abs(dh) < 20) dh = 55;
  const sat = A[1] < 0.12 ? 0 : Math.max(62, Math.min(95, A[1] * 100));
  return {
    ha, dh, sat,
    c: (t, l = 62, alpha = 1) => {
      const tt = ((t % 1) + 1) % 1;
      const k = tt < 0.5 ? tt * 2 : (1 - tt) * 2; // ping-pong between the two hues
      return hsl(ha + dh * k, sat, l, alpha);
    },
  };
}

/** Visualizers always render on a dark stage (light themes get a deep tint of their accent). */
export function stageColors(col: Colors): Colors {
  const [, , l] = hslOfColor(col.bg);
  const A = hslOfColor(col.accent);
  if (l < 0.22) return { ...col, text: "#f5f6fa" };
  return { ...col, bg: hslHex(A[0], 35, 6), bg2: hslHex((A[0] + 25) % 360, 30, 13), text: "#f5f6fa" };
}

export interface Fx { b1: HTMLCanvasElement; b2: HTMLCanvasElement; grain: HTMLCanvasElement | null; vig: { w: number; h: number; g: CanvasGradient | null } }
export function makeFx(): Fx {
  return { b1: document.createElement("canvas"), b2: document.createElement("canvas"), grain: null, vig: { w: 0, h: 0, g: null } };
}

export interface DrawArgs {
  ctx: Ctx; w: number; h: number; f: Frame; t: number; dt: number; beat: boolean; col: Colors; st: any;
  cover: HTMLImageElement | null; palette: string[]; pointer: { x: number; y: number }; P: Pal; fx: Fx; q: number;
  /** covers of the songs around this one in the queue (Albums) */
  covers: HTMLImageElement[];
  title: string; artist: string; album: string;
  /** what analysis found out about the song, when it is in the library */
  track: { bpm?: number | null; camelot?: string | null; energy?: number | null } | null;
  /** 1 on a beat, falling back to 0 within about a third of a second */
  kick: number;
  /** smoothed loudness, 0..1 */
  loud: number;
  /** drawn behind the app's own text: stay on a dark stage */
  ambient: boolean;
}

export const rnd = (a: number, b: number) => a + Math.random() * (b - a);
export const ease = (cur: number, target: number, k: number) => cur + (target - cur) * k;

export function bandAvg(f: Frame, a: number, b: number) {
  let s = 0;
  for (let i = a; i < b; i++) s += f.bands[i] ?? 0;
  return s / Math.max(1, b - a);
}

/** Bloom (two-step downsample, additive upscale) + vignette + grain. */
export function post(a: DrawArgs, bloom = 0.4, vignette = 1) {
  const { ctx, w, h, fx } = a;
  if (bloom > 0) {
    const w1 = Math.max(1, (w / 4) | 0), h1 = Math.max(1, (h / 4) | 0);
    const w2 = Math.max(1, (w / 12) | 0), h2 = Math.max(1, (h / 12) | 0);
    if (fx.b1.width !== w1 || fx.b1.height !== h1) { fx.b1.width = w1; fx.b1.height = h1; }
    if (fx.b2.width !== w2 || fx.b2.height !== h2) { fx.b2.width = w2; fx.b2.height = h2; }
    const c1 = fx.b1.getContext("2d")!, c2 = fx.b2.getContext("2d")!;
    c1.drawImage(ctx.canvas, 0, 0, w1, h1);
    c2.drawImage(fx.b1, 0, 0, w2, h2);
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = bloom;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(fx.b2, 0, 0, w, h);
    ctx.globalAlpha = bloom * 0.5;
    ctx.drawImage(fx.b1, 0, 0, w, h);
    ctx.restore();
  }
  if (fx.vig.w !== w || fx.vig.h !== h || !fx.vig.g) {
    const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.hypot(w, h) * 0.6);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(1, "rgba(0,0,0,0.55)");
    fx.vig = { w, h, g };
  }
  if (vignette > 0) {
    ctx.globalAlpha = Math.min(1, vignette);
    ctx.fillStyle = fx.vig.g!;
    ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = 1;
  }
  if (!fx.grain) {
    const gc = document.createElement("canvas");
    gc.width = gc.height = 128;
    const gx = gc.getContext("2d")!;
    const img = gx.createImageData(128, 128);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = Math.random() * 255;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    gx.putImageData(img, 0, 0);
    fx.grain = gc;
  }
  ctx.save();
  ctx.globalAlpha = 0.035;
  ctx.globalCompositeOperation = "overlay";
  const pat = ctx.createPattern(fx.grain, "repeat")!;
  ctx.translate((Math.random() * 128) | 0, (Math.random() * 128) | 0);
  ctx.fillStyle = pat;
  ctx.fillRect(-128, -128, w + 256, h + 256);
  ctx.restore();
}

/** A palette that swings between two hues: `ha` and `ha + dh`. */
export function palOf(ha: number, dh: number, sat: number): Pal {
  return {
    ha, dh, sat,
    c: (t, l = 62, alpha = 1) => {
      const tt = ((t % 1) + 1) % 1;
      return hsl(ha + dh * (tt < 0.5 ? tt * 2 : (1 - tt) * 2), sat, l, alpha);
    },
  };
}

/** Theme colours, or (in black-and-white themes) the album's colours, or the stage's own classic pair. */
export function stagePal(a: DrawArgs, ha: number, dh: number, sat = 78): Pal {
  if (a.P.sat > 0) return a.P;
  const c = a.palette.map(hslOfColor).filter((x) => x[1] > 0.32 && x[2] > 0.16 && x[2] < 0.86).sort((x, y) => y[1] - x[1]);
  if (!c.length) return palOf(ha, dh, sat);
  const d = c.length > 1 ? ((c[1][0] - c[0][0] + 540) % 360) - 180 : 0;
  return palOf(c[0][0], Math.abs(d) < 25 ? Math.max(-70, Math.min(70, dh)) : d, sat);
}

export const TAU = Math.PI * 2;
export const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const mix = (a: number, b: number, k: number) => a + (b - a) * k;
export const smooth = (a: number, b: number, v: number) => { const k = clamp((v - a) / (b - a)); return k * k * (3 - 2 * k); };

/** A soft round light with a bright core, kept until its colour changes. */
export function lightSprite(st: any, name: string, tint: (alpha: number) => string, core: string, edge = 0): HTMLCanvasElement {
  const id = tint(1) + core + edge;
  const hit = st["spr_" + name];
  if (hit && hit.id === id) return hit.c;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const x = c.getContext("2d")!;
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  if (edge) { // flat disc with a soft rim
    g.addColorStop(0, tint(0.86)); g.addColorStop(edge, tint(1)); g.addColorStop(1, tint(0));
  } else {
    g.addColorStop(0, core); g.addColorStop(0.13, core); g.addColorStop(0.22, tint(0.75)); g.addColorStop(0.45, tint(0.18)); g.addColorStop(1, tint(0));
  }
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  st["spr_" + name] = { id, c };
  return c;
}
