// Paint tools for the Anime backdrops. Clouds and brush strokes are worked out by the graphics card,
// once per picture; the result is an ordinary still canvas.
type Rgb = [number, number, number];
const rgb = (h: string): Rgb => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as Rgb;

const VERT = "attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}";
const NOISE = `precision highp float;
vec2 h2(vec2 p){p=vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3)));return fract(sin(p)*43758.5453);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);float a=h2(i).x,b=h2(i+vec2(1,0)).x,c=h2(i+vec2(0,1)).x,d=h2(i+vec2(1,1)).x;return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);}
float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<5;i++){s+=a*vn(p);p=p*2.03+7.1;a*=.5;}return s;}
float puff(vec2 p){vec2 i=floor(p),f=fract(p);float m=1.;for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 g=vec2(float(x),float(y)),o=h2(i+g)*.8+.1;m=min(m,length(g+o-f));}return 1.-m;}
`;
const CLOUD = NOISE + `
uniform vec2 R;uniform vec4 T[12];uniform float seed,grain;uniform vec2 L;uniform vec3 cLit,cWarm,cMid,cShade;
float heap(vec2 p){float s=0.,a=.5,t=0.;vec2 q=p*grain+seed;for(int i=0;i<5;i++){s+=a*puff(q);t+=a;q=q*2.07+3.7;a*=.52;}return s/t;}
float D(vec2 p){float d=-9.;
 for(int i=0;i<12;i++){vec4 t=T[i];if(t.z<=0.)continue;vec2 q=(p-t.xy)/t.zw;float y=max(q.y,0.);
  float k=1.-q.x*q.x-pow(y,1.7)-smoothstep(.02,-.3,q.y)*2.6;d=max(d,k*mix(.65,1.,smoothstep(.05,.35,t.w)));}
 if(d<-1.2)return d;
 return d*.8+(heap(p)-.55)*1.75;}
void main(){vec2 p=vec2(gl_FragCoord.x,gl_FragCoord.y)/R.y;
 p+=(vec2(fbm(p*9.+seed),fbm(p*9.+seed+31.))-.5)*.022;
 float d=D(p);float px=1./R.y;
 float a=smoothstep(0.,.05,d);if(a<=.003){gl_FragColor=vec4(0.);return;}
 float occ=0.;for(int i=1;i<=8;i++){float f=float(i);occ+=max(D(p+L*(.008+f*f*.0021)),0.)*(1.-f*.07);}
 float face=d-D(p+L*.012);
 float low=1.;for(int i=0;i<12;i++){vec4 t=T[i];if(t.z<=0.)continue;vec2 q=(p-t.xy)/t.zw;if(abs(q.x)<1.1&&q.y>-.3&&q.y<1.2)low=min(low,smoothstep(-.12,.75,q.y));}
 float n=fbm(p*26.+seed*3.)-.5;
 float l=1.08-occ*.16+face*1.0-(1.-low)*.5+n*.2;
 // four paint tones with short, uneven transitions
 float e=.055;vec3 c=cShade;
 c=mix(c,mix(cShade,cMid,.55),smoothstep(.02-e,.02+e,l));
 c=mix(c,cMid,smoothstep(.22-e,.22+e,l));
 c=mix(c,cWarm,smoothstep(.46-e,.46+e,l));
 c=mix(c,cLit,smoothstep(.66-e,.66+e,l));
 c+=n*.035;
 float base=smoothstep(-.02,.0,d)*1.;
 a*=mix(1.,smoothstep(-.1,.22,low),.75);
 gl_FragColor=vec4(c*a*base,a*base);}`;
const BRUSH = NOISE + `
uniform sampler2D S;uniform vec2 R;uniform float rad,wob;
void main(){vec2 fc=gl_FragCoord.xy;
 vec2 w=(vec2(fbm(fc/rad*.19),fbm(fc/rad*.19+40.))-.5)*2.;w+=(vec2(vn(fc/rad*.6),vn(fc/rad*.6+9.))-.5)*.7;
 vec2 o=fc+w*rad*wob;float an=fbm(fc/rad*.05)*6.283;mat2 M=mat2(cos(an),-sin(an),sin(an),cos(an));
 vec4 best=vec4(0.);float mv=1e9;
 for(int k=0;k<4;k++){vec2 s=vec2(k==0||k==2?-1.:1.,k<2?-1.:1.);vec4 m=vec4(0.);vec3 v=vec3(0.);
  for(int i=0;i<=4;i++)for(int j=0;j<=4;j++){vec2 q=M*(s*vec2(float(i)*1.35,float(j)*.75))*rad*.25;vec4 t=texture2D(S,(o+q)/R);m+=t;v+=t.rgb*t.rgb;}
  m/=25.;v=v/25.-m.rgb*m.rgb;float q=v.r+v.g+v.b;if(q<mv){mv=q;best=m;}}
 best.rgb*=1.+(fbm(fc/rad*vec2(.5,.9))-.5)*.07;
 gl_FragColor=best;}`;

let gl: WebGLRenderingContext | null = null, spare: ReturnType<typeof setTimeout> | undefined;
const progs = new Map<string, WebGLProgram>();
function stage(w: number, h: number): WebGLRenderingContext | null {
  if (!gl || gl.isContextLost()) { progs.clear(); gl = (new OffscreenCanvas(1, 1) as unknown as HTMLCanvasElement).getContext("webgl", { alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false }); }
  if (!gl) return null;
  gl.canvas.width = w; gl.canvas.height = h; gl.viewport(0, 0, w, h);
  clearTimeout(spare); spare = setTimeout(() => { gl?.getExtension("WEBGL_lose_context")?.loseContext(); gl = null; }, 8000); // give the memory back when done
  return gl;
}
function use(g: WebGLRenderingContext, frag: string): WebGLProgram | null {
  let p = progs.get(frag);
  if (!p) {
    p = g.createProgram()!;
    for (const [t, src] of [[g.VERTEX_SHADER, VERT], [g.FRAGMENT_SHADER, frag]] as [number, string][]) { const s = g.createShader(t)!; g.shaderSource(s, src); g.compileShader(s); if (!g.getShaderParameter(s, g.COMPILE_STATUS)) { console.warn("backdrop shader", g.getShaderInfoLog(s)); return null; } g.attachShader(p, s); }
    g.linkProgram(p); progs.set(frag, p);
  }
  g.useProgram(p);
  g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer()); g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW);
  const a = g.getAttribLocation(p, "a"); g.enableVertexAttribArray(a); g.vertexAttribPointer(a, 2, g.FLOAT, false, 0, 0);
  return p;
}
/** draws in strips and waits for each one, so the graphics card can show the app's own frames in between */
function strips(g: WebGLRenderingContext, w: number, h: number) {
  const step = Math.max(24, Math.ceil(90000 / w)), one = new Uint8Array(4);
  g.enable(g.SCISSOR_TEST);
  for (let y = 0; y < h; y += step) { g.scissor(0, y, w, step); g.drawArrays(g.TRIANGLES, 0, 3); g.readPixels(0, y, 1, 1, g.RGBA, g.UNSIGNED_BYTE, one); }
  g.disable(g.SCISSOR_TEST);
}
export interface CloudLook { lit: string; warm: string; mid: string; shade: string; light?: [number, number]; grain?: number; seed?: number }
/** heaps: middle x, base y, half width, height — as fractions of the picture (y downwards) */
export function clouds(c: CanvasRenderingContext2D, w: number, h: number, heaps: [number, number, number, number][], k: CloudLook) {
  const g = stage(w, h), p = g && use(g, CLOUD); if (!g || !p) return;
  const u = (n: string) => g.getUniformLocation(p, n), T = new Float32Array(48);
  heaps.slice(0, 12).forEach(([x, y, W, H], i) => T.set([(x * w) / h, 1 - y, (W * w) / h, H], i * 4));
  g.uniform2f(u("R"), w, h); g.uniform4fv(u("T"), T); g.uniform1f(u("seed"), k.seed ?? 3); g.uniform1f(u("grain"), k.grain ?? 5);
  const [lx, ly] = k.light ?? [-0.6, 0.8]; g.uniform2f(u("L"), lx, ly);
  g.uniform3fv(u("cLit"), rgb(k.lit)); g.uniform3fv(u("cWarm"), rgb(k.warm)); g.uniform3fv(u("cMid"), rgb(k.mid)); g.uniform3fv(u("cShade"), rgb(k.shade));
  g.disable(g.BLEND); g.clearColor(0, 0, 0, 0); g.clear(g.COLOR_BUFFER_BIT); strips(g, w, h);
  c.drawImage(g.canvas, 0, 0);
}
/** goes over a finished drawing with a brush: colours pool into strokes, straight edges get a hand's wobble */
export function brush(c: CanvasRenderingContext2D, rad: number, wob = 0.28) {
  const w = c.canvas.width, h = c.canvas.height, g = stage(w, h), p = g && use(g, BRUSH); if (!g || !p) return;
  const t = g.createTexture(); g.bindTexture(g.TEXTURE_2D, t);
  g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL, true); g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, c.canvas);
  for (const [k, v] of [[g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE], [g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE], [g.TEXTURE_MIN_FILTER, g.LINEAR], [g.TEXTURE_MAG_FILTER, g.LINEAR]]) g.texParameteri(g.TEXTURE_2D, k, v);
  const u = (n: string) => g.getUniformLocation(p, n);
  g.uniform1i(u("S"), 0); g.uniform2f(u("R"), w, h); g.uniform1f(u("rad"), Math.max(1.5, rad)); g.uniform1f(u("wob"), wob);
  g.disable(g.BLEND); strips(g, w, h); g.deleteTexture(t);
  c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = "copy"; c.globalAlpha = 1; c.drawImage(g.canvas, 0, 0); c.restore();
}
