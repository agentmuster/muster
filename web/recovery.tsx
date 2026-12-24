import {useEffect, useState} from 'react';
import type {Tools} from './continuity';
import {type Checkpoint} from '../shared/recovery';
export function Recovery({call, error, draft, thread, preview}: Tools) {
  const [data, set] = useState<Checkpoint>(),
    [chosen, pick] = useState<number[]>([]),
    [hidden, hide] = useState<number[]>([]);
  useEffect(() => {
    if (preview)
      set({
        run: 'sample',
        reason: 'Sample',
        at: 0,
        summary: 'Recover 64 missing accounts.',
        items: [{id: 'example', role: 'user', text: 'Leave retries unchanged.'}],
      });
    else call({op: 'recovery'}).then(set).catch(error);
  }, [thread.run?.id]);
  if (!data) return <p>Checking saved context…</p>;
  const restore = async () => {
    try {
      if (!preview) {
        const latest = await call({op: 'recovery'});
        if (JSON.stringify(latest) !== JSON.stringify(data)) {
          set(latest);
          pick([]);
          hide([]);
          throw Error('The conversation changed. Review the new context.');
        }
      }
      draft('Carry forward these reviewed constraints and observations:\n' + chosen.map((i) => '• ' + data.items[i].text).join('\n'));
    } catch (e) {
      error(e as Error);
    }
  };
  return (
    <>
      <h2>Context recovery</h2>
      <p>{data.reason} · Compare the exact wording before you restore anything.</p>
      <h3>Visible summary</h3>
      <div className="cw-quote">{data.summary || 'No summary is available. Review the original messages below.'}</div>
      <h3>{data.summary ? 'Missing from the wording' : 'Earlier instructions and attempts'}</h3>
      <p>A paraphrase may still be present. Leave superseded instructions unchecked.</p>
      {data.items.map((m, i) =>
        hidden.includes(i) ? null : (
          <div className="cw-row" key={i}>
            <div>
              <label>
                <input
                  type="checkbox"
                  checked={chosen.includes(i)}
                  onChange={(e) => pick(e.target.checked ? [...chosen, i] : chosen.filter((n) => n !== i))}
                />
                {m.text}
              </label>
              <small>
                {m.role === 'user' ? 'You' : 'Agent'} · {m.id.slice(0, 8)}
              </small>{' '}
              <button
                className="quiet"
                onClick={() => {
                  pick(chosen.filter((n) => n !== i));
                  hide([...hidden, i]);
                }}
              >
                Dismiss
              </button>
            </div>
          </div>
        ),
      )}
      {!data.items.length && <p>No additional constraints detected.</p>}
      <button className="primary" disabled={!chosen.length} onClick={restore}>
        Restore to draft
      </button>
      {hidden.length > 0 && <button onClick={() => hide([])}>Show dismissed</button>}
    </>
  );
}
