import {useEffect, useState} from 'react';
import {api} from './client';
import type {Tools} from './continuity';
import type {Attempts} from '../server/repetition';
export function Repeated({thread, call, error, draft}: Tools) {
  const [data, set] = useState<{item?: Attempts; suggestion?: string; active?: boolean}>();
  const check = (dismiss?: string) => call({op: 'repeated', dismiss}).then(set).catch(error);
  useEffect(() => {
    void check();
    const timer = setInterval(() => void check(), 3000);
    return () => clearInterval(timer);
  }, [thread.run?.id]);
  const item = data?.item;
  return (
    <>
      <h2>Repeated failures</h2>
      <p>Checks for the same error and command on an unchanged checkout.</p>
      {item ? (
        <>
          <h3>{item.count} identical failures</h3>
          <div className="cw-quote">
            <code>{item.command}</code>
            <p>{item.error}</p>
          </div>
          <p>
            {data?.suggestion
              ? 'Reviewed alternative · ' + data.suggestion
              : 'No approved fix for this command yet. Check the inputs before trying again.'}
          </p>
          <div className="cw-actions">
            {data?.active && (
              <button
                onClick={() =>
                  api('/threads/' + thread.id + '/stop', {})
                    .then(() => check())
                    .catch(error)
                }
              >
                Stop this run
              </button>
            )}
            <button
              className="primary"
              onClick={() =>
                draft(
                  data?.suggestion
                    ? 'Check whether this approved alternative fits: ' + data.suggestion
                    : 'Inspect why the same check failed three times. Verify the inputs before retrying.',
                )
              }
            >
              Prepare next step
            </button>
            <button onClick={() => check(item.key)}>Dismiss</button>
          </div>
        </>
      ) : (
        <p>No current matching failures.</p>
      )}
      <button onClick={() => check()}>Check again</button>
    </>
  );
}
