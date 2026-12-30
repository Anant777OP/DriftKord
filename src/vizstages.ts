// DriftKord's eight stages: Gate, Balloon, Glow, Animal, Albums, Graffiti, Ink and Constellation.
// Inspired by the feel of late-2000s phone music visualizers; every shape, motion and colour here is
// original and computed at run time from the music, the theme, the song's cover and its title.
import {
  clamp, Ctx, DrawArgs, ease, hexToRgb, hslHex, lightSprite, mix, Pal, post, rnd, smooth, stagePal, TAU,
} from "./vizkit";

export type StageId = "gate" | "balloon" | "glow" | "animal" | "albumart" | "graffiti" | "ink" | "constellation";

/** 64 bands, eased so shapes breathe instead of flickering. */
function bands(a: DrawArgs): Float32Array {
  const b: Float32Array = (a.st.bands ??= new Float32Array(64));
  for (let i = 0; i < 64; i++) {
    const v = a.f.bands[i] ?? 0;
    b[i] += (v - b[i]) * Math.min(1, a.dt * (v > b[i] ? 22 : 7));
  }
  return b;
}

// =================================================================== Gate
// A bending tunnel of light hoops. Twist: the hoops are the spectrum (their rims ripple with the
// bands), and the sweeping beam lights each hoop where it crosses it.
interface Hoop { z: number; r: number; ox: number; oy: number; k: number }
interface Mote { z: number; a: number; r: number; s: number; tw: number }

const HALO = [[11, 46, 0.022], [8.4, 47, 0.026], [6.2, 48, 0.034], [4.4, 50, 0.05], [3, 53, 0.085], [1.9, 57, 0.14]] as const, HALO_FAR = [[5, 48, 0.06], [2.6, 54, 0.18]] as const;

function gate(a: DrawArgs) {
  const { ctx, w, h, t, dt, st, kick, loud } = a;
  const P = stagePal(a, 40, 62);
  const S = Math.min(h, w * 0.95), F = S * 0.3, FAR = 30;
  const b = bands(a);
  if (!st.hoops) {
    st.d = 0; st.push = 0; st.beam = -1.1; st.hue = 0;
    st.hoops = [] as Hoop[];
    st.motes = [] as Mote[];
    for (let i = 0; i < 90; i++) st.motes.push({ z: rnd(0.4, FAR), a: rnd(0, TAU), r: rnd(0.5, 3.4), s: rnd(0.5, 1.5), tw: rnd(0, TAU) });
    st.last = 0.6;
  }
  const hoops: Hoop[] = st.hoops, motes: Mote[] = st.motes;
  if (a.beat) st.push = 1;
  st.push *= Math.exp(-dt * 3.2);
  st.d += dt * (0.8 + loud * 2.1 + st.push * 3.4);
  st.hue += dt * (0.012 + loud * 0.03);
  st.beam += dt * (0.28 + loud * 0.55 + st.push * 0.7);
  while (st.last < st.d + FAR) {
    st.last += Math.random() < 0.3 ? rnd(0.18, 0.4) : rnd(0.9, 2);
    const j = rnd(0, TAU), m = rnd(0.02, 0.2);
    hoops.push({ z: st.last, r: rnd(0.86, 1.14), ox: Math.cos(j) * m, oy: Math.sin(j) * m, k: Math.random() });
  }
  while (hoops.length && hoops[0].z - st.d < 0.13) hoops.shift();

  // the tunnel's course: straight near you, curling away in the distance
  const bx = Math.cos(t * 0.13 + 2.5) * 0.026, by = Math.sin(t * 0.17 + 3.9) * 0.024;
  const cx = w / 2 + S * 0.012 * Math.sin(t * 0.21), cy = h / 2 + S * 0.012 * Math.cos(t * 0.27); // always centred
  const X = (z: number, zw: number) => cx + (F * (bx * z * z + 0.08 * Math.sin(zw * 0.55) * Math.min(1, z / 5) * Math.sqrt(z))) / z;
  const Y = (z: number, zw: number) => cy + (F * (by * z * z + 0.08 * Math.cos(zw * 0.43) * Math.min(1, z / 5) * Math.sqrt(z))) / z;

  const hue = st.hue;
  // soft light is painted on a small layer and laid under the sharp lines: smoother, and light work at 4K
  const soft: HTMLCanvasElement = (st.soft ??= document.createElement("canvas")), sk = Math.min(0.5, 720 / w);
  const sw = Math.max(1, Math.round(w * sk)), sh = Math.max(1, Math.round(h * sk));
  if (soft.width !== sw || soft.height !== sh) { soft.width = sw; soft.height = sh; }
  const sx = soft.getContext("2d")!;
  sx.setTransform(1, 0, 0, 1, 0, 0);
  sx.globalCompositeOperation = "source-over";
  sx.fillStyle = P.c(hue, 2);
  sx.fillRect(0, 0, sw, sh);
  sx.setTransform(sw / w, 0, 0, sh / h, 0, 0);
  sx.globalCompositeOperation = "lighter";
  sx.lineJoin = "round";
  const gr = S * (0.75 + kick * 0.25), g = sx.createRadialGradient(cx, cy, 0, cx, cy, gr * 1.4);
  g.addColorStop(0, P.c(hue, 30, 0.2 + loud * 0.16 + kick * 0.34));
  g.addColorStop(0.35, P.c(hue + 0.03, 20, 0.14 + kick * 0.24));
  g.addColorStop(1, P.c(hue, 14, 0));
  sx.fillStyle = g;
  sx.fillRect(0, 0, w, h);
  const beam = st.beam;
  const rim: Float32Array = (st.rim ??= new Float32Array(64)); // neighbours blended, so the rims roll rather than rattle
  for (let i = 0; i < 64; i++) { let s = 0, n = 0; for (let j = -4; j <= 4; j++) { const q = b[Math.abs(i + j) > 63 ? 63 : Math.abs(i + j)], g = 5 - Math.abs(j); s += q * g; n += g; } rim[i] = s / n; }
  const sharp: (() => void)[] = [], reach = Math.hypot(w, h) * 0.62;
  for (let i = hoops.length - 1; i >= 0; i--) {
    const o = hoops[i], z = o.z - st.d;
    const R = (F * o.r) / z, x = X(z, o.z) + (F * o.ox) / z, y = Y(z, o.z) + (F * o.oy) / z;
    const al = smooth(FAR, FAR * 0.4, z) * smooth(0.13, 0.42, z) * (0.62 + 0.3 * o.k);
    const lw = clamp(R * 0.026, S * 0.0011, S * 0.0088) * (1 + kick * 0.3);
    const path = new Path2D(), amp = 0.028 + kick * 0.03, rot = o.k * TAU + t * 0.12;
    const edge = (an: number) => { // the rim at this angle: mirrored, so both halves meet
      const u = (((an - rot) / TAU) % 1 + 1) % 1, bi = Math.abs(u * 2 - 1) * 52, i0 = bi | 0, fr = bi - i0;
      return R * (1 + (mix(rim[i0], rim[i0 + 1], fr * fr * (3 - 2 * fr)) - 0.42) * amp);
    };
    const arc = (to: Path2D, from: number, till: number, n: number) => {
      for (let j = 0; j <= n; j++) { const an = mix(from, till, j / n), rr = edge(an); if (j) to.lineTo(x + Math.cos(an) * rr, y + Math.sin(an) * rr); else to.moveTo(x + Math.cos(an) * rr, y + Math.sin(an) * rr); }
    };
    if (R > reach) continue;
    if (R < S * 0.045) path.arc(x, y, R, 0, TAU);
    else { arc(path, rot, rot + TAU, R > S * 0.3 ? 180 : R > S * 0.12 ? 100 : 60); path.closePath(); }
    const c = hue + z * 0.004;
    for (const [k, l, q] of R > S * 0.05 ? HALO : HALO_FAR) { sx.strokeStyle = P.c(c, l, q * al); sx.lineWidth = lw * k; sx.stroke(path); }
    sharp.push(() => {
      ctx.strokeStyle = P.c(c, 66, 0.92 * al); ctx.lineWidth = lw; ctx.stroke(path);
      // where the beam crosses it, the hoop flares
      if (R > S * 0.05) for (let q = 0; q < 5; q++) {
        const sp = 0.44 * Math.pow(0.6, q), flare = new Path2D();
        arc(flare, beam - sp, beam + sp, 14);
        ctx.strokeStyle = P.c(c, 62 + q * 6, 0.19 * al); ctx.lineWidth = lw * 1.25; ctx.stroke(flare);
      }
    });
  }

  // the beam: a tapered shaft of light with a round tip, and a faint wake behind it
  const len = Math.hypot(w, h), r0 = S * (0.13 - kick * 0.035), w0 = S * 0.0085, w1 = S * 0.034 * (len / S);
  const ux = Math.cos(beam), uy = Math.sin(beam);
  if (ctx.createConicGradient) {
    const cg = ctx.createConicGradient(beam - 1.1, cx, cy);
    cg.addColorStop(0, P.c(hue, 50, 0)); cg.addColorStop(1.1 / TAU, P.c(hue, 50, 0.13 + kick * 0.08)); cg.addColorStop(1.1 / TAU + 0.004, P.c(hue, 50, 0)); cg.addColorStop(1, P.c(hue, 50, 0));
    sx.fillStyle = cg;
    sx.fillRect(0, 0, w, h);
  }
  const shaft = (ctx: CanvasRenderingContext2D, k: number, l0: number, l1: number, al: number) => {
    const lg = ctx.createLinearGradient(cx + ux * r0, cy + uy * r0, cx + ux * S * 0.95, cy + uy * S * 0.95);
    lg.addColorStop(0, P.c(hue, l0, al)); lg.addColorStop(0.35, P.c(hue, l1, al * 0.95)); lg.addColorStop(1, P.c(hue, l1 - 14, al * 0.45));
    ctx.fillStyle = lg;
    ctx.beginPath();
    ctx.arc(cx + ux * r0, cy + uy * r0, w0 * k, beam + Math.PI / 2, beam - Math.PI / 2);
    ctx.lineTo(cx + ux * len + uy * w1 * k, cy + uy * len - ux * w1 * k);
    ctx.lineTo(cx + ux * len - uy * w1 * k, cy + uy * len + ux * w1 * k);
    ctx.fill();
  };
  for (let k = 3.8; k > 1.06; k -= 0.2) shaft(sx, k, 52, 46, 0.026 + kick * 0.013);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(soft, 0, 0, w, h);
  ctx.globalCompositeOperation = "lighter";
  ctx.lineJoin = ctx.lineCap = "round";
  const dq = Math.round((hue + 0.05) * 50) / 50, dot = lightSprite(st, "mote", (q) => P.c(dq, 60, q), P.c(dq, 84));
  // motes on the tunnel's walls, some with a four-point glint
  for (const m of motes) {
    let z = m.z - st.d;
    if (z < 0.35) { m.z = st.d + FAR * rnd(0.6, 1); m.a = rnd(0, TAU); z = m.z - st.d; }
    const x = X(z, m.z) + (Math.cos(m.a) * m.r * F) / z, y = Y(z, m.z) + (Math.sin(m.a) * m.r * F) / z;
    if (x < -20 || x > w + 20 || y < -20 || y > h + 20) continue;
    const fade = smooth(FAR, FAR * 0.55, z) * (0.35 + 0.65 * Math.abs(Math.sin(t * 1.7 + m.tw)));
    const s = Math.max(1, Math.min(S * 0.012, (S * 0.011 * m.s) / Math.sqrt(z)));
    ctx.globalAlpha = 0.85 * fade;
    ctx.drawImage(dot, x - s * 3.4, y - s * 3.4, s * 6.8, s * 6.8);
    ctx.globalAlpha = 1;
    if (m.s > 1.2) {
      const l = s * (3 + kick * 5);
      ctx.strokeStyle = P.c(hue + 0.05, 80, 0.4 * fade);
      ctx.lineWidth = Math.max(0.6, s * 0.18);
      ctx.beginPath(); ctx.moveTo(x - l, y); ctx.lineTo(x + l, y); ctx.moveTo(x, y - l); ctx.lineTo(x, y + l); ctx.stroke();
    }
  }

  for (const draw of sharp) draw();
  shaft(ctx, 1, 84, 62, 0.88);
  ctx.globalCompositeOperation = "source-over";
  post(a, 0.5);
}

// =================================================================== Balloon
// A bouquet of translucent balloons, one per slice of the spectrum. On the beat some slip loose, float
// out towards you and past the glass. Twist: the loose ones trail a string, and the room goes from
// dusk to a pale morning and back with the music.
interface Loose { a: number; r: number; z: number; c: number; s: number; sp: number; ph: number; x: number; y: number }

function balloon(a: DrawArgs) {
  const { ctx, w, h, t, dt, st, kick, loud } = a;
  const P = stagePal(a, 184, 88, 62);
  const S = Math.min(h, w * 0.95);
  const b = bands(a);
  if (!st.loose) {
    st.loose = [] as Loose[]; st.lit = 0; st.day = false; st.dayAt = t + 5; st.spin = 0; st.feed = 0;
    st.seeds = Array.from({ length: 16 }, () => ({ x: rnd(-0.9, 0.9), y: rnd(-0.6, 0.6), v: rnd(0.02, 0.06), s: rnd(0.003, 0.007), p: rnd(0, TAU) }));
  }
  if (t > st.dayAt && (a.beat || t > st.dayAt + 3) && loud > 0.02) { st.day = !st.day; st.dayAt = t + (st.day ? 22 : 13); }
  st.lit = ease(st.lit, st.day && !a.ambient ? 1 : 0, Math.min(1, dt * 0.9));
  const lit = st.light = smooth(0, 1, st.lit);
  const bgH = P.ha + P.dh * 0.95, bg = ctx.createLinearGradient(0, 0, w * 0.35, h);
  const sat = P.sat ? 1 : 0;
  bg.addColorStop(0, `hsl(${bgH},${sat * mix(5, 40, lit)}%,${mix(17, 91, lit)}%)`);
  bg.addColorStop(1, `hsl(${bgH + 24},${sat * mix(6, 32, lit)}%,${mix(10, 85, lit)}%)`);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const cx = w / 2 + S * 0.03 * Math.sin(t * 0.31) + (a.pointer.x - 0.5) * S * -0.03;
  const cy = h / 2 + S * 0.025 * Math.sin(t * 0.43 + 1);
  st.spin += dt * (0.12 + loud * 0.5 + kick * 0.9);
  const tone = (c: number, al: number, dl = 0) => {
    const L = mix(60, 74, lit) + dl;
    return c < 0.34 ? P.c(0, L, al) : c < 0.62 ? P.c(0.5, L + 3, al) : c < 0.76 ? P.c(0.25, L, al) : `hsla(${bgH},${sat * 25}%,${mix(78, 97, lit) + dl}%,${al})`;
  };

  // loose balloons, far ones first
  const loose: Loose[] = st.loose;
  const free = (n: number) => { for (let i = 0; i < n && loose.length < 34; i++) loose.push({ a: rnd(0, TAU), r: rnd(0.07, 0.17), z: 1, c: Math.random(), s: rnd(0.7, 1.9), sp: rnd(0.7, 1.35), ph: rnd(0, TAU), x: cx / w, y: cy / h }); };
  if (a.beat) free(2 + ((loud * 4) | 0));
  st.feed += dt * (0.7 + loud * 2.6);
  if (st.feed > 1) { st.feed = 0; free(1); }
  for (const o of loose) {
    o.z -= dt * o.sp * (0.13 + loud * 0.2 + kick * 0.3) * (0.35 + o.z * 0.8);
    o.a += dt * 0.24;
    o.x = ease(o.x, cx / w, dt * 0.4); o.y = ease(o.y, cy / h, dt * 0.4);
  }
  st.loose = loose.filter((o) => o.z > 0.075);
  st.loose.sort((p: Loose, q: Loose) => q.z - p.z);

  const orb = (x: number, y: number, r: number, c: number, al: number, big: boolean, ph: number) => {
    if (x < -r * 1.4 || x > w + r * 1.4 || y < -r * 1.4 || y > h + r * 3) return;
    if (!big) {
      ctx.fillStyle = tone(c, al);
      ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
      return;
    }
    const sway = Math.sin(t * 1.1 + ph) * 0.09, ry = r * 1.09;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(sway);
    const g = ctx.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.05, 0, 0, ry);
    g.addColorStop(0, tone(c, al * 0.62, 9)); g.addColorStop(0.72, tone(c, al * 0.85)); g.addColorStop(1, tone(c, al * 1.25, -4));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.ellipse(0, 0, r, ry, 0, 0, TAU);
    ctx.moveTo(0, ry * 0.98); ctx.lineTo(-r * 0.075, ry * 1.09); ctx.lineTo(r * 0.075, ry * 1.09);
    ctx.fill();
    ctx.lineWidth = Math.max(0.8, r * 0.02);
    ctx.strokeStyle = tone(c, al * 0.9, 12);
    ctx.beginPath(); ctx.ellipse(0, 0, r * 0.99, ry * 0.99, 0, 0, TAU); ctx.stroke();
    ctx.strokeStyle = tone(1, al * 0.75, 6); // window light
    ctx.lineWidth = r * 0.045; ctx.lineCap = "round";
    ctx.beginPath(); ctx.ellipse(0, 0, r * 0.76, ry * 0.76, 0, Math.PI * 1.1, Math.PI * 1.36); ctx.stroke();
    ctx.lineWidth = Math.max(0.7, r * 0.012);
    ctx.strokeStyle = tone(c, al * 0.8, lit > 0.5 ? -18 : 10);
    ctx.beginPath(); ctx.moveTo(0, ry * 1.09);
    const s2 = Math.sin(t * 1.7 + ph) * r * 0.22;
    ctx.bezierCurveTo(s2, ry * 1.5, -s2 * 1.4, ry * 1.8, s2 * 0.5, ry * 2.25);
    ctx.stroke();
    ctx.restore();
  };
  const fly = (o: Loose) => {
    const d = (S * o.r) / Math.pow(o.z, 1.12), r = (S * 0.0165 * o.s) / o.z;
    orb(o.x * w + Math.cos(o.a) * d, o.y * h + Math.sin(o.a) * d * 0.92, r, o.c, mix(0.34, 0.5, lit) * smooth(1, 0.86, o.z) * smooth(0.075, 0.13, o.z), r > S * 0.028, o.ph);
  };
  for (const o of st.loose) if (o.z > 0.45) fly(o);

  // the bouquet
  const N = 62, open = 1 + loud * 0.25 + kick * 0.22;
  for (let i = N - 1; i >= 0; i--) {
    const an = i * 2.39996 + st.spin * (i % 2 ? 1 : 0.86), v = b[i];
    const rr = S * 0.0036 * Math.pow(i + 0.6, 0.94) * (1 + 6 / (i + 8)) * open * (1 + 0.16 * Math.sin(t * 0.9 + i));
    orb(cx + Math.cos(an) * rr, cy + Math.sin(an) * rr, S * (0.008 + 0.052 * v * v * (0.45 + 1.1 * Math.pow((i * 0.377) % 1, 2)) + 0.004 * kick), (i * 0.618) % 1, mix(0.36, 0.52, lit), false, 0);
  }
  for (const o of st.loose) if (o.z <= 0.45) fly(o);

  // confetti
  for (const s of st.seeds) {
    s.y -= dt * s.v * (1 + loud * 2); s.x += Math.sin(t * 0.5 + s.p) * dt * 0.02;
    if (s.y < -0.62) { s.y = 0.62; s.x = rnd(-0.9, 0.9); }
    ctx.fillStyle = P.c(0.5, mix(64, 58, lit), 0.75);
    ctx.beginPath(); ctx.arc(w / 2 + s.x * w * 0.56, h / 2 + s.y * h, S * s.s * (1 + kick * 0.7), 0, TAU); ctx.fill();
  }
  post(a, 0.22 * (1 - lit), 1 - lit * 0.86);
}

// =================================================================== point clouds (Glow, Animal)
interface Cloud { n: number; p: Float32Array; v: Float32Array; s: Float32Array; home: Float32Array }
function makeCloud(n: number, ax: number): Cloud {
  const c: Cloud = { n, p: new Float32Array(n * 3), v: new Float32Array(n * 3), s: new Float32Array(n * 2), home: new Float32Array(n * 3) };
  for (let i = 0; i < n; i++) {
    c.home[i * 3] = rnd(-ax, ax); c.home[i * 3 + 1] = rnd(-0.62, 0.62); c.home[i * 3 + 2] = rnd(-0.5, 0.7);
    for (let k = 0; k < 3; k++) c.p[i * 3 + k] = c.home[i * 3 + k];
    c.s[i * 2] = Math.random(); c.s[i * 2 + 1] = Math.random();
  }
  return c;
}
const T3 = [0, 0, 0];
/** Every point swims to its target on its own spring. */
function swim(c: Cloud, dt: number, stiff: number, damp: number, target: (i: number) => void) {
  const { p, v, s, n } = c, d = Math.exp(-damp * dt);
  for (let i = 0; i < n; i++) {
    target(i);
    const k = stiff * (0.55 + s[i * 2] * 0.9), j = i * 3;
    for (let q = 0; q < 3; q++) {
      v[j + q] = (v[j + q] + (T3[q] - p[j + q]) * k * dt) * d;
      p[j + q] += v[j + q] * dt;
    }
  }
}
const wander = (c: Cloud, i: number, t: number, amp: number) => {
  const j = i * 3, s = c.s[i * 2] * TAU, h = c.home;
  T3[0] = h[j] + Math.sin(t * 0.33 + s) * amp + Math.sin(t * 0.13 + h[j + 1] * 5) * amp;
  T3[1] = h[j + 1] + Math.cos(t * 0.29 + s * 1.7) * amp + Math.sin(t * 0.17 + h[j] * 4) * amp;
  T3[2] = h[j + 2] + Math.sin(t * 0.21 + s * 2.3) * amp;
};

// =================================================================== Glow
// Hundreds of lights gather into a globe, scatter, and gather again. Twist: they spell the words of
// the song's own title, and the globe's surface and the galaxy rise and fall with the spectrum.
interface Letter { pts: number[]; x: number; w: number; fx: number; fy: number; fz: number; a: number; b: number }
const GLOW_N = 1240, GLOBE = 880, WORD = 1090;

function units(word: string): string[] {
  // scripts whose letters join up stay in one piece
  if (/[\u0590-\u08ff\u0900-\u0eff\u1000-\u109f\u1780-\u17ff\ufb1d-\ufefc]/.test(word)) return [word];
  return [...word];
}
function spell(word: string, font: string): Letter[] {
  const us = units(word), c = document.createElement("canvas"), x = c.getContext("2d", { willReadFrequently: true })!;
  const fs = 150, ft = `800 ${fs}px ${font}, "Nirmala UI", "Segoe UI", sans-serif`, per = Math.max(40, Math.floor(WORD / us.length));
  x.font = ft;
  const ws = us.map((u) => Math.max(20, x.measureText(u).width)), tot = ws.reduce((p, q) => p + q, 0);
  let at = -tot / 2;
  return us.map((u, k) => {
    const cw = Math.ceil(ws[k] + 40), ch = 230;
    c.width = cw; c.height = ch;
    x.font = ft; x.textBaseline = "middle"; x.fillStyle = "#fff";
    x.fillText(u, 20, ch / 2);
    const d = x.getImageData(0, 0, cw, ch).data, on = (i: number, j: number) => i >= 0 && j >= 0 && i < cw && j < ch && d[(j * cw + i) * 4 + 3] > 120;
    const rim: [number, number][] = [], fill: [number, number][] = [];
    for (let j = 1; j < ch - 1; j++) for (let i = 1; i < cw - 1; i++) if (on(i, j)) {
      if (!on(i - 1, j) || !on(i + 1, j) || !on(i, j - 1) || !on(i, j + 1)) rim.push([i, j]);
      else if (i % 11 === 0 && j % 11 === 0) fill.push([i, j]);
    }
    // evenly spaced bulbs along the outline, a few inside
    const pts: number[] = [], want = Math.min(per, us.length === 1 ? 640 : 260), gap = Math.max(2.5, (rim.length / Math.max(1, want)) * 1.05);
    for (let i = rim.length - 1; i > 0; i--) { const q = (Math.random() * (i + 1)) | 0; [rim[i], rim[q]] = [rim[q], rim[i]]; }
    for (const [i, j] of rim) {
      if (pts.length >= want * 2) break;
      let ok = true;
      for (let q = 0; q < pts.length; q += 2) if (Math.abs(pts[q] - i) < gap && Math.hypot(pts[q] - i, pts[q + 1] - j) < gap) { ok = false; break; }
      if (ok) pts.push(i, j);
    }
    for (let q = 0; q < fill.length && pts.length < want * 2; q++) pts.push(fill[q][0], fill[q][1]);
    if (!pts.length) pts.push(cw / 2, ch / 2);
    for (let q = 0; q < pts.length; q += 2) { pts[q] = (pts[q] - cw / 2) / fs; pts[q + 1] = (pts[q + 1] - ch / 2) / fs; }
    const l: Letter = { pts, x: (at + ws[k] / 2) / fs, w: tot / fs, fx: rnd(-0.8, 0.8), fy: rnd(-0.5, 0.5), fz: rnd(-0.5, 0.5), a: rnd(-3, 3), b: rnd(-2, 2) };
    at += ws[k];
    return l;
  });
}
function titleWords(title: string): string[] {
  const s = title.replace(/\(.*?\)|\[.*?\]/g, " ").replace(/\s+-\s+.*$/, "").toUpperCase();
  const ws = s.split(/[\s/|,;:"“”]+/).filter((x) => x && /[\p{L}\p{N}]/u.test(x)).map((x) => (x.length > 11 && units(x).length > 1 ? x.slice(0, 11) : x));
  const out: string[] = [];
  for (const x of ws) { // keep little words with their neighbour
    const l = out[out.length - 1];
    if (l && l.length + x.length <= 8 && (l.length < 4 || x.length < 3)) out[out.length - 1] = `${l} ${x}`;
    else out.push(x);
  }
  return out.slice(0, 6);
}

const GLOW_ACTS = ["globe", "drift", "word", "drift", "galaxy", "drift", "word", "drift"] as const;
const GLOW_LEN = { globe: 10, drift: 2.6, word: 7.5, galaxy: 9 } as const;

function glow(a: DrawArgs) {
  const { ctx, w, h, t, dt, st, kick, loud } = a;
  const P = stagePal(a, 42, 176, 88);
  const S = Math.min(h, w * 0.95), asp = w / S, b = bands(a);
  if (!st.c) {
    st.c = makeCloud(GLOW_N, Math.max(0.7, asp * 0.62)); st.act = 0; st.at = t; st.word = 0; st.ice = 0; st.spin = 0; st.dust = 1;
    st.discs = Array.from({ length: 5 }, () => ({ x: Math.random(), y: Math.random(), vx: rnd(-0.03, 0.03), vy: rnd(-0.035, 0.035) }));
  }
  if (st.title !== a.title) { st.title = a.title; st.words = titleWords(a.title || ""); st.word = 0; st.letters = null; }
  let act = GLOW_ACTS[st.act], age = t - st.at;
  if (age > GLOW_LEN[act] && (a.beat || age > GLOW_LEN[act] + 1.6)) {
    do st.act = (st.act + 1) % GLOW_ACTS.length; while (GLOW_ACTS[st.act] === "word" && !st.words.length);
    act = GLOW_ACTS[st.act]; st.at = t; age = 0;
    if (act === "word") { st.letters = spell(st.words[st.word % st.words.length], a.col.font); st.word++; }
  }
  if (act === "word" && !st.letters) { st.act = 1; act = "drift"; st.at = t; age = 0; }
  st.spin += dt * (0.32 + loud * 0.75 + kick * 0.7);
  st.ice = ease(st.ice, act === "word" ? 1 : 0, Math.min(1, dt * 1.6));
  const c: Cloud = st.c, spin = st.spin;
  const bump = 1 + kick * 0.05;

  if (act === "globe") {
    const R = 0.3 * bump, tilt = 0.16 * Math.sin(t * 0.3), ct = Math.cos(tilt), sn = Math.sin(tilt);
    swim(c, dt, 34, 6.2, (i) => {
      if (i >= GLOBE) return dust(i);
      const m = i % 22, k = (i / 22) | 0, ph = ((k + 0.5) / 40) * Math.PI, th = (m / 22) * TAU + spin * 0.8;
      const v = b[Math.min(63, (Math.abs(k - 19.5) * 3.1) | 0)], rr = R * (1 + (v - 0.4) * 0.34 * Math.sin(ph));
      const x = Math.cos(ph) * R * 1.12, y = Math.sin(ph) * rr * Math.cos(th);
      T3[0] = x * ct - y * sn; T3[1] = x * sn + y * ct - 0.05; T3[2] = Math.sin(ph) * rr * Math.sin(th);
    });
  } else if (act === "galaxy") {
    swim(c, dt, 26, 5.6, (i) => {
      const u = c.s[i * 2], arm = i % 3, r = 0.015 + 0.42 * Math.pow(u, 0.9), q = c.s[i * 2 + 1] - 0.5, an = r * 7 + (arm / 3) * TAU - spin * 0.7 + q * q * q * 9;
      const y = (b[Math.min(63, (r * 110) | 0)] - 0.35) * 0.2 * smooth(0.02, 0.2, r) + (c.s[i * 2 + 1] - 0.5) * 0.05;
      const x = Math.cos(an) * r * 1.35, z = Math.sin(an) * r * 1.35;
      T3[0] = x * 1.12; T3[1] = z * 0.5 - y * 0.86 + 0.02; T3[2] = -z * 0.62;
    });
  } else if (act === "word") {
    const L: Letter[] = st.letters, sc = Math.min(0.52, (asp * 0.86) / Math.max(0.5, L[0].w)) * bump;
    const trig = L.map((l, k) => {
      const inn = 1 - smooth(0.2 + k * 0.1, 1.9 + k * 0.1, age), out = smooth(GLOW_LEN.word - 1.1 + k * 0.07, GLOW_LEN.word + 1.5, age), q = Math.max(inn, out);
      const ry = l.a * q + Math.sin(t * 0.9 + k * 0.55) * 0.32, rz = l.b * q + Math.sin(t * 0.7 + k) * 0.03;
      const hop = (b[Math.min(63, 3 + k * 5)] - 0.4) * 0.1 * (1 - q);
      return { x: mix(l.x * sc, l.fx * asp * 0.6, q), y: mix(-hop, l.fy, q), z: l.fz * q, cy: Math.cos(ry), sy: Math.sin(ry), cz: Math.cos(rz), sz: Math.sin(rz) };
    });
    swim(c, dt, 60, 8.5, (i) => {
      if (i >= WORD) return wander(c, i, t, 0.05);
      const k = i % L.length, l = L[k], g = trig[k], q = (((i / L.length) | 0) * 2) % l.pts.length;
      const x0 = l.pts[q] * sc, y0 = l.pts[q + 1] * sc, x1 = x0 * g.cz - y0 * g.sz, y1 = x0 * g.sz + y0 * g.cz, zz = i % 2 ? 0.012 : -0.012;
      T3[0] = g.x + x1 * g.cy + zz * g.sy; T3[1] = g.y + y1; T3[2] = g.z - x1 * g.sy + zz * g.cy;
    });
  } else swim(c, dt, 3.2, 2.3, (i) => wander(c, i, t, 0.09));
  function dust(i: number) { // a slow shore of dust under the globe
    const u = c.home[i * 3], q = c.s[i * 2 + 1];
    T3[0] = u + Math.sin(t * 0.2 + q * 9) * 0.08; T3[1] = 0.27 + q * q * 0.3 + Math.sin(u * 5 + t * 0.5) * 0.04; T3[2] = c.home[i * 3 + 2] * 0.5;
  }
  if (a.beat) for (let i = 0; i < c.n; i++) { // the beat ripples outwards through the lights
    const j = i * 3, k = (act === "word" ? 0.1 : 0.26) * c.s[i * 2 + 1], x = c.p[j], y = c.p[j + 1], d = Math.hypot(x, y) + 0.12;
    c.v[j] += (x / d) * k; c.v[j + 1] += (y / d) * k;
  }

  ctx.fillStyle = "#010204";
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = "lighter";
  const gA = lightSprite(st, "a", (q) => P.c(0, 55, q), P.c(0, 74)), gB = lightSprite(st, "b", (q) => P.c(0.5, 60, q), P.c(0.5, 80));
  const gW = lightSprite(st, "w", (q) => P.c(0.5, 78, q), "#fff"), gI = lightSprite(st, "i", (q) => P.c(0.5, 58, q), P.c(0.5, 92));
  const cx = w / 2, cy = h / 2, D = Math.max(7, S * 0.03) * (1 + kick * 0.2), ice = st.ice;
  for (let i = 0; i < c.n; i++) {
    const j = i * 3, z = c.p[j + 2], s = 1.5 / (1.5 + z);
    if (s <= 0) continue;
    const x = cx + c.p[j] * S * s, y = cy + c.p[j + 1] * S * s;
    if (x < -20 || y < -20 || x > w + 20 || y > h + 20) continue;
    const r1 = c.s[i * 2 + 1], tw = 0.62 + 0.38 * Math.sin(t * (1.5 + r1 * 3) + r1 * 40);
    const d = D * s * (0.72 + 0.6 * c.s[i * 2]);
    ctx.globalAlpha = clamp((s - 0.45) * 1.25 * tw * (0.8 + loud * 0.4) + kick * 0.15, 0.05, 1);
    ctx.drawImage(r1 < ice ? gI : i >= GLOBE || i % 7 === 0 ? gW : ((i % 22) + ((i / 22) | 0) * 3) % 11 < 6 ? gA : gB, x - d / 2, y - d / 2, d, d);
  }
  // a few slow discs in front, out of focus
  const disc = lightSprite(st, "d", (q) => P.c(0.5, 76, q), "", 0.9);
  for (const o of st.discs) {
    o.x += o.vx * dt * (1 + loud * 2); o.y += o.vy * dt * (1 + loud * 2);
    if (o.x < -0.05) o.x = 1.05; if (o.x > 1.05) o.x = -0.05; if (o.y < -0.06) o.y = 1.06; if (o.y > 1.06) o.y = -0.06;
    const r = S * 0.036;
    ctx.globalAlpha = mix(0.5, 0.3, ice);
    ctx.drawImage(disc, o.x * w - r, o.y * h - r, r * 2, r * 2);
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  post(a, 0.62 + ice * 0.25);
}

// =================================================================== Animal
// A living swarm drifting through out-of-focus lights. Twist: the swarm remembers shapes, and gathers
// into a crane, a whale, a butterfly or a jellyfish that moves in time before it scatters again.
const ANIMAL_N = 760;
type Beast = (i: number, u: number, v: number, t: number, hit: number) => void;
const BEASTS: Beast[] = [
  // crane, seen from above and behind
  (i, u, v, t, hit) => {
    const beat = Math.sin(t * 3.1), amp = 0.2 + hit * 0.05;
    if (i % 8 < 6) {
      const s = (i % 2 ? 1 : -1) * Math.pow(u, 0.8), q = Math.abs(s), rim = v < 0.42 ? (v < 0.21 ? 0 : 1) : (v - 0.42) / 0.58;
      const chord = 0.19 * Math.pow(1 - q, 0.62) + 0.012, lead = 0.06 + 0.13 * Math.sin(q * 2.3) - q * q * 0.27;
      const feather = q > 0.6 ? 0.05 * Math.abs(Math.sin(q * 46)) : 0;
      T3[0] = s * 0.5; T3[2] = -(lead - rim * (chord + feather));
      T3[1] = -Math.sin(t * 3.1 - q * 1.5) * amp * Math.pow(q, 1.25) - (1 - q) * 0.01;
    } else {
      // body, a long neck with a small head, and a fanned tail
      const s = Math.sin((u * 2 - 1) * 1.5) * 0.36 + (u * 2 - 1) * 0.64, tail = clamp((-s - 0.5) * 2), neck = smooth(0.3, 0.55, s);
      const r = mix(0.052 * Math.sqrt(Math.max(0.02, 1 - s * s * 1.5)), 0.009 + 0.013 * Math.exp(-Math.pow((s - 0.9) * 14, 2)), neck) + tail * 0.085;
      T3[0] = Math.cos(v * TAU) * r; T3[1] = Math.sin(v * TAU) * r * (tail > 0 ? 0.15 : 0.7) + beat * 0.02; T3[2] = -s * 0.36;
    }
  },
  // whale, side on
  (i, u, v, t, hit) => {
    const x = u * 2 - 1, wave = (q: number) => Math.sin(t * 1.9 + q * 2.6) * 0.075 * Math.pow(clamp((0.35 - q) / 1.35), 1.2) * (1 + hit);
    if (i % 9 === 0) { // flukes
      const s = v * 2 - 1, k = Math.abs(s);
      T3[0] = -0.5 - k * 0.1 - u * 0.05 * (1 - k); T3[1] = wave(-1) * 1.7 + s * 0.13 - 0.01; T3[2] = s * 0.05;
    } else if (i % 9 === 1) { // flipper
      T3[0] = 0.22 - u * 0.17; T3[1] = 0.12 + u * 0.15 + Math.sin(t * 1.9 + 1) * 0.03 * u; T3[2] = (v - 0.5) * 0.03 - 0.06;
      T3[0] += (v - 0.5) * 0.07 * (1 - u);
    } else {
      const k = clamp((x + 1) / 2), full = (Math.pow(k, 1.25) * Math.pow(1 - k, 0.36)) / 0.44, top = 0.105 * full + 0.011, bot = 0.15 * full + 0.011;
      const y = i % 9 < 6 ? (i % 2 ? -top : bot) : i % 9 === 6 && k > 0.62 ? bot * 0.4 + v * 0.012 : mix(-top, bot, v); // back, belly, jaw line, body
      T3[0] = x * 0.5; T3[1] = y + wave(x); T3[2] = (v - 0.5) * 0.08;
    }
  },
  // butterfly
  (i, u, v, t, hit) => {
    const side = i % 2 ? 1 : -1, pair = i >> 1, up = pair % 5 < 3, flap = 0.35 + 0.62 * Math.abs(Math.sin(t * 2.2)) - hit * 0.1;
    if (pair % 23 === 0) { T3[0] = side * 0.006; T3[1] = (u - 0.45) * 0.26; T3[2] = 0; return; }
    if (pair % 23 === 1) { T3[0] = side * (0.01 + u * u * 0.09); T3[1] = -0.12 - u * 0.13; T3[2] = 0; return; }
    const th = u * Math.PI, edge = pair % 3 ? 1 - v * v * 0.07 : 0.3 + v * 0.6;
    const r = up ? 0.36 * Math.pow(Math.sin(th), 0.62) * (1 + 0.1 * Math.cos(th * 2)) : 0.23 * Math.pow(Math.sin(th), 0.7) * (1 + 0.08 * Math.sin(th * 9));
    const an = up ? mix(-1.35, 0.12, u) : mix(0.2, 1.32, u), x = Math.cos(an) * r * edge, y = Math.sin(an) * r * edge;
    T3[0] = side * (x * Math.sin(flap * 1.45) + 0.008); T3[1] = y - 0.01; T3[2] = -x * Math.cos(flap * 1.45);
  },
  // jellyfish
  (i, u, v, t, hit) => {
    const pump = 0.5 + 0.5 * Math.sin(t * 2.4), wide = 0.23 * (1 + pump * 0.16 + hit * 0.08), tall = 0.21 * (1.08 - pump * 0.16);
    if (i % 5 < 3) {
      const an = v * TAU, el = i % 5 === 0 ? 1 : Math.sqrt(u), r = Math.sin((el * Math.PI) / 2) * wide * (el > 0.97 ? 1 + 0.05 * Math.sin(an * 9 + t * 2) : 1);
      T3[0] = Math.cos(an) * r; T3[2] = Math.sin(an) * r; T3[1] = -Math.cos((el * Math.PI) / 2) * tall - 0.04;
    } else {
      const k = i % 11, an = (k / 11) * TAU, r = wide * (k % 2 ? 0.82 : 0.4) * (1 - u * 0.35), len = k % 2 ? 0.42 : 0.3;
      T3[0] = Math.cos(an) * r + Math.sin(t * 2.4 - u * 5 + k) * 0.045 * u + (v - 0.5) * 0.012; T3[2] = Math.sin(an) * r; T3[1] = -0.04 + u * len;
    }
  },
];

function animal(a: DrawArgs) {
  const { ctx, w, h, t, dt, st, kick, loud } = a;
  const P = stagePal(a, 6, 34, 86);
  const S = Math.min(h, w * 0.95), asp = w / S, b = bands(a);
  if (!st.c) {
    st.c = makeCloud(ANIMAL_N, asp * 0.55); st.beast = (Math.random() * BEASTS.length) | 0; st.form = false; st.at = t + 0.5; st.warm = 0; st.tint = false; st.tintAt = t + 16; st.pose = 0;
    st.discs = Array.from({ length: 30 }, (_, i) => ({ x: Math.random(), y: Math.random(), r: Math.pow(Math.random(), 1.4) * 0.085 + 0.035, b: (i * 17) % 44, vx: rnd(-0.012, 0.012), vy: rnd(-0.014, 0.008), l: rnd(0.35, 1), g: 0 }));
  }
  if (t > st.tintAt && (a.beat || t > st.tintAt + 3) && loud > 0.02) { st.tint = !st.tint; st.tintAt = t + 19; }
  st.warm = ease(st.warm, st.tint && !a.ambient ? 1 : 0, Math.min(1, dt * 1.3));
  const warm = smooth(0, 1, st.warm);
  st.light = 0;
  ctx.fillStyle = "#030304";
  ctx.fillRect(0, 0, w, h);
  if (warm > 0.004) {
    const g = ctx.createLinearGradient(0, 0, w * 0.2, h);
    g.addColorStop(0, P.c(0, 61)); g.addColorStop(0.55, P.c(0.05, 66)); g.addColorStop(1, P.c(0.12, 73));
    ctx.globalAlpha = warm; ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  }
  // the lights: each listens to its own slice of the music
  ctx.globalCompositeOperation = "lighter";
  const grey = lightSprite(st, "g", (q) => P.c(0.1, 80, q).replace(/,\d+(\.\d+)?%,80%/, ",7%,80%"), "", 0.8);
  for (const o of st.discs) {
    o.x += (o.vx + Math.sin(t * 0.11 + o.b) * 0.004) * dt * (1 + loud * 1.5); o.y += o.vy * dt * (1 + loud * 1.5);
    const m = o.r * 1.4;
    if (o.x < -m / asp) o.x = 1 + m / asp; if (o.x > 1 + m / asp) o.x = -m / asp; if (o.y < -m) o.y = 1 + m; if (o.y > 1 + m) o.y = -m;
    o.g = ease(o.g, b[o.b], Math.min(1, dt * 5));
    const r = S * o.r * (0.86 + o.g * 0.42 + kick * 0.05);
    ctx.globalAlpha = clamp((0.1 + o.g * 0.72) * o.l * mix(1, 0.62, warm) * mix(1, 0.6, st.near ?? 0)); // they dim while an animal is about
    ctx.drawImage(grey, o.x * w - r, o.y * h - r, r * 2, r * 2);
  }

  // roam as a flock, gather into an animal, scatter
  if (t > st.at && (a.beat || t > st.at + 1.5)) {
    st.form = !st.form;
    st.at = t + (st.form ? 9.5 : 3.4);
    if (st.form) st.beast = (st.beast + 1 + ((Math.random() * (BEASTS.length - 1)) | 0)) % BEASTS.length;
  }
  st.pose += dt * (0.55 + loud * 0.75);
  const c: Cloud = st.c, B = BEASTS[st.beast], ps = st.pose;
  st.near = ease(st.near ?? 0, st.form ? 1 : 0, Math.min(1, dt * 1.2));
  const gx = Math.sin(t * 0.23) * asp * mix(0.13, 0.05, st.near), gy = Math.sin(t * 0.37 + 1) * mix(0.08, 0.035, st.near);
  if (st.form) {
    const kind = st.beast, dir = Math.cos(t * 0.23) >= 0 ? 1 : -1;
    st.face = ease(st.face ?? dir, dir, Math.min(1, dt * 1.4));
    const pitch = kind === 0 ? 0.95 : kind === 3 ? 0.2 : 0.08, yaw = kind === 0 ? Math.sin(t * 0.3) * 0.5 : kind === 1 ? 0 : Math.sin(t * 0.5) * (kind === 2 ? 0.14 : 0.4), roll = Math.sin(t * 0.45) * 0.14;
    const cp = Math.cos(pitch), sp = Math.sin(pitch), cw = Math.cos(yaw), sw = Math.sin(yaw), cr = Math.cos(roll), sr = Math.sin(roll), zoom = 1.12 + kick * 0.03;
    swim(c, dt, 44, 7.4, (i) => {
      B(i, c.s[i * 2], c.s[i * 2 + 1], ps, kick);
      let [x, y, z] = T3;
      if (kind === 1) x *= st.face;
      const x1 = x * cw + z * sw, z1 = -x * sw + z * cw, y1 = y * cp + z1 * sp, z2 = -y * sp + z1 * cp;
      x = x1 * cr - y1 * sr; y = x1 * sr + y1 * cr; z = z2;
      T3[0] = gx + x * zoom; T3[1] = gy + y * zoom; T3[2] = z * 0.8;
    });
  } else swim(c, dt, 9, 3, (i) => {
    // a ball of dust turning over itself
    const s = c.s[i * 2], q = c.s[i * 2 + 1], r = 0.05 + 0.19 * s * (1 + 0.5 * Math.sin(t * 1.3 + q * 7)), an = q * TAU * 5 + t * (0.9 - s * 0.6), el = Math.sin(q * 91 + t * 0.6) * 1.4;
    T3[0] = gx * 1.2 + Math.cos(an) * Math.cos(el) * r * 1.35; T3[1] = gy + Math.sin(el) * r; T3[2] = Math.sin(an) * Math.cos(el) * r;
  });
  if (a.beat) for (let i = 0; i < c.n; i++) {
    const j = i * 3, k = (st.form ? 0.12 : 0.55) * c.s[i * 2 + 1];
    c.v[j] += (c.p[j] - gx) * k * 2.4; c.v[j + 1] += (c.p[j + 1] - gy) * k * 2.4;
  }
  const spark = lightSprite(st, "s", (q) => P.c(0.04, 84, q), "#fff"), pearl = lightSprite(st, "q", (q) => `rgba(255,255,255,${q})`, "", 0.72);
  for (let i = 0; i < c.n; i++) {
    const j = i * 3, s = 1.5 / (1.5 + c.p[j + 2]), x = w / 2 + c.p[j] * S * s, y = h / 2 + c.p[j + 1] * S * s, r1 = c.s[i * 2 + 1];
    if (x < -30 || y < -30 || x > w + 30 || y > h + 30) continue;
    const big = i % 17 === 0 && !st.form, d = big ? S * 0.017 * s * (0.6 + r1) : S * 0.025 * s * (0.65 + 0.8 * r1);
    ctx.globalAlpha = clamp((big ? 0.5 : 0.72 + 0.28 * Math.sin(t * 3 + r1 * 50)) * (0.8 + loud * 0.5) + kick * 0.12);
    ctx.drawImage(big ? pearl : spark, x - d / 2, y - d / 2, d, d);
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  post(a, mix(0.38, 0.1, warm), mix(1, 0.4, warm));
}

// =================================================================== Albums
// A flock of sleeves and records that keeps falling into new figures. Twist: the sleeves come from
// your own queue, and one of the figures is a wall that plays the spectrum.
interface Card { p: number[]; v: number[]; r: number[]; q: number; f: number }
type Pose = number[]; // x y z rx ry rz size
const CARDS = 40;

function sleeve(img: HTMLImageElement | null, P: Pal, disc: boolean, big = false): HTMLCanvasElement {
  const c = document.createElement("canvas"), n = big ? 1024 : 384;
  c.width = c.height = n;
  const x = c.getContext("2d")!;
  x.imageSmoothingQuality = "high";
  const art = (px: number, py: number, s: number) => {
    if (img && img.naturalWidth) {
      const m = Math.min(img.naturalWidth, img.naturalHeight);
      x.drawImage(img, (img.naturalWidth - m) / 2, (img.naturalHeight - m) / 2, m, m, px, py, s, s);
    } else {
      const g = x.createLinearGradient(px, py, px + s, py + s);
      g.addColorStop(0, P.c(0, 58)); g.addColorStop(1, P.c(0.5, 34));
      x.fillStyle = g; x.fillRect(px, py, s, s);
      x.strokeStyle = "rgba(255,255,255,.75)"; x.lineWidth = s * 0.035; x.lineCap = "round";
      for (let i = 0; i < 5; i++) { const q = s * (0.12 + 0.12 * [1, 2.2, 1.5, 2.6, 0.9][i]), xx = px + s * (0.26 + i * 0.12); x.beginPath(); x.moveTo(xx, py + s / 2 - q / 1.4); x.lineTo(xx, py + s / 2 + q / 1.4); x.stroke(); }
    }
  };
  if (disc) {
    x.beginPath(); x.arc(n / 2, n / 2, n / 2 - 2, 0, TAU); x.clip();
    x.fillStyle = "#0b0b0d"; x.fillRect(0, 0, n, n);
    for (let i = 0; i < 15; i++) { x.strokeStyle = `rgba(255,255,255,${i % 4 ? 0.055 : 0.14})`; x.lineWidth = n * 0.0053; x.beginPath(); x.arc(n / 2, n / 2, n * (0.27 + i * 0.0148), 0, TAU); x.stroke(); }
    if (x.createConicGradient) { const g = x.createConicGradient(0.5, n / 2, n / 2); for (let i = 0; i <= 8; i++) g.addColorStop(i / 8, `rgba(255,255,255,${i % 4 === 1 ? 0.3 : 0.02})`); x.fillStyle = g; x.fillRect(0, 0, n, n); }
    x.save(); x.beginPath(); x.arc(n / 2, n / 2, n * 0.235, 0, TAU); x.clip(); art(n * 0.265, n * 0.265, n * 0.47); x.restore();
    x.fillStyle = "#08080a"; x.beginPath(); x.arc(n / 2, n / 2, n * 0.022, 0, TAU); x.fill();
  } else {
    x.beginPath(); x.roundRect(1, 1, n - 2, n - 2, n * 0.055); x.clip();
    art(0, 0, n);
    const g = x.createLinearGradient(0, 0, n, n);
    g.addColorStop(0, "rgba(255,255,255,.2)"); g.addColorStop(0.42, "rgba(255,255,255,0)"); g.addColorStop(1, "rgba(0,0,0,.2)");
    x.fillStyle = g; x.fillRect(0, 0, n, n);
    x.strokeStyle = "rgba(255,255,255,.34)"; x.lineWidth = n * 0.012; x.beginPath(); x.roundRect(n * 0.006, n * 0.006, n * 0.988, n * 0.988, n * 0.052); x.stroke();
  }
  return c;
}

const FIGURES: ((i: number, t: number, asp: number, b: Float32Array) => Pose)[] = [
  // a string, twisting upwards
  (i, t) => { const u = i / CARDS, an = i * 0.62 + t * 1.1; return [Math.cos(an) * 0.13 + Math.sin(u * 5 + t * 0.6) * 0.1, (u - 0.5) * 1.15, Math.sin(an) * 0.22, 0.2, 1.1 * Math.sin(an * 0.5), 0.3 * Math.sin(an), 1]; },
  // star: eight arms, larger towards the tips
  (i, t) => { const arm = i % 8, k = (i / 8) | 0, an = (arm / 8) * TAU + t * 0.32 + k * 0.06 * Math.sin(t * 0.7); const r = 0.07 + k * 0.105; return [Math.cos(an) * r * 1.12, Math.sin(an) * r, 0.25 - k * 0.12, 0, 0, an + Math.PI / 2, 0.72 + k * 0.17]; },
  // ring, tipping over
  (i, t) => { const an = (i / CARDS) * TAU + t * 0.42, tip = 0.9 * Math.sin(t * 0.45), x = Math.cos(an) * 0.4, y = Math.sin(an) * 0.4; return [x * 1.1, y * Math.cos(tip), y * Math.sin(tip), tip, 0, an * 0.5 + t, 0.95]; },
  // close pass: a few swing right past you around a small cluster
  (i, t, asp) => {
    if (i % 4 === 0) { const an = (i / CARDS) * TAU * 1.0 + t * 0.55; return [Math.cos(an) * asp * 0.46, Math.sin(an * 2 + i) * 0.3, -0.35 + Math.sin(an) * 0.42, 0.4 * Math.sin(an), 0.8 * Math.cos(an), 0.4, 1.35]; }
    const y = 1 - ((i + 0.5) / CARDS) * 2, r = Math.sqrt(1 - y * y), an = i * 2.4 + t * 0.7; return [Math.cos(an) * r * 0.26, y * 0.22, Math.sin(an) * r * 0.26 + 0.2, 0.3, 0.85 * Math.cos(an), 0.2, 0.86];
  },
  // frame: marching round a square
  (i, t, asp) => {
    const W = Math.min(0.62, asp * 0.36), H = 0.36, u = ((i / CARDS + t * 0.035) % 1) * 4, s = u | 0, q = (u - s) * 2 - 1;
    const [x, y] = s === 0 ? [q, -1] : s === 1 ? [1, q] : s === 2 ? [-q, 1] : [-1, -q];
    return [x * W, y * H, 0.12 * Math.sin(t + u * 1.6), 0, 0.35 * Math.sin(t * 0.8 + u), 0.08 * Math.sin(t * 1.4 + i), 1];
  },
  // wall: ten columns, each lifted by its part of the spectrum
  (i, t, asp, b) => {
    const cx = i % 10, row = (i / 10) | 0, W = Math.min(0.135, asp * 0.082), v = b[(cx * 5.6) | 0];
    return [(cx - 4.5) * W, (1.5 - row) * (0.052 + v * v * 0.36) + 0.02, 0.12 - v * v * 0.5, 0.12, 0.34 * Math.sin(t * 0.35) + (cx - 4.5) * 0.035, 0, 1.12];
  },
  // loose cloud
  (i, t) => { const y = 1 - ((i + 0.5) / CARDS) * 2, r = Math.sqrt(1 - y * y), an = i * 2.4 + t * 0.35, R = 0.36 + 0.1 * Math.sin(t * 0.9 + i * 1.7); return [Math.cos(an) * r * R * 1.35, y * R, Math.sin(an) * r * R, 0.7 * Math.sin(t * 0.8 + i), 0.9 * Math.sin(an + i), t * 0.3 + i, 1.05]; },
];

function albums(a: DrawArgs) {
  const { ctx, w, h, t, dt, st, kick, loud } = a;
  const P = stagePal(a, 226, 158, 62);
  const S = Math.min(h, w * 0.95), asp = w / S, b = bands(a);
  if (!st.cards) {
    st.cards = Array.from({ length: CARDS }, () => ({ p: [0, 0, 0, 0, 0, 0, 0.2], v: [0, 0, 0, 0, 0, 0, 0], r: [rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)], q: Math.random(), f: 0 })) as Card[];
    st.fig = 0; st.figAt = t; st.solo = 1; st.soloAt = t; st.mood = 0; st.orbs = Array.from({ length: 6 }, () => ({ x: Math.random(), y: Math.random(), r: rnd(0.14, 0.34), p: rnd(0, TAU) }));
  }
  const cards: Card[] = st.cards;
  // faces: this song's sleeve, its record, and sleeves from the queue
  const key = [a.cover?.src?.length ?? 0, a.cover?.src?.slice(-24) ?? "", a.covers.length, P.ha | 0].join();
  if (st.key !== key) {
    if (st.src !== undefined && st.src !== a.cover?.src) { st.solo = 1; st.soloAt = t; st.fig = (st.fig + 1) % FIGURES.length; } // a new song starts from its sleeve
    st.key = key; st.src = a.cover?.src;
    st.hero = sleeve(a.cover, P, false, true);
    st.faces = [sleeve(a.cover, P, false), sleeve(a.cover, P, true), ...a.covers.slice(0, 6).map((c) => sleeve(c, P, false))];
  }
  if (st.solo && t - st.soloAt > 2.3 && (a.beat || t - st.soloAt > 3.4)) { st.solo = 0; st.figAt = t; }
  if (!st.solo && t - st.figAt > 6.8 && (a.beat || t - st.figAt > 8.5)) { st.bag = (st.bag?.length ? st.bag : FIGURES.map((_, i) => i).sort(() => Math.random() - 0.5)); const f = st.bag.pop(); st.fig = f === st.fig ? (f + 1) % FIGURES.length : f; st.figAt = t; }
  st.clock = (st.clock ?? 0) + dt * (0.45 + loud * 0.8 + kick * 0.8);

  // the room: night blue and amber, trading places
  const m = 0.5 + 0.5 * Math.sin(t * 0.2), tone = (q: number, l: number) => `hsl(${P.ha + P.dh * q},${P.sat ? Math.min(74, P.sat) : 0}%,${l}%)`;
  const g = ctx.createLinearGradient(w * 0.3, 0, w * 0.7, h);
  g.addColorStop(0, tone(m, 25 + kick * 4)); g.addColorStop(0.5, tone(1 - m, 17)); g.addColorStop(1, tone(1 - m * 0.6, 11 + loud * 5));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = "lighter";
  for (const o of st.orbs) {
    const x = (o.x + 0.06 * Math.sin(t * 0.13 + o.p)) * w, y = (o.y + 0.08 * Math.cos(t * 0.11 + o.p)) * h, r = S * o.r * (1 + kick * 0.08), rg = ctx.createRadialGradient(x, y, r * 0.5, x, y, r);
    rg.addColorStop(0, `hsla(${P.ha + P.dh * m},${P.sat ? 60 : 0}%,58%,.075)`); rg.addColorStop(1, `hsla(${P.ha + P.dh * m},${P.sat ? 60 : 0}%,58%,0)`);
    ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  }
  ctx.globalCompositeOperation = "source-over";

  const fig = FIGURES[st.fig], T = st.clock, since = t - st.figAt;
  cards.forEach((c, i) => {
    let to = fig(i, T, asp, b), k = 20, d = 6.4;
    if (st.solo) { to = [0, 0, i === 0 ? -0.02 : 0.02 + i * 0.004, 0, Math.sin((t - st.soloAt) * 1.1) * 0.22, 0, 3.5 + kick * 0.12]; k = 34; d = 9; }
    else if (since < i * 0.022) to = c.p.slice(); // leave one after another, like a string being pulled
    for (let j = 0; j < 7; j++) {
      let e = to[j] - c.p[j];
      if (j > 2 && j < 6) e = Math.atan2(Math.sin(e), Math.cos(e)); // shortest turn
      c.v[j] = (c.v[j] + e * k * (0.75 + c.q * 0.5) * dt) * Math.exp(-d * dt);
      c.p[j] += c.v[j] * dt;
    }
    c.f *= Math.exp(-dt * 3.4);
  });
  if (a.beat && !st.solo) for (let n = 0; n < 4; n++) { const c = cards[(Math.random() * CARDS) | 0]; c.f = 1; c.v[4] += rnd(4, 9) * (Math.random() < 0.5 ? -1 : 1); }

  const F = 1.25, half = 0.047, faces: HTMLCanvasElement[] = st.faces;
  const shade: HTMLCanvasElement[] = (st.shade ??= ["#000", "#fff"].map((q) => { const c = document.createElement("canvas"); c.width = c.height = 64; const x = c.getContext("2d")!; x.fillStyle = q; x.beginPath(); x.roundRect(0, 0, 64, 64, 4); x.fill(); return c; }));
  const order = cards.map((_, i) => i).sort((p, q) => cards[q].p[2] - cards[p].p[2]);
  for (const i of order) {
    const c = cards[i], [x, y, z, rx, ry, rz, sz] = c.p, s = F / (F + z);
    if (F + z < 0.18 || (st.solo && i > 0 && t - st.soloAt > 0.9)) continue;
    const size = S * half * sz * s * (1 + kick * 0.05), X = w / 2 + x * S * s, Y = h / 2 + y * S * s;
    if (X < -size * 2 || X > w + size * 2 || Y < -size * 2 || Y > h + size * 2) continue;
    const ca = Math.cos(rx), sa = Math.sin(rx), cb = Math.cos(ry), sb = Math.sin(ry), cc = Math.cos(rz), sc = Math.sin(rz);
    const ux = cb * cc, uy = sa * sb * cc + ca * sc, vx = -cb * sc, vy = ca * cc - sa * sb * sc, nz = ca * cb;
    const disc = i % 5 === 2 || nz < 0; // the back of a sleeve is its record
    const face = disc ? faces[1] : i % 2 && faces.length > 2 ? faces[2 + ((i >> 1) % (faces.length - 2))] : faces[0];
    ctx.save();
    ctx.transform(ux * size, uy * size, vx * size, vy * size, X, Y);
    ctx.globalAlpha = clamp(1.25 - z * 1.3, 0.22, 1);
    if (Math.abs(nz) > 0.03) {
      ctx.drawImage(face === faces[0] && size > 170 ? st.hero : face, -1, -1, 2, 2);
      if (!disc) {
        const dark = (1 - Math.abs(nz)) * 0.5;
        if (dark > 0.05) { ctx.globalAlpha *= dark; ctx.drawImage(shade[0], -1, -1, 2, 2); ctx.globalAlpha = clamp(1.25 - z * 1.3, 0.22, 1); }
        if (c.f > 0.03) { ctx.globalAlpha *= c.f * 0.8; ctx.drawImage(shade[1], -1, -1, 2, 2); }
      }
    }
    ctx.restore();
  }
  post(a, 0.16);
}

// =================================================================== murals (Graffiti, Ink)
interface Mark {
  x: number; y: number; rot: number; size: number; born: number; end: number; kind: "shape" | "ribbon" | "text"; alpha: number; dry: number;
  path?: Path2D; rim?: Path2D; fill: string | CanvasGradient; pts?: number[][]; grow?: number; done?: boolean; text?: string; font?: string; bleed?: number;
}
type Pt = [number, number];

function closed(p: Path2D, pts: Pt[]) {
  const n = pts.length, mid = (i: number): Pt => { const q = pts[i % n], r = pts[(i + 1) % n]; return [(q[0] + r[0]) / 2, (q[1] + r[1]) / 2]; };
  const s = mid(0);
  p.moveTo(s[0], s[1]);
  for (let i = 1; i <= n; i++) { const c = pts[i % n], m = mid(i); p.quadraticCurveTo(c[0], c[1], m[0], m[1]); }
  p.closePath();
}
const spot = (p: Path2D, x: number, y: number, r: number) => { p.moveTo(x + r, y); p.arc(x, y, r, 0, TAU); };
const polar = (an: number, r: number): Pt => [Math.cos(an) * r, Math.sin(an) * r];

/** A round pool of paint with stubby fingers all the way round. */
function pool(): Path2D {
  const p = new Path2D(), n = 20 + ((Math.random() * 9) | 0), pts: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const an = ((i + rnd(-0.22, 0.22)) / n) * TAU, st = TAU / n, tip = 1.07 + Math.pow(Math.random(), 2) * 0.24, w = rnd(0.12, 0.2);
    pts.push(polar(an - st * 0.42, 0.97), polar(an - st * w, 0.99), polar(an - st * w * 0.8, tip), polar(an + st * w * 0.8, tip), polar(an + st * w, 0.99));
  }
  closed(p, pts);
  for (let i = 0; i < 7; i++) spot(p, ...polar(rnd(0, TAU), rnd(1.2, 1.7)), rnd(0.012, 0.045));
  return p;
}
/** A thrown splat: a ragged heart, thin spikes ending in drops, and spray around it. */
function burst(): Path2D {
  const p = new Path2D(), n = 15 + ((Math.random() * 8) | 0), pts: Pt[] = [], lean = rnd(0, TAU);
  for (let i = 0; i < n; i++) {
    const an = ((i + rnd(-0.25, 0.25)) / n) * TAU, st = TAU / n, body = rnd(0.56, 0.72), way = 1 + 0.35 * Math.cos(an - lean), tip = body + Math.pow(Math.random(), 1.8) * 0.95 * way, w = rnd(0.05, 0.1);
    pts.push(polar(an - st * 0.45, body * 0.93), polar(an - st * w * 1.6, body * 1.04), polar(an - st * w * 0.6, mix(body, tip, 0.72)), polar(an - st * w * 1.3, tip), polar(an + st * w * 1.3, tip), polar(an + st * w * 0.6, mix(body, tip, 0.72)), polar(an + st * w * 1.6, body * 1.04));
    if (Math.random() < 0.75) spot(p, ...polar(an + rnd(-0.05, 0.05), tip + rnd(0.1, 0.55) * way), rnd(0.012, 0.055));
  }
  closed(p, pts);
  for (let i = 0; i < 26; i++) spot(p, ...polar(lean + rnd(-1.4, 1.4), rnd(1, 2.3)), rnd(0.006, 0.028));
  return p;
}
/** A few drops that ran into each other. */
function blobs(): Path2D {
  const p = new Path2D(), n = 4 + ((Math.random() * 4) | 0);
  let x = -0.6, y = rnd(-0.2, 0.2);
  for (let i = 0; i < n; i++) {
    const r = rnd(0.22, 0.5), pts: Pt[] = [], k = 9;
    for (let j = 0; j < k; j++) { const q = polar((j / k) * TAU, r * rnd(0.82, 1.14)); pts.push([x + q[0], y + q[1]]); }
    closed(p, pts);
    x += rnd(0.2, 0.42); y += rnd(-0.3, 0.3);
  }
  for (let i = 0; i < 12; i++) spot(p, rnd(-1.6, 1.6), rnd(-1.3, 1.3), rnd(0.015, 0.075));
  return p;
}
function specks(n: number, along: number): Path2D {
  const p = new Path2D();
  for (let i = 0; i < n; i++) spot(p, rnd(-1, 1) * along, (Math.random() + Math.random() - 1) * 0.8, Math.pow(Math.random(), 3) * 0.1 + 0.012);
  return p;
}
/** An ink blot: rough rim, soaked middle. */
function blot(hollow: boolean): [Path2D, Path2D] {
  const n = 58, wob = rnd(0, 9), at = (r: number, j: number): Pt[] => Array.from({ length: n }, (_, i) => { const an = (i / n) * TAU; return polar(an, r * (1 + 0.028 * Math.sin(an * 2 + wob) + 0.02 * Math.sin(an * 5 + wob * 2) + (i % 2 ? rnd(0.2, 1) * j : 0))); });
  const p = new Path2D(), rim = new Path2D();
  closed(p, at(1, 0.16));
  if (hollow) closed(p, at(0.6, 0.1).reverse());
  closed(rim, at(1.12, 0.1));
  for (let i = 0, k = 3 + ((Math.random() * 6) | 0); i < k; i++) spot(p, ...polar(rnd(0, TAU), rnd(1.2, 2.4)), rnd(0.02, 0.13));
  return [p, rim];
}
/** Somewhere on the wall that isn't crowded yet. */
function openSpot(marks: Mark[], cam: number, hw: number): Pt {
  let best: Pt = [cam, 0], far = -1;
  for (let i = 0; i < 9; i++) {
    const x = cam + rnd(-0.94, 0.98) * hw, y = rnd(-0.45, 0.45);
    let d = 9;
    for (const m of marks) if (m.kind === "shape" && m.size > 0.03) d = Math.min(d, Math.hypot(m.x - x, m.y - y) - m.size);
    if (d > far) { far = d; best = [x, y]; }
  }
  return best;
}
/** Outline of a stroke whose width changes along the way; `k` = how much of it has been drawn. */
function ribbon(pts: number[][], k = 1): Path2D {
  const p = new Path2D(), n = Math.max(2, Math.ceil(pts.length * clamp(k)));
  if (pts.length < 2) return p;
  const L: Pt[] = [], R: Pt[] = [];
  for (let i = 0; i < n && i < pts.length; i++) {
    const q = pts[Math.max(0, i - 1)], r = pts[Math.min(pts.length - 1, i + 1)], d = Math.hypot(r[0] - q[0], r[1] - q[1]) || 1;
    const nx = -(r[1] - q[1]) / d, ny = (r[0] - q[0]) / d, wd = pts[i][2] * Math.min(1, (n - i) / 3);
    L.push([pts[i][0] + nx * wd, pts[i][1] + ny * wd]); R.push([pts[i][0] - nx * wd, pts[i][1] - ny * wd]);
  }
  closed(p, [...L, ...R.reverse()]);
  return p;
}
/** A crooked stroke thrown across the wall. */
function crack(len: number, wd: number): number[][] {
  const out: number[][] = [], n = 34;
  let y = 0, vy = 0;
  for (let i = 0; i < n; i++) { if (Math.random() < 0.28) vy = rnd(-0.035, 0.035); y += vy; out.push([(i / n - 0.5) * len, y * len, wd * (0.35 + 0.65 * Math.random()) * (1 - (i / n) * 0.55)]); }
  return out;
}
/** Ink running down the page: thick, knuckled, then a thread. */
function runs(len: number, wd: number): number[][] {
  const out: number[][] = [], n = 42, k = rnd(0.14, 0.3), side = rnd(-0.5, 0.5);
  let x = 0;
  for (let i = 0; i < n; i++) { const u = i / n; x += (side * Math.sin(u * 5) + rnd(-0.3, 0.3)) * 0.02; out.push([x * len * 2.2, u * len, wd * (1 - smooth(0.25, 0.8, u) * 0.86) * (1 + 0.8 * Math.exp(-Math.pow((u - k) * 13, 2)))]); }
  return out;
}

const cut = (s: string, n: number) => { const c = [...s.trim()]; return c.length > n ? c.slice(0, n - 1).join("").trimEnd() + "…" : s.trim(); };

function drawMarks(a: DrawArgs, S: number, marks: Mark[]) {
  const { ctx, w, h, t, st } = a;
  st.marks = marks.filter((m) => t < m.end + 2.2 && (m.x - st.cam) * S + w / 2 > -S * 0.9);
  while (st.marks.length > 74) st.marks.shift();
  for (const m of st.marks as Mark[]) {
    const age = t - m.born, x = (m.x - st.cam) * S + w / 2, y = h / 2 + m.y * S;
    if (x > w + S * 0.9) continue;
    const pop = m.kind === "ribbon" ? 1 : m.kind === "text" ? 1 : age < 0.2 ? 0.25 + 0.82 * Math.sin((age / 0.2) * Math.PI * 0.62) / Math.sin(Math.PI * 0.62) : 1.07 - 0.07 * smooth(0.2, 0.36, age);
    const grow = 1 + (m.bleed ?? 0) * (1 - Math.exp(-age * 0.7));
    const out = 1 - smooth(m.end, m.end + 2.1, t);
    ctx.globalAlpha = clamp(m.alpha * out * mix(1, m.dry, smooth(0.6, 5, age)) * (m.kind === "text" ? smooth(0, 0.7, age) : 1));
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(m.rot);
    ctx.fillStyle = m.fill;
    if (m.kind === "text") {
      ctx.font = m.font!; ctx.textAlign = "left"; ctx.textBaseline = "middle";
      ctx.scale(S / 1000, S / 1000);
      if (st.stencil) { // sprayed through a stencil: wiped on from the left, with bridges
        const tw = ctx.measureText(m.text!).width;
        ctx.beginPath(); ctx.rect(-10, -200, (tw + 20) * smooth(0, 0.55, age), 400); ctx.clip();
      }
      ctx.fillText(m.text!, 0, 0);
    } else {
      const k = m.kind === "ribbon" ? S : S * m.size * pop * grow;
      ctx.scale(k, k);
      if (m.kind === "ribbon" && !m.done) {
        const q = m.grow ? clamp(age / m.grow) : 1;
        m.path = ribbon(m.pts!, 1 - Math.pow(1 - q, 1.7));
        if (m.grow && q >= 1) m.done = true;
      }
      if (m.rim) { const g0 = ctx.globalAlpha; ctx.globalAlpha = g0 * 0.28; ctx.fill(m.rim); ctx.globalAlpha = g0; }
      ctx.fill(m.path!);
    }
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

// =================================================================== Graffiti
// The song paints a wall: splats on the beat, spray on the hi-hats, crooked strokes and its own name.
// Twist: paint is mixed from your theme and cover, and heavy bass makes it run.
interface Wall { bg: [number, number, number]; inks: string[]; alpha: number }
function walls(P: Pal): Wall[] {
  const A = (l: number, al = 1) => P.c(0, l, al), B = (l: number, al = 1) => P.c(0.5, l, al);
  return [
    { bg: [208, 197, 178], inks: ["#fbfaf7", A(32), "#8d86a3", "#4c5661", A(58), "#cfe7ea", B(38), "#6f8790"], alpha: 1 },
    { bg: [5, 5, 7], inks: ["#f2f2f0", "#9b9ba0", A(55), "#f2f2f0", B(32), "#5d5d64", A(42)], alpha: 0.92 },
    { bg: [0, 0, 0], inks: [B(56), A(62), "#eceaf4", "#3a3550", A(48), B(74)], alpha: 0.78 },
  ];
}

function graffiti(a: DrawArgs) {
  const { ctx, w, h, t, dt, st, kick, loud, f } = a;
  const P = stagePal(a, 28, 190, 80);
  const S = Math.min(h, w * 0.95), hw = w / S / 2;
  if (!st.marks) {
    st.marks = []; st.cam = 0; st.wall = a.ambient ? 1 : (Math.random() * 3) | 0; st.wallAt = t; st.last = 0; st.spray = 0; st.tr = 0.3; st.bs = 0.4; st.stencil = true; st.beats = 0;
    st.bg = a.ambient ? [5, 5, 7] : [24, 24, 28]; st.tags = 0;
  }
  const W = walls(P), third = hexToRgb(hslHex((P.ha + P.dh + 390) % 360, P.sat ? 74 : 0, 60)) as [number, number, number];
  W[2].bg = third;
  if (!a.ambient && t - st.wallAt > 27 && a.beat) { // new wall
    st.wall = (st.wall + 1) % 3; st.wallAt = t;
    for (const m of st.marks as Mark[]) m.end = Math.min(m.end, t + rnd(0, 0.9));
  }
  const wall = W[a.ambient ? 1 : st.wall];
  for (let i = 0; i < 3; i++) st.bg[i] = ease(st.bg[i], wall.bg[i], Math.min(1, dt * 0.85));
  const lum = (st.bg[0] * 0.3 + st.bg[1] * 0.59 + st.bg[2] * 0.11) / 255;
  st.light = smooth(0.45, 0.62, lum);
  ctx.fillStyle = `rgb(${st.bg.map((v: number) => v | 0).join()})`;
  ctx.fillRect(0, 0, w, h);
  st.cam += dt * (0.012 + loud * 0.028);

  const marks: Mark[] = st.marks, ink = () => wall.inks[(Math.random() * wall.inks.length) | 0];
  const place = () => openSpot(marks, st.cam, hw);
  const add = (m: Partial<Mark>) => { const [x, y] = place(); marks.push({ x, y, rot: rnd(0, TAU), size: 0.1, born: t, end: t + rnd(20, 30), kind: "shape", alpha: wall.alpha, dry: 1, fill: ink(), ...m }); return marks[marks.length - 1]; };
  const sheen = (c: string) => { // big throws are two colours of the same can
    if (st.wall !== 2 || a.ambient || Math.random() < 0.4) return c;
    const g = ctx.createLinearGradient(0, -1, 0.3, 1); g.addColorStop(0, P.c(0.02, 62)); g.addColorStop(1, P.c(0.22, 55)); return g;
  };
  const idle = loud > 0.03 && t - st.last > 1.25;
  if ((a.beat || idle) && t - st.last > 0.24) {
    st.last = t; st.beats++;
    const r = Math.random(), big = st.beats % 4 === 1;
    if (big) { const c = ink(); const m = add({ path: st.wall === 0 && r < 0.6 ? pool() : burst(), size: rnd(0.11, 0.18) + kick * 0.03, fill: sheen(c) }); if (Math.random() < 0.7) drip(m, c); }
    else if (r < 0.34) add({ path: blobs(), size: rnd(0.035, 0.065) });
    else if (r < 0.56) add({ path: burst(), size: rnd(0.045, 0.085) });
    else if (r < 0.8) add({ kind: "ribbon", pts: crack(rnd(0.28, 0.6), rnd(0.006, 0.016)), grow: 0.35, rot: rnd(-1, 1) });
    else if (st.tags < t) { // the song signs its own wall
      st.tags = t + 7;
      const [x, y] = place(), s = cut(Math.random() < 0.6 ? a.title || a.artist : a.artist || a.title, 18), fs = clamp(1150 / Math.max(6, s.length), 62, 118);
      if (s) add({ kind: "text", text: s, x: Math.min(x, st.cam + hw * 0.15), y: y * 0.45 - 0.1, rot: rnd(-0.36, 0.2), font: `700 ${fs}px "Segoe Print", "Ink Free", ${a.col.font}, "Nirmala UI", cursive`, fill: st.wall === 0 ? "rgba(70,70,82,.8)" : P.c(0.04, 62) });
    } else add({ path: specks(40, 1.4), size: rnd(0.06, 0.12) });
  }
  function drip(m: Mark, c: string | CanvasGradient) {
    for (let i = 0, n = 1 + ((Math.random() * 3) | 0); i < n; i++) {
      const x = rnd(-0.55, 0.55) * m.size, len = rnd(0.08, 0.2) * (0.7 + f.bass);
      marks.push({ x: m.x + x, y: m.y + m.size * 0.55, rot: 0, size: 1, born: t + 0.12, end: m.end, kind: "ribbon", alpha: m.alpha, dry: 1, fill: typeof c === "string" ? c : P.c(0.1, 58), grow: rnd(1.6, 3.6), pts: Array.from({ length: 16 }, (_, q) => [Math.sin(q * 0.5) * 0.0012, (q / 15) * len, 0.0034 + (q > 13 ? 0.0022 : 0)]) });
    }
  }
  // hi-hats: a line of overspray from a wandering can
  st.tr = ease(st.tr, f.treble, Math.min(1, dt * 1.6));
  if (f.treble > st.tr * 1.18 + 0.025 && t - st.spray > 0.13) {
    st.spray = t;
    const x = st.cam + Math.sin(t * 0.61) * hw * 0.8, y = Math.sin(t * 0.83 + 1) * 0.36;
    add({ path: specks(15, 1), size: rnd(0.022, 0.05), x: x + rnd(-0.02, 0.02), y: y + rnd(-0.02, 0.02), end: t + 14 });
  }
  ctx.save(); // the wall takes the kick
  const z = 1 + kick * 0.012;
  ctx.translate(w / 2, h / 2); ctx.scale(z, z); ctx.translate(-w / 2, -h / 2);
  drawMarks(a, S, marks);
  ctx.restore();
  post(a, lum < 0.2 ? 0.12 : 0, mix(0.75, 0.32, st.light));
}

// =================================================================== Ink
// Ink on wet paper. Twist: the brush line is a recording: its width is the loudness at the moment it was
// drawn. One ink in five is your theme's colour.
function ink(a: DrawArgs) {
  const { ctx, w, h, t, dt, st, kick, loud, f } = a;
  const P = stagePal(a, 214, 40, 60);
  const S = Math.min(h, w * 0.95), hw = w / S / 2;
  if (!st.marks) { st.marks = []; st.cam = 0; st.born = t; st.last = 0; st.beats = 0; st.penAt = t + 0.6; st.line = 0; st.textAt = t + 1; st.lv = 0; st.dot = 0; st.tr = 0.3; }
  const dark = a.ambient, day = dark ? 0 : smooth(0.2, 3.4, t - st.born), L = dark ? 9 : mix(13, 85, day);
  st.light = day > 0.55 ? 1 : 0;
  const g = ctx.createLinearGradient(0, 0, w * 0.4, h);
  g.addColorStop(0, `hsl(${P.ha},${dark ? 12 : 5}%,${L - 3}%)`); g.addColorStop(1, `hsl(${P.ha},${dark ? 12 : 6}%,${L + 4}%)`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  st.cam += dt * (0.016 + loud * 0.03);
  const marks: Mark[] = st.marks, black = dark ? "#c9ccd2" : "#17181b", tint = () => (Math.random() < 0.2 && P.sat ? P.c(0, dark ? 62 : 38) : black);
  const add = (m: Partial<Mark>) => { const [x, y] = openSpot(marks, st.cam, hw); marks.push({ x, y, rot: rnd(0, TAU), size: 0.05, born: t, end: t + rnd(20, 28), kind: "shape", alpha: 0.93, dry: 0.42, fill: tint(), ...m }); };

  // the pen
  st.lv = ease(st.lv, clamp(loud * 0.55 + f.bass * 0.6 + kick * 0.25), Math.min(1, dt * 9));
  if (!st.pen && t > st.penAt && loud > 0.02) {
    st.line++;
    const up = st.line % 2, m: Mark = { x: st.cam - hw * 1.02, y: up ? 0.34 : -0.28, rot: 0, size: 1, born: t, end: 1e9, kind: "ribbon", alpha: 0.62, dry: 0.75, fill: black, pts: [] };
    marks.unshift(m);
    st.pen = { m, u: 0, bend: rnd(0.28, 0.5) * (up ? -1 : 1), ph: rnd(0, TAU), len: hw * rnd(1.7, 2.3) };
  }
  if (st.pen) {
    const p = st.pen, m: Mark = p.m;
    p.u += dt * (0.09 + loud * 0.17);
    const u = Math.min(1, p.u), x = u * p.len, y = p.bend * Math.sin(u * Math.PI * 0.86) + 0.035 * Math.sin(u * 9 + p.ph), last = m.pts![m.pts!.length - 1];
    if (!last || Math.hypot(last[0] - x, last[1] - y) > 0.006) m.pts!.push([x, y, 0.0035 + 0.02 * Math.pow(st.lv, 1.6) * smooth(0, 0.06, u) * smooth(1.02, 0.86, u)]);
    if (p.u >= 1) { m.end = t + 15; m.path = ribbon(m.pts!); m.done = true; st.pen = null; st.penAt = t + rnd(1, 2.5); }
  }
  if ((a.beat || (loud > 0.03 && t - st.last > 1.3)) && t - st.last > 0.26) {
    st.last = t; st.beats++;
    const r = Math.random();
    if (st.beats % 9 === 3) add({ kind: "ribbon", pts: runs(rnd(0.3, 0.5), rnd(0.02, 0.034)), y: rnd(-0.1, 0.12), rot: rnd(-0.35, 0.35), grow: 3.2, alpha: 0.7, dry: 0.7, fill: black });
    else { const [path, rim] = blot(r < 0.22); add({ path, rim, size: (r < 0.55 ? rnd(0.014, 0.03) : rnd(0.034, 0.075)) * (1 + kick * 0.2), bleed: rnd(0.14, 0.3) }); }
  }
  st.tr = ease(st.tr, f.treble, Math.min(1, dt * 1.6));
  if (f.treble > st.tr * 1.2 + 0.03 && t - st.dot > 0.22) { st.dot = t; add({ path: specks(7, 1), size: rnd(0.02, 0.04), alpha: 0.7 }); }
  if (t > st.textAt) { // the credits, stamped as the page goes by
    const lines = [a.title, a.artist, a.album].filter(Boolean);
    st.textAt = t + 5.5;
    if (lines.length) { const k = (st.tx = ((st.tx ?? -1) + 1) % lines.length); add({ kind: "text", text: cut(lines[k], 24), font: `${k ? 500 : 600} ${k ? 44 : 64}px ${a.col.font}, "Nirmala UI", "Segoe UI", sans-serif`, rot: rnd(-0.12, 0.24), x: st.cam + rnd(-0.7, 0.05) * hw, y: rnd(-0.3, 0.1), alpha: 0.88, dry: 0.6, fill: black }); }
  }
  st.stencil = false;
  drawMarks(a, S, marks);
  post(a, 0, dark ? 0.8 : 0.34);
}

// =================================================================== Constellation
// Every song has its own figure in the sky. It is worked out from the song itself (name, tempo, key and
// energy), so the same song always gets the same stars. It draws itself star by star, then the beat
// runs through it like a signal.
interface Star { x: number; y: number; z: number; mag: number; band: number }
interface Link { a: number; b: number; at: number; hop: number }
interface Figure { stars: Star[]; links: Link[]; hops: number }

/** The same words always give the same run of numbers. */
function chance(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
  return () => { h = (h + 0x6d2b79f5) | 0; let q = Math.imul(h ^ (h >>> 15), 1 | h); q = (q + Math.imul(q ^ (q >>> 7), 61 | q)) ^ q; return ((q ^ (q >>> 14)) >>> 0) / 4294967296; };
}
function figureOf(seed: string, bpm: number, key: number, energy: number, asp: number): Figure {
  const r = chance(seed), n = Math.round(mix(9, 17, clamp((bpm - 65) / 105))), W = Math.min(0.62, asp * 0.4), H = 0.33;
  const pts: { x: number; y: number }[] = [], lean = (key / 12) * TAU, slim = mix(0.5, 1, energy);
  let gap = 0.95 / Math.sqrt(n);
  for (let tries = 0; pts.length < n; tries++) { // scattered, never crowded; the key sets the lean, the energy the spread
    const an = r() * TAU, d = Math.sqrt(r()), u = Math.cos(an) * d, v = Math.sin(an) * d * slim, x = u * Math.cos(lean) - v * Math.sin(lean), y = u * Math.sin(lean) + v * Math.cos(lean);
    if (pts.every((p) => Math.hypot(p.x - x, p.y - y) > gap)) pts.push({ x, y });
    if (tries % 40 === 39) gap *= 0.9;
  }
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const stars: Star[] = pts.map((p) => ({ x: ((p.x - x0) / (x1 - x0 || 1) - 0.5) * 2 * W, y: ((p.y - y0) / (y1 - y0 || 1) - 0.5) * 2 * H, z: (r() - 0.5) * 0.36, mag: Math.pow(r(), 1.7), band: (r() * 46) | 0 }));
  // join each star to its nearest neighbour already in the figure
  const dist = (a: number, b: number) => Math.hypot(stars[a].x - stars[b].x, stars[a].y - stars[b].y), links: Link[] = [], hop = [0], inside = [xs.indexOf(x0)];
  const hopOf = new Map<number, number>([[inside[0], 0]]);
  while (inside.length < n) {
    let best: [number, number, number] = [9, 0, 0];
    for (const a of inside) for (let b = 0; b < n; b++) if (!hopOf.has(b)) { const d = dist(a, b); if (d < best[0]) best = [d, a, b]; }
    const [, a, b] = best, k = hopOf.get(a)!;
    hopOf.set(b, k + 1); hop.push(k + 1);
    links.push({ a, b, at: inside.length - 1, hop: k });
    inside.push(b);
  }
  const more: [number, number, number][] = []; // lively songs get closed loops
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) if (!links.some((l) => (l.a === a && l.b === b) || (l.a === b && l.b === a))) more.push([dist(a, b), a, b]);
  more.sort((p, q) => p[0] - q[0]).slice(0, Math.round(energy * 3)).forEach(([, a, b], i) => { const [f, g] = hopOf.get(a)! <= hopOf.get(b)! ? [a, b] : [b, a]; links.push({ a: f, b: g, at: n - 1 + i, hop: hopOf.get(f)! }); });
  return { stars, links, hops: Math.max(...hop) + 1 };
}

function constellation(a: DrawArgs) {
  const { ctx, w, h, t, dt, st, kick, loud, track } = a;
  const S = Math.min(h, w * 0.95), asp = w / S, b = bands(a);
  const camelot = parseInt(track?.camelot ?? "", 10) || 0;
  const P = stagePal(a, 205 + (camelot * 37) % 120, 62, 74); // black-and-white themes: the key picks the colour of the night
  const name = `${a.title}|${a.artist}` + (track ? `|${Math.round(track.bpm || 0)}|${track.camelot || ""}` : "");
  if (!st.sky) {
    st.sky = Array.from({ length: 460 }, () => ({ a: rnd(0, TAU), r: Math.sqrt(Math.random()), m: Math.pow(Math.random(), 3.2), p: rnd(0, TAU), v: rnd(0.6, 2.4), c: Math.random() }));
    st.spin = rnd(0, TAU); st.waves = [] as number[]; st.fall = []; st.beats = 0;
  }
  if (st.name !== name || Math.abs(st.asp - asp) > 0.2) { // a new song: the old stars travel to their new places
    const old: Star[] | undefined = st.now;
    const r = chance(name);
    st.fig = figureOf(name, track?.bpm || 80 + r() * 70, camelot || 1 + ((r() * 12) | 0), clamp(track?.energy || 0.35 + r() * 0.5), asp);
    st.from = (st.fig as Figure).stars.map((s, i) => (old ? old[i % old.length] : { ...s, x: s.x * 1.5, y: s.y * 1.5 }));
    st.name = name; st.asp = asp; st.born = t; st.waves = [];
  }
  const fig: Figure = st.fig, age = t - st.born;
  if (a.beat && age > 2) { st.waves.push(t); if (st.waves.length > 4) st.waves.shift(); if (++st.beats % 7 === 0) st.fall.push({ t, x: rnd(-0.2, 0.8), y: rnd(-0.1, 0.35), a: rnd(0.35, 0.75), l: rnd(0.25, 0.5) }); }
  st.spin += dt * (0.006 + loud * 0.012);
  const cx = w / 2, cy = h * 0.47;

  // the night, with a river of faint light across it (small layer: it is all blur)
  const far: HTMLCanvasElement = (st.far ??= document.createElement("canvas")), sw = 480, sh = Math.max(1, Math.round((480 * h) / w));
  if (far.width !== sw || far.height !== sh) { far.width = sw; far.height = sh; }
  const x = far.getContext("2d")!;
  x.setTransform(1, 0, 0, 1, 0, 0); x.globalCompositeOperation = "source-over";
  const g = x.createLinearGradient(0, 0, 0, sh);
  g.addColorStop(0, P.c(0.02, 2.5)); g.addColorStop(0.6, P.c(0.12, 4.5)); g.addColorStop(1, P.c(0.3, 9 + loud * 3));
  x.fillStyle = g; x.fillRect(0, 0, sw, sh);
  x.globalCompositeOperation = "lighter";
  x.translate(sw / 2, sh / 2); x.rotate(-0.5 + Math.sin(st.spin) * 0.05);
  for (let i = 0; i < 9; i++) {
    const u = (i / 8 - 0.5) * sw * 1.15, v = Math.sin(i * 1.9 + t * 0.05) * sh * 0.07, R = sw * (0.13 + 0.05 * Math.sin(i * 2.7)), q = b[i * 5], rg = x.createRadialGradient(u, v, 0, u, v, R);
    rg.addColorStop(0, P.c(0.1 + i * 0.05, 46, 0.06 + q * 0.11 + kick * 0.04)); rg.addColorStop(1, P.c(0.1 + i * 0.05, 40, 0));
    x.fillStyle = rg; x.fillRect(u - R, v - R, R * 2, R * 2);
  }
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
  ctx.drawImage(far, 0, 0, w, h);
  ctx.globalCompositeOperation = "lighter";

  // the star chart's circles and meridians, barely there
  ctx.lineWidth = Math.max(0.7, S * 0.0009);
  for (let i = 1; i < 5; i++) { ctx.strokeStyle = P.c(0.1, 70, 0.055 + kick * 0.03); ctx.beginPath(); ctx.arc(cx, cy, S * 0.19 * i, 0, TAU); ctx.stroke(); }
  ctx.beginPath();
  for (let i = 0; i < 12; i++) { const an = (i / 12) * TAU + st.spin; ctx.moveTo(cx + Math.cos(an) * S * 0.19, cy + Math.sin(an) * S * 0.19); ctx.lineTo(cx + Math.cos(an) * S * 0.76, cy + Math.sin(an) * S * 0.76); }
  ctx.stroke();

  // the field: hundreds of small stars turning about the middle
  const white = lightSprite(st, "w", (q) => P.c(0.08, 82, q), "#fff"), warm = lightSprite(st, "o", (q) => P.c(0.5, 72, q), P.c(0.5, 92)), reach = Math.hypot(w, h) / 2;
  for (const s of st.sky) {
    const an = s.a + st.spin, X = cx + Math.cos(an) * s.r * reach * 1.05, Y = cy + Math.sin(an) * s.r * reach * 1.05, d = S * (0.006 + s.m * 0.022);
    if (X < -d || Y < -d || X > w + d || Y > h + d) continue;
    ctx.globalAlpha = clamp((0.22 + s.m * 0.6) * (0.65 + 0.35 * Math.sin(t * s.v + s.p)) * (0.85 + loud * 0.35));
    ctx.drawImage(s.c < 0.2 ? warm : white, X - d / 2, Y - d / 2, d, d);
  }

  // shooting stars
  st.fall = st.fall.filter((f: any) => t - f.t < 0.9);
  for (const f of st.fall) {
    const u = (t - f.t) / 0.9, X = (f.x + Math.cos(f.a) * f.l * u) * w, Y = (f.y + Math.sin(f.a) * f.l * u) * h, L = S * 0.2 * Math.sin(u * Math.PI), lg = ctx.createLinearGradient(X, Y, X - Math.cos(f.a) * L, Y - Math.sin(f.a) * L);
    lg.addColorStop(0, P.c(0.1, 94, 0.9 * (1 - u))); lg.addColorStop(1, P.c(0.1, 70, 0));
    ctx.globalAlpha = 1; ctx.strokeStyle = lg; ctx.lineWidth = S * 0.0026; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(X, Y); ctx.lineTo(X - Math.cos(f.a) * L, Y - Math.sin(f.a) * L); ctx.stroke();
  }

  // the figure, swaying a little in depth
  const yaw = Math.sin(t * 0.23) * 0.42, tilt = Math.sin(t * 0.17 + 1) * 0.2, ca = Math.cos(yaw), sa = Math.sin(yaw), ct = Math.cos(tilt), sn = Math.sin(tilt), zoom = 1 + kick * 0.018, step = 0.34;
  const go = smooth(0, 1.8, age), now: Star[] = (st.now = fig.stars.map((s, i) => { const o: Star = st.from[i]; return { ...s, x: mix(o.x, s.x, go), y: mix(o.y, s.y, go), z: mix(o.z, s.z, go) }; }));
  const at = now.map((s) => { const X = s.x * ca + s.z * sa, z1 = s.z * ca - s.x * sa, Y = s.y * ct - z1 * sn, k = (1.8 / (1.8 + s.y * sn + z1 * ct)) * zoom; return [cx + X * S * k, cy + Y * S * k, k]; });
  ctx.lineCap = "round";
  for (const l of fig.links) {
    const p = smooth(0, 1, (age - 1.3 - l.at * step) / 0.7);
    if (p <= 0) continue;
    const [x0, y0] = at[l.a], [xe, ye] = at[l.b], d = Math.hypot(xe - x0, ye - y0) || 1, ux = (xe - x0) / d, uy = (ye - y0) / d, pad = Math.min(d * 0.2, S * 0.016);
    const xa = x0 + ux * pad, ya = y0 + uy * pad, len = Math.max(0, d - pad * 2), v = b[now[l.b].band];
    ctx.globalAlpha = 1;
    ctx.strokeStyle = P.c(0.1, 66, 0.1 + v * 0.1); ctx.lineWidth = S * 0.0062;
    ctx.beginPath(); ctx.moveTo(xa, ya); ctx.lineTo(xa + ux * len * p, ya + uy * len * p); ctx.stroke();
    ctx.strokeStyle = P.c(0.08, 80, 0.3 + v * 0.42); ctx.lineWidth = Math.max(0.9, S * 0.0015);
    ctx.stroke();
    if (p >= 1) for (const t0 of st.waves) { // the beat on its way out from the first star
      const u = (t - t0) * 6.5 - l.hop;
      if (u <= 0 || u >= 1.5) continue;
      const f0 = clamp(u - 0.5), f1 = clamp(u), lg = ctx.createLinearGradient(xa + ux * len * f0, ya + uy * len * f0, xa + ux * len * f1 + 0.01, ya + uy * len * f1);
      const dim = 1 - (l.hop / (fig.hops + 2)) * 0.5;
      lg.addColorStop(0, P.c(0.5, 70, 0)); lg.addColorStop(1, P.c(0.5, 92, 0.95 * dim * (u > 1 ? 3 - u * 2 : 1)));
      ctx.strokeStyle = lg; ctx.lineWidth = S * 0.0036;
      ctx.beginPath(); ctx.moveTo(xa + ux * len * f0, ya + uy * len * f0); ctx.lineTo(xa + ux * len * f1, ya + uy * len * f1); ctx.stroke();
    }
  }
  now.forEach((s, i) => {
    const [X, Y, k] = at[i], v = b[s.band], lit = smooth(0, 0.6, age - 0.2 - i * 0.05), D = S * (0.034 + s.mag * 0.04 + v * v * 0.075) * k * (1 + kick * 0.14), big = s.mag > 0.42;
    ctx.globalAlpha = clamp(lit * (0.72 + v * 0.5));
    ctx.drawImage(i % 4 === 1 ? warm : white, X - D / 2, Y - D / 2, D, D);
    ctx.globalAlpha = lit;
    if (big) { // the bright ones carry a glint and a chart ring
      const L = D * (0.5 + v * 0.5);
      ctx.strokeStyle = P.c(0.08, 88, 0.4 + v * 0.3); ctx.lineWidth = Math.max(0.7, S * 0.0011);
      ctx.beginPath(); ctx.moveTo(X - L, Y); ctx.lineTo(X + L, Y); ctx.moveTo(X, Y - L); ctx.lineTo(X, Y + L); ctx.stroke();
      ctx.strokeStyle = P.c(0.08, 78, 0.24); ctx.beginPath(); ctx.arc(X, Y, S * 0.019 * k * (1 + v * 0.35), 0, TAU); ctx.stroke();
    }
  });

  // its name on the chart
  const label = cut(a.title, 34).toUpperCase(), note = [track?.bpm ? `${Math.round(track.bpm)} BPM` : "", track?.camelot || "", `${fig.stars.length} STARS`].filter(Boolean).join("   ·   ");
  if (label && !a.ambient) {
    ctx.globalAlpha = smooth(1, 3, age) * 0.62;
    ctx.fillStyle = P.c(0.08, 88); ctx.textAlign = "center"; ctx.textBaseline = "middle";
    const spaced = ctx as Ctx & { letterSpacing?: string }, fam = `${a.col.font}, "Nirmala UI", "Segoe UI", sans-serif`;
    if ("letterSpacing" in ctx) spaced.letterSpacing = `${units(label).length > 1 ? (S * 0.0062).toFixed(1) : 0}px`;
    ctx.font = `600 ${Math.max(9, S * 0.0185).toFixed(1)}px ${fam}`; ctx.fillText(label, cx, h * 0.905);
    ctx.globalAlpha *= 0.62;
    ctx.font = `500 ${Math.max(8, S * 0.0125).toFixed(1)}px ${fam}`; ctx.fillText(note, cx, h * 0.905 + Math.max(13, S * 0.027));
    if ("letterSpacing" in ctx) spaced.letterSpacing = "0px";
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  post(a, 0.42, 0.8);
}

export const stages: Record<StageId, (a: DrawArgs) => void> = { gate, balloon, glow, animal, albumart: albums, graffiti, ink, constellation };
