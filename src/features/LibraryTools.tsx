// Library Tools: auto-tagging, batch organize, duplicates, missing files, bulk convert, CUE split /
// generate, virtual tags and color rules — plus the Inbox staging area shown in the Library.
import { open, save } from "@tauri-apps/plugin-dialog";
import { listen } from "@tauri-apps/api/event";
import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { api, ConvertOpts, ConvertProgress, fmtTime, MoveResult, TagMatch, TagPatch, Track } from "../api";
import { Icon, Panel, Segmented, Toggle } from "../controls";
import { setState, toast, useStore } from "../store";
import {
  buildCtx, Ctx, DEFAULT_PATTERN, expandPattern, extOf, fileName, folderOf, inInbox, isHires, isLossless, setPrefs, usePrefs,
} from "../rules";
import { ColorRulesEditor, VirtualTagsEditor } from "./RuleEditor";
import { searchLrclib } from "../lyrics";
import { playItems } from "../player";
import { trackToItem } from "../api";
import { sortTracks, TrackTable } from "./Library";

type ToolTab = "autotag" | "organize" | "dupes" | "missing" | "convert" | "cue" | "vtags" | "colors";
type Scope = "selected" | "inbox" | "library";
let tabMem: ToolTab = "autotag";
let scopeMem: Scope | null = null;

const real = (p: string) => p.split("?")[0];
const isVirtual = (t: Track) => t.path.includes("?");
const normDir = (p: string) => p.replace(/\//g, "\\").replace(/\\+$/, "");

function useScope(): [Scope, (s: Scope) => void, Track[]] {
  const tracks = useStore((s) => s.tracks);
  const selection = useStore((s) => s.selection);
  const inbox = usePrefs((p) => p.inboxFolders);
  const [scope, setScopeRaw] = useState<Scope>(scopeMem ?? (selection.length ? "selected" : "library"));
  const setScope = (s: Scope) => { scopeMem = s; setScopeRaw(s); };
  const list = useMemo(() => {
    if (scope === "selected") { const ids = new Set(selection); return tracks.filter((t) => ids.has(t.id)); }
    if (scope === "inbox") return tracks.filter((t) => inInbox(t, inbox));
    return tracks;
  }, [scope, tracks, selection, inbox]);
  return [scope, setScope, list];
}

function ScopePicker({ scope, setScope, count }: { scope: Scope; setScope: (s: Scope) => void; count: number }) {
  const sel = useStore((s) => s.selection.length);
  const inbox = usePrefs((p) => p.inboxFolders.length);
  return (
    <div className="scope-picker">
      <span className="muted">Work on</span>
      <Segmented value={scope} onChange={setScope} options={[
        { value: "selected", label: `Selected (${sel})` },
        ...(inbox ? [{ value: "inbox" as Scope, label: "Inbox" }] : []),
        { value: "library", label: "Whole library" },
      ]} />
      <span className="muted small">{count} tracks</span>
    </div>
  );
}

export function LibraryTools() {
  const [tab, setTabRaw] = useState<ToolTab>(tabMem);
  const setTab = (t: ToolTab) => { tabMem = t; setTabRaw(t); };
  const [scope, setScope, list] = useScope();
  const scoped = !["vtags", "colors", "missing"].includes(tab);
  return (
    <div className="view tools-view">
      <div className="toolbar">
        <h2 className="view-title"><Icon name="tools" size={20} /> Library Tools</h2>
        <Segmented value={tab} onChange={setTab} options={[
          { value: "autotag", label: "Auto-Tag" }, { value: "organize", label: "Organize" }, { value: "dupes", label: "Duplicates" },
          { value: "missing", label: "Missing files" }, { value: "convert", label: "Convert" }, { value: "cue", label: "CUE" },
          { value: "vtags", label: "Virtual tags" }, { value: "colors", label: "Color rules" },
        ]} />
      </div>
      {scoped && <ScopePicker scope={scope} setScope={setScope} count={list.length} />}
      {tab === "autotag" && <AutoTag tracks={list} />}
      {tab === "organize" && <Organize tracks={list} />}
      {tab === "dupes" && <Duplicates tracks={list} />}
      {tab === "missing" && <Missing />}
      {tab === "convert" && <Converter tracks={list} title="Convert audio files" />}
      {tab === "cue" && <CueTools tracks={list} />}
      {tab === "vtags" && <VirtualTagsEditor />}
      {tab === "colors" && <ColorRulesEditor />}
    </div>
  );
}

// ================================================================== Auto-Tag
const TAG_FIELDS: [keyof TagPatch, string][] = [
  ["title", "Title"], ["artist", "Artist"], ["album", "Album"], ["albumArtist", "Album artist"], ["year", "Year"],
  ["trackNo", "Track"], ["discNo", "Disc"], ["genre", "Genre"],
];
/** "01 - Artist - Title.flac" → best guess when tags are empty. */
function guessFromName(t: Track): { artist: string; title: string } {
  const base = fileName(t.path).replace(/\.[^.]+$/, "").replace(/_/g, " ");
  const parts = base.split(/\s+[-–]\s+/).map((s) => s.trim()).filter(Boolean);
  const clean = parts.filter((p, i) => !(i === 0 && /^\d{1,3}\.?$/.test(p))).map((p) => p.replace(/^\d{1,3}[.\s]+/, ""));
  if (clean.length >= 2) return { artist: clean[0], title: clean.slice(1).join(" - ") };
  return { artist: "", title: clean[0] ?? base };
}
const incomplete = (t: Track) => !t.title || !t.artist || !t.album || !t.year || !t.trackNo || !t.genre || !t.hasCover;
function current(t: Track, k: keyof TagPatch): string {
  const v = (t as unknown as Record<string, unknown>)[k];
  return v == null || v === 0 ? "" : String(v);
}

// ---- matching: our own confidence, not MusicBrainz's search score
const normTxt = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "")
  .replace(/\s*[([][^)\]]*(feat|ft\.|with |remaster|live|explicit|clean|radio edit|album version|bonus|mono|stereo|version|edit)[^)\]]*[)\]]/g, "")
  .replace(/\s+(feat\.?|ft\.?|featuring)\s.*$/, "").replace(/&/g, " and ").replace(/^the\s+/, "").replace(/[^a-z0-9]+/g, " ").trim();
function sim(a: string, b: string): number {
  const x = normTxt(a), y = normTxt(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const A = x.split(" "), B = y.split(" ");
  const pool = [...B];
  let hit = 0;
  for (const w of A) { const i = pool.indexOf(w); if (i >= 0) { hit++; pool.splice(i, 1); } }
  const dice = (2 * hit) / (A.length + B.length);
  const contain = hit / Math.min(A.length, B.length);
  return Math.max(dice, contain * 0.85);
}
const artistSim = (a: string, m: TagMatch) => Math.max(sim(a, m.artist), sim(a, m.albumArtist) * 0.95, ...m.artist.split(/\s*(?:,|&| x | feat\.? | and )\s*/i).map((p) => sim(a, p) * 0.9));
interface Cand { m: TagMatch; conf: number }
function scoreCand(m: TagMatch, artist: string, title: string, duration: number, album: string): number {
  const ts = sim(title, m.title);
  if (ts < 0.5) return 0;
  const as = artist ? artistSim(artist, m) : 0.6;
  if (artist && as < 0.4) return 0;
  let ds = 0.6;
  if (duration > 0 && m.duration > 0) {
    const d = Math.abs(duration - m.duration);
    if (d > Math.max(8, duration * 0.04)) return 0;
    ds = d <= 2 ? 1 : d <= 5 ? 0.85 : 0.6;
  }
  const albumBonus = album && sim(album, m.album) >= 0.6 ? 6 : 0;
  const typePenalty = /live|compilation|soundtrack|remix|dj-mix/i.test(m.releaseType) ? 6 : 0;
  return Math.max(0, Math.min(100, Math.round(100 * (0.45 * ts + 0.3 * as + 0.25 * ds)) + albumBonus - typePenalty));
}

interface Proposal { t: Track; cands: Cand[]; pick: number; patch: TagPatch; changes: [string, string, string][]; accept: boolean; note: string; fromName: boolean; group: string }
interface AutoTagJob {
  mode: "missing" | "overwrite"; onlyIncomplete: boolean; want: { tags: boolean; cover: boolean; lyrics: boolean; photo: boolean };
  props: Proposal[]; busy: { done: number; total: number; what: string; phase: "find" | "apply" } | null; stop: boolean;
}
let job: AutoTagJob = { mode: "missing", onlyIncomplete: true, want: { tags: true, cover: true, lyrics: false, photo: false }, props: [], busy: null, stop: false };
const jobSubs = new Set<() => void>();
function setJob(p: Partial<AutoTagJob>) { job = { ...job, ...p }; jobSubs.forEach((f) => f()); }
const useJob = () => useSyncExternalStore((l) => { jobSubs.add(l); return () => jobSubs.delete(l); }, () => job);

function buildPatch(p: Proposal, mode: AutoTagJob["mode"]): Proposal {
  const t = p.t;
  const m = p.cands[p.pick]?.m ?? null;
  const patch: TagPatch = {};
  const changes: [string, string, string][] = [];
  if (m) {
    const prop: Record<string, string> = {
      title: m.title, artist: m.artist, album: m.album, albumArtist: m.albumArtist,
      year: m.year ? String(m.year) : "", trackNo: m.trackNo ? String(m.trackNo) : "", discNo: m.discNo ? String(m.discNo) : "", genre: m.genre,
    };
    for (const [k, label] of TAG_FIELDS) {
      const nv = prop[k as string];
      const cv = k === "title" && p.fromName ? "" : current(t, k);
      if (!nv) continue;
      if (mode === "missing" ? !cv : cv !== nv) { patch[k] = nv; changes.push([label, cv, nv]); }
    }
  } else if (p.fromName) {
    const g = guessFromName(t);
    if (g.title && g.title !== t.title) { patch.title = g.title; changes.push(["Title", t.title, g.title]); }
    if (!t.artist && g.artist) { patch.artist = g.artist; changes.push(["Artist", "", g.artist]); }
  }
  const c = p.cands[p.pick];
  const need = p.fromName ? 90 : 85;
  return {
    ...p, patch, changes,
    accept: c ? c.conf >= need && changes.length > 0 : false,
    note: c ? `${c.conf}% match · ${m!.releaseType || "release"}` : p.cands.length ? "no confident match" : "not found",
  };
}

/** Make every track of one album agree on the same release (the one most of them matched). */
function settleAlbums(props: Proposal[], mode: AutoTagJob["mode"]): Proposal[] {
  const groups = new Map<string, number[]>();
  props.forEach((p, i) => { if (!groups.has(p.group)) groups.set(p.group, []); groups.get(p.group)!.push(i); });
  const out = [...props];
  for (const idx of groups.values()) {
    if (idx.length < 2) continue;
    const votes = new Map<string, number>();
    for (const i of idx) {
      const best = out[i].cands[0]?.conf ?? 0;
      const seen = new Set<string>();
      for (const c of out[i].cands) {
        if (c.conf < best - 15 || seen.has(c.m.releaseId)) continue;
        seen.add(c.m.releaseId);
        votes.set(c.m.releaseId, (votes.get(c.m.releaseId) ?? 0) + c.conf);
      }
    }
    const top = [...votes.entries()].sort((a, b) => b[1] - a[1])[0];
    if (!top) continue;
    for (const i of idx) {
      const k = out[i].cands.findIndex((c) => c.m.releaseId === top[0] && c.conf >= (out[i].cands[0]?.conf ?? 0) - 15);
      if (k >= 0 && k !== out[i].pick) out[i] = buildPatch({ ...out[i], pick: k }, mode);
    }
  }
  return out;
}

async function runFind(todo: Track[]) {
  setJob({ stop: false, props: [] });
  const out: Proposal[] = [];
  for (let i = 0; i < todo.length && !job.stop; i++) {
    const t = todo[i];
    setJob({ busy: { done: i, total: todo.length, what: `${t.artist || "?"} — ${t.title || fileName(t.path)}`, phase: "find" } });
    // untagged files: the scanner uses the file name as the title, so read "Artist - Title" from it
    const stem = fileName(t.path).replace(/\.[^.]+$/, "");
    const g = !t.title || !t.artist || t.title === stem ? guessFromName(t) : null;
    const fromName = !!g && (!t.title || t.title === stem);
    const artist = t.artist || g?.artist || "";
    const title = fromName ? g!.title : t.title;
    let matches: TagMatch[] = [];
    try { matches = title ? await api.tagLookup(artist, title, t.album) : []; } catch { /* offline */ }
    const cands = matches.map((m) => ({ m, conf: scoreCand(m, artist, title, t.duration, t.album) })).filter((c) => c.conf > 0).sort((a, b) => b.conf - a.conf);
    const group = t.album ? `${(t.albumArtist || t.artist).toLowerCase()}|${t.album.toLowerCase()}` : `dir|${folderOf(t.path).toLowerCase()}`;
    out.push(buildPatch({ t, cands, pick: 0, patch: {}, changes: [], accept: false, note: "", fromName, group }, job.mode));
    setJob({ props: [...out] });
  }
  setJob({ props: settleAlbums(out, job.mode), busy: null });
}

async function runApply() {
  setJob({ stop: false });
  const { want, mode } = job;
  const chosen = job.props.filter((p) => p.accept);
  const covers = new Map<string, string | null>();
  const photos = new Set<string>();
  let tagged = 0, art = 0, lyr = 0, pics = 0;
  for (let i = 0; i < chosen.length && !job.stop; i++) {
    const p = chosen[i];
    const t = p.t;
    const m = p.cands[p.pick]?.m;
    setJob({ busy: { done: i, total: chosen.length, what: t.title || fileName(t.path), phase: "apply" } });
    try {
      if (want.tags && Object.keys(p.patch).length && !isVirtual(t)) { await api.writeTags([t.path], p.patch); tagged++; }
      if (want.cover && m && (!t.hasCover || mode === "overwrite") && !isVirtual(t)) {
        const k = m.releaseId;
        if (!covers.has(k)) covers.set(k, await api.coverLookup(k, m.albumArtist || m.artist, m.album).catch(() => null));
        const c = covers.get(k);
        if (c) { await api.setCoverData([t.path], c); art++; }
      }
      if (want.lyrics && !isVirtual(t)) {
        const has = await api.getLyrics(t.path).catch(() => null);
        if (!has) {
          const title = p.patch.title ?? t.title, artist = p.patch.artist ?? t.artist;
          const c = await searchLrclib({ key: t.path, title, artist, album: p.patch.album ?? t.album, duration: t.duration, path: t.path, source: "local" }).catch(() => []);
          // only lyrics whose length matches the song
          const fit = c.filter((x) => !t.duration || !x.duration || Math.abs(x.duration - t.duration) <= 4);
          const best = fit.find((x) => x.synced && x.lrc) ?? fit.find((x) => x.lrc);
          if (best) { await api.saveLyrics(t.path, best.lrc); lyr++; }
        }
      }
      if (want.photo) {
        const artist = p.patch.albumArtist ?? (t.albumArtist || p.patch.artist || t.artist);
        const dir = folderOf(t.path);
        const dest = `${dir}\\artist.jpg`;
        if (artist && !photos.has(dir)) {
          photos.add(dir);
          const [exists] = await api.fsExists([dest]);
          if (!exists) {
            const bio = await api.artistBio(artist).catch(() => null);
            if (bio?.image) { await api.saveDataFile(dest, bio.image); pics++; }
          }
        }
      }
    } catch (e) {
      toast(`${fileName(t.path)}: ${e}`);
    }
  }
  setJob({ busy: null, props: [] });
  toast(`Auto-tag finished: tags on ${tagged} files · ${art} covers · ${lyr} lyrics · ${pics} artist photos`);
}

/** Background work from Library Tools, for the activity pill shown on other pages. */
export function useToolActivity(): { label: string; pct: number } | null {
  const j = useJob();
  const c = useConvert();
  if (j.busy) return { label: `${j.busy.phase === "find" ? "Auto-tag: finding" : "Auto-tag: writing"} ${j.busy.done}/${j.busy.total}`, pct: j.busy.done / Math.max(1, j.busy.total) };
  if (c && !c.finished) return { label: `Converting ${c.done}/${c.total}`, pct: c.done / Math.max(1, c.total) };
  return null;
}

function AutoTag({ tracks }: { tracks: Track[] }) {
  const j = useJob();
  const { mode, onlyIncomplete, want, props, busy } = j;
  const todo = useMemo(() => tracks.filter((t) => !onlyIncomplete || incomplete(t)), [tracks, onlyIncomplete]);
  const setProps = (p: Proposal[]) => setJob({ props: p });
  const accepted = props.filter((p) => p.accept).length;
  return (
    <>
      <Panel title="Auto-tag from MusicBrainz" actions={busy ? <button className="btn danger" onClick={() => setJob({ stop: true })}>Stop</button> : <>
        <button className="btn primary" onClick={() => runFind(todo)} disabled={!todo.length}><Icon name="search" size={14} /> Find tags for {todo.length} tracks</button>
        {accepted > 0 && <button className="btn primary" onClick={runApply}><Icon name="check" size={14} /> Apply {accepted}</button>}
      </>}>
        <div className="tool-opts">
          <Segmented value={mode} onChange={(v) => setJob({ mode: v, props: props.map((p) => buildPatch(p, v)) })} options={[{ value: "missing", label: "Fill missing only" }, { value: "overwrite", label: "Correct everything" }]} />
          <Toggle on={onlyIncomplete} onChange={(v) => setJob({ onlyIncomplete: v })} label="Only tracks with missing info" />
        </div>
        <div className="tool-opts">
          <Toggle on={want.tags} onChange={(v) => setJob({ want: { ...want, tags: v } })} label="Tags" />
          <Toggle on={want.cover} onChange={(v) => setJob({ want: { ...want, cover: v } })} label="Album art" />
          <Toggle on={want.lyrics} onChange={(v) => setJob({ want: { ...want, lyrics: v } })} label="Lyrics (.lrc from LRCLIB)" />
          <Toggle on={want.photo} onChange={(v) => setJob({ want: { ...want, photo: v } })} label="Artist photo (artist.jpg)" />
        </div>
        <p className="muted small">Each song is checked against MusicBrainz by title, artist and length (about one per second), and tracks of the same album are kept on the same release. Only confident matches (85%+) are ticked; pick another release from the list if one is wrong. It keeps running while you use other pages. Nothing is written until you press Apply.</p>
        {busy && <Progress done={busy.done} total={busy.total} label={busy.what} />}
      </Panel>
      {props.length > 0 && (
        <Panel title={`Results · ${props.filter((p) => p.cands.length).length}/${props.length} matched · ${accepted} ticked`} actions={<>
          <button className="btn small" onClick={() => setProps(props.map((p) => ({ ...p, accept: p.changes.length > 0 })))}>All</button>
          <button className="btn small" onClick={() => setProps(props.map((p) => ({ ...p, accept: false })))}>None</button>
          <button className="btn small" onClick={() => setProps(props.map((p) => ({ ...p, accept: (p.cands[p.pick]?.conf ?? 0) >= 85 && p.changes.length > 0 })))}>Confident only</button>
        </>}>
          <div className="tool-list">
            {props.map((p, i) => (
              <div key={p.t.id} className={`tl-row ${p.cands.length ? "" : "dim"}`}>
                <input type="checkbox" checked={p.accept} onChange={(e) => setProps(props.map((x, k) => (k === i ? { ...x, accept: e.target.checked } : x)))} />
                <div className="tl-main">
                  <div className="tl-title">{p.t.artist || "?"} — {p.t.title || fileName(p.t.path)} <span className={`muted small ${(p.cands[p.pick]?.conf ?? 0) >= 85 ? "" : "warn-text"}`}>{p.note}</span></div>
                  {p.cands.length > 1 && (
                    <select className="btn small tl-pick" value={p.pick} onChange={(e) => setProps(props.map((x, k) => (k === i ? buildPatch({ ...x, pick: +e.target.value }, mode) : x)))}>
                      {p.cands.map((c, k) => <option key={k} value={k}>{c.m.album || "(no album)"} · {c.m.year ?? "—"} · {c.m.releaseType || "release"} · {c.m.artist} · {c.conf}%</option>)}
                    </select>
                  )}
                  <div className="tl-changes">
                    {p.changes.length ? p.changes.map(([f, a, b]) => <span key={f}><b>{f}</b> {a ? <s>{a}</s> : <i className="muted">empty</i>} → {b}</span>) : <span className="muted">no tag changes</span>}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </Panel>
      )}
    </>
  );
}

// ---- conversions run in the background too
let convProg: ConvertProgress | null = null;
let convImport = false;
const convSubs = new Set<() => void>();
let convListening = false;
function listenConvert() {
  if (convListening) return;
  convListening = true;
  listen<ConvertProgress>("convert-progress", (e) => {
    convProg = e.payload;
    convSubs.forEach((f) => f());
    if (e.payload.finished) {
      toast(`Converted ${e.payload.ok} · skipped ${e.payload.skipped} · failed ${e.payload.failed}`);
      if (convImport && e.payload.outputs.length) api.importPaths(e.payload.outputs).catch(() => {});
    }
  });
}
function useConvert() {
  listenConvert();
  return useSyncExternalStore((l) => { convSubs.add(l); return () => convSubs.delete(l); }, () => convProg);
}

function Progress({ done, total, label }: { done: number; total: number; label?: string }) {
  return (
    <div className="progress-line">
      <span>{done}/{total} {label ? `· ${label}` : ""}</span>
      <div className="bar"><div style={{ width: `${(done / Math.max(1, total)) * 100}%` }} /></div>
    </div>
  );
}

// ================================================================== Organize
const TOKENS = ["{albumartist}", "{artist}", "{album}", "{year}", "{track:2}", "{disc:-}", "{title}", "{genre}", "{format}", "{decade}", "{artistinitial}"];
export function planMoves(list: Track[], pattern: string, rootFor: (t: Track) => string | null, ctx: Ctx) {
  const plan: { t: Track; from: string; to: string; problem?: string }[] = [];
  const seen = new Map<string, number>();
  for (const t of list) {
    if (isVirtual(t)) continue;
    const root = rootFor(t);
    const from = t.path;
    if (!root) { plan.push({ t, from, to: "", problem: "not inside a library folder" }); continue; }
    const rel = expandPattern(pattern, t, ctx);
    const to = `${normDir(root)}\\${rel}.${extOf(t.path)}`;
    const k = to.toLowerCase();
    seen.set(k, (seen.get(k) ?? 0) + 1);
    plan.push({ t, from, to });
  }
  for (const p of plan) if (p.to && (seen.get(p.to.toLowerCase()) ?? 0) > 1) p.problem = "same name as another file";
  return plan;
}

function useFolders() {
  const [folders, setFolders] = useState<string[]>([]);
  useEffect(() => { api.libraryFolders().then(setFolders).catch(() => {}); }, []);
  return folders;
}
function rootOf(t: Track, roots: string[]): string | null {
  const p = real(t.path).toLowerCase();
  return [...roots].sort((a, b) => b.length - a.length).find((r) => p.startsWith(normDir(r).toLowerCase() + "\\")) ?? null;
}

function PatternInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const vts = usePrefs((p) => p.virtualTags);
  return (
    <div className="pattern">
      <input value={value} onChange={(e) => onChange(e.target.value)} spellCheck={false} aria-label="Folder and file name pattern" />
      <div className="pattern-tokens">
        {[...TOKENS, ...vts.map((v) => `{v:${v.name}}`)].map((t) => <button key={t} className="chip" onClick={() => onChange(value + t)}>{t}</button>)}
        <button className="chip" onClick={() => onChange(value + "\\")}>\ folder</button>
        <button className="chip" onClick={() => onChange(DEFAULT_PATTERN)}>Reset</button>
      </div>
      <p className="muted small">Use <code>\</code> for folders. Text in <code>[ ]</code> disappears when its tags are empty, e.g. <code>[{"{year}"} - ]{"{album}"}</code>.</p>
    </div>
  );
}

function Organize({ tracks }: { tracks: Track[] }) {
  const pattern = usePrefs((p) => p.organizePattern);
  const vts = usePrefs((p) => p.virtualTags);
  const all = useStore((s) => s.tracks);
  const folders = useFolders();
  const [target, setTarget] = useState<string>("");
  const ctx = useMemo(() => buildCtx(all), [all, vts]);
  const plan = useMemo(() => planMoves(tracks, pattern, (t) => target || rootOf(t, folders), ctx), [tracks, pattern, target, folders, ctx]);
  const moves = plan.filter((p) => !p.problem && p.to && p.to !== p.from);
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<MoveResult[] | null>(null);
  const [undo, setUndo] = useState<{ from: string; to: string }[]>([]);
  useEffect(() => { api.getSetting("organizeUndo").then((v) => setUndo(v ? JSON.parse(v) : [])).catch(() => {}); }, []);

  const run = async (m: { from: string; to: string }[], isUndo = false) => {
    if (!m.length) return;
    if (!isUndo && !confirm(`Rename / move ${m.length} files on disk?\nThe library, playlists, lyrics files and folder art move with them. You can undo this once.`)) return;
    setBusy(true);
    try {
      const r = await api.organizeFiles(m);
      setLast(r.filter((x) => !x.ok));
      const okd = r.filter((x) => x.ok).map((x) => ({ from: x.to, to: x.from }));
      const u = isUndo ? [] : okd;
      setUndo(u);
      await api.setSetting("organizeUndo", JSON.stringify(u));
      toast(`${isUndo ? "Undid" : "Moved"} ${r.filter((x) => x.ok).length} files${r.some((x) => !x.ok) ? `, ${r.filter((x) => !x.ok).length} failed` : ""}`);
    } catch (e) { toast(String(e)); }
    setBusy(false);
  };
  const rel = (p: string, t: Track) => { const r = target || rootOf(t, folders); return r && p.toLowerCase().startsWith(normDir(r).toLowerCase()) ? p.slice(normDir(r).length + 1) : p; };
  return (
    <>
      <Panel title="Rename & organize files" actions={<>
        {undo.length > 0 && <button className="btn" disabled={busy} onClick={() => run(undo, true)}>Undo last ({undo.length})</button>}
        <button className="btn primary" disabled={busy || !moves.length} onClick={() => run(moves.map((m) => ({ from: m.from, to: m.to })))}>{busy ? "Moving…" : `Move ${moves.length} files`}</button>
      </>}>
        <PatternInput value={pattern} onChange={(v) => setPrefs({ organizePattern: v })} />
        <div className="tool-opts">
          <span className="muted">Destination</span>
          <select className="btn" value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="">Each file's own library folder</option>
            {folders.map((f) => <option key={f} value={f}>{f}</option>)}
          </select>
          <button className="btn small" onClick={async () => { const d = await open({ directory: true, title: "Organize into folder" }); if (typeof d === "string") setTarget(d); }}>Other folder…</button>
        </div>
        {last && last.length > 0 && <div className="tool-errors">{last.slice(0, 20).map((r) => <div key={r.from}>{fileName(r.from)}: {r.error}</div>)}</div>}
      </Panel>
      <Panel title={`Preview · ${moves.length} to move · ${plan.length - moves.length} unchanged or skipped`}>
        <div className="tool-list">
          {plan.slice(0, 400).map((p) => (
            <div key={p.t.id} className={`tl-row ${p.problem ? "warn" : p.to === p.from ? "dim" : ""}`}>
              <div className="tl-main">
                <div className="tl-from" title={p.from}>{rel(real(p.from), p.t)}</div>
                <div className="tl-to">{p.problem ? <span className="danger-text">{p.problem}</span> : p.to === p.from ? <span className="muted">already in place</span> : <>→ {rel(p.to, p.t)}</>}</div>
              </div>
            </div>
          ))}
          {plan.length > 400 && <p className="muted">…and {plan.length - 400} more</p>}
        </div>
      </Panel>
    </>
  );
}

// ================================================================== Duplicates
const normText = (s: string) => s.toLowerCase()
  .replace(/\s*[([][^)\]]*(remaster|version|edit|mono|stereo|explicit|clean|bonus)[^)\]]*[)\]]/g, "")
  .replace(/\s*[([]?\s*(feat|ft)\.?\s.*$/g, "")
  .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
function quality(t: Track) {
  return (isLossless(t) ? 1e9 : 0) + (isHires(t) ? 1e8 : 0) + t.bitDepth * 1e6 + t.sampleRate + t.bitrate * 10 + t.rating * 1e5 + t.playCount;
}
function Duplicates({ tracks }: { tracks: Track[] }) {
  const [mode, setMode] = useState<"song" | "exact">("song");
  const groups = useMemo(() => {
    const m = new Map<string, Track[]>();
    for (const t of tracks) {
      const k = mode === "exact" ? `${t.fileSize}|${Math.round(t.duration)}|${t.codec}` : `${normText(t.artist.split(/[,&;]| x | feat/i)[0])}|${normText(t.title)}`;
      if (mode === "song" && !normText(t.title)) continue;
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(t);
    }
    const out: Track[][] = [];
    for (const g of m.values()) {
      if (g.length < 2) continue;
      // split by length so a live take or extended mix isn't treated as the same recording
      const sorted = [...g].sort((a, b) => a.duration - b.duration);
      let cur: Track[] = [sorted[0]];
      for (let i = 1; i < sorted.length; i++) {
        if (Math.abs(sorted[i].duration - cur[cur.length - 1].duration) <= 4) cur.push(sorted[i]);
        else { if (cur.length > 1) out.push(cur); cur = [sorted[i]]; }
      }
      if (cur.length > 1) out.push(cur);
    }
    return out.map((g) => g.sort((a, b) => quality(b) - quality(a)));
  }, [tracks, mode]);
  const [drop, setDrop] = useState<Set<number>>(new Set());
  useEffect(() => { setDrop(new Set(groups.flatMap((g) => g.slice(1).map((t) => t.id)))); }, [groups]);
  const chosen = groups.flat().filter((t) => drop.has(t.id));
  const wasted = chosen.reduce((s, t) => s + t.fileSize, 0);
  const [limit, setLimit] = useState(100);
  return (
    <>
      <Panel title={`Duplicates · ${groups.length} groups`} actions={<>
        <button className="btn" disabled={!chosen.length} onClick={async () => {
          if (!confirm(`Remove ${chosen.length} tracks from the library? The files stay on disk.`)) return;
          await api.libraryRemoveTracks(chosen.map((t) => t.path));
          toast(`Removed ${chosen.length} tracks from the library`);
        }}>Remove from library</button>
        <button className="btn danger" disabled={!chosen.length} onClick={async () => {
          const files = [...new Set(chosen.filter((t) => !isVirtual(t)).map((t) => t.path))];
          if (!confirm(`Send ${files.length} files (${(wasted / 1048576).toFixed(0)} MB) to the Recycle Bin?\nYou can restore them from the Recycle Bin.`)) return;
          try { const n = await api.recycleFiles(files); toast(`Moved ${n} files to the Recycle Bin`); } catch (e) { toast(String(e)); }
        }}>Recycle {chosen.length} files</button>
      </>}>
        <div className="tool-opts">
          <Segmented value={mode} onChange={setMode} options={[{ value: "song", label: "Same song (artist + title + length)" }, { value: "exact", label: "Identical files" }]} />
          <span className="muted small">The best copy (lossless, hi-res, bitrate, rating, plays) is kept; the others are ticked for removal. {chosen.length ? `${(wasted / 1048576).toFixed(0)} MB can be freed.` : ""}</span>
        </div>
      </Panel>
      {groups.slice(0, limit).map((g, gi) => (
        <div key={gi} className="dupe-group">
          {g.map((t, i) => (
            <label key={t.id} className={`dupe-row ${drop.has(t.id) ? "drop" : "keep"}`}>
              <input type="checkbox" checked={drop.has(t.id)} onChange={(e) => { const n = new Set(drop); if (e.target.checked) n.add(t.id); else n.delete(t.id); setDrop(n); }} />
              <span className={`dupe-badge ${drop.has(t.id) ? "" : "keep"}`}>{drop.has(t.id) ? "remove" : i === 0 ? "best" : "keep"}</span>
              <span className="dupe-title">{t.artist} — {t.title}</span>
              <span className="fmt">{t.codec} {t.bitDepth > 1 ? `${t.bitDepth}/` : ""}{(t.sampleRate / 1000).toFixed(1)}</span>
              <span className="muted small">{fmtTime(t.duration)} · {(t.fileSize / 1048576).toFixed(1)} MB{t.rating ? ` · ${"★".repeat(t.rating)}` : ""}{t.playCount ? ` · ${t.playCount} plays` : ""}</span>
              <span className="dupe-path muted small" title={real(t.path)}>{real(t.path)}</span>
              <button className="btn small" onClick={(e) => { e.preventDefault(); playItems([trackToItem(t)]); }}>Play</button>
            </label>
          ))}
        </div>
      ))}
      {groups.length > limit && <button className="btn" onClick={() => setLimit(limit + 100)}>Show more</button>}
      {!groups.length && <p className="muted pad">No duplicates found in this scope.</p>}
    </>
  );
}

// ================================================================== Missing files
function Missing() {
  const tracks = useStore((s) => s.tracks);
  const folders = useFolders();
  const [missing, setMissing] = useState<Track[] | null>(null);
  const [found, setFound] = useState<Map<number, string>>(new Map());
  const [busy, setBusy] = useState("");
  const check = async () => {
    setBusy("Checking files…");
    const paths = tracks.map((t) => t.path);
    const ok = await api.fsExists(paths);
    setMissing(tracks.filter((_, i) => !ok[i]));
    setFound(new Map());
    setBusy("");
  };
  const search = async (extra?: string) => {
    if (!missing?.length) return;
    setBusy("Searching folders…");
    const roots = [...folders, ...(extra ? [extra] : [])];
    const r = await api.relocateFind(missing.map((t) => t.path), roots);
    const m = new Map<number, string>();
    r.forEach((p, i) => { if (p) m.set(missing[i].id, p); });
    setFound(m);
    setBusy("");
    toast(`Found ${m.size} of ${missing.length} missing files`);
  };
  return (
    <Panel title={missing ? `Missing files · ${missing.length}` : "Missing files"} actions={<>
      <button className="btn primary" onClick={check} disabled={!!busy}><Icon name="refresh" size={14} /> Check {tracks.length} tracks</button>
      {!!missing?.length && <>
        <button className="btn" disabled={!!busy} onClick={() => search()}>Find moved files</button>
        <button className="btn" disabled={!!busy} onClick={async () => { const d = await open({ directory: true, title: "Look for the missing files in…" }); if (typeof d === "string") search(d); }}>Search another folder…</button>
        {found.size > 0 && <button className="btn primary" onClick={async () => {
          await api.libraryRepath([...found.entries()].map(([id, p]) => [missing.find((t) => t.id === id)!.path, p]));
          toast(`Relinked ${found.size} tracks`);
          setMissing(missing.filter((t) => !found.has(t.id))); setFound(new Map());
        }}>Relink {found.size}</button>}
        <button className="btn danger" disabled={!!busy} onClick={async () => {
          const gone = missing.filter((t) => !found.has(t.id));
          if (!confirm(`Remove ${gone.length} missing tracks from the library?`)) return;
          await api.libraryRemoveTracks(gone.map((t) => t.path));
          setMissing(missing.filter((t) => found.has(t.id)));
          toast(`Removed ${gone.length} tracks`);
        }}>Remove missing</button>
      </>}
    </>}>
      {busy && <p className="muted">{busy}</p>}
      {missing && !missing.length && <p className="ok-text"><Icon name="check" size={14} /> Every file in the library exists.</p>}
      {!missing && <p className="muted">Finds library entries whose file was moved, renamed or deleted outside DriftKord, then relinks them (by file name) or removes them. Play counts, ratings and playlists are kept when relinking.</p>}
      <div className="tool-list">
        {missing?.slice(0, 500).map((t) => (
          <div key={t.id} className="tl-row">
            <div className="tl-main">
              <div className="tl-title">{t.artist} — {t.title}</div>
              <div className="tl-from muted small">{real(t.path)}</div>
              {found.has(t.id) && <div className="tl-to ok-text">→ {real(found.get(t.id)!)}</div>}
            </div>
          </div>
        ))}
      </div>
    </Panel>
  );
}

// ================================================================== Convert
const FORMATS: { id: ConvertOpts["format"]; label: string; ext: string; q: { v: string; l: string }[] }[] = [
  { id: "flac", label: "FLAC", ext: "flac", q: [{ v: "8", l: "Best compression" }] },
  { id: "alac", label: "ALAC (Apple Lossless)", ext: "m4a", q: [{ v: "0", l: "Lossless" }] },
  { id: "wav", label: "WAV", ext: "wav", q: [{ v: "0", l: "PCM" }] },
  { id: "mp3", label: "MP3", ext: "mp3", q: [{ v: "320", l: "320 kbps" }, { v: "v0", l: "V0 (VBR ~245)" }, { v: "256", l: "256 kbps" }, { v: "192", l: "192 kbps" }] },
  { id: "aac", label: "AAC", ext: "m4a", q: [{ v: "320", l: "320 kbps" }, { v: "256", l: "256 kbps" }, { v: "192", l: "192 kbps" }] },
  { id: "opus", label: "Opus", ext: "opus", q: [{ v: "256", l: "256 kbps" }, { v: "192", l: "192 kbps" }, { v: "160", l: "160 kbps" }, { v: "128", l: "128 kbps" }] },
];
function tagsOf(t: Track): TagPatch {
  const p: TagPatch = { title: t.title, artist: t.artist, album: t.album, albumArtist: t.albumArtist, genre: t.genre };
  if (t.year) p.year = String(t.year);
  if (t.trackNo) p.trackNo = String(t.trackNo);
  if (t.discNo) p.discNo = String(t.discNo);
  for (const k of Object.keys(p) as (keyof TagPatch)[]) if (!p[k]) delete p[k];
  return p;
}

function Converter({ tracks, title, defaultPattern, note }: { tracks: Track[]; title: string; defaultPattern?: string; note?: string }) {
  const all = useStore((s) => s.tracks);
  const vts = usePrefs((p) => p.virtualTags);
  const ctx = useMemo(() => buildCtx(all), [all, vts]);
  const [opts, setOpts] = useState<ConvertOpts>({ format: "flac", quality: "8", bitDepth: 0, sampleRate: 0, overwrite: false });
  const [where, setWhere] = useState<"next" | "folder">("next");
  const [folder, setFolder] = useState("");
  const [pattern, setPattern] = useState(defaultPattern ?? "{albumartist}\\{album}\\{track:2} {title}");
  const [importOut, setImportOutRaw] = useState(convImport);
  const setImportOut = (v: boolean) => { convImport = v; setImportOutRaw(v); };
  const prog = useConvert();
  const [ff, setFf] = useState<string | null | undefined>(undefined);
  useEffect(() => { api.ffmpegStatus().then(setFf).catch(() => setFf(null)); }, []);
  const fmt = FORMATS.find((f) => f.id === opts.format)!;
  const jobs = useMemo(() => tracks.map((t) => {
    const base = fileName(t.path).replace(/\.[^.]+$/, "");
    let dest: string;
    if (where === "next" && !defaultPattern) {
      dest = `${folderOf(t.path)}\\${base}.${fmt.ext}`;
      if (dest.toLowerCase() === real(t.path).toLowerCase()) dest = `${folderOf(t.path)}\\${base} (converted).${fmt.ext}`;
    } else {
      const root = where === "folder" ? folder : folderOf(t.path);
      dest = `${normDir(root)}\\${expandPattern(pattern, t, ctx)}.${fmt.ext}`;
    }
    return { src: t.path, dest, tags: tagsOf(t) };
  }), [tracks, where, folder, pattern, fmt, ctx, defaultPattern]);
  const running = prog && !prog.finished;
  const lossyToLossless = ["flac", "alac", "wav"].includes(opts.format) && tracks.some((t) => !isLossless(t));
  return (
    <Panel title={title} actions={running
      ? <button className="btn danger" onClick={() => api.convertStop()}>Stop</button>
      : <button className="btn primary" disabled={!jobs.length || (where === "folder" && !folder)} onClick={() => { convProg = null; convSubs.forEach((f) => f()); api.convertFiles(jobs, opts); }}>Convert {jobs.length} tracks</button>}>
      {ff === null && opts.format !== "wav" && <p className="warn-text">FFmpeg wasn't found. WAV works without it; for other formats install FFmpeg (Settings → Playback engine shows where DriftKord looks).</p>}
      {note && <p className="muted small">{note}</p>}
      <div className="tool-opts">
        <span className="muted">Format</span>
        <select className="btn" value={opts.format} onChange={(e) => { const f = FORMATS.find((x) => x.id === e.target.value)!; setOpts({ ...opts, format: f.id, quality: f.q[0].v }); }}>
          {FORMATS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
        </select>
        {fmt.q.length > 1 && <select className="btn" value={opts.quality} onChange={(e) => setOpts({ ...opts, quality: e.target.value })}>{fmt.q.map((q) => <option key={q.v} value={q.v}>{q.l}</option>)}</select>}
        {["flac", "alac", "wav"].includes(opts.format) && (
          <select className="btn" value={opts.bitDepth} onChange={(e) => setOpts({ ...opts, bitDepth: +e.target.value })}>
            <option value={0}>{opts.format === "wav" ? "24-bit" : "Keep bit depth"}</option><option value={16}>16-bit</option><option value={24}>24-bit</option>
          </select>
        )}
        {opts.format !== "opus" && (
          <select className="btn" value={opts.sampleRate} onChange={(e) => setOpts({ ...opts, sampleRate: +e.target.value })}>
            <option value={0}>Keep sample rate</option>{[44100, 48000, 88200, 96000, 176400, 192000].map((r) => <option key={r} value={r}>{r / 1000} kHz</option>)}
          </select>
        )}
      </div>
      <div className="tool-opts">
        <span className="muted">Save</span>
        <Segmented value={where} onChange={setWhere} options={[{ value: "next", label: defaultPattern ? "Next to the image" : "Next to the originals" }, { value: "folder", label: "In a folder" }]} />
        {where === "folder" && <>
          <button className="btn small" onClick={async () => { const d = await open({ directory: true, title: "Save converted files in" }); if (typeof d === "string") setFolder(d); }}>{folder || "Choose folder…"}</button>
        </>}
        <Toggle on={opts.overwrite} onChange={(v) => setOpts({ ...opts, overwrite: v })} label="Overwrite existing" />
        <Toggle on={importOut} onChange={setImportOut} label="Add results to library" />
      </div>
      {(where === "folder" || defaultPattern) && <PatternInput value={pattern} onChange={setPattern} />}
      {lossyToLossless && <p className="warn-text small">Some sources are lossy — converting them to a lossless format makes bigger files but can't restore lost quality.</p>}
      {prog && <Progress done={prog.done} total={prog.total} label={prog.finished ? `done · ${prog.ok} ok, ${prog.skipped} skipped, ${prog.failed} failed` : fileName(prog.current)} />}
      {prog && prog.errors.length > 0 && <div className="tool-errors">{prog.errors.slice(0, 20).map((e, i) => <div key={i}>{e}</div>)}</div>}
      {!prog && jobs.length > 0 && <p className="muted small">e.g. {jobs[0].dest}</p>}
    </Panel>
  );
}

// ================================================================== CUE
function cueTime(s: number) {
  const f = Math.round(s * 75);
  const mm = Math.floor(f / 4500), ss = Math.floor((f % 4500) / 75), ff = f % 75;
  return `${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}:${String(ff).padStart(2, "0")}`;
}
const q = (s: string) => `"${s.replace(/"/g, "'")}"`;
export function makeCue(list: Track[]): string {
  const t0 = list[0];
  const albumArtist = t0.albumArtist || t0.artist;
  const lines = [`REM GENERATOR "DriftKord"`];
  if (t0.genre) lines.push(`REM GENRE ${q(t0.genre)}`);
  if (t0.year) lines.push(`REM DATE ${t0.year}`);
  lines.push(`PERFORMER ${q(albumArtist)}`, `TITLE ${q(t0.album || "Untitled")}`);
  const dir = folderOf(t0.path).toLowerCase();
  list.forEach((t, i) => {
    const p = real(t.path);
    const rel = folderOf(p).toLowerCase() === dir ? fileName(p) : p;
    const type = ["mp3"].includes(extOf(p)) ? "MP3" : ["aif", "aiff"].includes(extOf(p)) ? "AIFF" : "WAVE";
    lines.push(`FILE ${q(rel)} ${type}`, `  TRACK ${String(i + 1).padStart(2, "0")} AUDIO`, `    TITLE ${q(t.title || fileName(p))}`, `    PERFORMER ${q(t.artist || albumArtist)}`, `    INDEX 01 ${cueTime(0)}`);
  });
  return lines.join("\r\n") + "\r\n";
}

function CueTools({ tracks }: { tracks: Track[] }) {
  const all = useStore((s) => s.tracks);
  const [mode, setMode] = useState<"split" | "make">("split");
  const images = useMemo(() => {
    const m = new Map<string, Track[]>();
    for (const t of all) if (t.path.includes("?t=")) { const b = real(t.path); if (!m.has(b)) m.set(b, []); m.get(b)!.push(t); }
    return [...m.entries()].map(([path, ts]) => ({ path, tracks: ts.sort((a, b) => (a.trackNo ?? 0) - (b.trackNo ?? 0)) }));
  }, [all]);
  const [pick, setPick] = useState<Set<string>>(new Set());
  useEffect(() => {
    const inScope = new Set(tracks.filter((t) => t.path.includes("?t=")).map((t) => real(t.path)));
    setPick(inScope.size && inScope.size < images.length ? inScope : new Set());
  }, [images, tracks]);
  const splitTracks = images.filter((i) => pick.has(i.path)).flatMap((i) => i.tracks);
  // albums (by folder) among normal files in scope
  const albums = useMemo(() => {
    const m = new Map<string, Track[]>();
    for (const t of tracks) if (!isVirtual(t)) { const d = folderOf(t.path); if (!m.has(d)) m.set(d, []); m.get(d)!.push(t); }
    return [...m.entries()].map(([dir, ts]) => ({ dir, tracks: ts.sort((a, b) => (a.discNo ?? 0) - (b.discNo ?? 0) || (a.trackNo ?? 0) - (b.trackNo ?? 0) || a.path.localeCompare(b.path)) }));
  }, [tracks]);
  const writeCues = async () => {
    const outs = albums.map((a) => ({ a, path: `${a.dir}\\${(a.tracks[0].album || "album").replace(/[<>:"/\\|?*]/g, "_")}.cue` }));
    const exist = await api.fsExists(outs.map((o) => o.path));
    const n = exist.filter(Boolean).length;
    if (n && !confirm(`${n} CUE sheets already exist and will be replaced. Continue?`)) return;
    let ok = 0;
    for (const o of outs) {
      try { await api.saveTextFile(o.path, makeCue(o.a.tracks)); ok++; } catch (e) { toast(`${o.path}: ${e}`); return; }
    }
    toast(`Wrote ${ok} CUE sheets`);
  };
  return (
    <>
      <div className="tool-opts">
        <Segmented value={mode} onChange={setMode} options={[{ value: "split", label: "Split album images into tracks" }, { value: "make", label: "Generate CUE sheets" }]} />
      </div>
      {mode === "split" ? (
        <>
          <Panel title={`Album images with a CUE sheet · ${images.length}`} actions={<>
            <button className="btn small" onClick={() => setPick(new Set(images.map((i) => i.path)))}>All</button>
            <button className="btn small" onClick={() => setPick(new Set())}>None</button>
          </>}>
            <p className="muted small">DriftKord already plays these as separate tracks. Splitting writes each track to its own file with its title, number and the album art.</p>
            <div className="tool-list">
              {images.map((i) => (
                <label key={i.path} className="tl-row">
                  <input type="checkbox" checked={pick.has(i.path)} onChange={(e) => { const n = new Set(pick); if (e.target.checked) n.add(i.path); else n.delete(i.path); setPick(n); }} />
                  <div className="tl-main">
                    <div className="tl-title">{i.tracks[0].albumArtist || i.tracks[0].artist} — {i.tracks[0].album} <span className="muted small">{i.tracks.length} tracks · {fmtTime(i.tracks.reduce((s, t) => s + t.duration, 0))}</span></div>
                    <div className="muted small">{i.path}</div>
                  </div>
                </label>
              ))}
              {!images.length && <p className="muted">No CUE albums in the library. Add a folder that contains a .cue sheet next to its .flac / .wav / .ape image.</p>}
            </div>
          </Panel>
          {splitTracks.length > 0 && <Converter tracks={splitTracks} title={`Split ${splitTracks.length} tracks`} defaultPattern="{track:2} {title}" />}
        </>
      ) : (
        <Panel title={`Generate CUE sheets · ${albums.length} folders`} actions={<>
          <button className="btn" disabled={!albums.length} onClick={async () => {
            const a = albums[0];
            const p = await save({ title: "Save CUE sheet", defaultPath: `${a.dir}\\${a.tracks[0].album || "album"}.cue`, filters: [{ name: "CUE sheet", extensions: ["cue"] }] });
            if (p) { await api.saveTextFile(p, makeCue(a.tracks)); toast("CUE sheet saved"); }
          }}>Save first as…</button>
          <button className="btn primary" disabled={!albums.length} onClick={writeCues}>Write {albums.length} CUE sheets</button>
        </>}>
          <p className="muted small">Creates a .cue sheet in each album folder listing its tracks in order (for burning a disc, other players and archiving). Choose “Selected” above to limit it to some albums.</p>
          {albums[0] && <pre className="cue-preview">{makeCue(albums[0].tracks)}</pre>}
        </Panel>
      )}
    </>
  );
}

// ================================================================== Inbox (shown inside the Library)
export function InboxView() {
  const tracks = useStore((s) => s.tracks);
  const inbox = usePrefs((p) => p.inboxFolders);
  const target = usePrefs((p) => p.inboxTarget);
  const pattern = usePrefs((p) => p.organizePattern);
  const vts = usePrefs((p) => p.virtualTags);
  const folders = useFolders();
  const list = useMemo(() => tracks.filter((t) => inInbox(t, inbox)), [tracks, inbox]);
  const ctx = useMemo(() => buildCtx(tracks), [tracks, vts]);
  const [sel, setSel] = useState<Set<number>>(new Set());
  const mains = folders.filter((f) => !inbox.some((i) => normDir(i).toLowerCase() === normDir(f).toLowerCase()));
  const needs = {
    cover: list.filter((t) => !t.hasCover).length,
    tags: list.filter((t) => !t.title || !t.artist || !t.album).length,
    year: list.filter((t) => !t.year).length,
  };
  const addInbox = async () => {
    const d = await open({ directory: true, title: "Choose an Inbox folder (e.g. Downloads\\Music)" });
    if (typeof d !== "string") return;
    if (!folders.some((f) => normDir(f).toLowerCase() === normDir(d).toLowerCase())) await api.libraryAddFolder(d);
    setPrefs((p) => ({ inboxFolders: [...new Set([...p.inboxFolders, d])] }));
    toast("Inbox folder added — scanning…");
  };
  const moveToLibrary = async (ts: Track[]) => {
    if (!target) { toast("Choose the main library folder first"); return; }
    const plan = planMoves(ts, pattern, () => target, ctx).filter((p) => !p.problem && p.to);
    const virt = ts.filter(isVirtual).length;
    if (!plan.length) { toast(virt ? "CUE / ISO tracks can't be moved one by one — move their folder instead" : "Nothing to move"); return; }
    if (!confirm(`Move ${plan.length} files from the Inbox into ${target}?\nThey are renamed with your organize pattern:\n${pattern}`)) return;
    const r = await api.organizeFiles(plan.map((p) => ({ from: p.from, to: p.to })));
    const bad = r.filter((x) => !x.ok);
    toast(`Moved ${r.length - bad.length} tracks into the library${bad.length ? ` · ${bad.length} failed: ${bad[0].error}` : ""}`);
    setSel(new Set());
  };
  const chosen = list.filter((t) => sel.has(t.id));
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 }>({ key: "artist", dir: 1 });
  const shown = useMemo(() => sortTracks(list, sort, ctx), [list, sort, ctx]);
  return (
    <div className="inbox">
      <Panel title={<><Icon name="inbox" size={18} /> Inbox</>} actions={<>
        <button className="btn" onClick={addInbox}><Icon name="plus" size={14} /> Add Inbox folder</button>
        <button className="btn" disabled={!list.length} onClick={() => { scopeMem = "inbox"; tabMem = "autotag"; setState({ view: "tools" }); }}><Icon name="tools" size={14} /> Auto-tag Inbox</button>
        <button className="btn" disabled={!chosen.length} onClick={() => setState({ selection: chosen.map((t) => t.id), view: "metadata" })}><Icon name="edit" size={14} /> Edit tags</button>
        <button className="btn primary" disabled={!list.length || !target} onClick={() => moveToLibrary(chosen.length ? chosen : list)}>Move {chosen.length || list.length} to library</button>
      </>}>
        <p className="muted small">New downloads land here, separate from your main library. Fix tags and artwork, then move them in — they're renamed into <code>{pattern}</code>.</p>
        <div className="tool-opts">
          <span className="muted">Inbox folders</span>
          {inbox.map((f) => (
            <span key={f} className="chip">{f} <button onClick={() => setPrefs((p) => ({ inboxFolders: p.inboxFolders.filter((x) => x !== f) }))} aria-label="Stop using as Inbox" title="Stop using as Inbox (its songs join the main library)">×</button></span>
          ))}
          {!inbox.length && <span className="muted">none yet</span>}
        </div>
        <div className="tool-opts">
          <span className="muted">Move into</span>
          <select className="btn" value={target} onChange={(e) => setPrefs({ inboxTarget: e.target.value })}>
            <option value="">Choose main library folder…</option>
            {mains.map((f) => <option key={f} value={f}>{f}</option>)}
          </select>
          <button className="btn small" onClick={async () => {
            const d = await open({ directory: true, title: "Main library folder" });
            if (typeof d === "string") { if (!folders.includes(d)) await api.libraryAddFolder(d); setPrefs({ inboxTarget: d }); }
          }}>Other…</button>
          {list.length > 0 && <span className="muted small">Needs attention: {needs.tags} missing title/artist/album · {needs.year} no year · {needs.cover} no artwork</span>}
        </div>
      </Panel>
      {list.length > 0 ? (
        <TrackTable list={shown} sel={sel} setSel={setSel} sort={sort} setSort={setSort} ctx={ctx} onPlay={(t) => playItems(shown.map(trackToItem), Math.max(0, shown.indexOf(t)))} />
      ) : (
        <p className="muted pad">{inbox.length ? "The Inbox is empty." : "Add a folder (for example your Downloads folder) as the Inbox to keep new music apart until it's tidy."}</p>
      )}
    </div>
  );
}

