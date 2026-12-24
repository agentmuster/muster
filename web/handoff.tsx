import {useEffect, useState} from 'react';
import type {Tools} from './continuity';
export function Handoff({thread, call, error, transfer}: Tools) {
  const [target, pick] = useState('pi'),
    [text, edit] = useState(''),
    [busy, set] = useState(false);
  const [saved, mark] = useState(false);
  const [data, load] = useState<{prior?: string; version: string; codex: boolean; claude: boolean; enabled: boolean}>();
  useEffect(() => {
    call({op: 'handoff'})
      .then((d) => {
        load(d);
        edit(d.text);
        if (d.target) pick(d.target);
      })
      .catch(error);
  }, []);
  const native = target !== 'pi';
  const ok = data && (!native || (data.enabled && (target === 'codex' ? data.codex : data.claude)));
  async function open() {
    set(true);
    try {
      const {id} = await call({op: 'handoff', mode: 'open', version: data?.version, target, text});
      transfer(target, id, text);
    } catch (e) {
      error(e as Error);
    } finally {
      set(false);
    }
  }
  if (!data) return <p>Checking installed clients…</p>;
  return (
    <>
      <h2>Continue elsewhere</h2>
      <p>New session · Original history stays intact.</p>
      <label>
        Destination
        <select
          aria-label="Destination"
          value={target}
          onChange={(e) => {
            pick(e.target.value);
            mark(false);
          }}
        >
          <option value="pi">Pi · Muster draft</option>
          <option value="codex">Codex CLI {data.codex ? '' : '· unavailable'}</option>
          <option value="claude">Claude Code {data.claude ? '' : '· unavailable'}</option>
        </select>
      </label>
      <h3>Working folder</h3>
      <p title={thread.cwd}>
        …/{thread.cwd.split('/').pop()} ·{' '}
        <button className="quiet" onClick={() => window.alert(thread.cwd)}>
          Show full path
        </button>
      </p>
      <label>
        Handoff · editable
        <textarea
          rows={7}
          maxLength={4000}
          value={text}
          onChange={(e) => {
            edit(e.target.value);
            mark(false);
          }}
        />
      </label>
      {data.prior && (
        <details>
          <summary>Earlier unsent version · recheck before use</summary>
          <div className="cw-quote">{data.prior}</div>
        </details>
      )}
      {native && (
        <p>
          {!data.enabled ? 'Turn on Terminal to open native clients. ' : ''}Check login and quota in the receiving client. At its
          prompt, insert the draft and review before submitting.
        </p>
      )}
      <div className="cw-actions">
        <button className="primary" disabled={!ok || busy || !text.trim()} onClick={open}>
          {native ? 'Open client' : 'Open Pi draft'}
        </button>
        <button
          disabled={busy || !text.trim() || saved}
          onClick={() =>
            call({op: 'handoff', mode: 'save', version: data.version, target, text})
              .then(() => mark(true))
              .catch(error)
          }
        >
          {saved ? 'Draft saved' : 'Save draft'}
        </button>
        <button onClick={() => navigator.clipboard.writeText(text).catch(error)}>Copy handoff</button>
      </div>
    </>
  );
}
