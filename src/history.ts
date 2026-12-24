// Listening history (what you played and for how long, kept only on this PC), queue undo,
// A–B loop and per-song bookmarks.
import { useSyncExternalStore } from "react";
import { api, QueueItem } from "./api";
import { scheduleNext, seek } from "./player";
import { getState, live, livePosition, setState, toast } from "./store";
import { itemService } from "./streaming";

// ------------------------------------------------------------------ listening history
const OFF_KEY = "dkHistoryOff";
/** A song counts once this many seconds were really heard. */
const COUNT_AFTER = 15;
export const historyOn = () => localStorage.getItem(OFF_KEY) !== "1";
export function setHistoryOn(on: boolean) { if (on) localStorage.removeItem(OFF_KEY); else localStorage.setItem(OFF_KEY, "1"); }

let cur: { key: string; secs: number; saved: number; id: number | null; busy: boolean; pos: number; startedAt: number } | null = null;
function save(c: NonNullable<typeof cur>) {
  if (c.id === null || c.secs - c.saved < 1) return;
  c.saved = c.secs;
  api.historyUpdate(c.id, c.secs).catch(() => {});
}
function trackListening(dt: number) {
  const s = getState();
  const it = s.queue[s.queueIndex];
  const title = (s.ytActive ? s.yt?.title : it?.title) || "";
  const artist = (s.ytActive ? s.yt?.artist : it?.artist) || "";
  const key = it && title ? `${it.trackId ?? itemService(it)}|${title}|${artist}` : "";
  const pos = livePosition();
  // same song again from the top (repeat one) is a new listen
  const restarted = cur && cur.key === key && cur.secs > COUNT_AFTER && pos < 5 && cur.pos > 30;
  if (!cur || cur.key !== key || restarted) {
    if (cur) save(cur);
    cur = key ? { key, secs: 0, saved: 0, id: null, busy: false, pos, startedAt: Date.now() } : null;
  }
  if (!cur) return;
  cur.pos = pos;
  if (!live.playing || !historyOn()) return;
  const c = cur;
  c.secs += dt;
  if (c.id === null && !c.busy && c.secs >= COUNT_AFTER) {
    c.busy = true;
    c.saved = c.secs;
    api.historyStart({
      at: Math.floor(c.startedAt / 1000), secs: Math.round(c.secs), trackId: it!.trackId ?? null, title, artist,
      album: it!.album ?? "", source: s.ytActive ? itemService(it) : "local",
    }).then((id) => { c.id = id; }).catch(() => { c.busy = false; });
  } else if (c.secs - c.saved >= 15) save(c);
}

// ------------------------------------------------------------------ queue undo
interface Snap { queue: QueueItem[]; index: number; what: string }
const undoStack: Snap[] = [];
/** Remember the queue before a change, so Ctrl+Z can bring it back. */
export function snapshotQueue(what: string) {
  const s = getState();
  if (!s.queue.length) return;
  undoStack.push({ queue: s.queue, index: s.queueIndex, what });
  if (undoStack.length > 20) undoStack.shift();
}
export const canUndoQueue = () => undoStack.length > 0;
/** Put the queue back. The song that is playing keeps playing. */
export function undoQueue() {
  const snap = undoStack.pop();
  if (!snap) { toast("Nothing to undo in the queue"); return; }
  const s = getState();
  const playing = s.queue[s.queueIndex];
  const busy = playing && (s.ytActive || (s.status && s.status.state !== "stopped"));
  const queue = [...snap.queue];
  let index = snap.index;
  if (busy) {
    const same = (q: QueueItem) => q === playing || (q.kind === playing.kind && q.title === playing.title && (q.path ?? q.videoId) === (playing.path ?? playing.videoId));
    index = same(queue[snap.index] ?? ({} as QueueItem)) ? snap.index : queue.findIndex(same);
    if (index < 0) { index = Math.min(queue.length, snap.index + 1); queue.splice(index, 0, playing); }
  }
  setState({ queue, queueIndex: index });
  setTimeout(scheduleNext, 20);
  toast(`Undone: ${snap.what}`);
}

// ------------------------------------------------------------------ A–B loop and bookmarks
export interface Bookmark { t: number; label: string }
interface Marks { loopKey: string; a: number | null; b: number | null; bookmarks: Record<string, Bookmark[]> }
let marks: Marks = { loopKey: "", a: null, b: null, bookmarks: {} };
const subs = new Set<() => void>();
function setMarks(p: Partial<Marks>) { marks = { ...marks, ...p }; subs.forEach((f) => f()); }
export function useMarks(): Marks { return useSyncExternalStore((l) => { subs.add(l); return () => { subs.delete(l); }; }, () => marks); }
export const songKey = (it?: QueueItem | null) => (it ? it.path ?? it.videoId ?? it.title : "");
const songNow = () => { const s = getState(); return songKey(s.queue[s.queueIndex]); };

export function setLoopPoint(which: "a" | "b") {
  const key = songNow();
  if (!key) return;
  const t = livePosition();
  let { a, b } = marks.loopKey === key ? marks : { a: null, b: null };
  if (which === "a") { a = t; if (b !== null && b <= t + 0.5) b = null; }
  else {
    if (a === null) a = 0;
    if (t <= a + 0.5) { toast("Set the end of the loop after its start"); return; }
    b = t;
  }
  setMarks({ loopKey: key, a, b });
}
export function clearLoop() { setMarks({ a: null, b: null }); }

export function addBookmark() {
  const key = songNow();
  if (!key) return;
  const t = Math.max(0, livePosition());
  const list = [...(marks.bookmarks[key] ?? [])];
  if (list.some((x) => Math.abs(x.t - t) < 1)) return;
  list.push({ t, label: "" });
  list.sort((x, y) => x.t - y.t);
  saveBookmarks(key, list);
  toast("Bookmark added");
}
export function saveBookmarks(key: string, list: Bookmark[]) {
  const bookmarks = { ...marks.bookmarks, [key]: list };
  if (!list.length) delete bookmarks[key];
  setMarks({ bookmarks });
  api.setSetting("bookmarks", JSON.stringify(bookmarks)).catch(() => {});
}

let started = false;
export function initHistory() {
  if (started) return;
  started = true;
  api.getSetting("bookmarks").then((b) => { if (b) setMarks({ bookmarks: JSON.parse(b) }); }).catch(() => {});
  let last = performance.now();
  window.setInterval(() => {
    const now = performance.now();
    trackListening(Math.min(5, (now - last) / 1000));
    last = now;
  }, 1000);
  let jumped = 0;
  window.setInterval(() => {
    if (marks.b === null || marks.a === null || !live.playing) return;
    if (marks.loopKey !== songNow()) { clearLoop(); return; }
    if (livePosition() >= marks.b && performance.now() - jumped > 700) { jumped = performance.now(); seek(marks.a); }
  }, 80);
}
