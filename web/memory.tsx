import {useEffect, useState} from 'react';
import type {Tools} from './continuity';
import {chatDrafts} from './composer';

export function Memory({thread, call, error}: Tools) {
  const [data, set] = useState<any>(),
    [text, edit] = useState(''),
    [busy, wait] = useState(false),
    [selected, pick] = useState<string[]>([]);
  const [local, choose] = useState(false),
    [preview, show] = useState(false);
  const [previous, remember] = useState<{before: string; after: string}>();
  const current = chatDrafts.get(thread.id).text;
  const load = async (id?: string, mode?: string) => {
    wait(true);
    try {
      const response = await call({op: 'memory', id, mode, version: data?.version, rule: text, selected});
      const d = chatDrafts.get(thread.id);
      if (mode === 'change' && local && current === d.text) {
        const after = current.replaceAll(data.item.rule, () => response.item.rule);
        remember({before: current, after});
        chatDrafts.set(thread.id, {...d, text: after});
      } else if (mode === 'undo' && previous && previous.after === d.text) chatDrafts.set(thread.id, {...d, text: previous.before});
      if (mode !== 'change' || !local) remember(undefined);
      choose(false);
      pick([]);
      show(false);
      set(response);
      edit(response.item?.rule || '');
    } catch (e) {
      error(e as Error);
    } finally {
      wait(false);
    }
  };
  useEffect(() => {
    void load();
  }, []);
  return (
    <>
      <h2>Correct a lesson</h2>
      <p>Change what future runs use. Past messages and open clients keep their original text.</p>
      {!data ? (
        <p>Reading active guidance…</p>
      ) : !data.item ? (
        <p>No active lessons for this folder. Add a rule in Learnings.</p>
      ) : (
        <>
          <label>
            Applies to {data.item.scopeName}
            <select disabled={busy} value={data.item.id} onChange={(e) => void load(e.target.value)}>
              {data.rules.map((v: any) => (
                <option key={v.id} value={v.id}>
                  {v.rule}
                </option>
              ))}
            </select>
          </label>
          <label>
            New guidance
            <textarea
              maxLength={300}
              rows={2}
              value={text}
              onChange={(e) => {
                edit(e.target.value);
                show(false);
              }}
            />
          </label>
          {preview ? (
            <>
              <h3>Review the change</h3>
              <div className="cw-quote">
                − {data.item.rule}
                {'\n'}+ {text}
              </div>
              <h3>Where this appears</h3>
              {data.links.map((l: any) => (
                <div className="cw-row" key={l.id}>
                  <div>
                    <strong>{l.title}</strong>
                    {l.history && <p>Used in this task · kept as history</p>}
                    {l.checkpoint && <p>Recovery will omit the outdated instruction.</p>}
                    {l.opened && <p>Client already opened · reconcile manually</p>}
                    {l.editable && (
                      <label>
                        <input
                          type="checkbox"
                          checked={selected.includes(l.id)}
                          onChange={(e) => pick(e.target.checked ? [...selected, l.id] : selected.filter((x) => x !== l.id))}
                        />
                        Update saved handoff
                      </label>
                    )}
                  </div>
                </div>
              ))}
              {!data.links.length && <p>No saved references found.</p>}
              {current.includes(data.item.rule) && (
                <label>
                  <input type="checkbox" checked={local} onChange={(e) => choose(e.target.checked)} />
                  Update this unsent draft too
                </label>
              )}
              <button className="primary" disabled={busy} onClick={() => void load(data.item.id, 'change')}>
                Apply correction
              </button>
            </>
          ) : (
            <button disabled={busy || !text.trim() || text.trim() === data.item.rule} onClick={() => show(true)}>
              Review impact
            </button>
          )}
          {data.undo && (
            <button disabled={busy} onClick={() => void load(data.item.id, 'undo')}>
              Undo correction
            </button>
          )}
          {data.conflict && <p>Guidance or a dependent draft was edited separately. Reconcile it manually.</p>}
        </>
      )}
      <button className="quiet" disabled={busy} onClick={() => void load(data?.item?.id)}>
        Refresh lessons
      </button>
    </>
  );
}
