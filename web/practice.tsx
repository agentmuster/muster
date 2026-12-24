import {useState} from 'react';
import type {Tools} from './continuity';
type Option = {
  rule: {from: string; to: string; version: string};
  cases: {at: number; engine: string; then: string}[];
  passed: boolean;
  checks: {ok: boolean; name: string}[];
};
type Result = {
  active?: Option['rule'];
  events: {event: string}[];
  options: Option[];
  sessions: number;
  patterns: {sessions: number; signature: string[]; median_steps: number; failed_steps: number}[];
};
export function Practice({call, error, preview}: Tools) {
  const [busy, setBusy] = useState(false),
    [data, set] = useState<Result>(),
    [tested, test] = useState('');
  async function run(mode = 'report', version = '') {
    setBusy(true);
    try {
      if (mode !== 'report') await call({op: 'practice', mode, version});
      set(await call({op: 'practice'}));
      test('');
    } catch (e) {
      error(e as Error);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <h2>Repeated work</h2>
      <p>Toolsmith · Last 90 days in this folder, limited to your chosen history. Local analysis only.</p>
      {preview ? (
        <p>Open a real project to inspect your own history.</p>
      ) : busy ? (
        <button onClick={() => void call({op: 'practice', mode: 'cancel'}).catch(error)}>Cancel scan</button>
      ) : (
        <button onClick={() => run()}>{data ? 'Refresh report' : 'Scan this project'}</button>
      )}
      {data && (
        <>
          <h3>{data.sessions} sessions with tool activity</h3>
          {data.active && (
            <div className="cw-quote">
              Enabled · {data.active.from} → {data.active.to}
              <p>Latest outcomes · {data.events.map((e) => e.event).join(', ') || 'Waiting for the next matching task'}</p>
              <button onClick={() => run('undo', data.active?.version)}>Roll back</button>
            </div>
          )}
          {data.options
            .filter((o) => o.rule.version !== data.active?.version)
            .map(({rule, cases, checks, passed}) => (
              <div key={rule.version}>
                <h3>Try a different command</h3>
                <div className="cw-quote">
                  <code>
                    {rule.from} → {rule.to}
                  </code>
                </div>
                <p>
                  In {cases.length} sessions the first command failed. Compare the command that followed it with this suggestion.
                  Confirm the connection before enabling this suggestion.
                </p>
                <details>
                  <summary>Inspect runs</summary>
                  {cases.map((x) => (
                    <p key={x.at}>
                      {x.engine} · {new Date(x.at).toLocaleString()} · {x.then}
                    </p>
                  ))}
                </details>
                {tested === rule.version ? (
                  <>
                    <p>Testing the recommendation only. No shell commands run.</p>
                    {checks.map((c) => (
                      <div key={c.name} className="cw-row">
                        <i className={c.ok ? 'confirmed' : 'changed'}>{c.ok ? '✓' : '!'}</i>
                        {c.name}
                      </div>
                    ))}
                    {!passed && <p role="alert">Follow-up commands differ. This suggestion cannot be enabled.</p>}
                    <p>
                      Pause the first matching Pi call in each task and suggest the alternative. You can override it. Replaces any
                      active rule for this folder.
                    </p>
                    <button disabled={!passed || busy} className="primary" onClick={() => run('approve', rule.version)}>
                      Enable suggestion
                    </button>
                  </>
                ) : (
                  <button className="primary" onClick={() => test(rule.version)}>
                    Test suggestion
                  </button>
                )}
                <button className="quiet" onClick={() => run('ignore', rule.version)}>
                  Intentional
                </button>
              </div>
            ))}
          {!data.options.length && !data.patterns.length && <p>No repeated patterns across three independent sessions yet.</p>}
          {data.patterns.map((p) => (
            <div className="cw-row" key={p.signature.join('|')}>
              <div>
                <strong>{p.signature.join(' → ')}</strong>
                <p>
                  {p.sessions} sessions · {p.median_steps} typical steps · {p.failed_steps} failed steps
                </p>
              </div>
            </div>
          ))}
        </>
      )}
    </>
  );
}
