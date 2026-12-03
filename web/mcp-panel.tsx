import {useEffect, useState} from 'react';
import {isMcpConnected, type McpPanelData, type McpServer} from '../shared/mcp-panel';
import {Modal} from './modules';
import './mcp-panel.css';

type Api = (url: string, body?: unknown) => Promise<any>;
const authLabel = {auto: 'Auto-detect', oauth: 'OAuth', bearer: 'Bearer token', none: 'No sign-in'};

function serverStatus(server: McpServer) {
  if (server.disabled) return 'Disabled';
  if (server.lastCheck?.state === 'reachable') return `Last check passed · ${server.lastCheck.tools ?? 0} tools`;
  if (server.lastCheck?.state === 'needs-auth') return 'Needs sign-in';
  if (server.lastCheck?.state === 'failed') return 'Last check failed';
  if (server.signIn === 'missing') return 'Needs sign-in';
  if (server.signIn === 'saved') return server.cachedTools === undefined ? 'Signed in' : `Signed in · ${server.cachedTools} cached tools`;
  return server.cachedTools === undefined ? 'Not checked' : `${server.cachedTools} cached tools`;
}

export function McpConnections({api, close}: {api: Api; close: () => void}) {
  const [data, setData] = useState<McpPanelData>();
  const [error, setError] = useState('');
  const [working, setWorking] = useState(false);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState({name: '', url: '', auth: 'auto'});
  const [callback, setCallback] = useState('');
  const load = () => api('/mcp').then(setData);
  useEffect(() => { void load().catch(e => setError(e.message)); }, []);
  useEffect(() => {
    if (!data?.busy) return;
    let active = true;
    let timer: number;
    const poll = async () => {
      try {
        const status = await api('/mcp/operation');
        if (!active) return;
        if (status.busy) {
          setData(current => current && {...current, ...status});
          timer = window.setTimeout(poll, 1000);
        } else {
          const next = await api('/mcp');
          if (active) {
            setCallback('');
            setData(next);
          }
        }
      } catch (e: any) {
        if (active) {
          setError(e.message);
          timer = window.setTimeout(poll, 3000);
        }
      }
    };
    timer = window.setTimeout(poll, 1000);
    return () => { active = false; window.clearTimeout(timer); };
  }, [data?.busy]);
  const run = async (work: () => Promise<void>) => {
    setWorking(true);
    setError('');
    try { await work(); }
    catch (e: any) { setError(e.message); }
    finally { setWorking(false); }
  };
  const operation = data?.operation;
  const disabled = working || !!data?.busy;
  const connected = data?.servers.filter(isMcpConnected) ?? [];
  const other = data?.servers.filter(server => !isMcpConnected(server)) ?? [];
  const updateOperation = async (route: string, body: unknown) => {
    const status = await api(route, body);
    if (!status.busy) await load();
    else setData(current => current && {...current, ...status});
  };
  const renderServer = (server: McpServer) => (
    <section className="mcp-connection" key={server.name}>
      <strong>
        {server.name}
        {isMcpConnected(server) && (
          <svg className="mcp-connected-tick" viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true">
            <path d="m3 8 3 3 7-7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </strong>
      <p className="muted">{server.host ?? (server.transport === 'local' ? 'Local server' : 'HTTP server')} · {authLabel[server.auth]}</p>
      <p>{serverStatus(server)}{server.lastCheck && ` · ${new Date(server.lastCheck.at).toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'})}`}</p>
      {server.lastCheck?.message && <small className="muted">{server.lastCheck.message}</small>}
      {server.locked ? <small className="muted">Use the BrowserOS button for browser work in Muster.</small> : (
        <div className="mcp-buttons">
          <button disabled={disabled || server.disabled} onClick={() => void run(() => updateOperation('/mcp/operation', {name: server.name, action: 'check'}))}>Check connection</button>
          {!server.disabled && server.transport === 'http' && ['auto', 'oauth'].includes(server.auth) && (
            <button disabled={disabled} onClick={() => void run(() => updateOperation('/mcp/operation', {name: server.name, action: 'signin'}))}>{server.signIn === 'saved' && server.lastCheck?.state !== 'needs-auth' ? 'Sign in again' : 'Sign in'}</button>
          )}
          <button disabled={disabled} onClick={() => void run(async () => setData(await api('/mcp/enabled', {name: server.name, enabled: server.disabled})))}>{server.disabled ? 'Enable' : 'Disable'}</button>
        </div>
      )}
    </section>
  );
  return (
    <Modal title="MCP connections" close={close}>
      <p className="muted">Manage Pi's desktop MCP servers. Changes apply to new Pi processes. Project config may override desktop settings.</p>
      {error && <p className="run-error" role="alert">{error}</p>}
      {!data && !error && <p>Loading servers…</p>}
      {data && !data.available && <p>Install or update pi-mcp-adapter in Pi to use this panel. If Pi uses exclusive MCP config, manage servers on the desktop.</p>}
      {operation && (
        <section className="mcp-operation" aria-label="MCP operation">
          <strong>{operation.action === 'signin' ? `Sign in to ${operation.name}` : `Checking ${operation.name}…`}</strong>
          {operation.action === 'signin' && (
            <p role="status">{operation.authorizationUrl ? 'Approve access in the desktop browser.' : 'Waiting for the sign-in page or the server’s reply…'}</p>
          )}
          {operation.authorizationUrl && (
            <>
              <a href={operation.authorizationUrl} target="_blank" rel="noopener noreferrer">Open approval page ↗</a>
              <details>
                <summary>Signing in from another device?</summary>
                <p>Approve access, then paste the final address here if the browser cannot reach the desktop callback.</p>
                <form className="mcp-callback" onSubmit={e => {
                  e.preventDefault();
                  const url = callback;
                  setCallback('');
                  void run(() => updateOperation('/mcp/callback', {id: operation.id, url}));
                }}>
                  <input type="password" aria-label="OAuth callback address" autoComplete="off" spellCheck={false} value={callback} onChange={e => setCallback(e.target.value)} />
                  <button disabled={working || !callback.trim()}>Complete sign-in</button>
                </form>
              </details>
            </>
          )}
          <button className="quiet" disabled={working} onClick={() => {
            setCallback('');
            void run(() => updateOperation('/mcp/cancel', {id: operation.id}));
          }}>Cancel</button>
        </section>
      )}
      {data?.busy && !operation && <p role="status">An MCP operation is running on another signed-in device.</p>}
      {data?.result && <p role="status" className={data.result.error ? 'run-error' : 'muted'}>{data.result.name}: {data.result.message}</p>}
      {data?.available && (
        <>
          {!data.servers.length && <p>No desktop MCP servers yet.</p>}
          {!!connected.length && (
            <section className="mcp-connections-list" aria-labelledby="mcp-connected">
              <h3 id="mcp-connected">Connected <span>{connected.length}</span></h3>
              <p className="muted">Signed in on this desktop or passed a connection check. Pi opens connections as needed.</p>
              {connected.map(renderServer)}
            </section>
          )}
          {!!other.length && (
            <section className="mcp-connections-list" aria-labelledby="mcp-other">
              <h3 id="mcp-other">Other servers <span>{other.length}</span></h3>
              {other.map(renderServer)}
            </section>
          )}
          {!adding ? <button className="primary" disabled={disabled} onClick={() => setAdding(true)}>Add server</button> : (
            <form className="mcp-add" onSubmit={e => {
              e.preventDefault();
              void run(async () => {
                setData(await api('/mcp/servers', draft));
                setDraft({name: '', url: '', auth: 'auto'});
                setAdding(false);
              });
            }}>
              <label>Name<input required maxLength={80} value={draft.name} onChange={e => setDraft({...draft, name: e.target.value})} placeholder="acme" /></label>
              <label>MCP URL<input type="url" required maxLength={2000} value={draft.url} onChange={e => setDraft({...draft, url: e.target.value})} placeholder="https://example.com/mcp" /></label>
              <label>Sign-in method<select value={draft.auth} onChange={e => setDraft({...draft, auth: e.target.value})}>
                <option value="auto">Auto-detect</option>
                <option value="oauth">OAuth</option>
                <option value="none">No sign-in</option>
              </select></label>
              <small className="muted">Only add servers you trust. Set up local commands and bearer tokens in Pi on the desktop.</small>
              <div className="mcp-buttons">
                <button className="primary" disabled={disabled}>Save server</button>
                <button type="button" onClick={() => setAdding(false)}>Cancel</button>
              </div>
            </form>
          )}
        </>
      )}
    </Modal>
  );
}
