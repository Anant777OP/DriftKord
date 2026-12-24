// Sound Lab: the everyday sound controls in plain words, one-tap presets, and sound scenes.
import { useState } from "react";
import { Enhance } from "../api";
import { Icon, IconButton, Panel, Slider, Toggle } from "../controls";
import { updateDsp } from "../player";
import { applyScene, bindScene, LAB_PRESETS, removeScene, saveScene, useScenes } from "../scenes";
import { getState, setState, useStore } from "../store";
import { routedSvc } from "../streaming";

export function SoundLab() {
  const e = useStore((s) => s.dsp.enhance);
  const scenes = useScenes();
  const device = useStore((s) => s.status?.output.deviceName ?? "");
  const direct = useStore((s) => s.ytActive && !routedSvc(s));
  const [name, setName] = useState("");
  const set = (p: Partial<Enhance>) => updateDsp({ enhance: { ...getState().dsp.enhance, on: true, ...p } });
  const same = (p: Omit<Enhance, "on">) => e.on && (Object.keys(p) as (keyof typeof p)[]).every((k) => e[k] === p[k]);
  const rows: { k: "bass" | "clarity" | "night"; label: string; desc: string }[] = [
    { k: "bass", label: "Bass", desc: "Deeper, fuller low end" },
    { k: "clarity", label: "Clarity", desc: "More detail in voices and cymbals" },
    { k: "night", label: "Night mode", desc: "Quiet parts up, loud parts down" },
  ];
  return (
    <div className="view lab">
      {direct && <p className="lab-note">The song playing now comes straight from its streaming service, so these settings can't change it. They apply to your library and to services routed through DriftKord.</p>}
      <div className="lab-presets">
        {LAB_PRESETS.map((p) => (
          <button key={p.id} className={`lab-preset ${same(p.e) ? "on" : ""}`} aria-pressed={same(p.e)} onClick={() => (same(p.e) ? set({ on: false }) : set(p.e))}>
            <Icon name={p.icon} size={20} /><strong>{p.name}</strong><span>{p.desc}</span>
          </button>
        ))}
      </div>
      <Panel title="Fine-tune" actions={<Toggle on={e.on} onChange={(on) => set({ on })} label={e.on ? "On" : "Off"} />}>
        <div className={`lab-rows ${e.on ? "" : "off"}`}>
          {rows.map((r) => (
            <div key={r.k} className="lab-row">
              <div><strong>{r.label}</strong><span className="muted small">{r.desc}</span></div>
              <Slider kind="fader" value={e[r.k]} onChange={(v) => set({ [r.k]: Math.round(v * 100) / 100 })} label={r.label} />
              <output>{Math.round(e[r.k] * 100)}%</output>
            </div>
          ))}
          <div className="lab-row">
            <div><strong>Width</strong><span className="muted small">Middle is as recorded, left is mono</span></div>
            <Slider kind="fader" value={e.width / 2} onChange={(v) => set({ width: Math.abs(v - 0.5) < 0.02 ? 1 : Math.round(v * 200) / 100 })} label="Width" />
            <output>{Math.round(e.width * 100)}%</output>
          </div>
          <div className="lab-row">
            <div><strong>Volume leveler</strong><span className="muted small">Brings quiet and loud songs to the same level</span></div>
            <Toggle on={e.leveler} onChange={(leveler) => set({ leveler })} />
          </div>
        </div>
        <p className="muted small">A limiter runs last, so no setting here can make the sound clip. Turning everything off restores bit-perfect playback.</p>
      </Panel>
      <Panel title="Sound scenes">
        <p className="muted small">A scene remembers all your sound settings together: EQ, Sound Lab, stems, soundstage, crossfeed and speed. Tie one to a device and it switches on by itself.</p>
        <form className="scene-save" onSubmit={(ev) => { ev.preventDefault(); if (name.trim()) { saveScene(name.trim()); setName(""); } }}>
          <input value={name} onChange={(ev) => setName(ev.target.value)} placeholder="Name, e.g. Headphones" maxLength={40} aria-label="Scene name" />
          <button className="btn primary" disabled={!name.trim()}>Save current sound</button>
        </form>
        <div className="scene-list">
          {scenes.map((s) => (
            <div key={s.id} className="scene-row">
              <button className="scene-name" onClick={() => applyScene(s)}><Icon name="play" size={13} /> {s.name}</button>
              <span className="muted small ellipsis">{s.device ? `Switches on with ${s.device}` : ""}</span>
              {device && <button className="btn small" onClick={() => bindScene(s.id, s.device === device ? undefined : device)} title={device}>{s.device === device ? "Unlink device" : "Use with this device"}</button>}
              <button className="btn small" onClick={() => saveScene(s.name)} title="Replace this scene with the current sound">Update</button>
              <IconButton icon="trash" size={14} title={`Delete ${s.name}`} onClick={() => removeScene(s.id)} />
            </div>
          ))}
          {!scenes.length && <p className="muted">No scenes yet. Set the sound you like, then save it here.</p>}
        </div>
        <div><button className="btn small ghost" onClick={() => setState({ view: "eq" })}>Open the full EQ</button></div>
      </Panel>
    </div>
  );
}
