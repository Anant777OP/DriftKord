// Sound scenes: every sound setting (EQ, Sound Lab, stems, soundstage, crossfeed, speed …) saved
// under one name, applied with one click, optionally switched on by an output device.
import { useSyncExternalStore } from "react";
import { api, defaultDsp, DspParams, Enhance } from "./api";
import { getStudio, setStudio, Studio } from "./features/EqStudio";
import { updateDsp } from "./player";
import { getState, subscribe, toast } from "./store";

export interface Scene { id: string; name: string; dsp: Omit<DspParams, "volume">; studio: Studio; device?: string }
let scenes: Scene[] = [];
const subs = new Set<() => void>();
function put(next: Scene[], persist = true) {
  scenes = next;
  subs.forEach((f) => f());
  if (persist) api.setSetting("soundScenes", JSON.stringify(scenes)).catch(() => {});
}
export function useScenes(): Scene[] { return useSyncExternalStore((l) => { subs.add(l); return () => { subs.delete(l); }; }, () => scenes); }
export const getScenes = () => scenes;

export async function saveScene(name: string) {
  const { volume: _v, ...dsp } = structuredClone(getState().dsp);
  const studio = structuredClone(await getStudio());
  const old = scenes.find((s) => s.name.toLowerCase() === name.toLowerCase());
  if (old) put(scenes.map((s) => (s === old ? { ...old, dsp, studio } : s)));
  else put([...scenes, { id: crypto.randomUUID(), name, dsp, studio }]);
  toast(old ? `Scene “${old.name}” updated` : `Scene “${name}” saved`);
}
export async function applyScene(s: Scene) {
  // EQ profiles and presets you saved later stay available
  const now = await getStudio();
  const studio = structuredClone(s.studio);
  setStudio({ ...studio, profiles: now.profiles, legacy: { ...studio.legacy, custom: now.legacy.custom } });
  updateDsp({ ...defaultDsp(), ...structuredClone(s.dsp), volume: getState().dsp.volume }); // the volume never jumps
  toast(`Sound scene: ${s.name}`);
}
export const removeScene = (id: string) => put(scenes.filter((s) => s.id !== id));
/** Switch to a scene whenever this output device is used (one scene per device). */
export function bindScene(id: string, device: string | undefined) {
  put(scenes.map((s) => (s.id === id ? { ...s, device } : s.device === device ? { ...s, device: undefined } : s)));
}

export const LAB_PRESETS: { id: string; name: string; icon: string; desc: string; e: Omit<Enhance, "on"> }[] = [
  { id: "deep", name: "Deep bass", icon: "volume", desc: "Full low end without clipping", e: { bass: 0.7, clarity: 0.15, width: 1.05, night: 0, leveler: false } },
  { id: "vocal", name: "Clear voices", icon: "mic", desc: "Brings singers and speech forward", e: { bass: 0, clarity: 0.6, width: 0.95, night: 0.15, leveler: false } },
  { id: "wide", name: "Wide stage", icon: "soundstage", desc: "Spreads instruments, bass stays centred", e: { bass: 0.2, clarity: 0.25, width: 1.5, night: 0, leveler: false } },
  { id: "small", name: "Laptop speakers", icon: "hud", desc: "Fuller, louder sound from small speakers", e: { bass: 0.35, clarity: 0.45, width: 1.35, night: 0.45, leveler: true } },
  { id: "night", name: "Late night", icon: "moon", desc: "Quiet parts audible, loud parts tamed", e: { bass: 0.1, clarity: 0.2, width: 1, night: 0.8, leveler: true } },
];

let started = false;
export async function initScenes() {
  if (started) return;
  started = true;
  try { const raw = await api.getSetting("soundScenes"); if (raw) put(JSON.parse(raw), false); } catch { /* none yet */ }
  let device = "";
  subscribe(() => {
    const d = getState().status?.output;
    if (!d?.open || !d.deviceName || d.deviceName === device) return;
    device = d.deviceName;
    const s = scenes.find((x) => x.device === device);
    if (s) setTimeout(() => applyScene(s), 0);
  });
}
