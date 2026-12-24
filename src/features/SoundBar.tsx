// Shared header for the Sound pages: switch between EQ, Time-Machine, Stems and Soundstage in one
// click, see which ones are changed from default, and reset a page (or everything) with Undo.
import { useEffect, useState } from "react";
import { defaultDsp, DspParams } from "../api";
import { Icon } from "../controls";
import { NAV } from "../nav";
import { updateDsp } from "../player";
import { setState, useStore, ViewId } from "../store";
import { defaultStudio, getStudio, setStudio, Studio } from "./EqStudio";

const PAGES = NAV.filter((n) => n.group === "Sound");
type Snap = { dsp: DspParams; studio: Studio; what: string };
let undoSnap: Snap | null = null;
let undoTimer = 0;

function pagePatch(view: ViewId | "all"): Partial<DspParams> {
  const d = defaultDsp();
  const eq = { crossfeed: d.crossfeed, replaygain: d.replaygain, rgPreampDb: d.rgPreampDb };
  const era = { era: d.era, eraAmount: d.eraAmount };
  const stems = { stems: d.stems };
  const stage = { stageEnabled: d.stageEnabled, speakers: d.speakers, room: d.room };
  const lab = { enhance: d.enhance };
  switch (view) {
    case "lab": return lab;
    case "eq": return eq;
    case "timemachine": return era;
    case "stems": return stems;
    case "soundstage": return stage;
    default: return { ...lab, ...eq, ...era, ...stems, ...stage, mono: d.mono, speed: d.speed, preservePitch: d.preservePitch };
  }
}

function changed(view: string, dsp: DspParams): boolean {
  const d = defaultDsp();
  switch (view) {
    case "lab": return dsp.enhance.on;
    case "eq": return dsp.eqEnabled || dsp.crossfeed !== d.crossfeed || dsp.replaygain !== d.replaygain || dsp.rgPreampDb !== d.rgPreampDb;
    case "timemachine": return dsp.era !== d.era;
    case "stems": return JSON.stringify(dsp.stems) !== JSON.stringify(d.stems);
    case "soundstage": return dsp.stageEnabled;
    default: return false;
  }
}

export function SoundBar() {
  const view = useStore((s) => s.view);
  const dsp = useStore((s) => s.dsp);
  const [confirm, setConfirm] = useState(false);
  const [undo, setUndo] = useState<Snap | null>(undoSnap);
  useEffect(() => { if (!confirm) return; const t = window.setTimeout(() => setConfirm(false), 4000); return () => window.clearTimeout(t); }, [confirm]);

  const reset = async (scope: ViewId | "all") => {
    const studio = await getStudio();
    const snap: Snap = { dsp: structuredClone(dsp), studio: structuredClone(studio), what: scope === "all" ? "all sound settings" : PAGES.find((p) => p.id === scope)?.label ?? "page" };
    if (scope === "eq" || scope === "all") {
      const d = defaultStudio();
      setStudio({ ...d, profiles: studio.profiles, legacy: { ...d.legacy, custom: studio.legacy.custom } }); // keep saved profiles and presets; the EQ itself goes flat and off
    }
    updateDsp(pagePatch(scope));
    undoSnap = snap;
    setUndo(snap);
    setConfirm(false);
    window.clearTimeout(undoTimer);
    undoTimer = window.setTimeout(() => { undoSnap = null; setUndo(null); }, 15000);
  };
  const doUndo = () => {
    if (!undo) return;
    setStudio(undo.studio);
    const { volume: _v, ...rest } = undo.dsp; // never jump the volume back
    updateDsp(rest);
    undoSnap = null;
    setUndo(null);
  };
  const anyChanged = PAGES.some((p) => changed(p.id, dsp)) || dsp.mono || dsp.speed !== 1;

  return (
    <div className="sound-bar">
      <div className="sound-tabs" role="tablist">
        {PAGES.map((p) => (
          <button key={p.id} role="tab" aria-selected={view === p.id} className={view === p.id ? "on" : ""} onClick={() => setState({ view: p.id })}>
            <Icon name={p.icon} size={16} /> <span>{p.label}</span>{changed(p.id, dsp) && <i className="mod-dot" title="Changed from default" />}
          </button>
        ))}
      </div>
      <span className="spacer" />
      {undo ? (
        <button className="btn small" onClick={doUndo}><Icon name="reset" size={14} /> Undo reset of {undo.what}</button>
      ) : null}
      <button className="btn small" disabled={!changed(view, dsp)} onClick={() => reset(view)} title="Put this page back to its default settings">
        <Icon name="reset" size={14} /> Reset page
      </button>
      <button className={`btn small ${confirm ? "danger" : ""}`} disabled={!anyChanged && !confirm} onClick={() => (confirm ? reset("all") : setConfirm(true))}
        title="EQ off and flat, no crossfeed, Time-Machine bypassed, stems and soundstage default, mono off, normal speed. Volume is kept.">
        {confirm ? "Click again to reset everything" : "Reset all sound"}
      </button>
    </div>
  );
}
