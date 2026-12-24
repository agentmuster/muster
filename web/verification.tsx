import {useEffect, useState} from 'react';
import type {Tools} from './continuity';
type State = Awaited<ReturnType<typeof import('../server/verification').verification>>;
export function Verification({call, error, thread}: Tools) {
  const [state, set] = useState<State>(),
    [confirm, ask] = useState(false),
    [running, wait] = useState(false),
    [copied, copy] = useState(false);
  async function run(mode = 'read') {
    wait(true);
    ask(false);
    copy(false);
    try {
      set(await call({op: 'verification', mode, approval: state?.approval}));
    } catch (e) {
      error(e as Error);
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    void run();
  }, []);
  const last = state?.last;
  const brief = last
    ? 'node --test · ' +
      last.result +
      ' · ' +
      last.count +
      ' passed · ' +
      last.revision.slice(0, 12) +
      ' · ' +
      last.env +
      ' · ' +
      new Date(last.at).toLocaleString() +
      (state?.stale ? ' · Recheck required' : ' · Local snapshot ' + last.stamp.slice(0, 8))
    : '';
  return (
    <>
      <h2>Completion checks</h2>
      <p>Local test evidence for this thread. Covers only tests discovered by Node.</p>
      {state && (
        <>
          <div className="cw-quote">
            {state.revision?.slice(0, 10) || 'No Git commit'} · {state.dirty} local changes<p>{state.env}</p>
          </div>
          {last && (
            <>
              <h3>{state.stale ? 'Recheck required' : last.result}</h3>
              <p>{brief}</p>
              <p>Exit status · {last.code ?? 'unavailable'}</p>
              <button
                onClick={() =>
                  navigator.clipboard
                    .writeText(brief)
                    .then(() => copy(true))
                    .catch(error)
                }
              >
                {copied ? 'Copied' : 'Copy review brief'}
              </button>
            </>
          )}
          <h3>Run a local check</h3>
          <code>node --test</code>
          <p title={thread.cwd}>
            {thread.cwd.split('/').pop()} · {state.env}
          </p>
          {running || state.active ? (
            <button
              onClick={() =>
                call({op: 'verification', mode: 'cancel'})
                  .then(() => {
                    if (!running) void run();
                  })
                  .catch(error)
              }
            >
              Cancel check
            </button>
          ) : confirm ? (
            <>
              <p role="alert">
                This runs repository code with your account permissions in {thread.cwd}. Run only if you trust this project.
              </p>
              <button className="primary" onClick={() => run('run')}>
                Confirm test run
              </button>
              <button onClick={() => ask(false)}>Cancel</button>
            </>
          ) : (
            <div className="cw-actions">
              <button disabled={!state.available} onClick={() => ask(true)}>
                Review test run
              </button>
              <button onClick={() => run()}>Refresh checks</button>
            </div>
          )}
        </>
      )}
    </>
  );
}
