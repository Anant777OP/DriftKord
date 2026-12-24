// Library power tools shared by the Library, Playlists and Tools pages:
//  * a field registry (real tags + computed values + user "virtual tags")
//  * rule conditions (nested all/any groups) for smart playlists and color rules
//  * a small, safe formula language for virtual tags (no eval)
//  * persisted library / layout preferences
import { useSyncExternalStore } from "react";
import { api, fmtTime, Track } from "./api";

// ------------------------------------------------------------------ preferences
export type FieldType = "text" | "number" | "date" | "bool";
export type Op =
  | "is" | "isnot" | "contains" | "notcontains" | "starts" | "ends" | "empty" | "notempty" | "regex"
  | "eq" | "ne" | "gt" | "ge" | "lt" | "le" | "between"
  | "inlast" | "notinlast" | "before" | "after"
  | "true" | "false";
export interface Rule { kind: "rule"; field: string; op: Op; value: string; value2?: string }
export interface Group { kind: "group"; match: "all" | "any"; rules: Cond[] }
export type Cond = Rule | Group;

export interface VirtualTag { name: string; formula: string }
export interface ColorRule { id: string; name: string; enabled: boolean; color: string; style: "row" | "text" | "bar"; cond: Group }
export interface SmartPlaylist {
  id: string; name: string; cond: Group; sort: string; dir: 1 | -1; limit: number; limitBy: "tracks" | "minutes";
}
export type NavMode = "full" | "icons" | "hidden";
export type AsideMode = "none" | "queue" | "lyrics" | "artist" | "cover";
export const NP_SECTIONS = [
  { id: "wave", label: "Waveform, loop & bookmarks" },
  { id: "video", label: "Video / quality bar" },
  { id: "viz", label: "Visualizer picker" },
  { id: "signal", label: "Signal path" },
  { id: "lyrics", label: "Lyrics" },
  { id: "artist", label: "Artist biography" },
] as const;
export type NpSection = (typeof NP_SECTIONS)[number]["id"];
export interface LayoutPrefs {
  nav: NavMode; aside: AsideMode; asideWidth: number; npOrder: NpSection[]; npHidden: NpSection[];
  tabbedPlaylists: boolean; compactRows: boolean;
}
export type SectionKind = "tracks" | "albums" | "artists" | "folders" | "inbox" | "recent" | "years" | "group" | "smart";
export interface LibSection { id: string; label: string; kind: SectionKind; hidden?: boolean; field?: string; smartId?: string }
export const BUILTIN_SECTIONS: LibSection[] = [
  { id: "tracks", label: "Tracks", kind: "tracks" },
  { id: "albums", label: "Albums", kind: "albums" },
  { id: "artists", label: "Artists", kind: "artists" },
  { id: "recent", label: "Recently added", kind: "recent" },
  { id: "years", label: "Added by year", kind: "years" },
  { id: "folders", label: "Folders", kind: "folders" },
  { id: "inbox", label: "Inbox", kind: "inbox" },
];
/** Fields albums can be grouped by in a custom Library section. */
export const GROUP_FIELDS = [
  { id: "addedYear", label: "Year added to library" },
  { id: "year", label: "Release year" },
  { id: "decade", label: "Decade" },
  { id: "genre", label: "Genre" },
  { id: "format", label: "Format" },
  { id: "albumArtist", label: "Album artist" },
];
export interface LibPrefs {
  /** Library sections (tabs): order, visibility and custom ones */
  sections: LibSection[];
  columns: string[];
  colorRules: ColorRule[];
  virtualTags: VirtualTag[];
  smartPlaylists: SmartPlaylist[];
  inboxFolders: string[];
  /** where "Move to library" puts inbox files */
  inboxTarget: string;
  organizePattern: string;
  layout: LayoutPrefs;
}

export const DEFAULT_COLUMNS = ["title", "artist", "album", "format", "bpm", "key", "dr", "duration", "playCount"];
export const DEFAULT_PATTERN = "{albumartist}\\{album}\\{disc:-}{track:2} {title}";

const uid = () => Math.random().toString(36).slice(2, 10);
export const newRule = (field = "rating", op: Op = "ge", value = "4"): Rule => ({ kind: "rule", field, op, value });
export const newGroup = (match: "all" | "any" = "all", rules: Cond[] = [newRule()]): Group => ({ kind: "group", match, rules });

export function defaultPrefs(): LibPrefs {
  return {
    sections: BUILTIN_SECTIONS.map((x) => ({ ...x })),
    columns: DEFAULT_COLUMNS,
    colorRules: [
      { id: uid(), name: "Favourites", enabled: false, color: "#f5b942", style: "bar", cond: newGroup("all", [newRule("rating", "ge", "4")]) },
      { id: uid(), name: "Hi-res", enabled: false, color: "#5ab0ff", style: "text", cond: newGroup("all", [newRule("hires", "true", "")]) },
      { id: uid(), name: "Never played", enabled: false, color: "#8a8a8a", style: "row", cond: newGroup("all", [newRule("playCount", "eq", "0")]) },
    ],
    virtualTags: [
      { name: "Decade", formula: `if(year, decade(year) & "s", "")` },
      { name: "Album status", formula: `if(albumMissing > 0, "Missing " & albumMissing, "Complete")` },
      { name: "Quality", formula: `if(hires, "Hi-Res", if(lossless, "CD", "Lossy " & bitrate & "k"))` },
    ],
    smartPlaylists: [
      {
        id: uid(), name: "Loved but rarely played", sort: "random", dir: 1, limit: 100, limitBy: "tracks",
        cond: newGroup("all", [newRule("rating", "ge", "4"), newRule("playCount", "lt", "3"), newRule("format", "is", "FLAC")]),
      },
      { id: uid(), name: "Recently added", sort: "addedAt", dir: -1, limit: 200, limitBy: "tracks", cond: newGroup("all", [newRule("addedAt", "inlast", "30")]) },
      { id: uid(), name: "Hi-Res only", sort: "artist", dir: 1, limit: 0, limitBy: "tracks", cond: newGroup("all", [newRule("hires", "true", "")]) },
    ],
    inboxFolders: [],
    inboxTarget: "",
    organizePattern: DEFAULT_PATTERN,
    layout: { nav: "full", aside: "none", asideWidth: 320, npOrder: NP_SECTIONS.map((s) => s.id), npHidden: [], tabbedPlaylists: true, compactRows: false },
  };
}

let prefs: LibPrefs = defaultPrefs();
let loaded = false;
const subs = new Set<() => void>();
let saveTimer: number | undefined;

export function getPrefs() { return prefs; }
export function setPrefs(p: Partial<LibPrefs> | ((p: LibPrefs) => Partial<LibPrefs>)) {
  const patch = typeof p === "function" ? p(prefs) : p;
  prefs = { ...prefs, ...patch };
  compiledCache.clear();
  subs.forEach((s) => s());
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => api.setSetting("libraryPrefs", JSON.stringify(prefs)).catch(() => {}), 300);
}
export function setLayout(p: Partial<LayoutPrefs>) { setPrefs((x) => ({ layout: { ...x.layout, ...p } })); }
export function usePrefs<T>(sel: (p: LibPrefs) => T): T {
  return useSyncExternalStore((l) => { subs.add(l); return () => subs.delete(l); }, () => sel(prefs));
}
export async function loadPrefs() {
  if (loaded) return;
  loaded = true;
  try {
    const raw = await api.getSetting("libraryPrefs");
    if (raw) {
      const d = defaultPrefs();
      const p = JSON.parse(raw) as Partial<LibPrefs>;
      prefs = { ...d, ...p, layout: { ...d.layout, ...(p.layout ?? {}) } };
      // sections added in later versions
      for (const s of NP_SECTIONS) if (!prefs.layout.npOrder.includes(s.id)) { if (s.id === "wave") prefs.layout.npOrder.unshift(s.id); else prefs.layout.npOrder.push(s.id); }
      for (const b of BUILTIN_SECTIONS) if (!prefs.sections.some((x) => x.id === b.id)) prefs.sections.push({ ...b });
      subs.forEach((s) => s());
    }
  } catch { /* keep defaults */ }
}

// ------------------------------------------------------------------ fields
export interface Ctx {
  /** per album key → { count, expected } */
  albums: Map<string, { count: number; expected: number }>;
  now: number;
  vt: Map<string, Compiled>;
}
export interface FieldDef { id: string; label: string; type: FieldType; get: (t: Track, c: Ctx) => unknown; unit?: string; virtual?: boolean }

const LOSSLESS = new Set(["FLAC", "ALAC", "WAV", "AIFF", "APE", "WV", "WAVPACK", "DSD", "DSF", "DFF", "TTA", "TAK", "PCM", "SACD", "TRUEHD", "MLP"]);
export function isLossless(t: Track) {
  const c = t.codec.toUpperCase();
  return LOSSLESS.has(c) || c.startsWith("PCM") || c.startsWith("DSD") || t.bitDepth === 1;
}
export const isHires = (t: Track) => t.bitDepth === 1 || (isLossless(t) && (t.bitDepth >= 24 || t.sampleRate > 48000));
const realPath = (p: string) => p.split("?")[0];
export const fileName = (p: string) => { const r = realPath(p); return r.slice(r.lastIndexOf("\\") + 1); };
export const folderOf = (p: string) => { const r = realPath(p); return r.slice(0, r.lastIndexOf("\\")); };
export const extOf = (p: string) => { const f = fileName(p); const i = f.lastIndexOf("."); return i > 0 ? f.slice(i + 1).toLowerCase() : ""; };
export const albumKey = (t: Track) => `${(t.albumArtist || t.artist).toLowerCase()}\u0000${t.album.toLowerCase()}`;

export const BASE_FIELDS: FieldDef[] = [
  { id: "title", label: "Title", type: "text", get: (t) => t.title },
  { id: "artist", label: "Artist", type: "text", get: (t) => t.artist },
  { id: "album", label: "Album", type: "text", get: (t) => t.album },
  { id: "albumArtist", label: "Album artist", type: "text", get: (t) => t.albumArtist },
  { id: "genre", label: "Genre", type: "text", get: (t) => t.genre },
  { id: "year", label: "Year", type: "number", get: (t) => t.year ?? null },
  { id: "decade", label: "Decade", type: "number", get: (t) => (t.year ? Math.floor(t.year / 10) * 10 : null) },
  { id: "trackNo", label: "Track #", type: "number", get: (t) => t.trackNo ?? null },
  { id: "discNo", label: "Disc #", type: "number", get: (t) => t.discNo ?? null },
  { id: "duration", label: "Length", type: "number", unit: "s", get: (t) => Math.round(t.duration) },
  { id: "format", label: "Format", type: "text", get: (t) => t.codec },
  { id: "sampleRate", label: "Sample rate", type: "number", unit: "Hz", get: (t) => t.sampleRate },
  { id: "bitDepth", label: "Bit depth", type: "number", get: (t) => t.bitDepth },
  { id: "bitrate", label: "Bitrate", type: "number", unit: "kbps", get: (t) => t.bitrate },
  { id: "channels", label: "Channels", type: "number", get: (t) => t.channels },
  { id: "fileSize", label: "File size", type: "number", unit: "MB", get: (t) => Math.round((t.fileSize / 1048576) * 10) / 10 },
  { id: "lossless", label: "Lossless", type: "bool", get: (t) => isLossless(t) },
  { id: "hires", label: "Hi-Res", type: "bool", get: (t) => isHires(t) },
  { id: "rating", label: "Rating", type: "number", unit: "★", get: (t) => t.rating },
  { id: "playCount", label: "Plays", type: "number", get: (t) => t.playCount },
  { id: "lastPlayed", label: "Last played", type: "date", get: (t) => t.lastPlayed ?? null },
  { id: "addedAt", label: "Date added", type: "date", get: (t) => t.addedAt || null },
  { id: "bpm", label: "BPM", type: "number", get: (t) => (t.bpm ? Math.round(t.bpm) : null) },
  { id: "key", label: "Key (Camelot)", type: "text", get: (t) => t.camelot ?? "" },
  { id: "musicalKey", label: "Key (musical)", type: "text", get: (t) => t.musicalKey ?? "" },
  { id: "energy", label: "Energy", type: "number", get: (t) => (t.energy != null ? Math.round(t.energy * 100) : null) },
  { id: "lufs", label: "Loudness (LUFS)", type: "number", get: (t) => (t.lufs != null ? Math.round(t.lufs * 10) / 10 : null) },
  { id: "dr", label: "DR", type: "number", get: (t) => (t.dr ? Math.round(t.dr) : null) },
  { id: "verdict", label: "Lossless check", type: "text", get: (t) => t.verdict ?? "" },
  { id: "hasCover", label: "Has artwork", type: "bool", get: (t) => t.hasCover },
  { id: "cue", label: "From CUE / ISO", type: "bool", get: (t) => t.path.includes("?") },
  { id: "albumTracks", label: "Album tracks", type: "number", get: (t, c) => c.albums.get(albumKey(t))?.count ?? 1 },
  { id: "albumMissing", label: "Album missing tracks", type: "number", get: (t, c) => { const a = c.albums.get(albumKey(t)); return a ? Math.max(0, a.expected - a.count) : 0; } },
  { id: "path", label: "Path", type: "text", get: (t) => realPath(t.path) },
  { id: "folder", label: "Folder", type: "text", get: (t) => folderOf(t.path) },
  { id: "filename", label: "File name", type: "text", get: (t) => fileName(t.path) },
  { id: "extension", label: "Extension", type: "text", get: (t) => extOf(t.path) },
];

export function buildCtx(tracks: Track[]): Ctx {
  const albums = new Map<string, { count: number; expected: number; discs: Map<number, number> }>();
  for (const t of tracks) {
    if (!t.album) continue;
    const k = albumKey(t);
    let a = albums.get(k);
    if (!a) { a = { count: 0, expected: 0, discs: new Map() }; albums.set(k, a); }
    a.count++;
    const d = t.discNo ?? 1;
    a.discs.set(d, Math.max(a.discs.get(d) ?? 0, t.trackNo ?? 0));
  }
  for (const a of albums.values()) a.expected = Math.max(a.count, [...a.discs.values()].reduce((s, n) => s + n, 0));
  const vt = new Map<string, Compiled>();
  for (const v of prefs.virtualTags) {
    const c = compileCached(v.formula);
    if (c.ok) vt.set(v.name.toLowerCase(), c);
  }
  return { albums, now: Date.now() / 1000, vt };
}

/** All fields including the user's virtual tags. */
export function allFields(): FieldDef[] {
  return [...BASE_FIELDS, ...prefs.virtualTags.map((v): FieldDef => ({
    id: "v:" + v.name, label: v.name, type: "text", virtual: true,
    get: (t, c) => evalVirtual(v.name, t, c),
  }))];
}
const baseById = new Map(BASE_FIELDS.map((f) => [f.id.toLowerCase(), f]));
export function fieldById(id: string): FieldDef | undefined {
  if (id.startsWith("v:")) return allFields().find((f) => f.id === id);
  return baseById.get(id.toLowerCase());
}
export function fieldValue(id: string, t: Track, c: Ctx): unknown {
  return fieldById(id)?.get(t, c) ?? null;
}
/** Value of a virtual tag; guards against formulas that reference each other in a loop. */
const evaluating = new Set<string>();
function evalVirtual(name: string, t: Track, c: Ctx): unknown {
  const key = name.toLowerCase();
  const f = c.vt.get(key);
  if (!f || !f.ok || evaluating.has(key)) return null;
  evaluating.add(key);
  try { return f.run((n) => lookupName(n, t, c)); } catch { return null; } finally { evaluating.delete(key); }
}
function lookupName(n: string, t: Track, c: Ctx): unknown {
  const b = baseById.get(n.toLowerCase());
  if (b) return b.get(t, c);
  if (c.vt.has(n.toLowerCase())) return evalVirtual(n, t, c);
  throw new Error(`Unknown field “${n}”`);
}

export function formatValue(f: FieldDef, v: unknown): string {
  if (v == null || v === "") return "";
  if (f.type === "bool") return v ? "Yes" : "No";
  if (f.type === "date") return new Date(Number(v) * 1000).toLocaleDateString();
  if (f.id === "duration") return fmtTime(Number(v));
  if (f.id === "sampleRate") return `${(Number(v) / 1000).toFixed(Number(v) % 1000 ? 1 : 0)} kHz`;
  if (typeof v === "number") return String(Math.round(v * 100) / 100);
  return String(v);
}

// ------------------------------------------------------------------ conditions
export const OPS: Record<FieldType, { op: Op; label: string; arity: 0 | 1 | 2 }[]> = {
  text: [
    { op: "is", label: "is", arity: 1 }, { op: "isnot", label: "is not", arity: 1 }, { op: "contains", label: "contains", arity: 1 },
    { op: "notcontains", label: "does not contain", arity: 1 }, { op: "starts", label: "starts with", arity: 1 }, { op: "ends", label: "ends with", arity: 1 },
    { op: "empty", label: "is empty", arity: 0 }, { op: "notempty", label: "is not empty", arity: 0 }, { op: "regex", label: "matches regex", arity: 1 },
  ],
  number: [
    { op: "eq", label: "=", arity: 1 }, { op: "ne", label: "≠", arity: 1 }, { op: "gt", label: ">", arity: 1 }, { op: "ge", label: "≥", arity: 1 },
    { op: "lt", label: "<", arity: 1 }, { op: "le", label: "≤", arity: 1 }, { op: "between", label: "between", arity: 2 },
    { op: "empty", label: "is empty", arity: 0 }, { op: "notempty", label: "is set", arity: 0 },
  ],
  date: [
    { op: "inlast", label: "in the last (days)", arity: 1 }, { op: "notinlast", label: "not in the last (days)", arity: 1 },
    { op: "before", label: "before", arity: 1 }, { op: "after", label: "after", arity: 1 },
    { op: "empty", label: "never", arity: 0 }, { op: "notempty", label: "ever", arity: 0 },
  ],
  bool: [{ op: "true", label: "is yes", arity: 0 }, { op: "false", label: "is no", arity: 0 }],
};
export function opsFor(field: string) { return OPS[fieldById(field)?.type ?? "text"]; }

const reCache = new Map<string, RegExp | null>();
function testRule(r: Rule, t: Track, c: Ctx): boolean {
  const f = fieldById(r.field);
  if (!f) return false;
  const raw = f.get(t, c);
  const empty = raw == null || raw === "";
  if (r.op === "empty") return empty;
  if (r.op === "notempty") return !empty;
  if (r.op === "true") return !!raw && raw !== "0" && raw !== "false";
  if (r.op === "false") return !raw || raw === "0" || raw === "false";
  if (f.type === "date") {
    if (empty) return r.op === "notinlast" || r.op === "before";
    const v = Number(raw);
    const days = parseFloat(r.value) || 0;
    const ts = (s: string) => { const d = Date.parse(s); return isNaN(d) ? 0 : d / 1000; };
    switch (r.op) {
      case "inlast": return c.now - v <= days * 86400;
      case "notinlast": return c.now - v > days * 86400;
      case "before": return v < ts(r.value);
      case "after": return v > ts(r.value);
    }
    return false;
  }
  const num = typeof raw === "number" ? raw : parseFloat(String(raw));
  const isNum = f.type === "number" || (r.op !== "is" && r.op !== "isnot" && !isNaN(num) && /^(eq|ne|gt|ge|lt|le|between)$/.test(r.op));
  if (isNum && /^(eq|ne|gt|ge|lt|le|between)$/.test(r.op)) {
    if (empty || isNaN(num)) return r.op === "ne";
    const a = parseFloat(r.value), b = parseFloat(r.value2 ?? "");
    switch (r.op) {
      case "eq": return num === a;
      case "ne": return num !== a;
      case "gt": return num > a;
      case "ge": return num >= a;
      case "lt": return num < a;
      case "le": return num <= a;
      case "between": return num >= Math.min(a, b) && num <= Math.max(a, b);
    }
  }
  const s = String(raw ?? "").toLowerCase();
  const v = (r.value ?? "").toLowerCase();
  switch (r.op) {
    case "is": return s === v;
    case "isnot": return s !== v;
    case "contains": return s.includes(v);
    case "notcontains": return !s.includes(v);
    case "starts": return s.startsWith(v);
    case "ends": return s.endsWith(v);
    case "regex": {
      if (!reCache.has(r.value)) { try { reCache.set(r.value, new RegExp(r.value, "i")); } catch { reCache.set(r.value, null); } }
      const re = reCache.get(r.value);
      return !!re && re.test(String(raw ?? ""));
    }
    // a number op on a text field that isn't numeric
    default: return false;
  }
}
export function test(c: Cond, t: Track, ctx: Ctx): boolean {
  if (c.kind === "rule") return testRule(c, t, ctx);
  if (!c.rules.length) return true;
  return c.match === "all" ? c.rules.every((r) => test(r, t, ctx)) : c.rules.some((r) => test(r, t, ctx));
}
export function describe(c: Cond): string {
  if (c.kind === "rule") {
    const f = fieldById(c.field);
    const op = opsFor(c.field).find((o) => o.op === c.op);
    const v = op?.arity === 0 ? "" : op?.arity === 2 ? ` ${c.value}–${c.value2 ?? ""}` : ` ${c.value}`;
    return `${f?.label ?? c.field} ${op?.label ?? c.op}${v}`;
  }
  return c.rules.map((r) => (r.kind === "group" ? `(${describe(r)})` : describe(r))).join(c.match === "all" ? " and " : " or ");
}

// ------------------------------------------------------------------ smart playlists
export function evaluateSmart(sp: SmartPlaylist, tracks: Track[], ctx = buildCtx(tracks)): Track[] {
  let l = tracks.filter((t) => test(sp.cond, t, ctx));
  if (sp.sort === "random") {
    // stable per day so the list doesn't reshuffle on every render
    const seed = Math.floor(Date.now() / 86400000);
    const h = (n: number) => { let x = (n ^ seed) * 2654435761; x ^= x >>> 15; return x >>> 0; };
    l = l.map((t) => [h(t.id), t] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  } else {
    const f = fieldById(sp.sort);
    if (f) {
      l = l.map((t) => [f.get(t, ctx), t] as const).sort((a, b) => cmp(a[0], b[0]) * sp.dir).map((x) => x[1]);
    }
  }
  if (sp.limit > 0) {
    if (sp.limitBy === "tracks") l = l.slice(0, sp.limit);
    else {
      let total = 0;
      const out: Track[] = [];
      for (const t of l) { if (total + t.duration > sp.limit * 60) break; total += t.duration; out.push(t); }
      l = out;
    }
  }
  return l;
}
export function cmp(a: unknown, b: unknown): number {
  const ea = a == null || a === "", eb = b == null || b === "";
  if (ea || eb) return ea === eb ? 0 : ea ? 1 : -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  if (typeof a === "boolean" || typeof b === "boolean") return Number(a) - Number(b);
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" });
}
export function newSmart(name = "New smart playlist"): SmartPlaylist {
  return { id: uid(), name, cond: newGroup(), sort: "artist", dir: 1, limit: 0, limitBy: "tracks" };
}
export function newColorRule(): ColorRule {
  return { id: uid(), name: "New rule", enabled: true, color: "#ff6b6b", style: "bar", cond: newGroup("all", [newRule("format", "is", "MP3")]) };
}

/** First enabled color rule that matches. */
export function colorFor(t: Track, ctx: Ctx, rules: ColorRule[]): ColorRule | null {
  for (const r of rules) if (r.enabled && test(r.cond, t, ctx)) return r;
  return null;
}

// ------------------------------------------------------------------ inbox
const norm = (p: string) => p.replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();
export function inInbox(t: Track, inbox: string[]): boolean {
  if (!inbox.length) return false;
  const p = norm(realPath(t.path));
  return inbox.some((f) => { const n = norm(f); return p.startsWith(n + "\\"); });
}

// ------------------------------------------------------------------ formula language
// Grammar (case-insensitive names):
//   expr   := or
//   or     := and ("or" and)*
//   and    := not ("and" not)*
//   not    := "not" not | cmp
//   cmp    := concat (("="|"=="|"!="|"<>"|"<"|"<="|">"|">=") concat)?
//   concat := add ("&" add)*
//   add    := mul (("+"|"-") mul)*
//   mul    := unary (("*"|"/"|"%") unary)*
//   unary  := "-" unary | primary
//   primary:= number | string | true | false | name | name "(" args ")" | "(" expr ")" | "[" any name "]"
export type Compiled = { ok: true; run: (get: (n: string) => unknown) => unknown; names: string[] } | { ok: false; error: string };

type Tok = { t: "num"; v: number } | { t: "str"; v: string } | { t: "id"; v: string } | { t: "op"; v: string };
function lex(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (/[0-9]/.test(ch) || (ch === "." && /[0-9]/.test(src[i + 1] ?? ""))) {
      let j = i; while (j < src.length && /[0-9.]/.test(src[j])) j++;
      out.push({ t: "num", v: parseFloat(src.slice(i, j)) }); i = j; continue;
    }
    if (ch === '"' || ch === "'") {
      let j = i + 1, s = "";
      while (j < src.length && src[j] !== ch) { if (src[j] === "\\" && j + 1 < src.length) { s += src[j + 1]; j += 2; } else s += src[j++]; }
      if (j >= src.length) throw new Error("Unclosed quote");
      out.push({ t: "str", v: s }); i = j + 1; continue;
    }
    if (ch === "[") {
      const j = src.indexOf("]", i);
      if (j < 0) throw new Error("Unclosed [");
      out.push({ t: "id", v: src.slice(i + 1, j).trim() }); i = j + 1; continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let j = i; while (j < src.length && /[A-Za-z0-9_]/.test(src[j])) j++;
      out.push({ t: "id", v: src.slice(i, j) }); i = j; continue;
    }
    const two = src.slice(i, i + 2);
    if (["==", "!=", "<>", "<=", ">=", "&&", "||"].includes(two)) { out.push({ t: "op", v: two }); i += 2; continue; }
    if ("+-*/%&=<>(),!".includes(ch)) { out.push({ t: "op", v: ch }); i++; continue; }
    throw new Error(`Unexpected “${ch}”`);
  }
  return out;
}

type Node = (get: (n: string) => unknown) => unknown;
const num = (v: unknown) => { if (typeof v === "number") return v; if (typeof v === "boolean") return v ? 1 : 0; const n = parseFloat(String(v ?? "")); return isNaN(n) ? 0 : n; };
const str = (v: unknown) => (v == null ? "" : typeof v === "number" ? String(Math.round(v * 1000) / 1000) : typeof v === "boolean" ? (v ? "Yes" : "No") : String(v));
const truthy = (v: unknown) => !(v == null || v === "" || v === 0 || v === false || v === "0" || v === "false");
const eq = (a: unknown, b: unknown) => (typeof a === "number" || typeof b === "number" ? num(a) === num(b) : str(a).toLowerCase() === str(b).toLowerCase());
const lt = (a: unknown, b: unknown) => (typeof a === "number" && typeof b === "number" ? a < b : !isNaN(parseFloat(str(a))) && !isNaN(parseFloat(str(b))) ? num(a) < num(b) : str(a).localeCompare(str(b)) < 0);

export const FUNCS: Record<string, { args: string; help: string; fn: (a: unknown[]) => unknown; lazy?: boolean }> = {
  if: { args: "cond, then, else", help: "Pick a value", fn: () => null, lazy: true },
  decade: { args: "year", help: "1987 → 1980", fn: ([y]) => (num(y) ? Math.floor(num(y) / 10) * 10 : "") },
  upper: { args: "text", help: "UPPER CASE", fn: ([s]) => str(s).toUpperCase() },
  lower: { args: "text", help: "lower case", fn: ([s]) => str(s).toLowerCase() },
  title: { args: "text", help: "Title Case", fn: ([s]) => str(s).replace(/\b\w/g, (c) => c.toUpperCase()) },
  trim: { args: "text", help: "Remove spaces", fn: ([s]) => str(s).trim() },
  left: { args: "text, n", help: "First n characters", fn: ([s, n]) => str(s).slice(0, num(n)) },
  right: { args: "text, n", help: "Last n characters", fn: ([s, n]) => (num(n) > 0 ? str(s).slice(-num(n)) : "") },
  mid: { args: "text, start, n", help: "Substring (1-based)", fn: ([s, a, n]) => str(s).substr(Math.max(0, num(a) - 1), num(n)) },
  len: { args: "text", help: "Length", fn: ([s]) => str(s).length },
  contains: { args: "text, find", help: "true / false", fn: ([s, f]) => str(s).toLowerCase().includes(str(f).toLowerCase()) },
  startswith: { args: "text, find", help: "true / false", fn: ([s, f]) => str(s).toLowerCase().startsWith(str(f).toLowerCase()) },
  replace: { args: "text, find, with", help: "Replace all", fn: ([s, f, w]) => (str(f) ? str(s).split(str(f)).join(str(w)) : str(s)) },
  pad: { args: "number, width", help: "7 → 07", fn: ([n, w]) => str(n).padStart(num(w) || 2, "0") },
  round: { args: "number, digits", help: "Round", fn: ([n, d]) => { const p = 10 ** num(d); return Math.round(num(n) * p) / p; } },
  floor: { args: "number", help: "Round down", fn: ([n]) => Math.floor(num(n)) },
  ceil: { args: "number", help: "Round up", fn: ([n]) => Math.ceil(num(n)) },
  abs: { args: "number", help: "Absolute value", fn: ([n]) => Math.abs(num(n)) },
  min: { args: "a, b, …", help: "Smallest", fn: (a) => Math.min(...a.map(num)) },
  max: { args: "a, b, …", help: "Largest", fn: (a) => Math.max(...a.map(num)) },
  concat: { args: "a, b, …", help: "Join text", fn: (a) => a.map(str).join("") },
  coalesce: { args: "a, b, …", help: "First non-empty", fn: (a) => a.find((x) => x != null && x !== "") ?? "" },
  isempty: { args: "value", help: "true when blank", fn: ([v]) => v == null || v === "" },
  stars: { args: "rating", help: "4 → ★★★★☆", fn: ([r]) => "★★★★★".slice(0, Math.max(0, Math.min(5, num(r)))) + "☆☆☆☆☆".slice(0, 5 - Math.max(0, Math.min(5, num(r)))) },
  mmss: { args: "seconds", help: "245 → 4:05", fn: ([s]) => fmtTime(num(s)) },
  khz: { args: "hz", help: "44100 → 44.1", fn: ([h]) => Math.round(num(h) / 100) / 10 },
  year: { args: "timestamp", help: "Year of a date field", fn: ([d]) => (num(d) ? new Date(num(d) * 1000).getFullYear() : "") },
  date: { args: "timestamp", help: "Date text", fn: ([d]) => (num(d) ? new Date(num(d) * 1000).toLocaleDateString() : "") },
  daysago: { args: "timestamp", help: "Days since a date", fn: ([d]) => (num(d) ? Math.floor((Date.now() / 1000 - num(d)) / 86400) : "") },
  firstword: { args: "text", help: "First word", fn: ([s]) => str(s).trim().split(/\s+/)[0] ?? "" },
  initial: { args: "text", help: "First letter (ignores “The”)", fn: ([s]) => { const x = str(s).replace(/^the\s+/i, "").trim(); const c = x.charAt(0).toUpperCase(); return /[A-Z]/.test(c) ? c : x ? "#" : ""; } },
  range: { args: "number, size", help: "128 by 50 → 100-149", fn: ([n, w]) => { const s = num(w) || 10; const b = Math.floor(num(n) / s) * s; return `${b}-${b + s - 1}`; } },
};

function parse(toks: Tok[]): { node: Node; names: string[] } {
  let p = 0;
  const names = new Set<string>();
  const peek = () => toks[p];
  const isOp = (v: string) => { const t = toks[p]; return !!t && t.t === "op" && t.v === v; };
  const isKw = (v: string) => { const t = toks[p]; return !!t && t.t === "id" && t.v.toLowerCase() === v; };
  const expect = (v: string) => { if (!isOp(v)) throw new Error(`Expected “${v}”`); p++; };

  const or = (): Node => {
    let l = and();
    while (isKw("or") || isOp("||")) { p++; const a = l, b = and(); l = (g) => truthy(a(g)) || truthy(b(g)); }
    return l;
  };
  const and = (): Node => {
    let l = not();
    while (isKw("and") || isOp("&&")) { p++; const a = l, b = not(); l = (g) => truthy(a(g)) && truthy(b(g)); }
    return l;
  };
  const not = (): Node => {
    if (isKw("not") || isOp("!")) { p++; const a = not(); return (g) => !truthy(a(g)); }
    return compare();
  };
  const compare = (): Node => {
    const l = concat();
    const t = peek();
    if (t && t.t === "op" && ["=", "==", "!=", "<>", "<", "<=", ">", ">="].includes(t.v)) {
      p++;
      const r = concat();
      switch (t.v) {
        case "=": case "==": return (g) => eq(l(g), r(g));
        case "!=": case "<>": return (g) => !eq(l(g), r(g));
        case "<": return (g) => lt(l(g), r(g));
        case ">": return (g) => lt(r(g), l(g));
        case "<=": return (g) => !lt(r(g), l(g));
        case ">=": return (g) => !lt(l(g), r(g));
      }
    }
    return l;
  };
  const concat = (): Node => {
    let l = add();
    while (isOp("&")) { p++; const a = l, b = add(); l = (g) => str(a(g)) + str(b(g)); }
    return l;
  };
  const add = (): Node => {
    let l = mul();
    while (isOp("+") || isOp("-")) {
      const o = (toks[p++] as { v: string }).v; const a = l, b = mul();
      l = o === "+" ? (g) => { const x = a(g), y = b(g); return typeof x === "string" && isNaN(parseFloat(x)) || typeof y === "string" && isNaN(parseFloat(y)) ? str(x) + str(y) : num(x) + num(y); } : (g) => num(a(g)) - num(b(g));
    }
    return l;
  };
  const mul = (): Node => {
    let l = unary();
    while (isOp("*") || isOp("/") || isOp("%")) {
      const o = (toks[p++] as { v: string }).v; const a = l, b = unary();
      l = o === "*" ? (g) => num(a(g)) * num(b(g)) : o === "/" ? (g) => { const d = num(b(g)); return d ? num(a(g)) / d : 0; } : (g) => { const d = num(b(g)); return d ? num(a(g)) % d : 0; };
    }
    return l;
  };
  const unary = (): Node => {
    if (isOp("-")) { p++; const a = unary(); return (g) => -num(a(g)); }
    return primary();
  };
  const primary = (): Node => {
    const t = toks[p++];
    if (!t) throw new Error("Formula ends too early");
    if (t.t === "num") return () => t.v;
    if (t.t === "str") return () => t.v;
    if (t.t === "op" && t.v === "(") { const e = or(); expect(")"); return e; }
    if (t.t === "id") {
      const low = t.v.toLowerCase();
      if (low === "true") return () => true;
      if (low === "false") return () => false;
      if (isOp("(")) {
        p++;
        const args: Node[] = [];
        if (!isOp(")")) { do { args.push(or()); } while (isOp(",") && ++p); }
        expect(")");
        const f = FUNCS[low];
        if (!f) throw new Error(`Unknown function “${t.v}”`);
        if (low === "if") {
          if (args.length < 2) throw new Error("if() needs a condition and a value");
          const [c, a, b] = args;
          return (g) => (truthy(c(g)) ? a(g) : b ? b(g) : "");
        }
        return (g) => f.fn(args.map((a) => a(g)));
      }
      names.add(t.v);
      return (g) => g(t.v);
    }
    throw new Error(`Unexpected “${(t as { v: unknown }).v}”`);
  };
  const node = or();
  if (p < toks.length) throw new Error(`Unexpected “${(toks[p] as { v: unknown }).v}”`);
  return { node, names: [...names] };
}

export function compile(src: string): Compiled {
  try {
    if (!src.trim()) return { ok: false, error: "Empty formula" };
    const { node, names } = parse(lex(src));
    return { ok: true, run: node, names };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
const compiledCache = new Map<string, Compiled>();
function compileCached(src: string): Compiled {
  let c = compiledCache.get(src);
  if (!c) { c = compile(src); compiledCache.set(src, c); }
  return c;
}
/** Evaluate an ad-hoc formula against a track (used by previews and the organize pattern). */
export function evalFormula(src: string, t: Track, ctx: Ctx): { value: unknown; error?: string } {
  const c = compileCached(src);
  if (!c.ok) return { value: null, error: c.error };
  try { return { value: c.run((n) => lookupName(n, t, ctx)) }; } catch (e) { return { value: null, error: e instanceof Error ? e.message : String(e) }; }
}
export const formulaText = str;

// ------------------------------------------------------------------ organize patterns
const BAD = /[<>:"/\\|?*\u0000-\u001f]/g;
export function sanitize(s: string): string {
  let x = s.replace(BAD, (c) => (c === ":" ? " -" : c === "/" || c === "\\" ? "-" : c === '"' ? "'" : c === "?" || c === "*" ? "" : "_"))
    .replace(/\s+/g, " ").trim().replace(/[. ]+$/, "");
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(x)) x = "_" + x;
  return x.slice(0, 120) || "_";
}
/**
 * Expand a pattern like `{albumartist}\{year} - {album}\{track:2} {title}` into a relative path
 * (without extension). Tokens: any field id, `v:Virtual Name`, `track:2` (zero-pad), `disc:-`
 * (disc number + "-" only for multi-disc albums), `ext`. Text in [square brackets] is dropped
 * when every token inside it is empty.
 */
export function expandPattern(pattern: string, t: Track, ctx: Ctx): string {
  const token = (raw: string): string => {
    const [name, arg] = raw.split(":");
    const n = name.trim().toLowerCase();
    let v: unknown;
    if (n === "albumartist") v = t.albumArtist || t.artist || "Unknown Artist";
    else if (n === "artist") v = t.artist || "Unknown Artist";
    else if (n === "album") v = t.album || "Unknown Album";
    else if (n === "track") { const x = t.trackNo ?? 0; return x ? String(x).padStart(parseInt(arg ?? "2") || 2, "0") : ""; }
    else if (n === "disc") {
      if (arg === "-") return hasMultiDisc(t, ctx) && t.discNo ? `${t.discNo}-` : "";
      return t.discNo ? String(t.discNo) : "";
    }
    else if (n === "ext") v = extOf(t.path);
    else if (n === "artistinitial") v = FUNCS.initial.fn([t.albumArtist || t.artist]);
    else if (raw.trim().startsWith("v:")) v = fieldValue("v:" + raw.trim().slice(2).trim(), t, ctx);
    else {
      const f = BASE_FIELDS.find((f) => f.id.toLowerCase() === n);
      v = f ? f.get(t, ctx) : "";
      if (f && f.type === "bool") v = v ? f.label : "";
    }
    const s = str(v);
    return s ? sanitize(s) : "";
  };
  // optional [ … ] sections
  let p = pattern.replace(/\[([^\]]*)\]/g, (_, inner: string) => {
    let any = false;
    const out = inner.replace(/\{([^}]+)\}/g, (_m: string, k: string) => { const v = token(k); if (v) any = true; return v; });
    return any ? out : "";
  });
  p = p.replace(/\{([^}]+)\}/g, (_m, k: string) => token(k));
  return p.split(/[\\/]+/).map((seg) => sanitize(seg)).filter((s) => s && s !== "_").join("\\");
}
function hasMultiDisc(t: Track, ctx: Ctx): boolean {
  const a = ctx.albums.get(albumKey(t)) as unknown as { discs?: Map<number, number> } | undefined;
  return !!a?.discs && a.discs.size > 1;
}
