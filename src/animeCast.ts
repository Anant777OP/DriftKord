// The listener in the Manga Page theme: an original character, drawn in code in cel style — line work, two-tone
// shading, layered hair with a shine band, big eyes. Units: the head is about 400 tall, chin at y = 208.
type Ctx = CanvasRenderingContext2D;
export interface Look {
  hair: [string, string, string]; // base, shade, shine
  eye: [string, string, string]; // deep, main, light
  line: string; skin?: [string, string]; rim?: string;
  phones: [string, string];
  cut: "short" | "long" | "bob" | "bun";
  wear: "sailor" | "cardigan" | "hoodie" | "raincoat" | "yukata";
  cloth: [string, string, string]; // main, shade, trim
  mood: "bright" | "closed" | "soft" | "gaze";
  tilt?: number; wind?: number; extra?: "flower" | "clip";
}
const TAU = Math.PI * 2;
const P = (d: string) => new Path2D(d);
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
type Lock = [number, number, number, number, number, number, number, number, number]; // cubic + width

/** outline of one tapering lock of hair; a..b picks a stretch of it, s0..s1 a slice across it */
function lockPath(l: Lock, a = 0, b = 1, s0 = -1, s1 = 1, wob = 0) {
  const [x0, y0, x1, y1, x2, y2, x3, y3, w] = l, n = 22, L: [number, number][] = [], R: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const t = mix(a, b, i / n), u = 1 - t;
    const x = u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3, y = u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3;
    let dx = 3 * u * u * (x1 - x0) + 6 * u * t * (x2 - x1) + 3 * t * t * (x3 - x2), dy = 3 * u * u * (y1 - y0) + 6 * u * t * (y2 - y1) + 3 * t * t * (y3 - y2);
    const m = Math.hypot(dx, dy) || 1; dx /= m; dy /= m;
    const W = w * Math.pow(Math.sin(Math.PI * Math.min(1, 0.2 + t * 0.42)), 0.8) * Math.pow(1 - Math.pow(t, 2.6), 0.85), z = wob ? Math.sin((i / n) * Math.PI * 3) * wob : 0;
    L.push([x - dy * W * s0, y + dx * W * s0 + z]); R.push([x - dy * W * s1, y + dx * W * s1 + z]);
  }
  const p = new Path2D(); L.concat(R.reverse()).forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y))); p.closePath(); return p;
}
function lock(c: Ctx, l: Lock, k: Look, o: { shine?: [number, number]; dark?: boolean; side?: number; lw?: number } = {}) {
  const [base, shade, shine] = k.hair, body = lockPath(l), side = o.side ?? 1;
  const g = c.createLinearGradient(l[0], l[1], l[6], l[7]);
  g.addColorStop(0, o.dark ? shade : base); g.addColorStop(0.7, o.dark ? shade : base); g.addColorStop(1, o.dark ? base : shine);
  c.fillStyle = g; c.fill(body);
  c.save(); c.clip(body);
  if (!o.dark) { c.fillStyle = shade; c.fill(side > 0 ? lockPath(l, 0, 1, 0.34, 1.2) : lockPath(l, 0, 1, -1.2, -0.34)); }
  if (o.shine && !o.dark) { c.fillStyle = shine; c.globalAlpha = 0.95; c.fill(lockPath(l, o.shine[0], o.shine[1], -0.82, 0.62)); c.globalAlpha = 0.75; c.fillStyle = "#ffffff"; c.fill(lockPath(l, mix(o.shine[0], o.shine[1], 0.3), mix(o.shine[0], o.shine[1], 0.62), -0.6, 0.3)); c.globalAlpha = 1; }
  c.strokeStyle = shade; c.lineWidth = 1.8; c.globalAlpha = 0.8; c.stroke(lockPath(l, 0.12, 0.9, -0.3, -0.3)); c.stroke(lockPath(l, 0.3, 0.96, 0.08, 0.08)); c.globalAlpha = 1;
  c.restore();
  c.strokeStyle = k.line; c.lineWidth = o.lw ?? 3.2; c.lineJoin = "round"; c.stroke(body);
}

const FACE = "M -152 -90 C -158 10, -140 82, -104 132 C -74 170, -30 204, 0 208 C 30 204, 74 170, 104 132 C 140 82, 158 10, 152 -90 C 130 -230, -130 -230, -152 -90 Z";

function eye(c: Ctx, x: number, y: number, s: number, k: Look) {
  const [deep, main, light] = k.eye;
  c.save(); c.translate(x, y); c.lineCap = "round"; c.lineJoin = "round";
  if (k.mood === "closed") { // smiling eyes
    c.scale(s, 1); c.fillStyle = k.line; c.fill(P("M -40 18 C -28 -14, 22 -22, 46 14 L 52 8 C 28 -38, -30 -30, -40 18 Z"));
    c.strokeStyle = k.line; c.lineWidth = 4.5; c.stroke(P("M 40 6 L 55 -4 M 30 -5 L 43 -17")); c.lineWidth = 2; c.globalAlpha = 0.55; c.stroke(P("M -22 -34 C -4 -46, 20 -44, 34 -32")); c.restore(); return;
  }
  const drop = k.mood === "soft" ? 9 : 0, gx = (k.mood === "gaze" ? -7 : k.mood === "soft" ? 5 : 0), gy = k.mood === "gaze" ? -7 : 2;
  c.scale(s, 1);
  const white = P(`M -39 6 C -36 ${-28 + drop}, -14 ${-49 + drop}, 10 ${-47 + drop} C 34 ${-44 + drop}, 46 -16, 40 14 C 32 38, 12 47, -8 45 C -28 42, -38 26, -39 6 Z`);
  c.fillStyle = "#fffdfc"; c.fill(white);
  c.save(); c.clip(white); c.scale(s, 1); // light falls the same way in both eyes
  const g = c.createLinearGradient(0, -42, 0, 46); g.addColorStop(0, deep); g.addColorStop(0.42, main); g.addColorStop(0.78, light); g.addColorStop(1, light);
  c.beginPath(); c.ellipse(gx, gy, 30, 41, 0, 0, TAU); c.fillStyle = g; c.fill(); c.strokeStyle = deep; c.lineWidth = 4; c.stroke();
  c.strokeStyle = main; c.lineWidth = 2; c.globalAlpha = 0.5; for (let i = 0; i < 13; i++) { const a = 0.35 + (i / 12) * (Math.PI - 0.7); c.beginPath(); c.moveTo(gx + Math.cos(a) * 13, gy + Math.sin(a) * 19); c.lineTo(gx + Math.cos(a) * 25, gy + Math.sin(a) * 35); c.stroke(); } c.globalAlpha = 1;
  c.beginPath(); c.ellipse(gx, gy - 2, 12, 18, 0, 0, TAU); c.fillStyle = "#150d1c"; c.fill();
  c.globalCompositeOperation = "lighter"; const q = c.createRadialGradient(gx, gy + 27, 1, gx, gy + 27, 24); q.addColorStop(0, light); q.addColorStop(1, "rgba(0,0,0,0)"); c.fillStyle = q; c.globalAlpha = 0.75; c.fillRect(-60, -60, 120, 120); c.globalAlpha = 1; c.globalCompositeOperation = "source-over";
  const sh = c.createLinearGradient(0, -48 + drop, 0, -14 + drop); sh.addColorStop(0, "rgba(40,24,66,.62)"); sh.addColorStop(1, "rgba(40,24,66,0)"); c.fillStyle = sh; c.fillRect(-60, -60, 120, 60);
  c.fillStyle = "#ffffff"; c.beginPath(); c.ellipse(gx - 11, gy - 17, 10.5, 13.5, -0.25, 0, TAU); c.fill(); c.beginPath(); c.ellipse(gx + 13, gy + 16, 5.5, 7, 0, 0, TAU); c.fill(); c.beginPath(); c.arc(gx + 13, gy - 22, 3.2, 0, TAU); c.fill();
  c.restore();
  c.fillStyle = k.line; // lashes: thin inside, heavy outside
  c.fill(P(`M -42 10 C -38 ${-32 + drop}, -14 ${-55 + drop}, 12 ${-54 + drop} C 36 ${-52 + drop}, 50 -26, 47 10 L 58 -8 C 56 ${-44 + drop}, 34 ${-65 + drop}, 9 ${-64 + drop} C -20 ${-62 + drop}, -42 -36, -42 10 Z`));
  c.fill(P(`M 44 ${-34 + drop} C 54 ${-38 + drop}, 60 ${-46 + drop}, 62 ${-54 + drop} C 60 ${-36 + drop}, 56 -26, 50 -20 Z M 50 -14 C 60 -16, 68 -22, 72 -30 C 70 -12, 62 -2, 50 4 Z`));
  c.strokeStyle = k.line; c.lineWidth = 2.6; c.stroke(P("M 40 20 C 34 38, 20 47, 4 48")); c.lineWidth = 2; c.globalAlpha = 0.6; c.stroke(P(`M -24 ${-66 + drop} C -4 ${-80 + drop}, 30 ${-78 + drop}, 48 ${-58 + drop}`));
  c.restore();
}
function brows(c: Ctx, k: Look, a: number) {
  c.save(); c.globalAlpha = a; c.fillStyle = k.line; const y = k.mood === "gaze" ? -6 : k.mood === "soft" ? 4 : 0;
  for (const s of [-1, 1]) { c.save(); c.scale(s, 1); c.fill(P(`M 34 ${-68 + y} C 62 ${-86 + y}, 100 ${-84 + y}, 122 ${-64 + y} C 98 ${-77 + y}, 64 ${-78 + y}, 34 ${-62 + y} Z`)); c.restore(); }
  c.restore();
}

function outfit(c: Ctx, k: Look) {
  const [main, shade, trim] = k.cloth, body = P("M -58 262 C -110 296, -214 304, -268 350 C -318 394, -338 560, -350 900 L 350 900 C 338 560, 318 394, 268 350 C 214 304, 110 296, 58 262 Z");
  const ink = (d: string, w = 3) => { c.strokeStyle = k.line; c.lineWidth = w; c.stroke(P(d)); }, fill = (d: string, col: string, w = 3) => { const p = P(d); c.fillStyle = col; c.fill(p); if (w) { c.strokeStyle = k.line; c.lineWidth = w; c.stroke(p); } };
  if (k.wear === "hoodie" || k.wear === "raincoat") { fill("M -92 214 C -196 232, -238 300, -196 352 C -120 396, 120 396, 196 352 C 238 300, 196 232, 92 214 C 60 280, -60 280, -92 214 Z", shade, 3.4); }
  c.fillStyle = main; c.fill(body);
  c.save(); c.clip(body); c.fillStyle = shade; // the side away from the light, and folds
  c.fill(P("M 120 270 C 210 310, 240 420, 232 900 L 400 900 L 400 260 Z")); c.fill(P("M -246 520 C -222 620, -226 760, -240 900 L -206 900 C -198 740, -208 610, -246 520 Z M -60 900 C -40 760, -10 660, 60 600 C 20 700, 6 800, 10 900 Z M 232 430 C 180 470, 150 520, 140 590 C 170 540, 200 520, 236 510 Z M -268 400 C -226 430, -196 470, -186 530 C -212 490, -240 474, -272 470 Z"));
  c.restore(); c.strokeStyle = k.line; c.lineWidth = 3.6; c.stroke(body); ink("M -236 470 C -224 600, -230 760, -244 900 M 236 470 C 226 600, 230 760, 244 900", 3);
  if (k.wear === "sailor") {
    fill("M -58 258 C -120 286, -196 300, -238 330 C -200 420, -110 500, -8 566 L 8 566 C 110 500, 200 420, 238 330 C 196 300, 120 286, 58 258 C 44 340, 20 420, 0 470 C -20 420, -44 340, -58 258 Z", trim, 3.4);
    c.strokeStyle = "#ffffff"; c.lineWidth = 5; c.stroke(P("M -216 336 C -178 410, -100 476, -8 538 M 216 336 C 178 410, 100 476, 8 538"));
    fill("M -16 540 C -80 560, -104 640, -92 720 C -56 690, -20 640, 0 582 C 20 640, 56 690, 92 720 C 104 640, 80 560, 16 540 Z", "#ef4257", 3.2); fill("M -26 528 C -10 516, 10 516, 26 528 C 30 552, 24 578, 14 590 L -14 590 C -24 578, -30 552, -26 528 Z", "#d62f47", 3);
  } else if (k.wear === "cardigan") {
    fill("M -58 258 C -80 300, -74 360, -30 420 L 0 900 L 0 900 L 30 420 C 74 360, 80 300, 58 258 C 34 296, -34 296, -58 258 Z", "#ffffff", 3); fill("M -62 252 C -96 290, -96 350, -58 402 C -40 370, -16 344, 0 330 C -26 310, -50 284, -62 252 Z M 62 252 C 96 290, 96 350, 58 402 C 40 370, 16 344, 0 330 C 26 310, 50 284, 62 252 Z", "#fdfbff", 3.2);
    fill("M 0 346 C -34 318, -84 322, -92 352 C -92 384, -40 392, 0 360 C 40 392, 92 384, 92 352 C 84 322, 34 318, 0 346 Z M -8 362 C -20 410, -40 450, -56 474 L -22 480 C -8 440, 0 400, 0 366 C 0 400, 8 440, 22 480 L 56 474 C 40 450, 20 410, 8 362 Z", trim, 3); fill("M -15 340 L 15 340 L 17 372 L -17 372 Z", trim, 3);
    ink("M -92 300 C -96 420, -60 640, -36 900 M 92 300 C 96 420, 60 640, 36 900", 5);
  } else if (k.wear === "hoodie" || k.wear === "raincoat") {
    fill("M -96 246 C -140 290, -126 356, -10 404 L 10 404 C 126 356, 140 290, 96 246 C 80 316, 40 350, 0 356 C -40 350, -80 316, -96 246 Z", main, 3.4); c.save(); c.fillStyle = shade; c.fill(P("M 96 250 C 136 294, 120 354, 12 400 C 70 362, 98 320, 96 250 Z")); c.restore();
    if (k.wear === "hoodie") { c.lineCap = "round"; for (const s of [-1, 1]) { c.strokeStyle = k.line; c.lineWidth = 12; c.stroke(P(`M ${s * 42} 384 C ${s * 50} 430, ${s * 38} 480, ${s * 46} 530`)); c.strokeStyle = trim; c.lineWidth = 7; c.stroke(P(`M ${s * 42} 384 C ${s * 50} 430, ${s * 38} 480, ${s * 46} 530`)); } }
    else { ink("M 0 404 L 0 900", 3.4); for (let i = 0; i < 4; i++) { c.beginPath(); c.arc(24, 460 + i * 105, 13, 0, TAU); c.fillStyle = trim; c.fill(); c.strokeStyle = k.line; c.lineWidth = 3; c.stroke(); } }
  } else {
    c.save(); c.clip(body); for (const [x, y, r] of [[-190, 440, 44], [-96, 610, 36], [186, 420, 42], [246, 580, 38], [90, 690, 46], [-240, 720, 42], [-20, 800, 34]]) bloom(c, x, y, r, "#fff4ea", "#ffc26b", 0.92); c.restore();
    fill("M -66 252 C -120 296, -150 330, -140 372 C -80 470, 40 590, 120 640 L 150 590 C 60 520, -20 420, -54 300 Z", "#fff6ee", 3); fill("M 66 252 C 120 296, 150 330, 140 372 C 70 500, -50 660, -140 760 L -178 716 C -70 590, 20 440, 54 300 Z", trim, 3.4); c.strokeStyle = "rgba(255,255,255,.55)"; c.lineWidth = 4; c.stroke(P("M 100 322 C 60 440, -50 610, -152 732"));
  }
}
function bloom(c: Ctx, x: number, y: number, r: number, petal: string, heart: string, a = 1, line?: string) {
  c.save(); c.translate(x, y); c.globalAlpha = a;
  for (let i = 0; i < 5; i++) { c.save(); c.rotate((i / 5) * TAU); const p = P("M 0 0 C -0.5 -0.35, -0.55 -0.95, -0.14 -1 L 0 -0.86 L 0.14 -1 C 0.55 -0.95, 0.5 -0.35, 0 0 Z"), q = new Path2D(); q.addPath(p, new DOMMatrix([r, 0, 0, r, 0, 0])); c.fillStyle = petal; c.fill(q); if (line) { c.strokeStyle = line; c.lineWidth = 2.4; c.stroke(q); } c.restore(); }
  c.fillStyle = heart; c.beginPath(); c.arc(0, 0, r * 0.24, 0, TAU); c.fill(); c.restore();
}

/** draws a character from the chest up; s = pixels per unit, (x, y) = middle of the face */
export function drawCharacter(c: Ctx, x: number, y: number, s: number, k: Look) {
  const [skin, blush] = k.skin ?? ["#ffe9dc", "#f7b9a8"], W = k.wind ?? 0, long = k.cut === "long", dusk = k.skin ? k.skin[1] : "#e9b3a8";
  c.save(); c.translate(x, y); c.scale(s, s); c.lineJoin = "round"; c.lineCap = "round";
  const head = () => { c.translate(0, 150); c.rotate(k.tilt ?? 0); c.translate(0, -150); };

  // ---- hair behind
  c.save(); head();
  const back: Lock[] = long
    ? [[-120, -120, -230, 60, -260, 330, -300 + W, 640, 86], [120, -120, 230, 60, 250, 330, 290 + W, 620, 86], [-90, -80, -190, 160, -170, 420, -230 + W, 760, 92], [90, -80, 190, 160, 170, 420, 210 + W, 740, 92], [-40, 0, -90, 220, -80, 460, -120 + W, 800, 96], [40, 0, 90, 220, 90, 460, 120 + W, 790, 96]]
    : k.cut === "bob" ? [[-120, -150, -235, -40, -226, 120, -150, 262, 80], [120, -150, 235, -40, 226, 120, 150, 262, 80], [-70, -60, -170, 60, -150, 190, -84, 280, 84], [70, -60, 170, 60, 150, 190, 84, 280, 84]]
    : [[-120, -150, -225, -40, -205, 90, -190 + W * 0.3, 196, 74], [120, -150, 225, -40, 205, 90, 196 + W * 0.3, 190, 74], [-60, -60, -140, 40, -120, 150, -108 + W * 0.2, 246, 80], [60, -60, 140, 40, 120, 150, 112 + W * 0.2, 240, 80]];
  if (k.cut === "bun") { c.beginPath(); c.ellipse(96, -262, 84, 76, 0.4, 0, TAU); c.fillStyle = k.hair[0]; c.fill(); c.save(); c.clip(); c.fillStyle = k.hair[1]; c.beginPath(); c.ellipse(124, -236, 84, 76, 0.4, 0, TAU); c.fill(); c.strokeStyle = k.hair[2]; c.lineWidth = 9; c.beginPath(); c.arc(84, -262, 48, 3.5, 4.7); c.stroke(); c.restore(); c.strokeStyle = k.line; c.lineWidth = 3.4; c.beginPath(); c.ellipse(96, -262, 84, 76, 0.4, 0, TAU); c.stroke(); }
  back.forEach((l) => lock(c, l, k, { dark: true }));
  c.restore();

  // ---- neck and clothes
  const neck = P("M -46 130 C -44 200, -50 246, -92 276 C -40 330, 40 330, 92 276 C 50 246, 44 200, 46 130 Z"); c.fillStyle = skin; c.fill(neck);
  c.save(); c.clip(neck); c.fillStyle = dusk; c.fill(P("M -90 120 L 90 120 L 90 214 C 50 250, -10 262, -60 236 Z")); c.restore(); c.strokeStyle = k.line; c.lineWidth = 3; c.stroke(P("M -46 170 C -46 214, -52 246, -84 270 M 46 170 C 46 214, 52 246, 84 270")); c.lineWidth = 2; c.globalAlpha = 0.5; c.stroke(P("M -34 292 C -20 300, -10 302, -4 300 M 34 292 C 20 300, 12 302, 6 300")); c.globalAlpha = 1;
  outfit(c, k);
  if (long) for (const l of [[-150, 40, -196, 200, -150, 380, -196 + W * 0.6, 600, 34], [150, 40, 196, 200, 150, 360, 176 + W * 0.6, 560, 32]] as Lock[]) lock(c, l, k, { side: l[0] > 0 ? 1 : -1 });

  // ---- head
  c.save(); head();
  const face = P(FACE); c.fillStyle = skin; c.fill(face);
  // the hair's own silhouette: a rounded cap, larger than the skull
  const fringe: Lock[] = k.cut === "bob"
    ? [[-30, -262, -150, -230, -176, -90, -150, 40, 62], [30, -262, 150, -230, 176, -90, 150, 40, 62], [-24, -262, -110, -200, -128, -90, -104, 6, 46], [24, -262, 110, -200, 128, -90, 104, 6, 46], [-14, -262, -72, -190, -78, -90, -58, 2, 44], [14, -262, 72, -190, 78, -90, 58, 2, 44], [0, -262, 6, -190, -6, -90, 2, 8, 42]]
    : [[-10, -258, -150, -250, -196, -110, -168 + W * 0.1, 34, 58], [36, -258, 160, -246, 196, -100, 166 + W * 0.1, 30, 58], [28, -258, 120, -220, 142, -100, 118 + W * 0.12, 14, 48], [-6, -258, -110, -214, -138, -110, -120 + W * 0.12, 6, 46], [22, -258, 84, -200, 96, -90, 58 + W * 0.14, 22, 46], [0, -258, -66, -200, -86, -100, -70 + W * 0.14, 24, 46], [14, -258, 26, -190, 22, -90, -14 + W * 0.16, 34, 46]];
  c.save(); c.clip(face); c.translate(9, 20); c.fillStyle = k.skin ? k.skin[1] : "#f3bfb0"; fringe.forEach((l) => c.fill(lockPath(l))); c.restore(); // shadow of the fringe
  c.save(); c.clip(face); c.fillStyle = k.skin ? "#f0f0f0" : "#f7cdbd"; c.fill(P("M 152 -60 C 156 30, 130 96, 84 148 C 60 172, 30 196, 0 208 C 60 210, 190 160, 190 -60 Z")); // cheek away from the light
  for (const q of [-1, 1]) { const g = c.createRadialGradient(q * 100, 92, 2, q * 100, 92, 52); g.addColorStop(0, blush); g.addColorStop(1, "rgba(247,185,168,0)"); c.fillStyle = g; c.globalAlpha = 0.9; c.fillRect(q * 100 - 60, 40, 120, 110); c.globalAlpha = 0.55; c.strokeStyle = k.skin ? "#555555" : "#e88a80"; c.lineWidth = 2.6; for (let i = -1; i <= 1; i++) { c.beginPath(); c.moveTo(q * 100 + i * 13 + 5, 84); c.lineTo(q * 100 + i * 13 - 5, 100); c.stroke(); } c.globalAlpha = 1; }
  c.restore();
  c.strokeStyle = k.line; c.lineWidth = 3.4; c.stroke(P("M -152 -40 C -152 40, -138 86, -104 132 C -74 170, -30 204, 0 208 C 30 204, 74 170, 104 132 C 138 86, 152 40, 152 -40"));
  eye(c, -76, 34, -1, k); eye(c, 76, 34, 1, k);
  c.strokeStyle = k.skin ? k.line : "#c9796c"; c.lineWidth = 3; c.stroke(P("M -3 98 L 4 103"));
  if (k.mood === "bright" || k.mood === "closed") { const m = P("M -25 134 C -12 141, 12 141, 25 134 C 22 164, -20 166, -25 134 Z"); c.fillStyle = k.skin ? "#2a2a2a" : "#b8424c"; c.fill(m); c.save(); c.clip(m); c.fillStyle = k.skin ? "#9a9a9a" : "#ff9a94"; c.beginPath(); c.ellipse(0, 163, 17, 11, 0, 0, TAU); c.fill(); c.fillStyle = "#fff"; c.fillRect(-24, 130, 48, 10); c.restore(); c.strokeStyle = k.line; c.lineWidth = 3; c.stroke(m); }
  else { c.strokeStyle = "#a94a4e"; c.lineWidth = 3.4; c.stroke(P(k.mood === "soft" ? "M -15 146 C -5 152, 7 152, 17 144" : "M -11 146 C -4 142, 5 142, 11 146 C 4 153, -4 153, -11 146")); }
  brows(c, k, 1);

  // ---- hair in front
  const cap = P("M -178 -20 C -212 -190, -120 -286, 8 -284 C 132 -286, 214 -190, 180 -20 C 168 -90, 120 -170, 6 -178 C -112 -170, -166 -90, -178 -20 Z");
  c.fillStyle = k.hair[0]; c.fill(cap); c.strokeStyle = k.line; c.lineWidth = 3.6; c.stroke(cap);
  const sides: Lock[] = k.cut === "bob" ? [[-150, -120, -206, 0, -186, 130, -128, 238, 40], [150, -120, 206, 0, 186, 130, 128, 238, 40]]
    : [[-158, -120, -200, -10, -166, 110, -166 + W * 0.3, long ? 300 : 206, 32], [158, -120, 200, -10, 166, 110, 170 + W * 0.3, long ? 290 : 200, 32], [-140, -110, -172, 0, -140, 70, -126 + W * 0.2, 150, 20], [140, -110, 172, 0, 140, 70, 130 + W * 0.2, 142, 20]];
  sides.forEach((l) => lock(c, l, k, { side: l[0] > 0 ? 1 : -1 }));
  fringe.forEach((l, i) => lock(c, l, k, { shine: [0.36 + (i % 3) * 0.015, 0.5 + (i % 2) * 0.03], side: l[6] > 0 ? 1 : -1 }));
  brows(c, k, 0.38);
  lock(c, [10, -270, 0, -330, 40, -368, 96 + W * 0.2, -346, 17], k, { lw: 3 }); lock(c, [2, -272, -14, -312, -36, -334, -70, -326, 11], k, { lw: 2.6 });

  // ---- headphones
  const [pc, pd] = k.phones;
  c.strokeStyle = k.line; c.lineWidth = 36; c.stroke(P("M -194 -24 C -226 -210, -120 -304, 4 -304 C 128 -304, 226 -210, 196 -24")); c.strokeStyle = pc; c.lineWidth = 29; c.stroke(P("M -194 -24 C -226 -210, -120 -304, 4 -304 C 128 -304, 226 -210, 196 -24")); c.strokeStyle = pd; c.lineWidth = 9; c.stroke(P("M -184 -30 C -214 -204, -114 -293, 4 -293 C 122 -293, 215 -204, 186 -30")); c.strokeStyle = "rgba(255,255,255,.75)"; c.lineWidth = 5; c.stroke(P("M -170 -216 C -128 -276, -70 -308, -10 -313"));
  for (const q of [-1, 1]) {
    c.save(); c.scale(q, 1); const pad = P("M 160 -36 C 182 -48, 196 -40, 198 -20 L 198 74 C 196 94, 182 102, 160 90 Z"), cup = P("M 190 -46 C 240 -46, 252 -6, 252 28 C 252 62, 240 100, 190 100 C 180 60, 180 -6, 190 -46 Z");
    c.fillStyle = "#3a3346"; c.fill(pad); c.strokeStyle = k.line; c.lineWidth = 3.4; c.stroke(pad); c.fillStyle = pc; c.fill(cup); c.save(); c.clip(cup); c.fillStyle = pd; c.fill(P("M 176 66 C 210 78, 240 60, 262 20 L 262 120 L 176 120 Z")); c.restore(); c.stroke(cup);
    c.fillStyle = "rgba(255,255,255,.8)"; c.fill(P("M 226 -22 C 236 -10, 240 6, 240 22 L 232 22 C 232 6, 228 -8, 220 -18 Z")); c.restore();
  }
  if (k.extra === "flower") { bloom(c, 150, -196, 52, "#ff6f7d", "#ffd98a", 1, k.line); bloom(c, 96, -232, 36, "#fff1e4", "#ffb95e", 1, k.line); bloom(c, 190, -138, 32, "#fff1e4", "#ffb95e", 1, k.line); }
  if (k.extra === "clip") { c.strokeStyle = k.line; c.lineWidth = 15; c.stroke(P("M 92 -118 L 134 -84 M 104 -138 L 146 -104")); c.strokeStyle = "#ffd34d"; c.lineWidth = 9; c.stroke(P("M 92 -118 L 134 -84 M 104 -138 L 146 -104")); }
  c.restore();
  c.restore();
}

export const CAST: Record<"manga", Look> = {
  manga: { hair: ["#1a1a1a", "#000000", "#ffffff"], eye: ["#000000", "#555555", "#e2e2e2"], line: "#0a0a0a", phones: ["#e60033", "#a80026"], cut: "short", wear: "hoodie", cloth: ["#ffffff", "#c4c4c4", "#111111"], mood: "bright", tilt: -0.08, wind: 50, skin: ["#ffffff", "#e6e6e6"] },
};
