// Lite Mode (mini player, low memory), the in-app update notice, and the background-activity pill.
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useState } from "react";
import { api, fmtTime, MemoryUsage, UpdateInfo } from "../api";
import { Icon, IconButton, Panel, Toggle } from "../controls";
import { next, prev, seek, setVolume, togglePlay } from "../player";
import { getState, livePosition, setState, toast, useStore } from "../store";
import { itemService } from "../streaming";
import { useToolActivity } from "./LibraryTools";

// ------------------------------------------------------------------ Lite Mode
let memSubs = new Set<(m: MemoryUsage) => void>();
export async function setLite(on: boolean) {
  try { localStorage.setItem("dkLite", on ? "1" : "0"); } catch { /* ignore */ }
  setState({ lite: on });
  if (on) {
    setState({ fullPlayer: false, cinema: false, theater: false });
    api.ytHide().catch(() => {});
    // free streaming views that aren't the one playing
    const s = getState();
    const active = s.ytActive ? itemService(s.queue[s.queueIndex]) : null;
    const loaded = await api.streamLoaded().catch(() => [] as string[]);
    for (const id of loaded) if (id !== active) await api.streamClose(id).catch(() => {});
  }
  api.setFrameRate(on ? 1 : document.hidden ? 4 : 60).catch(() => {});
  // give React a moment to drop the full interface before trimming memory
  window.setTimeout(() => api.liteMode(on).then((m) => memSubs.forEach((f) => f(m))).catch(() => {}), on ? 600 : 0);
}
export function initLite() {
  let on = false;
  try { on = localStorage.getItem("dkLite") === "1"; } catch { /* ignore */ }
  if (on) window.setTimeout(() => setLite(true), 1500);
}

function useMemory(intervalMs: number) {
  const [m, setM] = useState<MemoryUsage | null>(null);
  useEffect(() => {
    memSubs.add(setM);
    const tick = () => api.memoryUsage().then(setM).catch(() => {});
    tick();
    const t = window.setInterval(tick, intervalMs);
    return () => { window.clearInterval(t); memSubs.delete(setM); };
  }, [intervalMs]);
  return m;
}

export function LitePlayer() {
  const item = useStore((s) => s.queue[s.queueIndex]);
  const cover = useStore((s) => s.cover);
  const playing = useStore((s) => s.status?.state === "playing" || (s.ytActive && !(s.yt?.paused ?? true)));
  const volume = useStore((s) => s.dsp.volume);
  const [pos, setPos] = useState(0);
  const [pinned, setPinned] = useState(false);
  const mem = useMemory(5000);
  useEffect(() => { const t = window.setInterval(() => setPos(livePosition()), 1000); return () => window.clearInterval(t); }, []);
  const dur = item?.duration ?? 0;
  return (
    <div className="lite" data-tauri-drag-region>
      <div className="lite-art" data-tauri-drag-region>{cover ? <img src={cover} alt="" /> : <Icon name="disc" size={36} />}</div>
      <div className="lite-main" data-tauri-drag-region>
        <div className="lite-top" data-tauri-drag-region>
          <div className="lite-text" data-tauri-drag-region>
            <div className="lite-title" title={item?.title}>{item?.title || "Nothing playing"}</div>
            <div className="lite-artist">{item?.artist || "DriftKord Lite"}</div>
          </div>
          <IconButton icon="star" title={pinned ? "Unpin (stop staying on top)" : "Keep on top of other windows"} size={14} active={pinned} onClick={() => { const n = !pinned; setPinned(n); getCurrentWindow().setAlwaysOnTop(n).catch(() => {}); }} />
          <IconButton icon="max" title="Back to the full app" size={14} onClick={() => setLite(false)} />
          <IconButton icon="close" title="Close DriftKord" size={14} onClick={() => getCurrentWindow().close()} />
        </div>
        <div className="lite-seekrow">
          <span className="lite-time">{fmtTime(pos)}</span>
          <input className="lite-range lite-seek" type="range" min={0} max={Math.max(1, dur)} step={1} value={Math.min(pos, dur || pos)} disabled={!dur} onChange={(e) => { setPos(+e.target.value); seek(+e.target.value); }} aria-label="Seek" />
          <span className="lite-time">{dur ? fmtTime(dur) : "live"}</span>
        </div>
        <div className="lite-ctl">
          <IconButton icon="prev" title="Previous" size={16} onClick={() => prev()} />
          <button className="lite-play" title={playing ? "Pause" : "Play"} onClick={() => togglePlay()}><Icon name={playing ? "pause" : "play"} size={16} /></button>
          <IconButton icon="next" title="Next" size={16} onClick={() => next()} />
          <span className="lite-mem muted" data-tauri-drag-region><Icon name="leaf" size={11} /> Lite{mem ? ` · ${Math.round(mem.workingMb)} MB` : ""}</span>
          <Icon name="volume" size={14} />
          <input className="lite-range lite-vol" type="range" min={0} max={1} step={0.01} value={volume} onChange={(e) => setVolume(+e.target.value)} aria-label="Volume" />
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ updates
const SKIP_KEY = "dkSkipVersion", AUTO_KEY = "dkAutoUpdate", LAST_KEY = "dkLastUpdateCheck";
const ls = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } };

export async function checkForUpdate(manual: boolean): Promise<UpdateInfo | null> {
  try {
    const u = await api.checkUpdate();
    lsSet(LAST_KEY, String(Date.now()));
    if (u.newer && (manual || ls(SKIP_KEY) !== u.latest)) setState({ update: u });
    else if (manual) toast(u.newer ? `DriftKord ${u.latest} is available` : `You're up to date (DriftKord ${u.current})`);
    return u;
  } catch (e) {
    if (manual) toast(`Update check failed: ${e}`);
    return null;
  }
}
export function initUpdates() {
  if (ls(AUTO_KEY) === "0") return;
  const last = Number(ls(LAST_KEY) ?? 0);
  const due = Date.now() - last > 12 * 3600 * 1000;
  window.setTimeout(() => { if (due) checkForUpdate(false); }, 8000);
  window.setInterval(() => checkForUpdate(false), 24 * 3600 * 1000);
}

/** Very small markdown: headings, bullets, bold; everything is text (no HTML from the release). */
function Notes({ md }: { md: string }) {
  const lines = md.replace(/\r/g, "").split("\n").slice(0, 80);
  const inline = (s: string) => s.split(/(\*\*[^*]+\*\*)/g).map((p, i) => (p.startsWith("**") && p.endsWith("**") ? <b key={i}>{p.slice(2, -2)}</b> : p.replace(/`/g, "")));
  return (
    <div className="upd-notes">
      {lines.map((l, i) => {
        const t = l.trim();
        if (!t) return null;
        if (/^#{1,6}\s/.test(t)) return <h4 key={i}>{inline(t.replace(/^#+\s*/, ""))}</h4>;
        if (/^[-*]\s/.test(t)) return <div key={i} className="upd-li">• {inline(t.slice(2))}</div>;
        return <p key={i}>{inline(t.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1"))}</p>;
      })}
    </div>
  );
}

export function UpdateDialog() {
  const u = useStore((s) => s.update);
  const [busy, setBusy] = useState(false);
  if (!u) return null;
  const close = () => setState({ update: null });
  const install = async () => {
    setBusy(true);
    try {
      await api.installUpdate(u.assetUrl, u.assetName);
      toast("Installer started — DriftKord will close so it can update");
      window.setTimeout(() => getCurrentWindow().close(), 1500);
    } catch (e) {
      toast(`Update failed: ${e}`);
      setBusy(false);
    }
  };
  return (
    <div className="modal-backdrop" onClick={close}>
      <div className="modal upd" role="dialog" aria-label="Update available" onClick={(e) => e.stopPropagation()}>
        <div className="upd-head">
          <Icon name="download" size={22} />
          <div>
            <h3>DriftKord {u.latest} is available</h3>
            <div className="muted small">You have {u.current}{u.published ? ` · released ${new Date(u.published).toLocaleDateString()}` : ""}</div>
          </div>
          <span className="spacer" />
          <IconButton icon="close" title="Close" size={16} onClick={close} />
        </div>
        {u.name && <div className="upd-name">{u.name}</div>}
        <Notes md={u.notes || "No release notes."} />
        <div className="upd-actions">
          {u.assetUrl ? (
            <button className="btn primary" disabled={busy} onClick={install}><Icon name="download" size={14} /> {busy ? "Downloading…" : `Download & install${u.assetSize ? ` (${(u.assetSize / 1048576).toFixed(0)} MB)` : ""}`}</button>
          ) : null}
          {u.url && <button className="btn" onClick={() => api.openUrl(u.url)}><Icon name="external" size={14} /> Release page</button>}
          <span className="spacer" />
          <button className="btn ghost" onClick={() => { lsSet(SKIP_KEY, u.latest); close(); }}>Skip this version</button>
          <button className="btn ghost" onClick={close}>Later</button>
        </div>
      </div>
    </div>
  );
}

/** Settings → "Updates & Lite Mode". */
export function UpdatesPanel() {
  const [auto, setAuto] = useState(ls(AUTO_KEY) !== "0");
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState<UpdateInfo | null>(null);
  const mem = useMemory(10000);
  return (
    <Panel title="Updates & Lite Mode">
      <div className="tool-opts">
        <button className="btn" disabled={busy} onClick={async () => { setBusy(true); setInfo(await checkForUpdate(true)); setBusy(false); }}><Icon name="download" size={14} /> {busy ? "Checking…" : "Check for updates"}</button>
        <Toggle on={auto} onChange={(v) => { setAuto(v); lsSet(AUTO_KEY, v ? "1" : "0"); }} label="Check automatically (daily)" />
        {info && <span className="muted small">Latest {info.latest || "—"} · you have {info.current}</span>}
      </div>
      <p className="muted small">New versions come from DriftKord's GitHub releases. You see what changed first, and nothing is installed unless you click Download &amp; install.</p>
      <div className="tool-opts">
        <button className="btn" onClick={() => setLite(true)}><Icon name="leaf" size={14} /> Switch to Lite Mode</button>
        {mem && <span className="muted small">DriftKord now uses {Math.round(mem.workingMb)} MB across {mem.processes} processes</span>}
      </div>
      <p className="muted small">Lite Mode shrinks DriftKord to a small player: no visualizers, video or extra streaming pages, and Windows is told to keep its memory low. Playback, the queue, EQ and DSP keep working. In testing it dropped from about 640 MB to about 120 MB (it varies by PC and what's playing). Ctrl+L switches back and forth.</p>
    </Panel>
  );
}

// ------------------------------------------------------------------ background activity pill
export function ActivityPill() {
  const a = useToolActivity();
  const view = useStore((s) => s.view);
  if (!a || view === "tools") return null;
  return (
    <button className="activity-pill" onClick={() => setState({ view: "tools" })} title="Open Library Tools">
      <span className="ap-bar" style={{ width: `${Math.round(a.pct * 100)}%` }} />
      <Icon name="tools" size={14} /> {a.label}
    </button>
  );
}
