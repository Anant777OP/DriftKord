// Liquid: a slow, silky flowing background (WebGL), tinted by the theme's accent colour.
// Used by the Liquid themes as the app background and as an audio-reactive visualizer, where the bass
// pushes the flow and brightens the folds. Rendered at reduced resolution and capped frame rate.
import { useEffect, useRef } from "react";
import { live } from "./store";

const VERT = `attribute vec2 p; void main(){ gl_Position = vec4(p, 0.0, 1.0); }`;
const FRAG = `
precision highp float;
uniform vec2 R; uniform float T; uniform vec3 C; uniform vec3 C2; uniform float E; uniform float B;
// exact-integer permutation hash: identical on both sides of a cell edge (no seams on any GPU)
float pm(float x){ return mod((x * 34.0 + 1.0) * x, 289.0); }
float h(vec2 i){ i = mod(i, 289.0); return pm(pm(i.x) + i.y) / 289.0; }
float n(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h(i), h(i + vec2(1,0)), u.x), mix(h(i + vec2(0,1)), h(i + vec2(1,1)), u.x), u.y); }
float fbm(vec2 p){ float v = 0.0, a = 0.5; mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < 3; i++){ v += a * n(p); p = m * p; a *= 0.5; } return v; }
void main(){
  vec2 uv = (gl_FragCoord.xy - 0.5 * R) / R.y;
  float t = T;
  vec2 q = vec2(fbm(uv * 1.1 + vec2(0.0, t * 0.6)), fbm(uv * 1.1 + vec2(5.2, 1.3) - t * 0.5));
  vec2 r = vec2(fbm(uv * 1.3 + 2.6 * q + vec2(1.7, 9.2) + t * 0.9), fbm(uv * 1.3 + 2.6 * q + vec2(8.3, 2.8) - t * 0.7));
  float f = fbm(uv * 1.2 + 3.2 * r);
  // satin folds: thin bright crests where the warped field turns over
  float fold = abs(sin(f * 7.0 + r.x * 5.0 - t * 1.4));
  float crest = pow(1.0 - fold, 6.0);
  float body = smoothstep(0.25, 0.95, f * 1.15 + 0.35 * r.y);
  float lum = body * (0.35 + 0.65 * crest) + 0.55 * crest * body * body;
  lum *= 1.3 + 0.9 * E;
  float vig = smoothstep(1.25, 0.25, length(uv * vec2(0.85, 1.0)));
  lum *= mix(0.35, 1.0, vig) * B;
  vec3 tint = mix(C2, C, clamp(r.x * 1.3, 0.0, 1.0));
  vec3 col = vec3(0.012) + tint * lum + pow(lum, 3.0) * 0.45 * mix(tint, vec3(1.0), 0.6);
  gl_FragColor = vec4(col, 1.0);
}`;

function parseColor(s: string): [number, number, number] | null {
  s = s.trim();
  let m = /^#([0-9a-f]{3})$/i.exec(s);
  if (m) return [...m[1]].map((c) => parseInt(c + c, 16) / 255) as [number, number, number];
  m = /^#([0-9a-f]{6})/i.exec(s);
  if (m) return [0, 2, 4].map((i) => parseInt(m![1].slice(i, i + 2), 16) / 255) as [number, number, number];
  m = /rgba?\(([^)]+)\)/i.exec(s);
  if (m) { const v = m[1].split(/[,\s/]+/).map(Number); return [v[0] / 255, v[1] / 255, v[2] / 255]; }
  return null;
}
function hsl(hh: number, s: number, l: number): [number, number, number] {
  const k = (n: number) => (n + hh * 12) % 12, a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [f(0), f(8), f(4)];
}

export function LiquidCanvas({ className, audio = false, fps = 30, scale = 0.5, cycle = false, brightness = 1 }: {
  className?: string; audio?: boolean; fps?: number; scale?: number; cycle?: boolean; brightness?: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const opts = useRef({ audio, fps, scale, cycle, brightness });
  opts.current = { audio, fps, scale, cycle, brightness };
  useEffect(() => {
    const c = ref.current!;
    const gl = c.getContext("webgl", { antialias: false, alpha: false, preserveDrawingBuffer: false, powerPreference: "low-power" });
    if (!gl) return;
    const sh = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "p");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const U = (n: string) => gl.getUniformLocation(prog, n);
    const uR = U("R"), uT = U("T"), uC = U("C"), uC2 = U("C2"), uE = U("E"), uB = U("B");

    let raf = 0, last = performance.now(), lastDraw = 0, t = Math.random() * 100, energy = 0;
    let col: [number, number, number] = [1, 1, 1], target = col, col2: [number, number, number] = [0.6, 0.6, 0.6], target2 = col2;
    let colorTick = 0, hue = Math.random();
    const readAccent = () => {
      const cs = getComputedStyle(document.documentElement);
      const a = parseColor(cs.getPropertyValue("--accent")) ?? [1, 1, 1];
      const b = parseColor(cs.getPropertyValue("--accent2")) ?? a;
      target = a; target2 = b;
    };
    readAccent();
    col = target; col2 = target2;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const o = opts.current;
      if (now - lastDraw < 1000 / o.fps - 2) return;
      lastDraw = now;
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (document.hidden) return;
      const f = live.frame;
      const e = o.audio && f.playing ? Math.min(1.2, f.bass * 1.4 + f.rms[0] * 0.6) : 0;
      energy += (e - energy) * (e > energy ? 0.35 : 0.06);
      t += dt * (0.045 + energy * 0.22);
      if (now - colorTick > 400) {
        colorTick = now;
        if (o.cycle) { hue = (hue + 0.004) % 1; target = hsl(hue, 0.75, 0.6); target2 = hsl((hue + 0.12) % 1, 0.7, 0.45); } else readAccent();
      }
      col = col.map((v, i) => v + (target[i] - v) * 0.04) as typeof col;
      col2 = col2.map((v, i) => v + (target2[i] - v) * 0.04) as typeof col2;
      const w = Math.max(2, Math.round(c.clientWidth * o.scale)), h = Math.max(2, Math.round(c.clientHeight * o.scale));
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      gl.viewport(0, 0, w, h);
      gl.uniform2f(uR, w, h);
      gl.uniform1f(uT, t);
      gl.uniform3f(uC, col[0], col[1], col[2]);
      gl.uniform3f(uC2, col2[0] * 0.8, col2[1] * 0.8, col2[2] * 0.8);
      gl.uniform1f(uE, energy);
      gl.uniform1f(uB, o.brightness);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); gl.getExtension("WEBGL_lose_context")?.loseContext(); };
  }, []);
  return <canvas ref={ref} className={className} aria-hidden />;
}
