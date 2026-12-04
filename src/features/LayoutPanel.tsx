// Settings → Layout & panels: sidebar, right-hand panel, Now Playing sections, playlists tabs,
// library columns, mini player and Theater Mode.
import { IconButton, Panel, Segmented, Toggle } from "../controls";
import { toggleHud } from "../player";
import { setState, useStore } from "../store";
import { DEFAULT_COLUMNS, NP_SECTIONS, NpSection, setLayout, setPrefs, usePrefs } from "../rules";

export function LayoutPanel({ onTheater }: { onTheater: () => void }) {
  const l = usePrefs((p) => p.layout);
  const cols = usePrefs((p) => p.columns);
  const hudOpen = useStore((s) => s.hudOpen);
  const label = (id: NpSection) => NP_SECTIONS.find((s) => s.id === id)?.label ?? id;
  const move = (i: number, d: number) => {
    const n = [...l.npOrder]; const j = i + d;
    if (j < 0 || j >= n.length) return;
    [n[i], n[j]] = [n[j], n[i]];
    setLayout({ npOrder: n });
  };
  return (
    <Panel title="Layout & panels">
      <div className="layout-grid">
        <div className="field">
          <span>Navigation sidebar</span>
          <Segmented value={l.nav} onChange={(nav) => setLayout({ nav })} options={[{ value: "full", label: "Full" }, { value: "icons", label: "Icons only" }, { value: "hidden", label: "Hidden" }]} />
        </div>
        <div className="field">
          <span>Right-hand panel (on every page except Now Playing)</span>
          <Segmented value={l.aside} onChange={(aside) => setLayout({ aside })} options={[
            { value: "none", label: "None" }, { value: "queue", label: "Queue" }, { value: "lyrics", label: "Lyrics" }, { value: "artist", label: "Artist" }, { value: "cover", label: "Now playing" },
          ]} />
        </div>
      </div>
      <div className="field">
        <span>Now Playing sections — order and visibility</span>
        <div className="np-order">
          {l.npOrder.map((id, i) => (
            <div key={id} className={`np-order-row ${l.npHidden.includes(id) ? "off" : ""}`}>
              <Toggle on={!l.npHidden.includes(id)} onChange={(v) => setLayout({ npHidden: v ? l.npHidden.filter((x) => x !== id) : [...l.npHidden, id] })} label={label(id)} />
              <span className="spacer" />
              <IconButton icon="up" title="Move up" size={13} onClick={() => move(i, -1)} />
              <IconButton icon="down" title="Move down" size={13} onClick={() => move(i, 1)} />
            </div>
          ))}
        </div>
      </div>
      <div className="tool-opts">
        <Toggle on={l.tabbedPlaylists} onChange={(v) => setLayout({ tabbedPlaylists: v })} label="Open playlists in tabs" />
        <Toggle on={l.compactRows} onChange={(v) => setLayout({ compactRows: v })} label="Compact library rows" />
        <span className="muted small">{cols.length} library columns</span>
        <button className="btn small" onClick={() => setState({ view: "library" })}>Choose columns…</button>
        <button className="btn small" onClick={() => setPrefs({ columns: DEFAULT_COLUMNS })}>Reset columns</button>
      </div>
      <div className="tool-opts">
        <button className={`btn ${hudOpen ? "on" : ""}`} onClick={() => toggleHud()}>{hudOpen ? "Close" : "Open"} mini player</button>
        <button className="btn" onClick={onTheater}>Theater Mode</button>
        <span className="muted small">Shortcuts: <b>T</b> Theater Mode · <b>C</b> Cinema · <b>Esc</b> to leave</span>
      </div>
    </Panel>
  );
}
