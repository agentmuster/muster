import {createHmac} from 'node:crypto';
import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// @ts-ignore: plain JavaScript shared with the Electron app.
import {locate, MusterClient, newlyWaiting, readEnvFile, running} from '../desktop/muster.mjs';

const home = mkdtempSync(path.join(os.tmpdir(), 'muster-desktop-'));
after(() => rmSync(home, {recursive: true, force: true}));

test('the desktop app finds Muster from its config, the installer .env, or the defaults', () => {
  const legacy = path.join(home, '.local/share/meta-agent');
  mkdirSync(legacy, {recursive: true});
  assert.deepEqual(locate(home), {
    url: 'http://127.0.0.1:47831',
    dataDir: legacy,
    serviceLabel: 'io.agentmuster.muster',
    plist: path.join(home, 'Library/LaunchAgents/io.agentmuster.muster.plist'),
  });

  mkdirSync(path.join(home, '.muster'));
  writeFileSync(path.join(home, '.muster/.env'), 'PORT=47900\n# note\nMUSTER_DATA_DIR="~/muster-data"\n');
  assert.deepEqual(readEnvFile(path.join(home, '.muster/.env')), {PORT: '47900', MUSTER_DATA_DIR: '~/muster-data'});
  const installed = locate(home);
  assert.equal(installed.url, 'http://127.0.0.1:47900');
  assert.equal(installed.dataDir, path.join(home, 'muster-data'));

  mkdirSync(path.join(home, '.config/muster'), {recursive: true});
  writeFileSync(
    path.join(home, '.config/muster/desktop.json'),
    JSON.stringify({url: 'http://127.0.0.1:47831/', serviceLabel: 'com.example.muster'}),
  );
  const configured = locate(home);
  assert.equal(configured.url, 'http://127.0.0.1:47831');
  assert.equal(configured.serviceLabel, 'com.example.muster');
  assert.equal(configured.dataDir, path.join(home, 'muster-data'));
});

test('the client signs in with the desktop key and again when its sign-in ends', async () => {
  const dataDir = path.join(home, 'data');
  mkdirSync(dataDir);
  const calls: {url: string; init: any}[] = [];
  let valid = 'first';
  let issued = 0;
  const fakeFetch = async (url: string, init: any = {}) => {
    calls.push({url, init});
    const json = (status: number, body: unknown) => new Response(JSON.stringify(body), {status});
    if (url.includes('/api/health?challenge=')) {
      const nonce = new URL(url).searchParams.get('challenge');
      return json(200, {service:'muster', protocol:1, version:'0.1.0', ok:true,
        proof:createHmac('sha256','the-key').update('muster/1/0.1.0/' + nonce).digest('hex')});
    }
    if (url.endsWith('/api/desktop/session')) {
      if (init.headers.authorization !== 'Bearer the-key' || init.headers.origin !== 'http://127.0.0.1:1')
        return json(401, {error: 'Incorrect desktop key'});
      valid = ['first', 'second'][issued++];
      return json(200, {cookie: 'meta_session', token: valid});
    }
    if (init.headers?.cookie !== 'meta_session=' + valid) return json(401, {error: 'Sign in required'});
    return json(200, [{id: 't1'}]);
  };
  const client = new MusterClient({url: 'http://127.0.0.1:1', dataDir}, fakeFetch);
  await assert.rejects(() => client.get('/threads'), /No desktop key/);

  writeFileSync(path.join(dataDir, 'desktop-key'), 'the-key\n');
  const tokens: string[] = [];
  client.onToken = (token: string) => tokens.push(token);
  assert.deepEqual(await client.get('/threads'), [{id: 't1'}]);
  valid = 'expired-on-server';
  assert.deepEqual(await client.get('/threads'), [{id: 't1'}]);
  assert.deepEqual(tokens, ['first', 'second'], 'each new sign-in is handed to the window');
});

test('only threads that newly need the owner raise a notification', () => {
  const waiting = (id: string, at: number) => ({id, attention: {kind: 'reply', label: 'Reply ready', at}});
  const first = newlyWaiting(null, [waiting('a', 1), {id: 'b'}]);
  assert.deepEqual(first.fresh, [], 'what is already waiting at start is not announced');
  const second = newlyWaiting(first.next, [waiting('a', 1), waiting('b', 5)]);
  assert.deepEqual(
    second.fresh.map((t: any) => t.id),
    ['b'],
  );
  const third = newlyWaiting(second.next, [waiting('a', 9), waiting('b', 5)]);
  assert.deepEqual(
    third.fresh.map((t: any) => t.id),
    ['a'],
    'a thread waiting again after a new reply is announced again',
  );
  assert.deepEqual(
    running([
      {id: 'x', run: {status: 'running'}},
      {id: 'y', run: {status: 'completed'}},
      {id: 'z', background: {active: 2}},
    ]).map((t: any) => t.id),
    ['x', 'z'],
  );
});

test('the Mac renderer serves only its bundled assets and only on the configured origin', async () => {
  // @ts-ignore: plain JavaScript shared with Electron.
  const {desktopAsset} = await import('../desktop/muster.mjs');
  const origin = 'http://127.0.0.1:47831';
  const asset = (path: string, method = 'GET') => desktopAsset(origin, {url: origin + path, method});
  assert.equal(asset('/__muster/?thread=abc')[0], 'ui/index.html');
  assert.equal(asset('/__muster/workspace.js')[0], 'renderer/workspace.js');
  assert.equal(asset('/__muster/workspace.css')[0], 'renderer/workspace.css');
  assert.equal(asset('/__muster/workspace.js', 'POST'), undefined);
  assert.equal(asset('/__muster/../main.mjs'), undefined);
  assert.equal(asset('/api/threads'), undefined);
  assert.equal(desktopAsset(origin, {url: 'http://example.com/__muster/', method: 'GET'}), undefined);
});

test('the Mac sidebar prioritizes attention, then active runs including background tasks', async () => {
  const {groupThreads} = await import('../desktop/ui/state.ts');
  const item = {title: 'Task', updated: 0, cwd: '/work', run: {status: 'running'}};
  const groups = groupThreads([
    {...item, id: 'stats', run: {status: 'running', task: 'stats'}},
    {...item, id: 'reply', attention: {label: 'Reply ready', kind: 'reply'}},
    {...item, id: 'run'},
    {...item, id: 'asking', question: {id: 'q', title: 'Ready?', at: 1, method: 'confirm'}},
    {...item, id: 'bg', run: {status: 'completed'}, background: {active: 1, items: [], at: 1}},
    {...item, id: 'ready', run: undefined},
  ]);
  assert.deepEqual(
    groups.map(([name, rows]) => [name, rows.map((t) => t.id)]),
    [
      ['Needs you', ['reply', 'asking']],
      ['Running', ['run', 'bg']],
      ['Recent', ['stats', 'ready']],
    ],
  );
});

test('desktop history navigation preserves selected sessions and thread IDs', async () => {
  const {readRoute, routeURL} = await import('../desktop/ui/state.ts');
  for (const tab of ['threads', 'history', 'inbox'] as const) {
    for (const id of ['', 'id-123', 'a+b&c']) {
      assert.deepEqual(readRoute(new URL(routeURL({tab, id}), 'http://localhost').search), {tab, id});
    }
  }
});

test('inbox drafts preserve the request and default to preparation', async () => {
  const {fromInbox} = await import('../desktop/ui/state.ts');
  const prepare = fromInbox('prepare', 'Example task');
  assert.match(prepare, /Do not edit files/);
  assert.ok(prepare.endsWith('Example task'));
  assert.equal(fromInbox('unknown', 'Example task'), prepare);
  const act = fromInbox('act', 'Example task');
  assert.match(act, /new branch/);
  assert.match(act, /Do not merge/);
  assert.match(act, /Do not send messages/);
});

test('window and tray share one sign-in and wait for the session cookie', async () => {
  const dataDir = path.join(home, 'shared-session');
  mkdirSync(dataDir);
  writeFileSync(path.join(dataDir, 'desktop-key'), 'synthetic');
  let attempts = 0;
  let cookie = '';
  const client = new MusterClient({url: 'http://127.0.0.1:1', dataDir}, async (url: string) => {
    if (url.includes('/api/health?challenge=')) {
      const nonce = new URL(url).searchParams.get('challenge');
      return Response.json({service:'muster',protocol:1,version:'0.1.0',ok:true,
        proof:createHmac('sha256','synthetic').update('muster/1/0.1.0/'+nonce).digest('hex')});
    }
    attempts++;
    return Response.json({token: 'desktop-cookie'});
  });
  client.onToken = async (token: string) => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    cookie = token;
  };
  const tokens = await Promise.all([client.signIn(), client.signIn()]);
  assert.equal(attempts, 1);
  assert.equal(cookie, 'desktop-cookie');
  assert.deepEqual(tokens, [cookie, cookie]);
});

test('a unified patch numbers additions, deletions and context for each hunk', async () => {
  const {numberPatch} = await import('../desktop/ui/number-patch.ts');
  const patch = [
    '--- a/file',
    '+++ b/file',
    '@@ -8,3 +12,4 @@',
    ' context',
    '-before',
    '+after',
    '+added',
    ' same',
    '@@ -19 +24 @@',
    '-old',
    '+new',
  ];
  const rows = numberPatch(patch.join('\n'));
  assert.deepEqual(
    rows.map((r) => r.text),
    patch,
  );
  assert.deepEqual(
    rows.map((r) => r.number),
    [undefined, undefined, undefined, 12, 9, 13, 14, 15, undefined, 19, 24],
  );
  assert.deepEqual(
    rows.slice(0, 3).map((r) => r.kind),
    ['', '', 'hunk'],
  );
});

test('offline preview keeps replies in memory and rejects unsupported operations', async () => {
  // @ts-ignore: shared plain JavaScript used by the Electron app.
  const {createPreview} = await import('../desktop/preview.mjs');
  const demo = createPreview();
  const req = (path: string, body?: unknown) =>
    demo.respond(
      new Request('http://muster.invalid/api' + path, body ? {method: 'POST', body: JSON.stringify(body)} : {}),
    );
  assert.equal((await (await req('/status')).json()).preview, true);
  assert.equal((await (await req('/search?q=region')).json()).results.length, 4);
  assert.equal((await (await req('/inbox')).json()).requests.length, 3);
  assert.equal((await req('/threads/1/question', {value: 'Hold off'})).status, 200);
  assert.equal(demo.threads[0].question, undefined);
  assert.equal(createPreview().threads[0].question.title, 'Should I run the backfill on staging?');
  assert.equal((await req('/threads/1/pull-requests/123/merge', {})).status, 404);
  assert.equal((await req('/browser/takeover', {})).status, 404);
});

test('the desktop relay restores a missing Origin only on same-origin API posts from Muster pages', async () => {
  // @ts-ignore: plain JavaScript shared with the Electron app.
  const {serviceRequest} = await import('../desktop/muster.mjs');
  const origin = 'http://127.0.0.1:47831';
  const other = 'http://127.0.0.1:47832';
  const url = origin + '/api/threads/a/queue';
  const init = {method: 'POST', body: '{}', headers: {'content-type': 'application/json'}};
  const referrer = origin + '/__muster/?thread=a';
  const forwarded = serviceRequest(origin, new Request(url, {...init, referrer}));
  assert.equal(forwarded.headers.get('origin'), origin);
  assert.equal(forwarded.redirect, 'error');
  assert.equal(await forwarded.text(), '{}');
  for (const request of [
    new Request(url, init),
    new Request(url, {...init, referrer: other + '/__muster/'}),
    new Request(url, {...init, referrer: origin + '/api/threads/a/files/f'}),
    new Request(other + '/api/threads/a/queue', {...init, referrer}),
    new Request(origin + '/outside', {...init, referrer}),
    new Request(url, {...init, referrer, headers: {...init.headers, origin: other}}),
    new Request(url, {...init, referrer, headers: {'content-type': 'text/plain'}}),
    new Request(url, {referrer}),
  ]) assert.equal(serviceRequest(origin, request), request);
});

test('preview keeps follow-ups ordered, isolated and held after stop, and delivers send-now once', async () => {
  // @ts-ignore: plain JavaScript shared with the Electron app.
  const {createPreview} = await import('../desktop/preview.mjs');
  const demo = createPreview();
  const post = async (path: string, body = {}) => demo.respond(new Request('http://muster.invalid/api/threads/3/' + path, {
    method: 'POST', body: JSON.stringify(body),
  }));
  const running = demo.threads.find((t: any) => t.id === '3');
  const one = await (await post('queue', {text: 'First'})).json();
  const now = await (await post('queue', {text: 'Now'})).json();
  const remove = await (await post('queue', {text: 'Discard'})).json();
  await post('queue', {text: 'Last'});
  await post('queue/initial/remove');
  await post('queue/' + remove.id + '/remove');
  await post('queue/' + now.id + '/send');
  assert.equal((await post('queue/' + now.id + '/send')).status, 404);
  await post('stop');
  assert.equal(running.queueHeld, true);
  assert.equal(running.queue[0].id, one.id);
  assert.deepEqual(running.queue.map((m: any) => m.text), ['First', 'Last']);
  assert.equal(demo.threads[0].queue, undefined);
  await post('queue/release');
  assert.deepEqual(running.queue, []);
  assert.deepEqual(running.messages.filter((m: any) => m.role === 'user').map((m: any) => m.content), ['Now', 'First', 'Last']);
  assert.equal(createPreview().threads[2].queue.length, 1);
});

test('the health check rejects an unrelated listener before attempting desktop sign-in', async () => {
  const where = {url: 'http://127.0.0.1:1'};
  for (const response of [new Response('unrelated site'), Response.json({ok: false}), Response.json({other: true})]) {
    let redirect;
    const client = new MusterClient(where, async (_url: string, init: RequestInit) => {
      redirect = init.redirect;
      return response;
    });
    assert.equal(await client.health(), false);
    assert.equal(redirect, 'error');
  }
  assert.equal(await new MusterClient(where, async () => Response.json({ok: true})).health(), false);
});
