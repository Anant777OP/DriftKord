// Rule builder (smart playlists, color rules), virtual-tag editor and color-rule editor.
import React, { useMemo, useState } from "react";
import { Icon, IconButton, Panel, Toggle } from "../controls";
import { useStore } from "../store";
import {
  allFields, buildCtx, colorFor, compile, Cond, describe, evalFormula, fieldById, FUNCS, formulaText, Group, newColorRule,
  newGroup, newRule, opsFor, Rule, setPrefs, test, usePrefs, VirtualTag, BASE_FIELDS,
} from "../rules";

export function FieldSelect({ value, onChange, includeRandom }: { value: string; onChange: (v: string) => void; includeRandom?: boolean }) {
  usePrefs((p) => p.virtualTags);
  const fields = allFields();
  return (
    <select className="btn rule-field" value={value} onChange={(e) => onChange(e.target.value)}>
      {includeRandom && <option value="random">Random</option>}
      <optgroup label="Tags & file">{fields.filter((f) => !f.virtual).map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}</optgroup>
      {fields.some((f) => f.virtual) && <optgroup label="Virtual tags">{fields.filter((f) => f.virtual).map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}</optgroup>}
    </select>
  );
}

function RuleRow({ r, onChange, onRemove }: { r: Rule; onChange: (r: Rule) => void; onRemove: () => void }) {
  const ops = opsFor(r.field);
  const op = ops.find((o) => o.op === r.op) ?? ops[0];
  const f = fieldById(r.field);
  const ph = f?.type === "date" ? (op.op === "before" || op.op === "after" ? "2024-01-31" : "days") : f?.unit ?? "value";
  return (
    <div className="rule-row">
      <FieldSelect value={r.field} onChange={(field) => {
        const nops = opsFor(field);
        onChange({ ...r, field, op: nops.some((o) => o.op === r.op) ? r.op : nops[0].op });
      }} />
      <select className="btn rule-op" value={op.op} onChange={(e) => onChange({ ...r, op: e.target.value as Rule["op"] })}>
        {ops.map((o) => <option key={o.op} value={o.op}>{o.label}</option>)}
      </select>
      {op.arity >= 1 && <input className="rule-val" value={r.value} placeholder={ph} onChange={(e) => onChange({ ...r, value: e.target.value })} />}
      {op.arity === 2 && <><span className="muted">and</span><input className="rule-val" value={r.value2 ?? ""} placeholder={ph} onChange={(e) => onChange({ ...r, value2: e.target.value })} /></>}
      <IconButton icon="close" title="Remove rule" size={14} onClick={onRemove} />
    </div>
  );
}

export function GroupEditor({ g, onChange, onRemove, depth = 0 }: { g: Group; onChange: (g: Group) => void; onRemove?: () => void; depth?: number }) {
  const set = (i: number, c: Cond) => onChange({ ...g, rules: g.rules.map((x, k) => (k === i ? c : x)) });
  const del = (i: number) => onChange({ ...g, rules: g.rules.filter((_, k) => k !== i) });
  return (
    <div className={`rule-group depth-${Math.min(depth, 3)}`}>
      <div className="rule-group-head">
        <span>Match</span>
        <select className="btn" value={g.match} onChange={(e) => onChange({ ...g, match: e.target.value as Group["match"] })}>
          <option value="all">all</option><option value="any">any</option>
        </select>
        <span>of these rules</span>
        <span className="spacer" />
        <button className="btn small" onClick={() => onChange({ ...g, rules: [...g.rules, newRule()] })}><Icon name="plus" size={12} /> Rule</button>
        {depth < 3 && <button className="btn small" onClick={() => onChange({ ...g, rules: [...g.rules, newGroup("any", [newRule("format", "is", "FLAC"), newRule("format", "is", "ALAC")])] })}><Icon name="plus" size={12} /> Group</button>}
        {onRemove && <IconButton icon="close" title="Remove group" size={14} onClick={onRemove} />}
      </div>
      {g.rules.map((c, i) => c.kind === "rule"
        ? <RuleRow key={i} r={c} onChange={(r) => set(i, r)} onRemove={() => del(i)} />
        : <GroupEditor key={i} g={c} depth={depth + 1} onChange={(x) => set(i, x)} onRemove={() => del(i)} />)}
      {!g.rules.length && <p className="muted small">No rules — matches every track.</p>}
    </div>
  );
}

// ------------------------------------------------------------------ virtual tags
export function VirtualTagsEditor() {
  const vts = usePrefs((p) => p.virtualTags);
  const tracks = useStore((s) => s.tracks);
  const ctx = useMemo(() => buildCtx(tracks), [tracks, vts]);
  const sample = useMemo(() => {
    const withYear = tracks.filter((t) => t.year && t.album);
    return (withYear.length ? withYear : tracks).slice(0, 4);
  }, [tracks]);
  const update = (i: number, v: VirtualTag | null) => setPrefs((p) => ({ virtualTags: v ? p.virtualTags.map((x, k) => (k === i ? v : x)) : p.virtualTags.filter((_, k) => k !== i) }));
  const [help, setHelp] = useState(false);
  return (
    <Panel title="Virtual tags" actions={<>
      <button className="btn" onClick={() => setHelp(!help)}>{help ? "Hide" : "Show"} reference</button>
      <button className="btn primary" onClick={() => setPrefs((p) => ({ virtualTags: [...p.virtualTags, { name: `Tag ${p.virtualTags.length + 1}`, formula: `upper(left(artist, 1))` }] }))}><Icon name="plus" size={14} /> New tag</button>
    </>}>
      <p className="muted small">Virtual tags are calculated from your other tags and never change the audio files. Use them as library columns, in smart playlists, color rules and organize patterns (<code>{"{v:Decade}"}</code>).</p>
      {help && (
        <div className="vt-help">
          <div><b>Fields</b>: {BASE_FIELDS.map((f) => f.id).join(", ")} — or another virtual tag in [brackets]: <code>[Album status]</code></div>
          <div><b>Operators</b>: <code>+ - * / %</code>, <code>&amp;</code> joins text, <code>= != &lt; &lt;= &gt; &gt;=</code>, <code>and or not</code>, text in "quotes"</div>
          <div className="vt-funcs">{Object.entries(FUNCS).map(([k, f]) => <span key={k} title={f.help}><code>{k}({f.args})</code> {f.help}</span>)}</div>
        </div>
      )}
      {vts.map((v, i) => {
        const c = compile(v.formula);
        return (
          <div key={i} className="vt-row">
            <input className="vt-name" value={v.name} onChange={(e) => update(i, { ...v, name: e.target.value.replace(/[\]\[{}:]/g, "") })} />
            <span className="muted">=</span>
            <input className={`vt-formula ${c.ok ? "" : "bad"}`} value={v.formula} spellCheck={false} onChange={(e) => update(i, { ...v, formula: e.target.value })} />
            <IconButton icon="trash" title="Delete virtual tag" size={15} onClick={() => update(i, null)} />
            <div className="vt-preview">
              {!c.ok ? <span className="danger-text">{c.error}</span> : sample.map((t) => {
                const r = evalFormula(v.formula, t, ctx);
                return <span key={t.id} title={`${t.artist} — ${t.title}`}>{r.error ? <i className="danger-text">{r.error}</i> : formulaText(r.value) || <i className="muted">(empty)</i>}</span>;
              })}
            </div>
          </div>
        );
      })}
      {!vts.length && <p className="muted">No virtual tags.</p>}
    </Panel>
  );
}

// ------------------------------------------------------------------ color rules
export function ColorRulesEditor() {
  const rules = usePrefs((p) => p.colorRules);
  const vts = usePrefs((p) => p.virtualTags);
  const tracks = useStore((s) => s.tracks);
  const ctx = useMemo(() => buildCtx(tracks), [tracks, vts]);
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of tracks) { const r = colorFor(t, ctx, rules); if (r) m.set(r.id, (m.get(r.id) ?? 0) + 1); }
    return m;
  }, [tracks, ctx, rules]);
  const set = (i: number, r: (typeof rules)[number] | null) => setPrefs((p) => ({ colorRules: r ? p.colorRules.map((x, k) => (k === i ? r : x)) : p.colorRules.filter((_, k) => k !== i) }));
  const move = (i: number, d: number) => setPrefs((p) => {
    const l = [...p.colorRules]; const j = i + d;
    if (j < 0 || j >= l.length) return {};
    [l[i], l[j]] = [l[j], l[i]];
    return { colorRules: l };
  });
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Panel title="Color rules" actions={<button className="btn primary" onClick={() => { const r = newColorRule(); setPrefs((p) => ({ colorRules: [...p.colorRules, r] })); setOpen(r.id); }}><Icon name="plus" size={14} /> New rule</button>}>
      <p className="muted small">Highlight library rows automatically. Rules are checked top to bottom; the first match wins.</p>
      {rules.map((r, i) => (
        <div key={r.id} className={`cr-item ${r.enabled ? "" : "off"}`}>
          <div className="cr-head">
            <Toggle on={r.enabled} onChange={(enabled) => set(i, { ...r, enabled })} />
            <input type="color" value={r.color} onChange={(e) => set(i, { ...r, color: e.target.value })} title="Color" />
            <input className="cr-name" value={r.name} onChange={(e) => set(i, { ...r, name: e.target.value })} />
            <select className="btn" value={r.style} onChange={(e) => set(i, { ...r, style: e.target.value as typeof r.style })}>
              <option value="bar">Side bar</option><option value="row">Row tint</option><option value="text">Text color</option>
            </select>
            <span className={`cr-sample rc-${r.style}`} style={{ ["--rc" as string]: r.color }}>Sample row</span>
            <span className="muted small">{r.enabled ? `${counts.get(r.id) ?? 0} tracks` : "off"}</span>
            <span className="spacer" />
            <IconButton icon="up" title="Move up" size={14} onClick={() => move(i, -1)} />
            <IconButton icon="down" title="Move down" size={14} onClick={() => move(i, 1)} />
            <button className="btn small" onClick={() => setOpen(open === r.id ? null : r.id)}>{open === r.id ? "Done" : "Edit rules"}</button>
            <IconButton icon="trash" title="Delete rule" size={14} onClick={() => set(i, null)} />
          </div>
          {open === r.id ? <GroupEditor g={r.cond} onChange={(cond) => set(i, { ...r, cond })} /> : <div className="muted small cr-desc">{describe(r.cond) || "every track"}</div>}
        </div>
      ))}
    </Panel>
  );
}

/** Live count of tracks matching a group (for editors). */
export function useMatchCount(g: Group) {
  const tracks = useStore((s) => s.tracks);
  const vts = usePrefs((p) => p.virtualTags);
  return useMemo(() => { const ctx = buildCtx(tracks); return tracks.filter((t) => test(g, t, ctx)).length; }, [tracks, g, vts]);
}
