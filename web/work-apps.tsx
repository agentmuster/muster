import {useEffect, useRef, useState} from 'react';
import {appIds, workApps, type AppId, type AppStatus, type WorkItem} from '../shared/work-apps';

export function WorkApps({
  api,
  next,
  editing,
  busy,
  reviewModule,
}: {
  api: (url: string, body?: unknown) => Promise<any>;
  next: (choice?: {app: AppId; item: WorkItem}) => void;
  reviewModule: (module: string) => void;
  editing: boolean;
  busy: boolean;
}) {
  const [state, setState] = useState<AppStatus>();
  const [selected, select] = useState<AppId>();
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [opened, setOpened] = useState('');
  const sequence = useRef(0);
  const pending = state?.pending;
  const current = pending?.app || selected;
  const locked = !!progress || busy;
  async function act(action: string, app = current, option?: string) {
    const seq = ++sequence.current;
    setError('');
    setProgress(
      action === 'connect' && !state?.installed
        ? 'Installing Composio for this workspace…'
        : action === 'preview'
          ? 'Checking access and loading a preview…'
          : 'Checking connection…',
    );
    try {
      const result: AppStatus = await api('/setup/work-apps', {
        action,
        app,
        option,
        id: pending?.id,
        binding: app && state?.connections[app]?.binding,
        install: action === 'connect' && state?.installed === false,
      });
      if (seq !== sequence.current) return;
      setState(result);
      if (action === 'status' && pending && !result.pending && !result.connections[pending.app]) {
        setError('The sign-in ended. Select Connect again when ready.');
      }
      const linked = app && result.connections[app] && action !== 'cancel' && action !== 'status';
      select(result.pending?.app || (linked ? app : undefined));
    } catch (e) {
      if (seq !== sequence.current) return;
      if (pending && pending.expires <= Date.now()) {
        setState(s => s && {...s, pending: undefined});
        select(undefined);
      }
      setError(e instanceof Error ? e.message : 'Could not check work apps.');
    } finally {
      if (seq === sequence.current) setProgress('');
    }
  }
  useEffect(() => {
    void act('status');
    return () => {
      sequence.current++;
    };
  }, []);
  useEffect(() => {
    if (!pending || progress) return;
    const expires = pending.expires - Date.now();
    const polling = !error && pending.url && opened === pending.id;
    const timer = window.setTimeout(
      () => void act(polling && Date.now() < pending.expires ? 'poll' : 'status'),
      Math.max(0, polling ? Math.min(2800, expires) : expires),
    );
    return () => clearTimeout(timer);
  }, [pending, progress, error, opened]);

  const connection = current && state?.connections[current];
  const name = current && workApps[current].name;
  const any = !!state && !!Object.keys(state.connections).length;
  const waiting = pending && opened === pending.id && !error;
  return (
    <>
      {!pending && !current && state && (
        <>
          {any ? (
            <p>Choose Manage to preview a message or page, or connect another app.</p>
          ) : (
            <p>
              Sign in once with your own Composio account, then approve each app. You won’t need an API key.{' '}
              <a href="https://composio.dev/pricing/for-you" target="_blank" rel="noreferrer">
                Free plan available ↗
              </a>
            </p>
          )}
          <div className="setup-box work-apps">
            {appIds.map(app => {
              const saved = state.connections[app];
              const info = workApps[app];
              return (
                <div className="setup-row" key={app}>
                  <div>
                    <strong>{info.name}</strong>
                    <div className="setup-help">{saved ? 'Linked · ' + saved.label : info.purpose}</div>
                  </div>
                  <button
                    disabled={locked || state.otherWindow}
                    aria-label={(saved ? 'Manage ' : 'Connect ') + info.name}
                    onClick={() => {
                      setError('');
                      if (saved || !state.installed) select(app);
                      else void act('connect', app);
                    }}
                  >
                    {saved ? 'Manage' : 'Connect'}
                  </button>
                </div>
              );
            })}
          </div>
          <p className="setup-help">
            Composio handles sign-in and sees requests and results. Previews run only when you ask. Nothing syncs or posts automatically.
          </p>
        </>
      )}
      {current && (
        <div className="setup-box setup-auth">
          <strong>{name}</strong>
          {pending ? (
            <>
              {pending.url ? (
                <>
                  <p>
                    {pending.step === 'login'
                      ? 'Check that your browser shows the same code. Then return here to connect ' + name + '.'
                      : 'Review the ' + name + ' account and permissions in your browser, then return here.'}
                  </p>
                  {pending.step === 'link' && current === 'microsoft_teams' && (
                    <p className="setup-help">Use a work or school account. Your administrator may need to approve access.</p>
                  )}
                  {pending.code && <code>{pending.code}</code>}
                  <a
                    target="_blank"
                    rel="noreferrer"
                    className="setup-open"
                    href={pending.url}
                    onClick={() => setOpened(pending.id)}
                  >
                    {opened === pending.id
                      ? 'Reopen browser'
                      : pending.step === 'login'
                        ? 'Sign in to Composio'
                        : 'Authorize ' + name}{' '}
                    ↗
                  </a>
                  <p className="setup-help" role="status">
                    {waiting && 'Waiting for approval. Muster checks automatically. '}
                    Link expires at {new Date(pending.expires).toLocaleTimeString()}.
                  </p>
                  <details className="setup-other" key={pending.id}>
                    <summary>Already approved in the browser?</summary>
                    <button disabled={locked} onClick={() => void act('poll')}>
                      Check approval
                    </button>
                  </details>
                </>
              ) : (
                <>
                  <p>{pending.step === 'site' ? 'Choose a Confluence site.' : 'Which account should Muster use?'}</p>
                  {pending.options?.map(o => (
                    <button key={o.id} disabled={locked} onClick={() => void act('select', current, o.id)}>
                      {o.label}
                    </button>
                  ))}
                  {pending.step === 'choose' && (
                    <button disabled={locked} onClick={() => void act('link')}>
                      Link another account
                    </button>
                  )}
                </>
              )}
              <button disabled={busy} onClick={() => void act('cancel')}>
                Cancel connection
              </button>
            </>
          ) : (
            <>
              {connection ? (
                <>
                  <p>
                    <b>Connected</b> · {connection.label}
                    <span className="setup-help"> · Verified {new Date(connection.checked).toLocaleString()}</span>
                  </p>
                  <p className="setup-help">Preview up to five items through Composio. Choose one to start a draft.</p>
                  <button className="primary" disabled={locked} onClick={() => void act('preview')}>
                    Preview {name}
                  </button>
                  <button
                    disabled={locked}
                    onClick={() => {
                      if (
                        confirm(
                          'Remove this connection from Muster and pause modules using it? Existing tasks stay here. Revoke access separately in Composio.',
                        )
                      )
                        void act('forget');
                    }}
                  >
                    Disconnect
                  </button>
                  {state?.results && !error && (
                    <div className="recent-tasks">
                      {!state.results.length && <p>Access confirmed. No recent items to show.</p>}
                      {state.results.map((item, index) => (
                        <button className="setup-task" key={index} disabled={locked} onClick={() => next({app: current, item})}>
                          <strong>{item.title}</strong>
                          <span>{item.text}</span>
                          <b>Prepare draft →</b>
                        </button>
                      ))}
                    </div>
                  )}
                  {workApps[current].module && (
                    <details className="setup-other">
                      <summary>Bring new requests into Inbox</summary>
                      <p className="setup-help">
                        Review the module, choose this account and turn it on separately. Synced messages can reach your model and
                        trigger automations.
                      </p>
                      <button disabled={locked} onClick={() => reviewModule(workApps[current].module)}>
                        {editing ? 'Review Inbox module' : 'Finish setup and review Inbox module'}
                      </button>
                    </details>
                  )}
                  <p className="setup-help">
                    Manage provider permissions in{' '}
                    <a href="https://dashboard.composio.dev/" target="_blank" rel="noreferrer">
                      Composio ↗
                    </a>
                    .
                  </p>
                </>
              ) : (
                <>
                  <p>Muster will install Composio for this workspace. Sign in to Composio, then approve {name} in your browser.</p>
                  <p className="setup-help">
                    Muster downloads the connector from GitHub and verifies it before use. Composio sees requests and results.
                  </p>
                  <button className="primary" disabled={locked} onClick={() => void act('connect')}>
                    Install and connect
                  </button>
                </>
              )}
              <button
                disabled={locked}
                onClick={() => {
                  select(undefined);
                  setError('');
                  setState(s => s && {...s, results: undefined});
                }}
              >
                Back to apps
              </button>
            </>
          )}
        </div>
      )}
      {progress && !waiting && <p role="status">{progress}</p>}
      {(error || state?.otherWindow) && (
        <p role="alert">
          {error || 'Finish connecting in the other window.'}{' '}
          <button disabled={locked} onClick={() => void act('status')}>
            Refresh connections
          </button>
        </p>
      )}
      {!pending && (!current || connection) && state && (
        <>
          <button disabled={locked} className={any && !current ? 'primary' : undefined} onClick={() => next()}>
            {editing ? 'Return to workspace' : any ? 'Choose first task' : 'Skip for now'}
          </button>
          {!editing && !any && <span className="setup-help"> Optional. Connect later in App menu → Work apps.</span>}
        </>
      )}
    </>
  );
}
