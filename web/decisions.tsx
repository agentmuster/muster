import {useEffect, useState} from 'react';
import type {Tools} from './continuity';
type Entry = {id: string; text: string; source: string; accepted?: boolean; missing?: boolean; at?: number};
type State = {
  approved: string;
  items: Entry[];
  history: Entry[];
  version: string;
  changes: {file: string; line: string; location: string}[];
  diffAvailable: boolean;
};
export function Decisions({call, draft, error}: Tools) {
  const [data, set] = useState<State>(),
    [source, select] = useState(''),
    [text, edit] = useState('');
  async function load(accept?: boolean) {
    try {
      const d = await call({
        op: 'decisions',
        mode: accept !== undefined ? 'save' : 'read',
        source,
        text,
        accept,
        version: data?.version,
      });
      set(d);
      edit('');
      select('');
    } catch (e) {
      error(e as Error);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  if (!data) return <p>Reading this task’s decisions…</p>;
  return (
    <>
      <h2>Decision history</h2>
      <p>Dispatcher · Follow a request from discussion to code.</p>
      {data.history.map((m, i) => (
        <div className="cw-row" key={i}>
          <i className={m.accepted ? 'confirmed' : 'changed'}>{m.accepted ? '✓' : '…'}</i>
          <div>
            <small>
              {m.accepted ? 'Accepted' : 'Deferred'} · {m.source} · {new Date(m.at!).toLocaleTimeString()}
            </small>
            <div>{m.text}</div>
          </div>
        </div>
      ))}
      {data.approved && (
        <>
          <h3>Current decision</h3>
          <div className="cw-quote">{data.approved}</div>
          <h3>Related edits · review required</h3>
          {data.changes.map((c, i) => (
            <div key={i}>
              <small>
                {c.file} · {c.location}
              </small>
              <pre>{c.line}</pre>
            </div>
          ))}
          {!data.changes.length && (
            <p>{data.diffAvailable ? 'No matching terms in tracked edits. Check the full diff.' : 'Diff unavailable.'}</p>
          )}
          <button onClick={() => draft('Review this decision against the current diff: ' + data.approved)}>
            Prepare review draft
          </button>
        </>
      )}
      <label>
        Source
        <select value={source} onChange={(e) => select(e.target.value)}>
          <option value="">Add an owner note</option>
          {data.items.map((m) => (
            <option disabled={m.missing} value={m.id} key={m.id}>
              {m.source} · {m.text.slice(0, 65)}
            </option>
          ))}
        </select>
      </label>
      {source ? (
        <p>{data.items.find((m) => m.id === source)?.text}</p>
      ) : (
        <label>
          Decision
          <textarea placeholder="What did we agree to?" value={text} onChange={(e) => edit(e.target.value)} />
        </label>
      )}
      <div className="cw-actions">
        <button disabled={!source && !text.trim()} className="primary" onClick={() => load(true)}>
          Accept decision
        </button>
        <button disabled={!source && !text.trim()} onClick={() => load(false)}>
          Defer
        </button>
        <button onClick={() => load()}>Refresh</button>
      </div>
      <p>Records your review here. Held messages stay in the queue until you send them.</p>
    </>
  );
}
