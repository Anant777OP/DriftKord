// Backdrops for the Anime themes: seven original scenes, painted in code (there are no image files).
// Each layer is painted once per window size. After that the graphics card only slides, fades or
// scales the finished pictures, so a scene costs next to nothing while music plays.
import { CAST, drawCharacter } from "./animeCast";
import { brush, clouds } from "./animePaint";

export type SceneId = "summer" | "mirror" | "sakura" | "starfall" | "crossing" | "festival" | "manga";
type Ctx = CanvasRenderingContext2D; // in the painter it is really an OffscreenCanvas context, which has the same tools
/** a spare sheet to paint on (works inside the background painter, where there is no page) */
const sheet = (w: number, h: number) => new OffscreenCanvas(Math.max(1, Math.round(w)), Math.max(1, Math.round(h))) as unknown as HTMLCanvasElement;
export interface SceneLayer {
  /** how the finished picture moves */
  move: "still" | "drift" | "drift-far" | "sway" | "twinkle" | "rise" | "burst" | "fall" | "flicker";
  /** part of the window it covers, as fractions: x, y, width, height (whole window if missing) */
  box?: [number, number, number, number];
  secs?: number; delay?: number;
  /** size of the brush it is gone over with, in thousandths of the window height */
  brush?: number;
  paint: (ctx: Ctx, w: number, h: number) => void;
}

const TAU = Math.PI * 2;
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const smooth = (a: number, b: number, v: number) => { const k = Math.max(0, Math.min(1, (v - a) / (b - a))); return k * k * (3 - 2 * k); };
/** the same seed always paints the same picture */
function dice(seed: number) {
  const next = () => { seed = (seed + 0x6d2b79f5) | 0; let q = Math.imul(seed ^ (seed >>> 15), 1 | seed); q = (q + Math.imul(q ^ (q >>> 7), 61 | q)) ^ q; return ((q ^ (q >>> 14)) >>> 0) / 4294967296; };
  return { r: next, in: (a: number, b: number) => a + (b - a) * next(), pick: <T,>(l: readonly T[]) => l[(next() * l.length) | 0] };
}
type Dice = ReturnType<typeof dice>;
const alpha = (hex: string, a: number) => `rgba(${parseInt(hex.slice(1, 3), 16)},${parseInt(hex.slice(3, 5), 16)},${parseInt(hex.slice(5, 7), 16)},${a})`;
function blend(a: string, b: string, k: number) {
  const c = (i: number) => Math.round(mix(parseInt(a.slice(i, i + 2), 16), parseInt(b.slice(i, i + 2), 16), k)).toString(16).padStart(2, "0");
  return "#" + c(1) + c(3) + c(5);
}
function wash(c: Ctx, x: number, y: number, w: number, h: number, stops: [number, string][]) {
  const g = c.createLinearGradient(0, y, 0, y + h);
  stops.forEach(([k, s]) => g.addColorStop(k, s));
  c.fillStyle = g; c.fillRect(x, y, w, h);
}
function glow(c: Ctx, x: number, y: number, r: number, col: string, a: number, mode: GlobalCompositeOperation = "lighter") {
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, alpha(col, a)); g.addColorStop(0.35, alpha(col, a * 0.42)); g.addColorStop(1, alpha(col, 0));
  c.save(); c.globalCompositeOperation = mode; c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2); c.restore();
}
function shape(c: Ctx, pts: [number, number][], fill: string | CanvasGradient) {
  c.fillStyle = fill; c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); c.fill();
}
/** a ridge line made of a few waves */
function ridge(d: Dice, rough: number) {
  const w = Array.from({ length: 6 }, (_, i) => [d.in(0, TAU), Math.pow(1.85, i) * d.in(0.85, 1.15), Math.pow(rough, i)]);
  const sum = w.reduce((s, q) => s + q[2], 0);
  return (u: number) => w.reduce((s, [p, f, a]) => s + Math.sin(u * f * 3 + p) * a, 0) / sum;
}
function land(c: Ctx, w: number, h: number, top: (u: number) => number, fill: string | CanvasGradient, floor = h) {
  c.fillStyle = fill; c.beginPath(); c.moveTo(-2, floor);
  for (let x = -2; x <= w + 4; x += 4) c.lineTo(x, top(x / w));
  c.lineTo(w + 4, floor); c.closePath(); c.fill();
}

/** long thin streaks of high cloud */
function wisps(c: Ctx, d: Dice, w: number, y0: number, y1: number, n: number, col: string, a: number) {
  for (let i = 0; i < n; i++) {
    const x = d.in(-0.1, 1.05) * w, y = d.in(y0, y1), L = d.in(0.08, 0.3) * w, t = d.in(0.0015, 0.007) * w;
    c.save(); c.translate(x, y); c.rotate(d.in(-0.06, 0.02)); c.scale(L, t);
    const g = c.createRadialGradient(0, 0, 0, 0, 0, 1); g.addColorStop(0, alpha(col, a * d.in(0.5, 1))); g.addColorStop(1, alpha(col, 0));
    c.fillStyle = g; c.fillRect(-1, -1, 2, 2); c.restore();
  }
}
function stars(c: Ctx, d: Dice, w: number, h: number, n: number, tint: readonly string[], size = 1, falloff = 1) {
  for (let i = 0; i < n; i++) {
    const v = d.r(), y = v * h; if (d.r() < Math.pow(v, 1.2) * falloff) continue;
    const m = Math.pow(d.r(), 4), r = size * mix(0.45, 1.7, m), x = d.r() * w, col = d.pick(tint);
    c.fillStyle = alpha(col, d.in(0.35, 1)); c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
    if (m > 0.55) { glow(c, x, y, r * 6, col, 0.5); c.strokeStyle = alpha(col, 0.55); c.lineWidth = size * 0.5; c.beginPath(); c.moveTo(x - r * 5, y); c.lineTo(x + r * 5, y); c.moveTo(x, y - r * 5); c.lineTo(x, y + r * 5); c.stroke(); }
  }
}

/** somebody seen from behind, wearing headphones. s = height, feet at (x, y) */
function person(c: Ctx, x: number, y: number, s: number, o: { hair: string; coat: string; legs: string; phones: string; skirt?: boolean; long?: boolean; sit?: boolean; rim?: string }) {
  c.save(); c.translate(x, y); c.scale(s, s); c.lineCap = "round"; c.lineJoin = "round";
  if (o.sit) c.translate(0, 0.46);
  else {
    c.strokeStyle = o.legs; c.lineWidth = o.skirt ? 0.048 : 0.07;
    c.beginPath(); c.moveTo(-0.043, -0.45); c.lineTo(-0.05, -0.03); c.moveTo(0.043, -0.45); c.lineTo(0.052, -0.03); c.stroke();
    c.lineWidth = 0.05; c.strokeStyle = o.hair; c.beginPath(); c.moveTo(-0.052, -0.018); c.lineTo(-0.066, -0.018); c.moveTo(0.054, -0.018); c.lineTo(0.068, -0.018); c.stroke();
  }
  if (o.skirt && !o.sit) { c.fillStyle = blend(o.coat, "#101830", 0.5); c.beginPath(); c.moveTo(-0.08, -0.54); c.lineTo(0.08, -0.54); c.lineTo(0.135, -0.33); c.quadraticCurveTo(0, -0.3, -0.135, -0.33); c.fill(); }
  c.strokeStyle = blend(o.coat, "#0a0a18", 0.16); c.lineWidth = 0.056; // arms, hands in pockets
  c.beginPath(); c.moveTo(-0.108, -0.73); c.quadraticCurveTo(-0.165, -0.6, -0.105, -0.485); c.moveTo(0.108, -0.73); c.quadraticCurveTo(0.165, -0.6, 0.105, -0.485); c.stroke();
  c.fillStyle = o.coat; c.beginPath(); c.moveTo(-0.045, -0.8); c.quadraticCurveTo(-0.13, -0.785, -0.13, -0.72); c.lineTo(-0.1, -0.44); c.quadraticCurveTo(0, -0.42, 0.1, -0.44); c.lineTo(0.13, -0.72); c.quadraticCurveTo(0.13, -0.785, 0.045, -0.8); c.fill();
  if (o.rim) { c.strokeStyle = o.rim; c.lineWidth = 0.012; c.beginPath(); c.moveTo(-0.05, -0.795); c.quadraticCurveTo(-0.13, -0.785, -0.13, -0.72); c.lineTo(-0.102, -0.46); c.stroke(); }
  c.fillStyle = o.hair;
  c.beginPath(); c.ellipse(0, -0.9, 0.098, 0.1, 0, 0, TAU); c.fill();
  const drop = o.long ? -0.58 : -0.775; // locks of hair
  c.beginPath(); c.moveTo(-0.097, -0.9);
  for (let i = 0; i <= 6; i++) { const u = i / 6, X = mix(-0.095, 0.095, u); c.lineTo(X, drop + (i % 2 ? 0.024 : -0.012)); }
  c.lineTo(0.097, -0.9); c.fill();
  c.beginPath(); c.moveTo(-0.03, -0.99); c.quadraticCurveTo(0, -1.045, 0.05, -1.03); c.quadraticCurveTo(0.02, -1.01, 0.03, -0.98); c.fill();
  if (o.rim) { c.strokeStyle = o.rim; c.lineWidth = 0.011; c.beginPath(); c.ellipse(0, -0.9, 0.095, 0.097, 0, Math.PI * 0.95, Math.PI * 1.4); c.stroke(); }
  c.strokeStyle = o.phones; c.lineWidth = 0.022; c.beginPath(); c.arc(0, -0.895, 0.112, Math.PI * 1.03, Math.PI * 1.97); c.stroke();
  c.lineWidth = 0.044; c.beginPath(); c.moveTo(-0.108, -0.905); c.lineTo(-0.108, -0.862); c.moveTo(0.108, -0.905); c.lineTo(0.108, -0.862); c.stroke();
  c.restore();
}
function cat(c: Ctx, x: number, y: number, s: number, col: string) {
  c.save(); c.translate(x, y); c.scale(s, s); c.fillStyle = col; c.strokeStyle = col; c.lineCap = "round";
  c.beginPath(); c.moveTo(-0.26, 0); c.quadraticCurveTo(-0.3, -0.42, -0.06, -0.6); c.lineTo(0.1, -0.6); c.quadraticCurveTo(0.28, -0.4, 0.26, 0); c.fill();
  c.beginPath(); c.ellipse(0.02, -0.7, 0.2, 0.165, 0, 0, TAU); c.fill();
  shape(c, [[-0.17, -0.74], [-0.15, -1], [-0.02, -0.84]], col); shape(c, [[0.21, -0.74], [0.19, -1], [0.06, -0.84]], col);
  c.lineWidth = 0.085; c.beginPath(); c.moveTo(0.2, -0.05); c.bezierCurveTo(0.55, 0, 0.6, -0.3, 0.44, -0.42); c.stroke(); c.restore();
}
function pole(c: Ctx, x: number, y: number, s: number, col: string, lit: string) {
  c.fillStyle = col; c.fillRect(x - s * 0.011, y - s, s * 0.022, s);
  c.fillStyle = lit; c.fillRect(x - s * 0.011, y - s, s * 0.005, s);
  for (const [k, L] of [[0.95, 0.15], [0.86, 0.12]]) {
    c.fillStyle = col; c.fillRect(x - s * L, y - s * k, s * L * 2, s * 0.013);
    for (const q of [-0.95, -0.55, 0.55, 0.95]) { c.fillStyle = lit; c.fillRect(x + s * L * q - s * 0.006, y - s * k - s * 0.022, s * 0.012, s * 0.022); }
  }
  c.fillStyle = blend(col, "#8a98a8", 0.35); c.beginPath(); c.roundRect(x + s * 0.014, y - s * 0.79, s * 0.045, s * 0.09, s * 0.008); c.fill();
}
function wire(c: Ctx, x0: number, y0: number, x1: number, y1: number, sag: number, col: string, t: number) {
  c.strokeStyle = col; c.lineWidth = t; c.beginPath(); c.moveTo(x0, y0); c.quadraticCurveTo((x0 + x1) / 2, (y0 + y1) / 2 + sag * 2, x1, y1); c.stroke();
}
function grass(c: Ctx, d: Dice, w: number, top: (u: number) => number, h: number, n: number, cols: readonly string[], len: number) {
  for (let i = 0; i < n; i++) {
    const k = i / n, u = d.r(), y = mix(top(u) + len * 0.1, h * 1.03, Math.pow(k, 1.15)), L = len * mix(0.35, 1.25, k) * d.in(0.6, 1.2), lean = d.in(-0.15, 0.6) * L, x = u * w, t = L * 0.055;
    c.fillStyle = blend(d.pick(cols), cols[0], k * 0.45);
    c.beginPath(); c.moveTo(x - t, y); c.quadraticCurveTo(x, y - L * 0.6, x + lean, y - L); c.quadraticCurveTo(x + t, y - L * 0.5, x + t, y); c.fill();
  }
}
/** turns the picture above y0 into a rippled reflection below it */
function mirror(c: Ctx, w: number, y0: number, h: number, a: number, squash: number, blur: number) {
  const src = sheet(w, y0); src.getContext("2d")!.drawImage(c.canvas, 0, 0);
  c.save(); c.beginPath(); c.rect(0, y0, w, h - y0); c.clip(); c.globalAlpha = a; c.filter = `blur(${blur.toFixed(1)}px)`;
  c.translate(0, y0); c.scale(1, -squash); c.drawImage(src, 0, -y0); c.restore();
}
function ripples(c: Ctx, d: Dice, w: number, y0: number, y1: number, n: number, col: string, a: number, cx = 0.5, spread = 1.2) {
  for (let i = 0; i < n; i++) {
    const k = Math.pow(d.r(), 1.4), y = mix(y0, y1, k), L = w * mix(0.006, 0.05, k) * d.in(0.4, 1.4), x = w * (cx + (d.r() - d.r()) * spread * 0.5 * mix(0.7, 1.1, k));
    c.fillStyle = alpha(col, a * d.in(0.3, 1)); c.beginPath(); c.ellipse(x, y, L, Math.max(0.5, (y1 - y0) * mix(0.0016, 0.006, k)), 0, 0, TAU); c.fill();
  }
}

const JP = `"Yu Gothic UI", "Yu Gothic", Meiryo, "MS Gothic", sans-serif`;
// ------------------------------------------------------------------ things to build streets with
type V3 = [number, number, number];
type Eye = (x: number, y: number, z: number) => [number, number];
/** a camera: vanishing point, zoom and height above the ground, in metres */
const camera = (vx: number, vy: number, f: number, up: number): Eye => (x, y, z) => [vx + (x * f) / z, vy + ((up - y) * f) / z];
type Wall = (u: number, v: number) => [number, number];
const wall = (e: Eye, o: V3, u: V3, v: V3): Wall => (a, b) => e(o[0] + u[0] * a + v[0] * b, o[1] + u[1] * a + v[1] * b, o[2] + u[2] * a + v[2] * b);
const patch = (c: Ctx, W: Wall, u0: number, v0: number, u1: number, v1: number, col: string | CanvasGradient) => shape(c, [W(u0, v0), W(u1, v0), W(u1, v1), W(u0, v1)], col);
function line(c: Ctx, a: [number, number], b: [number, number], col: string, t: number) { c.strokeStyle = col; c.lineWidth = t; c.beginPath(); c.moveTo(...a); c.lineTo(...b); c.stroke(); }
const INK = "#2b3a63";

function windowOn(c: Ctx, W: Wall, u: number, v: number, du: number, dv: number, t: number, d: Dice, night = false) {
  patch(c, W, u - du * 0.08, v - dv * 0.08, u + du * 1.08, v + dv * 1.08, night ? "#1a1530" : "#e9ecf2");
  patch(c, W, u, v, u + du, v + dv, night ? d.pick(["#ffd58a", "#ffbe6b", "#2b2850"]) : "#4d6f9a");
  if (!night) { shape(c, [W(u, v + dv), W(u + du * 0.55, v + dv), W(u + du * 0.2, v), W(u, v)], "rgba(190,226,248,.75)"); if (d.r() < 0.5) patch(c, W, u + du * 0.52, v, u + du * 0.96, v + dv, "rgba(250,246,236,.8)"); }
  line(c, W(u + du / 2, v), W(u + du / 2, v + dv), night ? "#1a1530" : "#dfe4ec", t * 1.6); line(c, W(u, v + dv * 0.5), W(u + du, v + dv * 0.5), night ? "#1a1530" : "rgba(223,228,236,.8)", t);
  c.strokeStyle = alpha(INK, 0.55); c.lineWidth = t; c.stroke(new Path2D(`M ${W(u, v)} L ${W(u + du, v)} L ${W(u + du, v + dv)} L ${W(u, v + dv)} Z`));
}
interface House { x: number; w: number; z: number; len: number; y: number; h: number; wall: [string, string]; roof: [string, string]; floors?: number; balcony?: boolean; rail?: string }
/** a tiled-roof house beside the street; x is the wall facing us across the road, w goes away from it */
function house(c: Ctx, d: Dice, e: Eye, o: House, t: number) {
  const { x, w, z, len, y, h } = o, out = Math.sign(w), floors = o.floors ?? 2, eave = 0.55, rh = Math.abs(w) * 0.3;
  const side = wall(e, [x, y, z], [0, 0, len], [0, h, 0]), front = wall(e, [x, y, z], [w, 0, 0], [0, h, 0]);
  patch(c, front, 0, -0.4, 1, 1, o.wall[1]); shape(c, [front(0, 1), front(1, 1), e(x + w / 2, y + h + rh, z)], o.wall[1]);
  patch(c, side, 0, -0.4, 1, 1, o.wall[0]);
  for (const W of [side, front]) for (let i = 0; i < 9; i++) { const u = d.r(), v = d.r() * 0.8; patch(c, W, u, v, u + d.in(0.03, 0.2), v + d.in(0.01, 0.05), alpha(d.pick(["#ffffff", "#8b95b5"]), 0.16)); } // weathering
  for (let f = 0; f < floors; f++) {
    const v = (f + 0.32) / floors, dv = 0.4 / floors, n = Math.max(2, Math.round(len / 2.6));
    for (let i = 0; i < n; i++) if (d.r() < 0.86) windowOn(c, side, (i + 0.22) / n, v, 0.52 / n, dv, t, d);
    if (d.r() < 0.9) windowOn(c, front, 0.2, v, 0.24, dv, t, d); if (d.r() < 0.7) windowOn(c, front, 0.58, v, 0.22, dv, t, d);
    if (f) { patch(c, side, 0, f / floors - 0.012, 1, f / floors + 0.012, alpha(INK, 0.22)); patch(c, front, 0, f / floors - 0.012, 1, f / floors + 0.012, alpha(INK, 0.22)); }
  }
  patch(c, side, 0.04, 0, 0.04 + 1.1 / len, 0.62 / floors, "#6b5140"); line(c, side(0.04 + 0.9 / len, 0.3 / floors), side(0.04 + 0.9 / len, 0.34 / floors), "#e8d7a0", t * 2);
  if (o.balcony) { // rail, floor and washing
    const X = x - out * 0.95, B = wall(e, [X, y + h * 0.5, z + len * 0.22], [0, 0, len * 0.62], [0, 1, 0]);
    shape(c, [e(x, y + h * 0.5, z + len * 0.22), e(X, y + h * 0.5, z + len * 0.22), e(X, y + h * 0.5, z + len * 0.84), e(x, y + h * 0.5, z + len * 0.84)], alpha(INK, 0.55));
    for (let i = 0; i < 4; i++) patch(c, B, 0.1 + i * 0.2, 0.75, 0.22 + i * 0.2, 1.7, d.pick(["#ffffff", "#ffd9e0", "#cfe6ff", "#fff1c2"]));
    line(c, B(0.02, 1.72), B(0.98, 1.72), "#8a94ad", t); patch(c, B, 0, 0.9, 1, 1, o.rail ?? "#f4f6fa"); patch(c, B, 0, 0, 1, 0.1, o.rail ?? "#f4f6fa");
    for (let i = 0; i <= 14; i++) line(c, B(i / 14, 0), B(i / 14, 1), o.rail ?? "#f4f6fa", t * 1.5);
  }
  { const A = wall(e, [x - out * 0.02, y + 0.2, z + len * 0.72], [0, 0, 0.9], [0, 0.75, 0]); patch(c, A, 0, 0, 1, 1, "#dde2ea"); const [ax, ay] = A(0.42, 0.5), r = Math.abs(A(0.42, 0.9)[1] - ay); c.fillStyle = "#8d98b2"; c.beginPath(); c.arc(ax, ay, r, 0, TAU); c.fill(); } // air conditioner
  // the roof: far slope, then the near one with rows of tiles
  const ridgeA: V3 = [x + w / 2, y + h + rh, z - 0.35], E0: V3 = [x - out * eave, y + h - 0.12, z - 0.35], E1: V3 = [x + w + out * eave, y + h - 0.12, z - 0.35], L = len + 0.7;
  shape(c, [e(...E1), e(E1[0], E1[1], E1[2] + L), e(ridgeA[0], ridgeA[1], ridgeA[2] + L), e(...ridgeA)], o.roof[1]);
  const slope = wall(e, E0, [0, 0, L], [ridgeA[0] - E0[0], ridgeA[1] - E0[1], 0]);
  patch(c, slope, 0, 0, 1, 1, o.roof[0]);
  for (let i = 0; i < 8; i++) { const v = i / 8; for (let q = 0; q < 26; q++) if (d.r() < 0.55) patch(c, slope, q / 26, v, (q + 0.92) / 26, v + 0.115, alpha(d.pick(["#ffffff", o.roof[1], o.roof[1], "#ffd9b0"]), d.in(0.08, 0.32))); line(c, slope(0, v), slope(1, v), alpha(INK, 0.32), t); }
  for (let q = 0; q <= 26; q++) line(c, slope(q / 26, 0), slope(q / 26, 1), alpha(INK, 0.13), t * 0.8);
  shape(c, [e(...E0), e(...ridgeA), e(ridgeA[0], ridgeA[1] - 0.3, ridgeA[2]), e(E0[0], E0[1] - 0.26, E0[2])], "#f0ead9"); shape(c, [e(...E1), e(...ridgeA), e(ridgeA[0], ridgeA[1] - 0.3, ridgeA[2]), e(E1[0], E1[1] - 0.26, E1[2])], "#cfc6bd");
  patch(c, wall(e, [E0[0], E0[1] - 0.2, E0[2]], [0, 0, L], [0, 0.2, 0]), 0, 0, 1, 1, "#7d7f9c"); // gutter
  line(c, e(...ridgeA), e(ridgeA[0], ridgeA[1], ridgeA[2] + L), alpha("#ffffff", 0.7), t * 2.2);
  c.strokeStyle = alpha(INK, 0.6); c.lineWidth = t * 1.1; for (const [p, q] of [[side(0, 0), side(0, 1)], [side(1, 0), side(1, 1)], [front(1, 0), front(1, 1)]]) { c.beginPath(); c.moveTo(...p); c.lineTo(...q); c.stroke(); }
}
/** a mass of leaves: dark underneath, brighter clumps towards the light, single leaves at the rim */
function foliage(c: Ctx, d: Dice, x: number, y: number, rx: number, ry: number, tones: readonly [string, string, string, string], leaf: number, dense = 1) {
  const n = Math.round(clampN((rx * ry) / (leaf * leaf * 24), 6, 60) * dense), clumps = Array.from({ length: n }, () => { const a = d.r() * TAU, k = Math.sqrt(d.r()); return { x: x + Math.cos(a) * k * rx * 0.86, y: y + Math.sin(a) * k * ry * 0.86, r: Math.min(rx, ry) * d.in(0.22, 0.42) }; }).sort((a, b) => a.y - b.y);
  const dab = (X: number, Y: number, s: number, col: string) => { c.fillStyle = col; c.beginPath(); c.ellipse(X, Y, s * d.in(0.8, 1.5), s * d.in(0.4, 0.8), d.in(-0.9, 0.9), 0, TAU); c.fill(); };
  const m = (r: number, q: number) => Math.min(110, Math.max(10, Math.round((r * r) / (leaf * leaf) * q)));
  c.fillStyle = tones[0]; c.beginPath(); c.ellipse(x, y + ry * 0.08, rx * 0.62, ry * 0.58, 0, 0, TAU); c.fill();
  for (const p of clumps) {
    c.fillStyle = blend(tones[0], tones[1], 0.25); c.beginPath(); c.arc(p.x, p.y, p.r * 0.78, 0, TAU); c.fill();
    const out = (count: number, sx: number, sy: number, reach: number, s: number, col: () => string) => { for (let i = 0; i < count; i++) { const a = d.r() * TAU, k = Math.pow(d.r(), 0.45) * reach; dab(p.x + sx * p.r + Math.cos(a) * p.r * k, p.y + sy * p.r + Math.sin(a) * p.r * k, leaf * s, col()); } };
    out(m(p.r, 1.7), 0, 0.04, 1.14, 1.1, () => blend(tones[0], tones[1], d.r() * 0.4));
    out(m(p.r, 1.7), -0.06, -0.12, 0.98, 1.05, () => blend(tones[1], tones[0], d.r() * 0.35));
    out(m(p.r, 0.8), -0.2, -0.36, 0.66, 0.95, () => blend(tones[2], tones[1], d.r() * 0.45));
    out(m(p.r, 0.32), -0.3, -0.52, 0.46, 0.8, () => blend(tones[3], tones[2], d.r() * 0.5));
  }
}
const clampN = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const GREEN = ["#1d4a58", "#2f7a5e", "#62ab5c", "#c3dc78"] as const, BLOSSOM = ["#cb7fa6", "#efa6c2", "#fdc9d8", "#fff3f3"] as const;
/** street poles with crossarms, a transformer and sagging wires between them */
function poles(c: Ctx, e: Eye, at: V3[], H: number, t: number, col: string, lit: string, lean: number[] = []) {
  const top = (p: V3, i: number, k: number, q: number) => e(p[0] + (lean[i] ?? 0) * H * k + q, p[1] + H * k, p[2]);
  for (let i = 0; i + 1 < at.length; i++) for (const [k, q] of [[0.97, -0.9], [0.97, 0], [0.97, 0.9], [0.86, -0.7], [0.86, 0.7], [0.7, 0.1]]) {
    const a = top(at[i], i, k, q), b = top(at[i + 1], i + 1, k, q); c.strokeStyle = alpha(col, 0.9); c.lineWidth = t * clampN(6 / Math.min(at[i][2], at[i + 1][2]), 0.35, 1.5); c.beginPath(); c.moveTo(...a); c.quadraticCurveTo((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + Math.abs(a[0] - b[0]) * 0.05 + Math.abs(a[1] - b[1]) * 0.12, ...b); c.stroke();
  }
  at.map((p, i) => [p, i] as const).sort((a, b) => b[0][2] - a[0][2]).forEach(([p, i]) => {
    const s = Math.abs(e(p[0] + 1, 0, p[2])[0] - e(p[0], 0, p[2])[0]), a = top(p, i, 0, 0), b = top(p, i, 1, 0);
    c.lineCap = "butt"; line(c, a, b, col, s * 0.27); line(c, [a[0] - s * 0.08, a[1]], [b[0] - s * 0.08, b[1]], lit, s * 0.07);
    for (const [k, L] of [[0.97, 1.1], [0.86, 0.85]]) { line(c, top(p, i, k, -L), top(p, i, k, L), col, s * 0.13); for (const q of [-0.95, -0.45, 0.45, 0.95]) { const [X, Y] = top(p, i, k, L * q); c.fillStyle = lit; c.fillRect(X - s * 0.05, Y - s * 0.24, s * 0.1, s * 0.2); } }
    const [tx, ty] = top(p, i, 0.74, 0.34); c.fillStyle = blend(col, "#9fb2c8", 0.4); c.beginPath(); c.roundRect(tx - s * 0.2, ty, s * 0.42, s * 0.82, s * 0.08); c.fill(); c.fillStyle = lit; c.fillRect(tx - s * 0.16, ty + s * 0.08, s * 0.07, s * 0.62);
    line(c, top(p, i, 0.6, -0.2), top(p, i, 0.6, 0.35), col, s * 0.1);
  });
}

// ------------------------------------------------------------------ Endless Summer: a steep street down to the sea
const SKY = { lit: "#fffdf6", warm: "#fbe9e6", mid: "#b4dcf2", shade: "#73b4de" };
const HEAPS: [number, number, number, number][] = [[0.74, 0.5, 0.27, 0.5], [0.5, 0.52, 0.2, 0.27], [0.2, 0.4, 0.13, 0.15], [0.06, 0.52, 0.17, 0.2], [0.93, 0.44, 0.16, 0.3], [0.36, 0.2, 0.07, 0.05], [0.34, 0.52, 0.12, 0.09]];
const summer: SceneLayer[] = [
  { move: "still", paint: (c, w, h) => { wash(c, 0, 0, w, h, [[0, "#0f6fc6"], [0.2, "#2a98e0"], [0.38, "#6ccbee"], [0.52, "#c9f1f4"], [1, "#c9f1f4"]]); wisps(c, dice(3), w, h * 0.04, h * 0.3, 16, "#ffffff", 0.35); brush(c, h * 0.006, 0.2); } },
  { move: "drift", paint: (c, w, h) => clouds(c, w, h, HEAPS, { ...SKY, seed: 11, grain: 5.2 }) },
  { move: "still", brush: 3.4, paint: (c, w, h) => {
    const d = dice(41), hz = h * 0.525, t = h * 0.0011, f = h * 0.92, vx = w * 0.46, e = camera(vx, hz, f, 4.4), fall = 0.13;
    // sea, islands, beach
    wash(c, 0, hz, w, h * 0.3, [[0, "#9fe0ee"], [0.12, "#5cbfe2"], [0.5, "#2f97d2"], [1, "#2a86c4"]]);
    ripples(c, d, w, hz + 2, h * 0.7, 380, "#eafcff", 0.5, 0.45, 1.3);
    const isle = (cx: number, W: number, H: number, a: string, b: string, y = 0) => { const r = ridge(d, 0.6), q = c.createLinearGradient(0, hz - H * h, 0, hz + y * h); q.addColorStop(0, a); q.addColorStop(1, b); land(c, w, h, (u) => hz + y * h - H * h * Math.max(0, 1 - Math.pow((u - cx) / W, 2)) * (0.75 + 0.25 * r(u * 5)), q, hz + y * h); };
    isle(0.3, 0.13, 0.034, "#6fb3c4", "#8fcfd6"); isle(0.62, 0.16, 0.05, "#5fa7b4", "#8accd0"); isle(0.7, 0.07, 0.036, "#4a9a8c", "#79bfa0", 0.02);
    const coast = (u: number) => h * (0.665 - 0.075 * smooth(0.5, 0.86, u) - 0.03 * smooth(0.35, 0.05, u) + 0.006 * Math.sin(u * 26));
    land(c, w, h, (u) => coast(u) - h * 0.012, "#eafcf6"); land(c, w, h, (u) => coast(u) - h * 0.007, "#f4e6c4"); land(c, w, h, (u) => coast(u) + h * 0.008, "#7fbd86");
    // the town below: roofs and gardens
    for (let i = 0; i < 420; i++) {
      const k = Math.pow(i / 420, 1.25), x = d.in(-0.02, 1.02) * w, y = mix(coast(x / w) + h * 0.014, h * 0.86, k), s = h * mix(0.011, 0.05, k), haze = 0.5 * (1 - k);
      if (d.r() < 0.42) { foliage(c, d, x, y, s * 1.5, s * 0.9, GREEN.map((g) => blend(g, "#a9dbe4", haze)) as unknown as typeof GREEN, Math.max(1.6 * t * 1000 / 1000, s * 0.1), 0.7); continue; }
      const W = s * d.in(1.2, 2.1), H = s * d.in(0.7, 1.1), r = blend(d.pick(["#d9785c", "#c9694f", "#7286a8", "#5d7396", "#e29a72", "#4f8f98"]), "#bfe2ea", haze), wl = blend(d.pick(["#fff6e8", "#f2efe8", "#e2e8f0"]), "#d4eef2", haze);
      c.fillStyle = wl; c.fillRect(x, y - H, W, H); c.fillStyle = blend(wl, "#5a7fae", 0.32); c.fillRect(x + W * 0.66, y - H, W * 0.34, H);
      shape(c, [[x - W * 0.08, y - H], [x + W * 0.16, y - H - s * 0.5], [x + W * 0.88, y - H - s * 0.5], [x + W * 1.08, y - H]], r); shape(c, [[x + W * 0.62, y - H], [x + W * 0.74, y - H - s * 0.5], [x + W * 0.88, y - H - s * 0.5], [x + W * 1.08, y - H]], blend(r, "#2f4470", 0.28));
      c.fillStyle = blend("#3f5f8c", "#bfe2ea", haze); for (let q = 0; q < 3; q++) c.fillRect(x + W * (0.1 + q * 0.19), y - H * 0.68, W * 0.1, H * 0.32);
    }
    for (let i = 0; i < 5; i++) { const x = w * d.in(0.1, 0.9), y = h * d.in(0.66, 0.74); line(c, [x, y], [x, y - h * 0.05], "#5a7490", t * 1.5); line(c, [x - h * 0.008, y - h * 0.045], [x + h * 0.008, y - h * 0.045], "#5a7490", t); }
    // our street, falling away from us
    const G = (z: number) => -fall * z, road = (x0: number, x1: number, z0: number, z1: number, col: string) => shape(c, [e(x0, G(z0), z0), e(x1, G(z0), z0), e(x1, G(z1), z1), e(x0, G(z1), z1)], col);
    const end = 34;
    for (const [x0, x1] of [[-14, -4.2], [4.2, 16]]) road(x0, x1, 1.6, end, "#8fb27c");
    road(-4.4, 4.4, 1.6, end, "#c3c6d2"); road(-3.3, 3.3, 1.6, end, "#8d94ad"); // pavement, asphalt
    for (let i = 0; i < 90; i++) { const z = 2 + 30 * Math.pow(d.r(), 1.6), x = d.in(-3.2, 3); road(x, x + d.in(0.2, 1.2), z, z + d.in(0.1, 0.8), alpha(d.pick(["#ffffff", "#5b648a"]), 0.12)); }
    for (const x of [-3.05, 2.95]) road(x, x + 0.16, 1.6, end, "#fbfaf4");
    for (let z = 2; z < end; z += 2.6) road(-0.07, 0.07, z, z + 1.3, "rgba(255,255,255,.75)");
    for (let i = 0; i < 26; i++) for (const s of [-1, 1]) { const z = 1.8 + i * 1.2; line(c, e(s * 3.3, G(z), z), e(s * 4.4, G(z), z), "rgba(70,82,124,.4)", t); }
    for (const s of [-1, 1]) line(c, e(s * 3.32, G(1.6), 1.6), e(s * 3.32, G(end), end), "#eef0f4", t * 3);
    // houses, far to near
    const left: House[] = [{ x: -5, w: -7, z: 25, len: 7, y: G(25), h: 5, wall: ["#cfd3e2", "#b6bcd4"], roof: ["#d0705a", "#a3504c"] }, { x: -5, w: -7, z: 15.5, len: 8, y: G(16), h: 5.4, wall: ["#c3cbe0", "#a9b3d0"], roof: ["#6b7fa8", "#4b5d88"], balcony: true }];
    const right: House[] = [{ x: 5, w: 7, z: 27, len: 7, y: G(27), h: 4.6, wall: ["#fff3dd", "#d9d3dc"], roof: ["#7d92b8", "#566a94"] }, { x: 5, w: 7, z: 17.5, len: 7.5, y: G(18), h: 5.2, wall: ["#fff8ea", "#d5d2de"], roof: ["#e08a62", "#b3604e"], balcony: true }, { x: 5, w: 8, z: 8.6, len: 7, y: G(9), h: 5.4, wall: ["#fff4e0", "#cfcfe0"], roof: ["#d9785c", "#a8544c"], balcony: true, rail: "#5e7fa6" }];
    [...left, ...right].sort((a, b) => b.z - a.z).forEach((o) => {
      house(c, d, e, o, t);
      const s = Math.sign(o.x); for (let i = 0; i < 4; i++) { const z = o.z + o.len * (0.05 + i * 0.3), [X, Y] = e(s * 4.75, G(z) + 0.35, z), S = f / z; foliage(c, d, X, Y, S * 0.75, S * 0.62, GREEN, clampN(S * 0.085, 1.6, 9), 0.8); }
    });
    // shade thrown across the road by the left side
    c.save(); c.globalCompositeOperation = "multiply"; c.fillStyle = "#9aa6dc"; c.beginPath();
    c.moveTo(...e(-4.4, G(1.6), 1.6)); for (let i = 0; i <= 60; i++) { const z = 1.6 + (end - 1.6) * Math.pow(i / 60, 2.2), x = -0.5 + 1.3 * Math.sin(z * 0.62 + 0.6) + 0.3 * Math.sin(z * 2.1) + 0.1 * Math.sin(z * 6.7); c.lineTo(...e(x, G(z), z)); } c.lineTo(...e(-4.4, G(end), end)); c.fill(); c.restore();
    poles(c, e, [[4.6, G(7.4), 7.4], [4.5, G(17), 17], [4.5, G(30), 30]], 8, t * 1.7, "#4a5b80", "#a9bdd6"); poles(c, e, [[-4.7, G(12), 12.4], [-4.7, G(26), 26]], 8, t * 1.5, "#4a5b80", "#93a8c8");
    { const a = e(4.6, G(7.4) + 7.7, 7.4), b = e(-4.7, G(12) + 7.7, 12.4); wire(c, a[0], a[1], b[0], b[1], h * 0.02, "#3c4d74", t * 1.5); wire(c, a[0], a[1] + h * 0.05, b[0], b[1] + h * 0.02, h * 0.03, "#3c4d74", t * 1.3); for (const q of [0, 0.03, 0.07]) { wire(c, a[0], a[1] + h * q, w * 1.05, a[1] - h * (0.5 - q), -h * 0.01, "#3c4d74", t * 2); wire(c, b[0], b[1] + h * q, -w * 0.05, b[1] - h * (0.3 - q), h * 0.02, "#3c4d74", t * 1.8); } }
    // a big old tree over the wall on the left, a garden on the right
    const leaf = h * 0.0082;
    patch(c, wall(e, [-4.5, G(6) - 0.4, 3], [0, -fall * 9, 9], [0, 1.9, 0]), 0, 0, 1, 1, "#a7b0cc"); for (let i = 0; i < 5; i++) { const W = wall(e, [-4.5, G(6) - 0.4, 3], [0, -fall * 9, 9], [0, 1.9, 0]); line(c, W(0, i / 5), W(1, i / 5), alpha(INK, 0.3), t); }
    for (const [x, y, rx, ry] of [[0.085, 0.36, 0.105, 0.13], [0.03, 0.5, 0.13, 0.2], [0.11, 0.55, 0.09, 0.14], [0.05, 0.72, 0.13, 0.16], [0.15, 0.73, 0.06, 0.1], [0, 0.9, 0.1, 0.14]]) foliage(c, d, x * w, y * h, rx * w, ry * h, ["#17405a", "#256d62", "#55a05c", "#bcd873"], leaf);
    for (const [x, y, rx, ry] of [[0.99, 0.3, 0.07, 0.11], [1.0, 0.86, 0.09, 0.15], [0.9, 0.95, 0.09, 0.09]]) foliage(c, d, x * w, y * h, rx * w, ry * h, ["#235a5a", "#3f8f5c", "#86c25e", "#e2ec8e"], leaf);
    c.save(); c.globalCompositeOperation = "screen"; glow(c, w * 0.42, h * 0.5, h * 0.55, "#cff6ff", 0.32); c.restore();
  } },
];

// ------------------------------------------------------------------ Sky Mirror: a railway halt in shallow water
const MIRROR: [number, number, number, number][] = [[0.36, 0.56, 0.24, 0.42], [0.18, 0.57, 0.2, 0.25], [0.62, 0.57, 0.24, 0.2], [0.9, 0.57, 0.17, 0.27], [0.8, 0.2, 0.12, 0.05], [0.66, 0.27, 0.07, 0.03]];
const WATER = 0.565;
function halt(c: Ctx, w: number, h: number, up: 1 | -1) { // up = -1 draws the reflection
  const d = dice(66), t = h * 0.0012, base = camera(w * 0.5, h * WATER, h * 0.95, 2.1), e: Eye = (x, y, z) => base(x, y * up, z);
  const col = up > 0 ? "#3d4f86" : "#5d7fb4", lit = up > 0 ? "#9db8e2" : "#9cc4e4";
  // far things: a drowned town and a radio tower, pale with distance
  for (let i = 0; i < 46; i++) { const x = d.in(-42, -13), z = 62 + d.r() * 16, H = d.in(0.8, 5.4), W = d.in(1.2, 4); patch(c, wall(e, [x, 0, z], [W, 0, 0], [0, H, 0]), 0, 0, 1, 1, alpha(d.pick(["#7da4d2", "#8db2da", "#6d95c8"]), 0.8)); if (d.r() < 0.4) line(c, e(x + W / 2, H, z), e(x + W / 2, H + d.in(1, 3), z), "#7da4d2", t); }
  const T = (y: number, q: number) => e(27 + q, y, 70);
  for (const s of [-1, 1]) line(c, T(0, s * 3), T(30, s * 0.5), alpha("#6f97cb", 0.8), t * 2.4); for (let i = 0; i < 13; i++) { const y = i * 2.3, a = mix(3, 0.5, y / 30), b = mix(3, 0.5, (y + 2.3) / 30); line(c, T(y, -a), T(y + 2.3, b), alpha("#7ba1d2", 0.75), t); line(c, T(y, a), T(y + 2.3, -b), alpha("#7ba1d2", 0.75), t); line(c, T(y, -a), T(y, a), alpha("#7ba1d2", 0.75), t); }
  patch(c, wall(e, [25.2, 22, 70], [3.6, 0, 0], [0, 1.4, 0]), 0, 0, 1, 1, alpha("#6f97cb", 0.9)); line(c, T(30, 0), T(37, 0), alpha("#6f97cb", 0.9), t * 1.6);
  poles(c, e, [[-9.5, 0, 9], [-7.6, 0, 18], [-6, 0, 33], [-4.6, 0, 60]], 8.2, t * 1.8, col, lit, [0.03, -0.05, 0.04, -0.02]);
  poles(c, e, [[13, 0, 24], [9, 0, 44]], 8, t * 1.4, col, lit, [-0.09, 0.03]);
  // the platform, its shelter and name board
  const P0 = 5.2, z0 = 11.5, W = 9, D = 5, y = 0.95, face = wall(e, [P0, 0, z0], [W, 0, 0], [0, y, 0]);
  shape(c, [e(P0, y, z0), e(P0 + W, y, z0), e(P0 + W, y, z0 + D), e(P0, y, z0 + D)], up > 0 ? "#eceff6" : "#a9c6e6"); patch(c, face, 0, 0, 1, 1, up > 0 ? "#8c9cc4" : "#7a9cce"); patch(c, wall(e, [P0, 0, z0], [0, 0, D], [0, y, 0]), 0, 0, 1, 1, up > 0 ? "#b9c5e0" : "#93b4dc");
  shape(c, [e(P0 + 0.25, y + 0.01, z0 + 0.35), e(P0 + W, y + 0.01, z0 + 0.35), e(P0 + W, y + 0.01, z0 + 0.7), e(P0 + 0.25, y + 0.01, z0 + 0.7)], "#ffd34d");
  for (let i = 1; i < 12; i++) line(c, face(i / 12, 0), face(i / 12, 1), alpha(INK, 0.25), t);
  const X = P0 + 3, Z = z0 + 3.4, back = wall(e, [X, y, Z + 1.2], [5, 0, 0], [0, 2.6, 0]); patch(c, back, 0, 0, 1, 1, up > 0 ? "#6d86b8" : "#7396c6"); for (let i = 1; i < 14; i++) line(c, back(i / 14, 0), back(i / 14, 1), alpha(INK, 0.3), t);
  patch(c, back, 0.12, 0.42, 0.4, 0.8, "#fff6e0"); patch(c, back, 0.5, 0.42, 0.66, 0.84, "#ff8d7a"); patch(c, back, 0.7, 0.42, 0.88, 0.84, "#8fd8e8"); patch(c, wall(e, [X + 0.4, y, Z + 0.6], [4.1, 0, 0], [0, 0.5, 0]), 0, 0.7, 1, 1, "#d98a5c"); // posters and bench
  for (const q of [0, 5]) patch(c, wall(e, [X + q, y, Z - 0.6], [0.14, 0, 0], [0, 2.75, 0]), 0, 0, 1, 1, up > 0 ? "#f2f4fa" : "#b9d2ec");
  shape(c, [e(X - 0.6, y + 2.75, Z - 1), e(X + 5.6, y + 2.75, Z - 1), e(X + 5.6, y + 3.15, Z + 1.6), e(X - 0.6, y + 3.15, Z + 1.6)], up > 0 ? "#d9715c" : "#a88fb4"); patch(c, wall(e, [X - 0.6, y + 2.6, Z - 1], [6.2, 0, 0], [0, 0.22, 0]), 0, 0, 1, 1, up > 0 ? "#a94c4a" : "#8a7cae");
  const S = wall(e, [P0 + 0.7, y, z0 + 1.2], [1.7, 0, 0], [0, 1.9, 0]); patch(c, S, 0.06, 0, 0.11, 1, col); patch(c, S, 0.89, 0, 0.94, 1, col); patch(c, S, 0, 0.55, 1, 1, "#ffffff"); patch(c, S, 0, 0.63, 1, 0.71, "#35a6d8");
  if (up > 0) { const a = S(0.5, 0.86), s = Math.abs(S(0.5, 1)[1] - S(0.5, 0.72)[1]); c.fillStyle = "#24365f"; c.font = `800 ${s * 0.82}px ${JP}`; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText("そらいろ", ...a); }
  // level crossing signal
  const R = (yy: number, q = 0) => e(-3.4 + q, yy, 8.4), u = Math.abs(R(0, 1)[0] - R(0)[0]); line(c, R(0), R(3.5), col, u * 0.13); for (let i = 0; i < 9; i++) line(c, R(i * 0.2), R(i * 0.2 + 0.1), "#ffc93d", u * 0.13);
  for (const s of [-1, 1]) { const a = R(3.35 + 0.42, -0.55 * s), b = R(3.35 - 0.42, 0.55 * s); line(c, a, b, "#ffc93d", u * 0.2); for (let i = 0; i < 4; i++) { const k = i / 4 + 0.06; line(c, [mix(a[0], b[0], k), mix(a[1], b[1], k)], [mix(a[0], b[0], k + 0.12), mix(a[1], b[1], k + 0.12)], "#26315c", u * 0.2); } }
  line(c, R(2.45, -0.62), R(2.45, 0.62), "#26315c", u * 0.1); for (const s of [-1, 1]) { const [X2, Y2] = R(2.45, 0.5 * s); c.fillStyle = "#26315c"; c.beginPath(); c.arc(X2, Y2, u * 0.27, 0, TAU); c.fill(); c.fillStyle = s < 0 ? "#ff5a5a" : "#8c3a52"; c.beginPath(); c.arc(X2, Y2, u * 0.16, 0, TAU); c.fill(); if (s < 0 && up > 0) glow(c, X2, Y2, u * 0.9, "#ff5a5a", 0.6); }
  // somebody on the way to the platform
  const [fx, fy] = e(0.9, 0, 10.6), H = Math.abs(e(0, 1.62, 10.6)[1] - fy); c.save(); c.translate(fx, fy); c.scale(1, up); person(c, 0, 0, H, { hair: "#2c2f55", coat: "#ffffff", legs: "#2c2f55", phones: "#ff6b7d", skirt: true, rim: "rgba(255,255,255,.9)" }); c.restore();
}
const mirror2: SceneLayer[] = [
  { move: "still", paint: (c, w, h) => { const y = h * WATER; wash(c, 0, 0, w, y, [[0, "#1650ae"], [0.4, "#2f86da"], [0.78, "#8fd4f2"], [1, "#e4f8fa"]]); wash(c, 0, y, w, h - y, [[0, "#d8f3f8"], [0.25, "#86c9ee"], [0.65, "#3f8bd8"], [1, "#1f57ae"]]); wisps(c, dice(9), w, h * 0.05, h * 0.3, 14, "#ffffff", 0.4); brush(c, h * 0.006, 0.2); } },
  { move: "drift", paint: (c, w, h) => clouds(c, w, h, MIRROR, { ...SKY, warm: "#f4eaf4", mid: "#bcd6f4", shade: "#7fabe2", seed: 23, grain: 5 }) },
  { move: "drift", paint: (c, w, h) => { // the same clouds, upside down in the water
    const y = Math.round(h * WATER), p = sheet(w, h); clouds(p.getContext("2d")!, w, h, MIRROR, { ...SKY, warm: "#e6e6f6", mid: "#a9cbf0", shade: "#6f9fdc", seed: 23, grain: 5 });
    c.save(); c.beginPath(); c.rect(0, y, w, h); c.clip(); c.globalAlpha = 0.86; c.translate(0, y); c.scale(1, -0.86); c.drawImage(p, 0, -y); c.restore();
  } },
  { move: "still", brush: 2.6, paint: (c, w, h) => {
    const d = dice(5), y = h * WATER;
    c.save(); c.globalAlpha = 0.62; halt(c, w, h, -1); c.restore();
    for (let i = 0; i < 260; i++) { const k = Math.pow(d.r(), 1.5), Y = mix(y + 1, h, k), L = w * mix(0.01, 0.12, k) * d.in(0.4, 1.3), X = d.r() * w; c.fillStyle = alpha(d.pick(["#ffffff", "#ffffff", "#2f6fc2"]), d.in(0.08, 0.34)); c.beginPath(); c.ellipse(X, Y, L, Math.max(0.5, h * mix(0.0007, 0.0026, k)), 0, 0, TAU); c.fill(); }
    c.fillStyle = "rgba(255,255,255,.65)"; c.fillRect(0, y - h * 0.001, w, h * 0.0022);
    halt(c, w, h, 1);
    glow(c, w * 0.36, y, h * 0.5, "#ffffff", 0.3);
  } },
];

// ------------------------------------------------------------------ Sakura Canal
function limb(c: Ctx, d: Dice, x: number, y: number, a: number, L: number, t: number, col: string, tips: [number, number, number][], depth = 0) {
  const x1 = x + Math.cos(a) * L, y1 = y + Math.sin(a) * L, bend = d.in(-0.16, 0.16) * L;
  c.strokeStyle = col; c.lineCap = "round"; c.lineWidth = t; c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo((x + x1) / 2 - Math.sin(a) * bend, (y + y1) / 2 + Math.cos(a) * bend, x1, y1); c.stroke();
  if (depth > 1) tips.push([x1, y1, L]);
  if (depth < 4) for (let i = 0; i < 2; i++) limb(c, d, x1, y1, a + (i ? 1 : -1) * d.in(0.22, 0.55), L * d.in(0.62, 0.82), t * 0.62, col, tips, depth + 1);
}
function cherry(c: Ctx, d: Dice, x: number, y: number, s: number, lean: number, tones: readonly [string, string, string, string], leaf: number) {
  const tips: [number, number, number][] = [], bark = "#6d4a56";
  const X1 = x + lean * s * 0.08, Y1 = y - s * 0.37, trunk = new Path2D(`M ${x - s * 0.085} ${y + s * 0.012} C ${x - s * 0.03} ${y - s * 0.04}, ${x - s * 0.055} ${y - s * 0.2}, ${X1 - s * 0.032} ${Y1} L ${X1 + s * 0.032} ${Y1} C ${x + s * 0.045} ${y - s * 0.2}, ${x + s * 0.035} ${y - s * 0.04}, ${x + s * 0.09} ${y + s * 0.012} Z`);
  c.fillStyle = bark; c.fill(trunk); c.save(); c.clip(trunk); c.lineCap = "round";
  for (let i = 0; i < 46; i++) { const k = d.r(), X = mix(x, X1, k) + d.in(-0.055, 0.045) * s, Y = mix(y, Y1, k); c.strokeStyle = alpha(d.pick(["#a77a8c", "#c79aa4", "#45303f", "#553a48"]), 0.6); c.lineWidth = s * d.in(0.004, 0.012); c.beginPath(); c.moveTo(X, Y); c.lineTo(X + lean * s * 0.02, Y - s * d.in(0.03, 0.09)); c.stroke(); }
  c.restore();
  for (const a of [-2.55, -2.05, -1.5, -1, -0.62]) limb(c, d, x + lean * s * 0.08, y - s * 0.34, a + lean * 0.15, s * 0.24, s * 0.036, bark, tips, 1);
  tips.sort((a, b) => a[1] - b[1]);
  for (const [X, Y] of tips) if (d.r() < 0.72) foliage(c, d, X, Y - s * 0.03, s * d.in(0.11, 0.18), s * d.in(0.08, 0.13), tones, leaf, 0.75);
  c.lineCap = "round"; for (const [X, Y] of tips.slice(0, 40)) if (d.r() < 0.5) { c.strokeStyle = bark; c.lineWidth = s * 0.006; c.beginPath(); c.moveTo(X, Y + s * 0.06); c.lineTo(X + d.in(-0.06, 0.06) * s, Y - s * 0.02); c.stroke(); }
  for (const [X, Y] of tips) if (d.r() < 0.34) foliage(c, d, X, Y + s * 0.02, s * 0.08, s * 0.055, tones, leaf, 0.8);
}
const sakura: SceneLayer[] = [
  { move: "still", paint: (c, w, h) => { wash(c, 0, 0, w, h, [[0, "#2f8fdc"], [0.25, "#62bdee"], [0.5, "#c5ecf6"], [1, "#fdeef2"]]); brush(c, h * 0.006, 0.2); } },
  { move: "drift", paint: (c, w, h) => clouds(c, w, h, [[0.52, 0.52, 0.17, 0.42], [0.36, 0.52, 0.15, 0.24], [0.7, 0.5, 0.15, 0.3], [0.13, 0.3, 0.12, 0.12], [0.93, 0.34, 0.14, 0.16]], { ...SKY, warm: "#fdeaf0", mid: "#c2dff4", shade: "#8cbce4", seed: 37, grain: 5.6 }) },
  { move: "still", brush: 3.2, paint: (c, w, h) => {
    const d = dice(88), hz = h * 0.5, f = h * 0.95, e = camera(w * 0.54, hz, f, 3.4), t = h * 0.0011, water = -1.5, bank = 4.6, far = 70, leaf = h * 0.0075;
    // far end of the canal
    for (let i = 0; i < 18; i++) { const x = d.in(-26, 26), z = far - d.r() * 8, H = d.in(4, 10); patch(c, wall(e, [x, 0, z], [d.in(3, 6), 0, 0], [0, H, 0]), 0, 0, 1, 1, d.pick(["#b9cfe6", "#a9c2e0", "#c9d6ea"])); }
    for (let i = 0; i < 16; i++) { const X = w * (0.36 + i * 0.024); foliage(c, d, X, hz - h * 0.012, h * 0.05, h * 0.034, ["#d59abb", "#eeb3cb", "#fbd3df", "#fff4f4"], leaf * 0.5, 0.7); }
    for (const s of [-1, 1]) shape(c, [e(s * bank, 0, 1.4), e(s * 60, 0, 1.4), e(s * 60, 0, far), e(s * bank, 0, far)], "#a9c283");
    // water with the sky and the trees in it
    shape(c, [e(-bank, water, 1.4), e(bank, water, 1.4), e(bank, water, far), e(-bank, water, far)], "#6fb1dc");
    c.save(); c.beginPath(); ([[-bank, 1.4], [bank, 1.4], [bank, far], [-bank, far]] as const).forEach(([x, z], i) => { const p = e(x, water, z); if (i) c.lineTo(...p); else c.moveTo(...p); }); c.clip();
    for (let i = 0; i < 900; i++) { const z = 2.2 + 60 * Math.pow(d.r(), 2.6), x = d.in(-bank, bank), side = Math.abs(x) / bank, [X, Y] = e(x, water, z), L = (f / z) * d.in(0.1, 0.55); c.fillStyle = side > 0.45 + d.in(-0.25, 0.25) ? alpha(d.pick(["#f0a9c4", "#d987ad", "#3f6f9c", "#fbd0de"]), 0.55) : alpha(d.pick(["#d8f1fb", "#ffffff", "#4f97cc", "#8fcbe8"]), 0.55); c.beginPath(); c.ellipse(X, Y, L, Math.max(0.7, L * 0.09), 0, 0, TAU); c.fill(); }
    for (let i = 0; i < 520; i++) { const z = 2.2 + 40 * Math.pow(d.r(), 2.2), s = d.r() < 0.5 ? -1 : 1, x = s * bank * (1 - Math.pow(d.r(), 2.4) * 0.9), [X, Y] = e(x, water, z), L = (f / z) * 0.035; c.fillStyle = d.pick(["#ffe3ec", "#ffc6d8", "#ffffff"]); c.beginPath(); c.ellipse(X, Y, Math.max(0.8, L), Math.max(0.5, L * 0.45), 0, 0, TAU); c.fill(); } // petals afloat
    c.restore();
    for (const s of [-1, 1]) { // stone embankment
      const W = wall(e, [s * bank, water, 1.4], [0, 0, far - 1.4], [0, -water, 0]); patch(c, W, 0, 0, 1, 1, s < 0 ? "#8a90ac" : "#d8cfc6");
      for (let i = 0; i < 260; i++) { const z = Math.pow(d.r(), 2.4), v = Math.floor(d.r() * 5) / 5; patch(c, W, z, v + 0.02, z + 0.012 + z * 0.05, v + 0.18, alpha(d.pick(s < 0 ? ["#a9b0c8", "#6d7494", "#7d9a86"] : ["#f2e9dc", "#b9afb4", "#a9bd8e"]), 0.6)); }
      for (let i = 0; i < 46; i++) { const z = 2.4 + 34 * Math.pow(d.r(), 1.7), [X, Y] = e(s * bank, 0, z), q = f / z; foliage(c, d, X, Y + q * 0.08, q * 0.42, q * 0.2, GREEN, clampN(q * 0.05, 1.5, 7), 0.6); }
    }
    const H: House[] = [{ x: -8.2, w: -8, z: 26, len: 8, y: 0, h: 4.6, wall: ["#d9cfd4", "#b9b3cc"], roof: ["#5d7096", "#43547c"] }, { x: 8.2, w: 8, z: 28, len: 8, y: 0, h: 5, wall: ["#fff2de", "#d8cfd6"], roof: ["#7389b0", "#50648e"], balcony: true }, { x: -8.4, w: -9, z: 14.5, len: 8, y: 0, h: 4.8, wall: ["#c9bfcc", "#a39dbe"], roof: ["#56688e", "#3b4a72"], balcony: true, rail: "#8a5548" }, { x: 8.4, w: 9, z: 14.5, len: 9, y: 0, h: 5.2, wall: ["#f6e2c8", "#cdbcc4"], roof: ["#4f6a8c", "#38507a"], balcony: true, rail: "#c4483c" }];
    H.sort((a, b) => b.z - a.z).forEach((o) => house(c, d, e, o, t));
    poles(c, e, [[7, 0, 12.5], [7, 0, 24], [7, 0, 40]], 7.6, t * 1.4, "#54658c", "#b3c4dc");
    for (const [x, z, k] of [[-6.2, 34, 7], [6.2, 36, 7], [-6.3, 23, 7.4], [6.2, 23, 6.6]]) { const [X, Y] = e(x, 0, z), q = f / z; cherry(c, d, X, Y, q * k, x < 0 ? 1 : -1, ["#d697b8", "#f0b3ca", "#fdd3df", "#fff6f4"], clampN(q * 0.11, 2, 8)); }
    // red bridges
    const bridge = (z: number, q: number) => {
      const arch = (x: number) => 0.35 + 0.95 * (1 - Math.pow(x / (bank + 1), 2)), n = 40, xs = Array.from({ length: n + 1 }, (_, i) => mix(-bank - 1.2, bank + 1.2, i / n)), k = f / z;
      const band = (lo: number, hi: number, dz: number, col: string) => { c.fillStyle = col; c.beginPath(); xs.forEach((x, i) => { const p = e(x, arch(x) + hi, z + dz); if (i) c.lineTo(...p); else c.moveTo(...p); }); [...xs].reverse().forEach((x) => c.lineTo(...e(x, arch(x) + lo, z + dz))); c.fill(); };
      const rail = (dz: number, a: string, b: string) => { for (let i = 0; i <= 26; i++) { const x = mix(-bank - 1, bank + 1, i / 26); line(c, e(x, arch(x), z + dz), e(x, arch(x) + 0.95, z + dz), b, k * 0.055); } band(0.88, 1.04, dz, a); band(0.44, 0.54, dz, a); band(0.14, 0.22, dz, b); for (let i = 0; i <= 5; i++) { const x = mix(-bank - 1, bank + 1, i / 5), W = wall(e, [x - 0.15, arch(x) - 0.1, z + dz], [0.3, 0, 0], [0, 1.45, 0]); patch(c, W, 0, 0, 1, 1, a); patch(c, W, 0.66, 0, 1, 1, b); patch(c, W, -0.15, 1, 1.15, 1.1, "#3a2c3c"); } };
      rail(1.8 * q, "#b83a3e", "#8a2a3c");
      c.fillStyle = "#c9a58c"; c.beginPath(); xs.forEach((x, i) => { const p = e(x, arch(x), z + 1.8 * q); if (i) c.lineTo(...p); else c.moveTo(...p); }); [...xs].reverse().forEach((x) => c.lineTo(...e(x, arch(x), z))); c.fill();
      for (const x of [-2.2, 2.2]) for (const dz of [1.6 * q, 0.1]) patch(c, wall(e, [x - 0.16, water, z + dz], [0.32, 0, 0], [0, arch(x) - water, 0]), 0, 0, 1, 1, dz > 1 ? "#7a2838" : "#b1383c");
      band(-0.42, 0, 0, "#9c3038"); band(-0.1, 0.05, 0, "#e8654e"); rail(0, "#e2503f", "#b1383c");
    };
    bridge(27, 1.3); bridge(9.2, 1.1);
    // the two old trees closest to us
    { const [X, Y] = e(-6.3, 0, 9.8); cherry(c, d, X, Y, h * 0.86, 1, BLOSSOM, leaf); } { const [X, Y] = e(6.9, 0, 10.6); cherry(c, d, X, Y, h * 0.7, -1, ["#d389ac", "#f2aec7", "#fdd0dc", "#fff6f4"], leaf); }
    { const X = w * 0.06, q = e(-6.4, 0, 6.2); patch(c, wall(e, [-9.5, 0, 6], [4.4, 0, 0], [0, 0.9, 0]), 0, 0, 1, 1, "#7d86a6"); for (let i = 0; i < 7; i++) foliage(c, d, X + i * w * 0.028, q[1] - h * 0.035, w * 0.03, h * 0.055, GREEN, leaf, 0.8); }
    for (let i = 0; i < 8; i++) foliage(c, d, w * (0.9 + i * 0.02), h * 0.93, w * 0.04, h * 0.08, i % 3 ? GREEN : BLOSSOM, leaf, 0.8);
    c.save(); c.globalCompositeOperation = "soft-light"; const g = c.createLinearGradient(0, 0, w, h); g.addColorStop(0, "rgba(255,246,214,.55)"); g.addColorStop(0.6, "rgba(255,220,230,.1)"); g.addColorStop(1, "rgba(60,60,150,.4)"); c.fillStyle = g; c.globalCompositeOperation = "source-atop"; c.globalAlpha = 0.28; c.fillRect(0, 0, w, h); c.restore();
  } },
  { move: "sway", box: [-0.03, -0.06, 0.36, 0.34], secs: 11, brush: 3, paint: (c, w, h) => { // blossom close to us
    const d = dice(23), tips: [number, number, number][] = []; limb(c, d, -w * 0.02, h * 0.1, 0.12, w * 0.3, h * 0.04, "#5a3d4a", tips, 1); limb(c, d, w * 0.2, -h * 0.04, 0.6, w * 0.2, h * 0.026, "#5a3d4a", tips, 1);
    for (const [x, y] of tips) foliage(c, d, x, y, w * 0.07, h * 0.1, ["#cf7ba4", "#f3a5c1", "#ffcddb", "#fffafa"], h * 0.026, 0.9);
  } },
];

// ------------------------------------------------------------------ Starfall Lake
const SHORE = 0.665;
const starfall: SceneLayer[] = [
  { move: "still", brush: 2.4, paint: (c, w, h) => {
    const y0 = Math.round(h * SHORE), d = dice(77);
    wash(c, 0, 0, w, y0, [[0, "#070b2e"], [0.3, "#1c1f63"], [0.56, "#54378e"], [0.78, "#b2538f"], [0.92, "#f48b82"], [1, "#ffc792"]]);
    c.save(); c.translate(w * 0.66, y0 * 0.42); c.rotate(-0.75); // the galaxy
    for (let i = 0; i < 60; i++) { const u = d.in(-0.62, 0.62), r = h * d.in(0.07, 0.19); glow(c, u * w, (d.r() - d.r()) * h * 0.1, r, d.pick(["#8f7cff", "#5ea6ff", "#ff8fd0", "#cfd6ff"]), 0.075); }
    for (let i = 0; i < 1300; i++) { const y = (d.r() + d.r() + d.r() - 1.5) * h * 0.2; c.fillStyle = `rgba(255,255,255,${d.in(0.1, 0.75)})`; c.fillRect(d.in(-0.62, 0.62) * w, y, h * 0.0011, h * 0.0011); }
    c.restore();
    clouds(c, w, h, [[0.12, 0.6, 0.2, 0.13], [0.34, 0.63, 0.2, 0.08], [0.88, 0.6, 0.22, 0.17], [0.62, 0.635, 0.16, 0.07]], { lit: "#ffd9b8", warm: "#f79a9a", mid: "#a2589a", shade: "#5a3a8c", light: [0.35, -0.55], seed: 51, grain: 6 });
    stars(c, d, w, y0, 900, ["#ffffff", "#cfe0ff", "#ffe6c9", "#ffd1ec"], h / 900, 1);
    // the comet: a white head with a blue and a rose tail
    const cx = w * 0.3, cy = h * 0.23, tail = (a: number, L: number, W: number, col: string, k: number) => { c.save(); c.translate(cx, cy); c.rotate(a); c.globalCompositeOperation = "lighter"; const g = c.createLinearGradient(0, 0, L, 0); g.addColorStop(0, alpha(col, k)); g.addColorStop(0.3, alpha(col, k * 0.4)); g.addColorStop(1, alpha(col, 0)); c.fillStyle = g; c.beginPath(); c.moveTo(0, -h * 0.003); c.quadraticCurveTo(L * 0.5, -W * 0.5, L, -W); c.lineTo(L, W); c.quadraticCurveTo(L * 0.5, W * 0.4, 0, h * 0.003); c.fill(); c.restore(); };
    for (let i = 0; i < 9; i++) { tail(-0.46 + i * 0.004, h * (1.05 - i * 0.06), h * (0.012 + i * 0.009), "#7fd0ff", 0.17); tail(-0.36 + i * 0.004, h * (0.8 - i * 0.05), h * (0.01 + i * 0.01), "#ff9fd8", 0.12); }
    glow(c, cx, cy, h * 0.1, "#bfe8ff", 0.9); glow(c, cx, cy, h * 0.022, "#ffffff", 1);
    wisps(c, d, w, y0 * 0.72, y0 * 0.97, 34, "#ffb0a0", 0.4); wisps(c, d, w, y0 * 0.62, y0 * 0.9, 18, "#7b4aa8", 0.5);
    const a = ridge(dice(14), 0.55), b = ridge(dice(15), 0.5);
    land(c, w, h, (u) => y0 - h * (0.062 + 0.045 * a(u * 1.5) + 0.05 * Math.pow(Math.abs(u - 0.45), 1.3)), "#4b2f78", y0);
    land(c, w, h, (u) => y0 - h * (0.022 + 0.02 * b(u * 2) + 0.12 * Math.pow(Math.abs(u - 0.5), 2)), "#271b52", y0);
    for (let i = 0; i < 130; i++) { const x = w * (0.5 + (d.r() - d.r()) * 0.42), y = y0 - h * d.in(0.002, 0.016), col = d.pick(["#ffd98a", "#ffb870", "#fff1c9"]); c.fillStyle = col; c.fillRect(x, y, h * 0.002, h * 0.002); if (d.r() < 0.3) glow(c, x, y, h * 0.012, col, 0.5); }
    // the lake
    wash(c, 0, y0, w, h - y0, [[0, "#d9788d"], [0.3, "#5b3d8c"], [1, "#0b0f38"]]);
    mirror(c, w, y0, h, 0.72, 0.62, h * 0.0022);
    wash(c, 0, y0, w, h - y0, [[0, "rgba(255,190,150,.16)"], [0.4, "rgba(20,16,70,.18)"], [1, "rgba(6,8,34,.72)"]]);
    ripples(c, d, w, y0 + 2, h, 520, "#ffd9e6", 0.26, 0.45, 1.5); ripples(c, d, w, y0 + 2, h, 160, "#ffe2b0", 0.5, 0.5, 0.5);
  } },
  { move: "twinkle", secs: 5, paint: (c, w, h) => stars(c, dice(91), w, h * 0.5, 110, ["#ffffff", "#cfe6ff"], h / 620, 0.8) },
  { move: "twinkle", secs: 7, delay: -3, paint: (c, w, h) => stars(c, dice(92), w, h * 0.5, 110, ["#ffffff", "#ffe2f2"], h / 620, 0.8) },
  ...[[0.42, 0.04, 9, -1], [0.66, 0.1, 13, -7], [0.2, 0.02, 17, -12]].map(([x, y, secs, delay]): SceneLayer => ({ move: "fall", box: [x, y, 0.2, 0.2], secs, delay, paint: (c, w, h) => {
    const g = c.createLinearGradient(0, h, w, 0); g.addColorStop(0, "#ffffff"); g.addColorStop(0.12, "rgba(190,226,255,.8)"); g.addColorStop(1, "rgba(150,190,255,0)");
    c.fillStyle = g; c.beginPath(); c.moveTo(0, h); c.lineTo(w, 0); c.lineTo(w * 0.012, h * 0.985 + 1.5); c.fill(); glow(c, w * 0.012, h * 0.988, h * 0.05, "#ffffff", 0.9);
  } })),
  { move: "still", paint: (c, w, h) => { // two friends at the end of a pier
    const d = dice(50), y = h * 0.885, x0 = w * 0.6;
    const plank = c.createLinearGradient(0, y, 0, y + h * 0.05); plank.addColorStop(0, "#3a2a5c"); plank.addColorStop(1, "#130d2c");
    for (let i = 0; i < 6; i++) { c.fillStyle = "#0d0a24"; c.fillRect(x0 + w * (0.012 + i * 0.075), y, w * 0.008, h * 0.15); }
    c.fillStyle = plank; c.fillRect(x0, y, w, h * 0.026);
    c.fillStyle = "rgba(255,190,170,.6)"; c.fillRect(x0, y, w, h * 0.0022);
    for (let x = x0; x < w; x += w * 0.017) { c.fillStyle = "rgba(6,4,20,.7)"; c.fillRect(x, y + h * 0.002, h * 0.0016, h * 0.024); }
    person(c, x0 + w * 0.055, y, h * 0.2, { hair: "#120d2a", coat: "#2b2350", legs: "#120d2a", phones: "#ff9fbf", sit: true, rim: "rgba(255,176,160,.9)" });
    person(c, x0 + w * 0.095, y, h * 0.186, { hair: "#1b1236", coat: "#43306c", legs: "#120d2a", phones: "#8fd6ff", sit: true, long: true, rim: "rgba(255,176,160,.9)" });
    cat(c, x0 + w * 0.13, y + h * 0.001, h * 0.045, "#120d2a");
    for (let i = 0; i < 150; i++) { const u = d.r() < 0.6 ? d.in(-0.01, 0.17) : d.in(0.9, 1.01), L = h * d.in(0.06, 0.2) * (1 - Math.abs(u < 0.5 ? u / 0.17 : (1 - u) / 0.1) * 0.6), X = u * w; c.strokeStyle = d.pick(["#0c0a26", "#17113a", "#231a4c"]); c.lineWidth = h * 0.0022; c.beginPath(); c.moveTo(X, h); c.quadraticCurveTo(X, h - L * 0.6, X + d.in(-0.3, 0.3) * L, h - L); c.stroke(); }
  } },
];

// ------------------------------------------------------------------ Rainy Crossing
const crossing: SceneLayer[] = [
  { move: "still", brush: 2.2, paint: (c, w, h) => {
    const d = dice(101), vx = w * 0.5, vy = h * 0.6, F = 0.6, floor = 0.24;
    wash(c, 0, 0, w, h, [[0, "#0b0a26"], [0.35, "#241a52"], [0.6, "#7a3a86"], [0.62, "#2a1c4e"], [1, "#0a0a20"]]);
    glow(c, vx, vy - h * 0.06, h * 0.62, "#ff6fb5", 0.5); glow(c, vx, vy, h * 0.3, "#ffd9a8", 0.55);
    // towers in the haze
    for (let i = 0; i < 16; i++) { const x = vx + (i - 8) * w * 0.022 + d.in(-9, 9), H = h * d.in(0.1, 0.34) * (1 - Math.abs(i - 8) * 0.035); c.fillStyle = blend("#5b2f7c", "#8d4590", d.r()); c.fillRect(x, vy - H, w * 0.026, H); for (let q = 0; q < 12; q++) { c.fillStyle = alpha("#ffd9a8", d.in(0.2, 0.7)); c.fillRect(x + d.in(0.1, 0.8) * w * 0.026, vy - d.r() * H, h * 0.0025, h * 0.0025); } }
    const words = ["音楽", "喫茶", "ラジオ", "本", "夜カフェ", "レコード", "映画", "花"], neon = ["#ff4f9a", "#35e0ff", "#ffb03a", "#9b7bff", "#5dffb0", "#ff6a5a"];
    // two rows of buildings running away from us, far ones first
    for (let k = 6; k >= 0; k--) for (const side of [-1, 1]) {
      const s0 = Math.pow(F, k), s1 = Math.pow(F, k + 1), X = (s: number) => vx + side * w * 0.53 * s, tall = h * (side < 0 ? [0.95, 0.72, 1.05, 0.8, 1.1, 0.9, 0.8][k] : [0.76, 1.05, 0.8, 1.1, 0.85, 1, 0.7][k]);
      const at = (u: number, v: number): [number, number] => { const s = mix(s0, s1, u); return [X(s), mix(vy - tall * s, vy + h * floor * s, v)]; }, haze = Math.min(0.75, k * 0.13);
      const quad = (u0: number, v0: number, u1: number, v1: number, col: string) => shape(c, [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)], col);
      quad(-0.02, 0, 1, 1, blend(k % 2 ? "#1a1540" : "#141033", "#7a3f86", haze));
      const rows = 11, cols = 5;
      for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) {
        const lit = d.r(), u = (q + 0.18) / cols, v = 0.04 + (r / rows) * 0.72;
        quad(u, v, u + 0.62 / cols, v + 0.042, lit < 0.42 ? alpha(d.pick(["#ffe2a6", "#ffc877", "#9fdcff", "#ffb3d9"]), d.in(0.45, 0.95)) : blend("#0d0b26", "#5b2f6e", haze + 0.1));
      }
      const shop = d.pick(neon); // a shop front at street level
      quad(0.04, 0.84, 0.94, 0.985, alpha(blend(shop, "#ffffff", 0.62), 0.9)); quad(0.02, 0.8, 0.97, 0.845, shop);
      for (let q = 1; q < 6; q++) quad(0.04 + q * 0.15, 0.84, 0.05 + q * 0.15, 0.985, "#1a1436");
      { const [gx, gy] = at(0.5, 0.9); glow(c, gx, gy, h * 0.3 * s0, shop, 0.34); }
      if (k < 5) for (let q = 0; q < 2; q++) { // signs hanging out over the street
        const [ex, ey] = at(q ? 0.62 : 0.12, 0.16 + q * 0.2 + d.r() * 0.1), W = h * 0.082 * s0, word = d.pick(words), H = W * (0.5 + word.length * 1.02), col = d.pick(neon), x = side < 0 ? ex : ex - W;
        glow(c, x + W / 2, ey + H / 2, H * 1.15, col, 0.5);
        c.fillStyle = d.r() < 0.5 ? col : "#140f2e"; const solid = c.fillStyle !== "#140f2e"; c.beginPath(); c.roundRect(x, ey, W, H, W * 0.1); c.fill();
        c.strokeStyle = blend(col, "#ffffff", 0.45); c.lineWidth = W * 0.05; c.stroke();
        c.fillStyle = solid ? "#fff" : blend(col, "#ffffff", 0.55); c.font = `800 ${W * 0.74}px ${JP}`; c.textAlign = "center"; c.textBaseline = "middle";
        [...word].forEach((t, i) => { c.save(); c.translate(x + W / 2, ey + W * (0.76 + i * 1.02)); if (t === "ー") c.rotate(Math.PI / 2); c.fillText(t, 0, 0); c.restore(); });
      }
    }
    for (let i = 0; i < 7; i++) wire(c, -w * 0.02, h * (0.05 + i * 0.035), w * 1.02, h * (0.16 - i * 0.012), h * (0.05 + i * 0.012), "rgba(8,6,26,.85)", h * 0.002);
    // the wet street
    const y0 = Math.round(h * 0.655);
    shape(c, [[vx - w * 0.06, vy + h * 0.02], [vx + w * 0.06, vy + h * 0.02], [w * 1.25, h], [-w * 0.25, h]], (() => { const g = c.createLinearGradient(0, vy, 0, h * 0.76); g.addColorStop(0, "#c25c9c"); g.addColorStop(0.35, "#5a2f74"); g.addColorStop(1, "#151232"); return g; })());
    c.save(); c.beginPath(); c.moveTo(vx - w * 0.055, vy + h * 0.022); c.lineTo(vx + w * 0.055, vy + h * 0.022); c.lineTo(w * 1.25, h); c.lineTo(-w * 0.25, h); c.closePath(); c.clip();
    c.globalCompositeOperation = "screen"; mirror(c, w, y0, h, 0.8, 0.8, h * 0.006); c.restore();
    const road = (x: number, y: number): [number, number] => [vx + (x - 0.5) * w * ((y - vy) / (h * 0.4)) * 1.35, y]; // painted stripes
    for (let i = 0; i < 13; i++) { const a = -0.3 + i * 0.125; shape(c, [road(a, h * 0.8), road(a + 0.066, h * 0.8), road(a + 0.066, h * 0.93), road(a, h * 0.93)], "rgba(236,232,255,.42)"); }
    ripples(c, d, w, h * 0.68, h, 260, "#ffd3f0", 0.22, 0.5, 1.5);
  } },
  { move: "flicker", secs: 9, box: [0.72, 0.1, 0.2, 0.3], paint: (c, w, h) => { glow(c, w * 0.5, h * 0.5, Math.min(w, h) * 0.5, "#35e0ff", 0.22); } },
  { move: "still", paint: (c, w, h) => {
    const x = w * 0.6, y = h * 0.95, s = h * 0.33;
    c.fillStyle = "rgba(6,4,20,.45)"; c.beginPath(); c.ellipse(x, y, s * 0.24, s * 0.03, 0, 0, TAU); c.fill();
    person(c, x, y, s, { hair: "#17122e", coat: "#ffd34d", legs: "#1b1838", phones: "#35e0ff", rim: "rgba(255,150,210,.95)" });
    // a see-through umbrella
    const ux = x + s * 0.03, uy = y - s * 0.93, R = s * 0.43;
    c.strokeStyle = "#e9e6ff"; c.lineWidth = s * 0.013; c.beginPath(); c.moveTo(ux + s * 0.1, y - s * 0.5); c.lineTo(ux, uy - R * 0.62); c.stroke();
    const dome = () => { c.beginPath(); c.moveTo(ux - R, uy); c.quadraticCurveTo(ux - R * 0.86, uy - R * 0.74, ux, uy - R * 0.76); c.quadraticCurveTo(ux + R * 0.86, uy - R * 0.74, ux + R, uy); for (let i = 0; i < 6; i++) { const a = ux + R - ((i + 1) * R) / 3; c.quadraticCurveTo(a + R / 6, uy - R * 0.1, a, uy); } c.closePath(); };
    const g = c.createLinearGradient(ux - R, 0, ux + R, 0); g.addColorStop(0, "rgba(255,140,205,.5)"); g.addColorStop(0.5, "rgba(210,215,255,.2)"); g.addColorStop(1, "rgba(80,215,255,.45)");
    dome(); c.fillStyle = g; c.fill(); c.strokeStyle = "rgba(255,255,255,.9)"; c.lineWidth = s * 0.008; c.stroke();
    c.lineWidth = s * 0.0045; for (let i = 1; i < 6; i++) { const a = ux - R + (i * R) / 3; c.beginPath(); c.moveTo(a, uy); c.quadraticCurveTo(mix(a, ux, 0.25), uy - R * 0.62, ux, uy - R * 0.76); c.stroke(); }
  } },
];

// ------------------------------------------------------------------ Lantern Night
function pagoda(c: Ctx, x: number, y: number, s: number, col: string, lit: string) {
  for (let i = 0; i < 4; i++) {
    const W = s * (0.36 - i * 0.055), H = s * 0.17, yb = y - i * s * 0.215;
    c.fillStyle = col; c.fillRect(x - W * 0.62, yb - H, W * 1.24, H);
    c.fillStyle = lit; for (let q = -2; q <= 2; q++) c.fillRect(x + q * W * 0.23 - W * 0.07, yb - H * 0.72, W * 0.14, H * 0.44);
    const e = yb - H; c.fillStyle = blend(col, "#000010", 0.35); c.beginPath(); c.moveTo(x - W * 1.3, e - s * 0.018); c.quadraticCurveTo(x - W * 0.7, e + s * 0.002, x - W * 0.5, e - s * 0.075); c.lineTo(x + W * 0.5, e - s * 0.075); c.quadraticCurveTo(x + W * 0.7, e + s * 0.002, x + W * 1.3, e - s * 0.018); c.lineTo(x + W * 1.18, e + s * 0.02); c.lineTo(x - W * 1.18, e + s * 0.02); c.fill();
  }
  c.fillStyle = col; c.fillRect(x - s * 0.007, y - s * 1.1, s * 0.014, s * 0.2);
}
function lantern(c: Ctx, x: number, y: number, s: number, col: string, sky = false) {
  glow(c, x, y, s * 2.3, col, 0.55);
  const g = c.createRadialGradient(x, y + s * 0.15, 0, x, y, s * 0.75); g.addColorStop(0, "#fff6cf"); g.addColorStop(0.45, blend(col, "#ffd98a", 0.45)); g.addColorStop(1, col);
  c.fillStyle = g; c.beginPath();
  if (sky) { c.moveTo(x - s * 0.36, y + s * 0.5); c.quadraticCurveTo(x - s * 0.62, y - s * 0.4, x - s * 0.3, y - s * 0.55); c.quadraticCurveTo(x, y - s * 0.68, x + s * 0.3, y - s * 0.55); c.quadraticCurveTo(x + s * 0.62, y - s * 0.4, x + s * 0.36, y + s * 0.5); c.fill(); return; }
  c.ellipse(x, y, s * 0.48, s * 0.55, 0, 0, TAU); c.fill();
  c.strokeStyle = "rgba(120,20,10,.28)"; c.lineWidth = s * 0.03; for (let i = -2; i <= 2; i++) { c.beginPath(); c.ellipse(x, y + i * s * 0.19, s * 0.48 * Math.sqrt(1 - Math.pow(i * 0.34, 2)), s * 0.06, 0, 0, Math.PI); c.stroke(); }
  c.fillStyle = "#2a1620"; c.fillRect(x - s * 0.2, y - s * 0.62, s * 0.4, s * 0.11); c.fillRect(x - s * 0.2, y + s * 0.51, s * 0.4, s * 0.1);
}
const firework = (x: number, y: number, s: number, secs: number, delay: number, a: string, b: string, seed: number): SceneLayer => ({ move: "burst", box: [x, y, s, s * 1.6], secs, delay, paint: (c, w, h) => {
  const d = dice(seed), R = Math.min(w, h) / 2, X = w / 2, Y = h / 2;
  c.lineCap = "round"; c.globalCompositeOperation = "lighter"; glow(c, X, Y, R * 0.9, a, 0.3);
  for (const [n, k, col] of [[56, 0.94, a], [36, 0.62, b], [18, 0.3, "#fff4d6"]] as [number, number, string][]) for (let i = 0; i < n; i++) {
    const an = (i / n) * TAU + d.in(-0.03, 0.03), r1 = R * k * d.in(0.88, 1), r0 = r1 * 0.42, x1 = X + Math.cos(an) * r1, y1 = Y + Math.sin(an) * r1 + r1 * 0.05, g = c.createLinearGradient(X + Math.cos(an) * r0, Y + Math.sin(an) * r0, x1, y1);
    g.addColorStop(0, alpha(col, 0)); g.addColorStop(1, alpha(col, 0.95)); c.strokeStyle = g; c.lineWidth = R * 0.013; c.beginPath(); c.moveTo(X + Math.cos(an) * r0, Y + Math.sin(an) * r0); c.lineTo(x1, y1); c.stroke();
    glow(c, x1, y1, R * 0.05, blend(col, "#ffffff", 0.5), 1);
  }
} });
const festival: SceneLayer[] = [
  { move: "still", brush: 2.2, paint: (c, w, h) => {
    const y0 = Math.round(h * 0.74), d = dice(200);
    wash(c, 0, 0, w, y0, [[0, "#070a24"], [0.45, "#151b4c"], [0.78, "#3a2a62"], [1, "#a4506a"]]);
    stars(c, d, w, y0 * 0.75, 420, ["#ffffff", "#ffe9c9", "#cfdcff"], h / 1000, 1);
    glow(c, w * 0.5, y0, h * 0.55, "#ff8a4d", 0.4);
    const a = ridge(dice(33), 0.55), b = ridge(dice(35), 0.5);
    land(c, w, h, (u) => y0 - h * (0.14 + 0.06 * a(u * 1.2)), "#2a2358", y0); land(c, w, h, (u) => y0 - h * (0.07 + 0.035 * b(u * 1.8)), "#1b1740", y0);
    pagoda(c, w * 0.2, y0, h * 0.42, "#2c1a3a", "#ffb95e"); glow(c, w * 0.2, y0 - h * 0.16, h * 0.3, "#ff9a4d", 0.3);
    for (let i = 0; i < 24; i++) { // the old town, lamps lit
      const x = w * (0.3 + i * 0.032 + d.in(-0.006, 0.006)), W = w * d.in(0.026, 0.04), H = h * d.in(0.035, 0.075), col = blend("#1a1230", "#33203f", d.r());
      c.fillStyle = col; c.fillRect(x, y0 - H, W, H); shape(c, [[x - W * 0.16, y0 - H], [x + W * 0.16, y0 - H - h * 0.024], [x + W * 0.84, y0 - H - h * 0.024], [x + W * 1.16, y0 - H]], "#0f0b22");
      for (let q = 0; q < 4; q++) if (d.r() < 0.8) { c.fillStyle = d.pick(["#ffd07a", "#ffb04d", "#ffe6ad"]); c.fillRect(x + W * (0.1 + q * 0.22), y0 - H * 0.62, W * 0.14, H * 0.36); }
      glow(c, x + W / 2, y0 - H * 0.4, h * 0.05, "#ff9a4d", 0.32);
    }
    wash(c, 0, y0, w, h - y0, [[0, "#6a3558"], [0.3, "#26204f"], [1, "#080a22"]]);
    mirror(c, w, y0, h, 0.7, 0.75, h * 0.003);
    wash(c, 0, y0, w, h - y0, [[0, "rgba(255,150,90,.1)"], [1, "rgba(5,6,24,.65)"]]);
    ripples(c, d, w, y0 + 2, h, 420, "#ffb878", 0.4, 0.5, 1.4);
    for (let i = 0; i < 16; i++) { const k = d.r(); lantern(c, w * d.in(0.05, 0.95), mix(y0 + h * 0.03, h * 0.9, k), h * mix(0.01, 0.024, k), "#ff8a3c", true); }
  } },
  firework(0.4, 0.02, 0.27, 9, -1, "#ff6f91", "#ffd36b", 1), firework(0.66, 0.1, 0.2, 11, -6, "#6fd6ff", "#c9a2ff", 2), firework(0.28, 0.12, 0.17, 13, -9, "#ffd36b", "#ff9a4d", 3), firework(0.78, -0.02, 0.18, 12, -3.5, "#a7ff9f", "#fff2b0", 4),
  ...Array.from({ length: 9 }, (_, i): SceneLayer => { const d = dice(300 + i), s = d.in(0.075, 0.15); return { move: "rise", box: [d.in(0.0, 0.92), 0.62, s, s * 1.6], secs: d.in(46, 80), delay: -d.in(0, 80), paint: (c, w, h) => lantern(c, w / 2, h / 2, Math.min(w, h) * 0.205, d.pick(["#ff8a3c", "#ff7046", "#ffa14d"]), true) }; }),
  { move: "still", paint: (c, w, h) => { // people watching from the near bank
    const d = dice(71);
    land(c, w, h, (u) => h * (0.965 + 0.008 * Math.sin(u * 9)), "#060618");
    for (let i = 0; i < 15; i++) { const x = w * (0.04 + i * 0.066 + d.in(-0.015, 0.015)); if (x > w * 0.42 && x < w * 0.6) continue; person(c, x, h * 1.03, h * d.in(0.13, 0.19), { hair: "#070615", coat: d.pick(["#15102e", "#1d1436", "#120f2a"]), legs: "#070615", phones: "rgba(0,0,0,0)", long: d.r() < 0.4, rim: "rgba(255,150,90,.45)" }); }
    person(c, w * 0.49, h * 0.99, h * 0.21, { hair: "#0b0920", coat: "#30406e", legs: "#0b0920", phones: "#ffb95e", rim: "rgba(255,170,110,.95)" });
    person(c, w * 0.53, h * 0.99, h * 0.19, { hair: "#1a0f22", coat: "#a8405c", legs: "#1a0f22", phones: "#fff1c9", skirt: true, long: true, rim: "rgba(255,190,130,.95)" });
  } },
  { move: "sway", box: [-0.02, -0.03, 1.04, 0.3], secs: 9, paint: (c, w, h) => {
    for (const [x0, y0, x1, y1, n, s] of [[-0.02, 0.02, 0.46, 0.0, 7, 0.17], [0.54, 0.0, 1.02, 0.1, 7, 0.18]]) {
      const sag = h * 0.36; wire(c, x0 * w, y0 * h, x1 * w, y1 * h, sag, "#0c0a1e", h * 0.012);
      for (let i = 1; i < n; i++) { const u = i / n, X = mix(x0, x1, u) * w, Y = mix(y0, y1, u) * h + 4 * sag * u * (1 - u); lantern(c, X, Y + s * h * 0.6, s * h, i % 3 === 1 ? "#ffd9a0" : "#ff4d3a"); }
    }
  } },
];

// ------------------------------------------------------------------ Manga Page
function tone(c: Ctx, box: [number, number, number, number], step: number, a: number, dark: (u: number, v: number) => number) { // printed dots
  const [x, y, w, h] = box; c.fillStyle = "#111"; c.beginPath();
  for (let j = 0, r = 0; j < h + step; j += step * 0.5, r++) for (let i = r % 2 ? step / 2 : 0; i < w + step; i += step) { const s = step * 0.62 * Math.min(1, Math.max(0, dark(i / w, j / h))); if (s > step * 0.05) { c.moveTo(x + i + s, y + j); c.arc(x + i, y + j, s, 0, TAU); } }
  c.globalAlpha = a; c.fill(); c.globalAlpha = 1;
}
const manga: SceneLayer[] = [
  { move: "still", paint: (c, w, h) => {
    const d = dice(404), ink = "#111111", G = h * 0.014;
    c.fillStyle = "#ffffff"; c.fillRect(0, 0, w, h);
    const panel = (pts: [number, number][], draw: () => void) => { const p = pts.map(([x, y]): [number, number] => [x * w, y * h]), path = () => { c.beginPath(); p.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); }; c.save(); path(); c.clip(); draw(); c.restore(); path(); c.strokeStyle = ink; c.lineWidth = h * 0.006; c.lineJoin = "miter"; c.stroke(); };
    const g = G / w, v = G / h;
    // top left: speed lines around a shout
    panel([[g, v], [0.6, v], [0.52, 0.46], [g, 0.52]], () => {
      const X = w * 0.27, Y = h * 0.26;
      for (let i = 0; i < 230; i++) { const a = (i / 230) * TAU + d.in(-0.02, 0.02), r = h * d.in(0.2, 0.34), t = d.in(0.002, 0.011), R = w; shape(c, [[X + Math.cos(a) * r * 1.35, Y + Math.sin(a) * r * 0.82], [X + Math.cos(a - t) * R, Y + Math.sin(a - t) * R], [X + Math.cos(a + t) * R, Y + Math.sin(a + t) * R]], ink); }
      c.save(); c.translate(X, Y); c.rotate(-0.1); c.font = `900 ${h * 0.2}px "Dela Gothic One", ${JP}`; c.textAlign = "center"; c.textBaseline = "middle"; c.lineJoin = "round"; c.strokeStyle = ink; c.lineWidth = h * 0.03; c.strokeText("ドン!", 0, 0); c.fillStyle = "#ffffff"; c.fillText("ドン!", 0, 0); c.restore();
    });
    // top right: summer clouds in line and tone
    panel([[0.6 + g, v], [1 - g, v], [1 - g, 0.4], [0.535, 0.4]].map(([x, y]): [number, number] => [x, y]), () => {
      tone(c, [w * 0.5, 0, w * 0.5, h * 0.42], h * 0.0105, 0.85, (_, q) => 0.75 - q * 0.8);
      const list = Array.from({ length: 70 }, () => { const u = d.in(-1, 1), k = d.r() * (1 - Math.abs(u)); return [w * (0.8 + u * 0.2), h * (0.42 - k * 0.25), h * d.in(0.022, 0.05)]; }).sort((a, b) => a[1] - b[1]);
      for (const [x, y, r] of list) { c.beginPath(); c.arc(x, y, r, 0, TAU); c.fillStyle = "#fff"; c.fill(); c.strokeStyle = ink; c.lineWidth = h * 0.0022; c.beginPath(); c.arc(x, y, r, Math.PI * 1.05, Math.PI * 1.75); c.stroke(); }
    });
    // bottom left: the listener
    panel([[g, 0.52 + v * 1.2], [0.515, 0.46 + v * 1.2], [0.47, 1 - v], [g, 1 - v]], () => {
      tone(c, [0, h * 0.46, w * 0.52, h * 0.54], h * 0.0105, 0.7, (u, q) => 0.15 + u * 0.55 + q * 0.1);
      drawCharacter(c, w * 0.255, h * 0.79, h * 0.00078, CAST.manga);
      c.font = `900 ${h * 0.09}px ${JP}`; c.fillStyle = ink; c.textAlign = "center"; c.save(); c.translate(w * 0.075, h * 0.68); c.rotate(-0.2); c.fillText("♪", 0, 0); c.restore(); c.save(); c.translate(w * 0.42, h * 0.64); c.rotate(0.2); c.fillText("♫", 0, 0); c.restore();
    });
    // bottom right: the town at night
    panel([[0.533, 0.4 + v * 1.6], [1 - g, 0.4 + v * 1.6], [1 - g, 1 - v], [0.485, 1 - v]], () => {
      c.fillStyle = ink; c.fillRect(w * 0.45, h * 0.38, w, h);
      for (let i = 0; i < 130; i++) { c.fillStyle = "#fff"; c.beginPath(); c.arc(w * d.in(0.48, 1), h * d.in(0.42, 0.78), h * d.in(0.0007, 0.0025), 0, TAU); c.fill(); }
      c.beginPath(); c.arc(w * 0.86, h * 0.56, h * 0.085, 0, TAU); c.fillStyle = "#fff"; c.fill();
      for (let i = 0; i < 22; i++) { const x = w * (0.46 + i * 0.026), W = w * d.in(0.022, 0.04), H = h * d.in(0.1, 0.3); c.fillStyle = "#fff"; c.fillRect(x, h - H, W, H); c.strokeStyle = ink; c.lineWidth = h * 0.003; c.strokeRect(x, h - H, W, H); if (d.r() < 0.6) tone(c, [x, h - H, W * 0.5, H], h * 0.0085, 1, () => 0.55); c.fillStyle = ink; for (let r = 0; r < H / (h * 0.026) - 1; r++) for (let q = 0; q < 3; q++) if (d.r() < 0.6) c.fillRect(x + W * (0.16 + q * 0.27), h - H + h * (0.014 + r * 0.026), W * 0.15, h * 0.011); }
    });
  } },
];

/** paints one layer into its canvas; H is the height of the whole window in the same pixels */
export function paintLayer(l: SceneLayer, c: Ctx, H: number) {
  c.save(); l.paint(c, c.canvas.width, c.canvas.height); c.restore();
  if (l.brush) brush(c, (l.brush * H) / 1000);
}
export const SCENES: Record<SceneId, SceneLayer[]> = { summer, mirror: mirror2, sakura, starfall, crossing, festival, manga };
