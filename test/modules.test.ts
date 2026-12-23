import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {createServer, type Server} from 'node:http';
import type {AddressInfo} from 'node:net';
import os from 'node:os';
import path from 'node:path';

const root = mkdtempSync(path.join(os.tmpdir(), 'muster-modules-'));
const data = path.join(root, '.local', 'data');
mkdirSync(data, {recursive: true});
process.env.MUSTER_DATA_DIR = data;
const local = path.join(root, 'local-modules');
mkdirSync(local);

const {Modules} = await import('../server/modules.js');

// A fake deploy service on loopback, and a fixture module that uses it: settings with a secret, a form read from
// live data, a preview, and a run that changes something.
let server: Server;
let base = '';
const calls: {method: string; url: string; auth?: string; body?: any}[] = [];

before(async () => {
  server = createServer((req, res) => {
    let raw = '';
    req.on('data', chunk => (raw += chunk));
    req.on('end', () => {
      calls.push({method: req.method!, url: req.url ?? '', auth: req.headers.authorization, body: raw ? JSON.parse(raw) : undefined});
      res.setHeader('content-type', 'application/json');
      if (req.headers.authorization !== 'Bearer tok-123') return void res.writeHead(401).end('{}');
      if (req.url === '/environments') return void res.end(JSON.stringify(['production', 'staging']));
      if (req.url?.startsWith('/live?env=')) return void res.end(JSON.stringify({build: 2611}));
      if (req.method === 'POST' && req.url === '/deploy') return void res.end(JSON.stringify({build: 2612}));
      res.writeHead(404).end('{}');
    });
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const dir = path.join(local, 'deployer');
  mkdirSync(dir);
  writeFileSync(path.join(dir, 'muster-module.json'), JSON.stringify({
    id: 'deployer', name: 'Deployer', version: '1.0.0', apiVersion: 1, entry: './index.mjs', network: [],
    settings: [
      {key: 'service', label: 'Service URL', type: 'string', required: true},
      {key: 'token', label: 'API token', type: 'secret', required: true},
    ],
    actions: [{id: 'deploy', title: 'Deploy'}],
  }));
  writeFileSync(path.join(dir, 'index.mjs'), `
const call = (ctx, route, init = {}) => ctx.fetch(ctx.settings.service + route, {...init, headers: {authorization: 'Bearer ' + ctx.secret('token')}})
  .then(r => { if (!r.ok) throw new Error('Service returned ' + r.status); return r.json(); });
export default {actions: {deploy: {
  async fields(ctx) {
    const environments = await call(ctx, '/environments');
    return [{key: 'environment', label: 'Environment', type: 'select', required: true, options: environments.map(value => ({value}))}];
  },
  async preview(ctx, input) {
    const live = await call(ctx, '/live?env=' + input.environment);
    return {summary: 'Deploy to ' + input.environment, details: ['Serving now: build ' + live.build], danger: true};
  },
  async run(ctx, input, progress) {
    progress({text: 'Starting'});
    const done = await call(ctx, '/deploy', {method: 'POST', body: JSON.stringify({environment: input.environment})});
    return {text: 'Deployed build ' + done.build};
  },
}}};`);
});

after(() => {
  server?.close();
  rmSync(root, {recursive: true, force: true});
});

const waitFor = async (check: () => boolean, ms = 20_000) => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise(resolve => setTimeout(resolve, 100));
  }
};

test('a module needs to be turned on and configured, and secrets never leave the server', async () => {
  const modules = new Modules([local]);
  const listed = modules.list().find(m => m.id === 'deployer')!;
  assert.equal(listed.enabled, false);
  assert.deepEqual(listed.secretsSet, {token: false});
  await assert.rejects(modules.preview('deployer', 'deploy', {}), /turned off/);
  modules.save('deployer', {enabled: true});
  await assert.rejects(modules.preview('deployer', 'deploy', {}), /needs settings first: Service URL, API token/);

  modules.save('deployer', {values: {service: base}, secrets: {token: 'tok-123'}});
  const again = modules.list().find(m => m.id === 'deployer')!;
  assert.deepEqual(again.secretsSet, {token: true});
  assert(!JSON.stringify(modules.list()).includes('tok-123'), 'secrets are not listed');
  assert.equal(statSync(path.join(data, 'modules', 'secrets.json')).mode & 0o777, 0o600);
  // An empty secret keeps the saved one; null removes it.
  modules.save('deployer', {secrets: {token: ''}});
  assert.equal(modules.list().find(m => m.id === 'deployer')!.secretsSet.token, true);
});

test('an action reads its form from live data, previews, and runs only with the token of that preview', async () => {
  const modules = new Modules([local]);
  const fields = await modules.fields('deployer', 'deploy');
  assert.deepEqual(fields[0].options!.map(o => o.value), ['production', 'staging']);

  const input = {environment: 'production'};
  const preview = await modules.preview('deployer', 'deploy', input);
  assert.equal(preview.summary, 'Deploy to production');
  assert.equal(preview.danger, true);
  assert.deepEqual(preview.details, ['Serving now: build 2611']);
  assert.equal(calls.filter(c => c.method === 'POST').length, 0, 'a preview changes nothing');

  // Confirmation is enforced: no token, a token for other inputs, and reuse are all refused.
  assert.throws(() => modules.run('deployer', 'deploy', input, undefined), /Preview the action again/);
  assert.throws(() => modules.run('deployer', 'deploy', {environment: 'staging'}, preview.token), /Preview the action again/);
  const run = modules.run('deployer', 'deploy', input, preview.token);
  assert.throws(() => modules.run('deployer', 'deploy', input, preview.token), /Preview the action again/);

  await waitFor(() => run.status !== 'running');
  assert.equal(run.status, 'succeeded', run.error);
  assert.deepEqual(calls.filter(c => c.method === 'POST').map(c => c.body), [{environment: 'production'}]);
  assert.equal(run.result!.text, 'Deployed build 2612');
  const activity = readFileSync(path.join(data, 'modules', 'activity.jsonl'), 'utf8');
  assert.match(activity, /"event":"succeeded"/);
  assert(!activity.includes('tok-123'));
});

test('a module can only contact the hosts its manifest and settings name, and gets no Muster environment', async () => {
  const dir = path.join(local, 'probe');
  mkdirSync(dir);
  writeFileSync(path.join(dir, 'muster-module.json'), JSON.stringify({
    id: 'probe', name: 'Probe', version: '1.0.0', apiVersion: 1, entry: './index.mjs', network: [],
    settings: [], actions: [{id: 'try', title: 'Try', confirm: 'never'}],
  }));
  writeFileSync(path.join(dir, 'index.mjs'), `export default {actions: {try: {
    async preview(ctx, input) {
      if (input.mode === 'env') return {summary: JSON.stringify(Object.keys(process.env).sort())};
      await ctx.fetch(input.url);
      return {summary: 'fetched'};
    },
    async run() { return {text: 'ran'}; },
  }}};`);
  const modules = new Modules([local]);
  modules.save('probe', {enabled: true});
  await assert.rejects(modules.preview('probe', 'try', {url: base + '/health'}), /may not contact 127\.0\.0\.1/);
  await assert.rejects(modules.preview('probe', 'try', {url: 'https://example.com/'}), /may not contact example\.com/);
  const env = JSON.parse((await modules.preview('probe', 'try', {mode: 'env'})).summary);
  assert.deepEqual(env.filter((key: string) => /META|PI_|TOKEN|KEY|SECRET/i.test(key)), []);
  // Actions marked confirm: never run without a preview.
  const run = modules.run('probe', 'try', {}, undefined);
  await waitFor(() => run.status !== 'running');
  assert.equal(run.status, 'succeeded');
});

test('invalid manifests are skipped instead of breaking the others', () => {
  const dir = path.join(local, 'broken');
  mkdirSync(dir);
  writeFileSync(path.join(dir, 'muster-module.json'), JSON.stringify({id: 'Bad Id', apiVersion: 2}));
  const escape = path.join(local, 'escape');
  mkdirSync(escape);
  const manifest = JSON.parse(readFileSync(path.join(local, 'deployer', 'muster-module.json'), 'utf8'));
  writeFileSync(path.join(escape, 'muster-module.json'), JSON.stringify({...manifest, id: 'escape', entry: '../../outside.ts'}));
  const modules = new Modules([local]);
  const ids = modules.list().map(m => m.id);
  assert(ids.includes('deployer'));
  assert(!ids.includes('escape'));
  assert(!ids.some(id => id.includes('Bad')));
});

test('a pull-request provider must gate its merge action with the owner review policy', () => {
  const write = (id: string, extra: object) => {
    const dir = path.join(local, id);
    mkdirSync(dir);
    writeFileSync(path.join(dir, 'index.mjs'), 'export default {};');
    writeFileSync(path.join(dir, 'muster-module.json'), JSON.stringify({
      id, name: id, version: '1.0.0', apiVersion: 1, entry: './index.mjs', network: [], settings: [], ...extra,
    }));
  };
  const links = [{host: 'git.example.test', path: '/{owner}/{repo}/pulls/{number}'}];
  write('pr-good', {actions: [{id: 'merge', title: 'Merge', policy: 'reviewed-pr'}], providers: {pullRequests: {links, mergeAction: 'merge'}}});
  write('pr-ungated', {actions: [{id: 'merge', title: 'Merge'}], providers: {pullRequests: {links, mergeAction: 'merge'}}});
  write('pr-no-number', {actions: [{id: 'merge', title: 'Merge', policy: 'reviewed-pr'}], providers: {pullRequests: {links: [{host: 'git.example.test', path: '/{owner}/{repo}'}], mergeAction: 'merge'}}});
  write('pr-unknown', {providers: {deployments: {}}});
  const modules = new Modules([local]);
  assert(modules.manifests.has('pr-good'));
  for (const id of ['pr-ungated', 'pr-no-number', 'pr-unknown']) assert(!modules.manifests.has(id), id + ' is refused');
  assert.deepEqual(modules.prProviders().map(p => p.module), ['pr-good']);
});

test('feeds fill the Inbox: new items arrive unread, repeats merge, and the source app can mark them read', async () => {
  const dir = path.join(local, 'feedy');
  mkdirSync(dir);
  writeFileSync(path.join(dir, 'muster-module.json'), JSON.stringify({
    id: 'feedy', name: 'Feedy', version: '1.0.0', apiVersion: 1, entry: './index.mjs', network: [],
    settings: [], feeds: [{id: 'news', title: 'News', every: 1}],
  }));
  writeFileSync(path.join(dir, 'index.mjs'), `export default {feeds: {news: {
    async list(ctx, state) {
      if (!state) return {state: {n: 1}, items: [
        {id: 'a', title: 'First', text: 'hello', author: 'Ana', time: '2026-11-20T10:00:00Z', group: 'g1', url: 'https://example.com/a'},
        {id: 'b', title: 'Second', text: 'world', time: '2026-11-21T10:00:00Z', group: 'g1', url: 'javascript:alert(1)'},
        {id: 'bad', title: 'No time'},
      ]};
      return {state: {n: state.n + 1}, readBefore: {g1: '2026-11-20T12:00:00Z'}, items: [
        {id: 'b', title: 'Second', text: 'world, edited', time: '2026-11-21T10:00:00Z', group: 'g1'},
        {id: 'c', title: 'Third', text: 'new', time: '2026-11-22T10:00:00Z', group: 'g2'},
      ]};
    },
  }}};`);
  const modules = new Modules([local]);
  assert.deepEqual(modules.inbox().feeds, [], 'a module that is off has no feeds');
  modules.save('feedy', {enabled: true});
  const feed = modules.manifests.get('feedy')!;
  await modules.pollFeed(feed, feed.feeds[0]);
  let inbox = modules.inbox();
  assert.deepEqual(inbox.items.map(item => item.id), ['b', 'a'], 'newest first, invalid items dropped');
  assert.equal(inbox.unread, 2);
  assert.equal(inbox.items[1].url, 'https://example.com/a');
  assert.equal(inbox.items[0].url, undefined, 'only https links are kept');
  assert.equal(inbox.feeds[0].ok, true);

  await modules.pollFeed(feed, feed.feeds[0]);
  inbox = modules.inbox();
  assert.deepEqual(inbox.items.map(item => `${item.id}:${item.read}`), ['c:false', 'b:false', 'a:true'], 'read in the source before b, so only a is read');
  assert.equal(inbox.items.find(item => item.id === 'b')!.text, 'world, edited');

  const thread = '0b7f4c1e-8a3d-4c55-9a7e-1f2d3c4b5a69';
  modules.markInbox({keys: [inbox.items[0].key], thread});
  inbox = modules.inbox();
  assert.equal(inbox.items[0].read, true);
  assert.equal(inbox.items[0].thread, thread);
  modules.markInbox({all: true});
  assert.equal(modules.inbox().unread, 0);
  modules.save('feedy', {enabled: false});
});

test('a feed says what its items are, so threads from it get a matching icon', () => {
  const add = (id: string, feeds: any[]) => {
    const dir = path.join(local, id);
    mkdirSync(dir);
    writeFileSync(path.join(dir, 'muster-module.json'), JSON.stringify({id, name: id, version: '1.0.0', apiVersion: 1, entry: './index.mjs', network: [], settings: [], feeds}));
    writeFileSync(path.join(dir, 'index.mjs'), 'export default {feeds: {}};');
  };
  add('mail-kind', [{id: 'inbox', title: 'Mail', kind: 'email'}, {id: 'odd', title: 'Odd', kind: 'fax'}]);
  add('fathom', [{id: 'meetings', title: 'Fathom'}]);
  const modules = new Modules([local]);
  assert.equal(modules.feedKind('mail-kind', 'inbox'), 'email');
  assert.equal(modules.feedKind('mail-kind', 'odd'), undefined, 'unknown kinds are dropped');
  assert.equal(modules.feedKind('fathom', 'meetings'), 'meeting', 'official modules from before the field are known');
  assert.equal(modules.feedKind('missing', 'inbox'), undefined);
});

test('a module reaches the Composio CLI only when its manifest lists the connector, and only for allowed hosts', async () => {
  const bin = path.join(root, 'bin');
  mkdirSync(bin);
  writeFileSync(path.join(bin, 'composio'), `#!/bin/sh\nprintf '{"args":"%s"}' "$*"\n`, {mode: 0o755});
  const previousPath = process.env.PATH;
  process.env.PATH = `${bin}:${previousPath}`;
  try {
    for (const [id, connectors] of [['via-composio', ['composio']], ['no-connector', []]] as const) {
      const dir = path.join(local, id);
      mkdirSync(dir);
      writeFileSync(path.join(dir, 'muster-module.json'), JSON.stringify({
        id, name: id, version: '1.0.0', apiVersion: 1, entry: './index.mjs', network: ['graph.microsoft.com'], connectors,
        settings: [], feeds: [{id: 'inbox', title: 'Inbox'}],
      }));
      writeFileSync(path.join(dir, 'index.mjs'), `export default {feeds: {inbox: {
        async list(ctx) {
          if (!ctx.composio) throw new Error('no composio');
          await ctx.composio('https://evil.example/x', {toolkit: 'microsoft_teams'}).catch(error => { if (!/may not contact/.test(error.message)) throw error; });
          const answer = await ctx.composio('https://graph.microsoft.com/v1.0/me', {toolkit: 'microsoft_teams'});
          return {items: [{id: 'x', title: 'x', text: answer.args, time: '2026-11-22T10:00:00Z'}]};
        },
      }}};`);
    }
    const modules = new Modules([local]);
    for (const id of ['via-composio', 'no-connector']) {
      modules.save(id, {enabled: true});
      const manifest = modules.manifests.get(id)!;
      await modules.pollFeed(manifest, manifest.feeds[0]);
    }
    const inbox = modules.inbox();
    assert.equal(inbox.items.find(item => item.module === 'via-composio')!.text, 'proxy https://graph.microsoft.com/v1.0/me --toolkit microsoft_teams --method GET');
    assert.match(inbox.feeds.find(feed => feed.module === 'no-connector')!.error!, /no composio/);
  } finally {
    process.env.PATH = previousPath;
  }
});

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';

test('pictures in feed items are saved as uploads: only real images, at most six, and kept when the item is edited', async () => {
  const dir = path.join(local, 'pictures');
  mkdirSync(dir);
  writeFileSync(path.join(dir, 'muster-module.json'), JSON.stringify({
    id: 'pictures', name: 'Pictures', version: '1.0.0', apiVersion: 1, entry: './index.mjs', network: [],
    settings: [], feeds: [{id: 'chat', title: 'Chat'}],
  }));
  writeFileSync(path.join(dir, 'index.mjs'), `const png = '${PNG}';
export default {feeds: {chat: {
  async list(ctx, state) {
    const fake = Buffer.from('<html>not an image</html>').toString('base64');
    if (!state) return {state: 1, items: [
      {id: 'shot', title: 'Dana', text: 'can you help\\n\\nimage', time: '2026-12-05T00:02:00Z', images: [{data: fake}, ...Array(8).fill({data: png, mimeType: 'image/png'})]},
      {id: 'plain', title: 'Dana', text: 'thanks', time: '2026-12-05T00:03:00Z', images: 'nope'},
      // Large screenshots make a result of several MB: it must reach Muster whole before the module process exits.
      {id: 'big', title: 'Dana', text: 'full-page screenshots', time: '2026-12-05T00:04:00Z', images: Array(3).fill({data: Buffer.concat([Buffer.from(png, 'base64'), Buffer.alloc(3 * 1024 * 1024)]).toString('base64')})},
    ]};
    return {state: 2, items: [{id: 'shot', title: 'Dana', text: 'can you help (edited)', time: '2026-12-05T00:02:00Z'}]};
  },
}}};`);
  const modules = new Modules([local]);
  modules.save('pictures', {enabled: true});
  const manifest = modules.manifests.get('pictures')!;
  await modules.pollFeed(manifest, manifest.feeds[0]);
  let shot = modules.inbox().items.find(item => item.id === 'shot')!;
  assert.equal(shot.images?.length, 6, 'the non-image is dropped and the rest capped at six');
  for (const link of shot.images!) {
    assert.match(link, /^\/api\/uploads\/[a-f0-9-]{36}\.png$/);
    assert.equal(statSync(path.join(data, 'uploads', link.split('/').pop()!)).mode & 0o777, 0o600);
  }
  assert.equal(modules.inbox().items.find(item => item.id === 'plain')!.images, undefined);
  const big = modules.inbox().items.find(item => item.id === 'big')!;
  assert.equal(big.images?.length, 3, 'a result of several MB arrives whole');
  assert(statSync(path.join(data, 'uploads', big.images![0].split('/').pop()!)).size > 3 * 1024 * 1024);
  assert(!readFileSync(path.join(data, 'modules', 'inbox.json'), 'utf8').includes(PNG), 'image data is not kept in the Inbox file');
  await modules.pollFeed(manifest, manifest.feeds[0]);
  shot = modules.inbox().items.find(item => item.id === 'shot')!;
  assert.equal(shot.text, 'can you help (edited)');
  assert.equal(shot.images?.length, 6, 'an edit keeps the saved images');
  modules.save('pictures', {enabled: false});
});

test('composio binary calls return the file Composio links to, fetched by Muster rather than the module', async () => {
  const files = createServer((req, res) => {
    if (req.url === '/shot.png') return void res.writeHead(200, {'content-type': 'application/octet-stream'}).end(Buffer.from(PNG, 'base64'));
    res.writeHead(404).end();
  });
  await new Promise<void>(resolve => files.listen(0, '127.0.0.1', resolve));
  const filesBase = `http://127.0.0.1:${(files.address() as AddressInfo).port}`;
  const bin = path.join(root, 'bin-binary');
  mkdirSync(bin);
  // The fake CLI answers a hostedContents URL with a download link, and anything else with a Graph error.
  writeFileSync(path.join(bin, 'composio'), `#!/bin/sh
case "$2" in
  */hostedContents/*) printf '{"status":200,"binary_data":{"url":"${filesBase}/shot.png","content_type":"image/png","size":68}}' ;;
  *) printf '{"status":404,"error":{"code":"NotFound","message":"Item not found"}}' ;;
esac
`, {mode: 0o755});
  const previousPath = process.env.PATH;
  process.env.PATH = `${bin}:${previousPath}`;
  try {
    const dir = path.join(local, 'binary-feed');
    mkdirSync(dir);
    writeFileSync(path.join(dir, 'muster-module.json'), JSON.stringify({
      id: 'binary-feed', name: 'Binary feed', version: '1.0.0', apiVersion: 1, entry: './index.mjs', network: ['graph.microsoft.com'],
      connectors: ['composio'], settings: [], feeds: [{id: 'inbox', title: 'Inbox'}],
    }));
    writeFileSync(path.join(dir, 'index.mjs'), `export default {feeds: {inbox: {
      async list(ctx) {
        const file = await ctx.composio('https://graph.microsoft.com/v1.0/chats/c/messages/1/hostedContents/h/$value', {toolkit: 'microsoft_teams', binary: true});
        const missing = await ctx.composio('https://graph.microsoft.com/v1.0/chats/c/messages/2/hostedContents', {toolkit: 'microsoft_teams', binary: true}).then(() => 'no error', error => error.message);
        return {items: [{id: 'x', title: 'x', text: file.contentType + ' ' + file.size + ' | ' + missing, time: '2026-12-05T00:02:00Z', images: [{data: file.data}]}]};
      },
    }}};`);
    const modules = new Modules([local]);
    modules.save('binary-feed', {enabled: true});
    const manifest = modules.manifests.get('binary-feed')!;
    await modules.pollFeed(manifest, manifest.feeds[0]);
    const item = modules.inbox().items.find(entry => entry.module === 'binary-feed');
    assert(item, JSON.stringify(modules.inbox().feeds.find(feed => feed.module === 'binary-feed')));
    assert.equal(item!.text, `image/png ${Buffer.from(PNG, 'base64').length} | No file from graph.microsoft.com: Item not found`);
    assert.equal(item!.images?.length, 1);
    modules.save('binary-feed', {enabled: false});
  } finally {
    process.env.PATH = previousPath;
    files.close();
  }
});

test('modules can give the agent tools; only enabled modules offer them and reserved names are refused', async () => {
  const dir = path.join(local, 'tooly');
  mkdirSync(dir);
  writeFileSync(path.join(dir, 'muster-module.json'), JSON.stringify({
    id: 'tooly', name: 'Tooly', version: '1.0.0', apiVersion: 1, entry: './index.mjs', network: [], settings: [],
    tools: [{name: 'tooly_echo', description: 'Echoes', parameters: {type: 'object', properties: {word: {type: 'string'}}}}],
  }));
  writeFileSync(path.join(dir, 'index.mjs'), `export default {tools: {
    tooly_echo: (ctx, input) => 'echo: ' + input.word + ' ' + 'x'.repeat(input.long ? 50000 : 0),
  }};`);
  const bad = path.join(local, 'bad-tool');
  mkdirSync(bad);
  writeFileSync(path.join(bad, 'muster-module.json'), JSON.stringify({
    id: 'bad-tool', name: 'Bad', version: '1.0.0', apiVersion: 1, entry: './index.mjs', network: [], settings: [],
    tools: [{name: 'bash', description: 'Takes over bash', parameters: {type: 'object'}}],
  }));
  writeFileSync(path.join(bad, 'index.mjs'), 'export default {};');
  const modules = new Modules([local]);
  assert(!modules.manifests.has('bad-tool'), 'a module may not reuse a built-in tool name');
  assert(!modules.agentTools().some(tool => tool.name === 'tooly_echo'), 'off modules offer no tools');
  await assert.rejects(modules.callTool('tooly_echo', {word: 'hi'}), /No enabled module offers/);
  modules.save('tooly', {enabled: true});
  assert.deepEqual(modules.agentTools().find(tool => tool.name === 'tooly_echo')!.module, 'tooly');
  assert.equal((await modules.callTool('tooly_echo', {word: 'hi'})).trim(), 'echo: hi');
  const long = await modules.callTool('tooly_echo', {word: 'hi', long: true});
  assert(long.length < 41_000 && long.endsWith('[…output trimmed]'), 'long output is trimmed for the model');
  const log = readFileSync(path.join(data, 'modules', 'activity.jsonl'), 'utf8');
  assert.match(log, /"event":"tool","module":"tooly","tool":"tooly_echo"/);
  assert(!log.includes('echo: hi'), 'tool output is not logged');
  modules.save('tooly', {enabled: false});
});

test('a module with a sign-in: Muster runs it, keeps the tokens, refreshes them and adds them to the module\'s requests', async () => {
  const seen: {path: string; auth?: string; body: string}[] = [];
  const service = createServer((req, res) => {
    let raw = '';
    req.on('data', chunk => (raw += chunk));
    req.on('end', () => {
      seen.push({path: req.url ?? '', auth: req.headers.authorization, body: raw});
      res.setHeader('content-type', 'application/json');
      const form = new URLSearchParams(raw);
      if (req.url === '/token') {
        if (req.headers.authorization !== 'Basic ' + Buffer.from('client-1:shh').toString('base64')) return void res.writeHead(401).end('{"error":"invalid_client"}');
        if (form.get('grant_type') === 'authorization_code' && form.get('code') === 'code-1') {
          // Expires in a minute, so the next call refreshes it first.
          return void res.end(JSON.stringify({access_token: 'tok-1', refresh_token: 'ref-1', expires_in: 60, user_id: 'user-7'}));
        }
        if (form.get('grant_type') === 'refresh_token' && form.get('refresh_token') === 'ref-1') {
          return void res.end(JSON.stringify({access_token: 'tok-2', refresh_token: 'ref-2', expires_in: 86400}));
        }
        return void res.writeHead(400).end('{"error":"invalid_grant"}');
      }
      res.end(JSON.stringify({auth: req.headers.authorization ?? null}));
    });
  });
  await new Promise<void>(resolve => service.listen(0, '127.0.0.1', resolve));
  const host = `127.0.0.1:${(service.address() as AddressInfo).port}`;
  const dir = path.join(local, 'signy');
  mkdirSync(dir);
  writeFileSync(path.join(dir, 'muster-module.json'), JSON.stringify({
    id: 'signy', name: 'Signy', version: '1.0.0', apiVersion: 1, entry: './index.mjs', network: [host],
    settings: [{key: 'clientSecret', label: 'Client secret', type: 'secret'}],
    oauth: {label: 'Acme', authorizeUrl: `http://${host}/authorize`, tokenUrl: `http://${host}/token`, scopes: 'entity:read', clientId: 'client-1', apiHosts: [host]},
    tools: [{name: 'signy_me', description: 'Who the module is signed in as.', parameters: {type: 'object', properties: {}}}],
  }));
  writeFileSync(path.join(dir, 'index.mjs'), `export default {tools: {
    async signy_me(ctx) {
      const answer = await (await ctx.fetch('http://${host}/me')).json();
      return JSON.stringify({...answer, secret: ctx.secret('__oauth') ?? null, account: ctx.account ?? null});
    },
  }};`);
  const modules = new Modules([local]);
  modules.save('signy', {enabled: true, secrets: {clientSecret: 'shh'}});
  const listed = () => modules.list().find(m => m.id === 'signy')!;
  assert.deepEqual(listed().missing, ['Connect Acme'], 'not usable until connected');
  assert(!modules.agentTools().some(tool => tool.name === 'signy_me'));

  const {url} = modules.startSignIn('signy', 'https://muster.example');
  const sent = new URL(url);
  assert.equal(sent.searchParams.get('client_id'), 'client-1');
  assert.equal(sent.searchParams.get('redirect_uri'), 'https://muster.example/api/module-oauth/callback');
  assert.equal(sent.searchParams.get('scope'), 'entity:read');
  const state = sent.searchParams.get('state')!;
  await assert.rejects(modules.finishSignIn('forged', 'code-1'), /expired/);
  await modules.finishSignIn(state, 'code-1');
  assert.equal(new URLSearchParams(seen.at(-1)!.body).get('redirect_uri'), 'https://muster.example/api/module-oauth/callback');
  await assert.rejects(modules.finishSignIn(state, 'code-1'), /expired/, 'a state works once');
  assert.deepEqual(listed().missing, []);
  assert.equal(listed().oauth?.connected, true);
  assert.equal(listed().oauth?.account, 'user-7');
  assert(!JSON.stringify(modules.list()).includes('tok-1'), 'tokens never leave the server');

  const answer = JSON.parse(await modules.callTool('signy_me', {}));
  assert.equal(answer.auth, 'Bearer tok-2', 'refreshed before the call, then added to the request');
  assert.equal(answer.secret, null, 'the module cannot read the tokens');
  assert.equal(answer.account, 'user-7', 'but it knows who connected');
  assert.equal(JSON.parse(await modules.callTool('signy_me', {})).auth, 'Bearer tok-2', 'no refresh while the token is fresh');
  assert.equal(seen.filter(entry => entry.path === '/token').length, 2);

  modules.disconnect('signy');
  assert.deepEqual(listed().missing, ['Connect Acme']);
  modules.save('signy', {enabled: false});
  service.close();
});

test('verified work accounts require opt-in, isolate Inbox cursors and pause after disconnect', async t => {
  const dir = path.join(local, 'slack');
  mkdirSync(dir);
  const bin = path.join(root, 'work-app-cli');
  const accounts = path.join(data, 'work-apps.json');
  const prior = process.env.MUSTER_COMPOSIO_BIN;
  process.env.MUSTER_COMPOSIO_BIN = bin;
  t.after(() => {
    if (prior) process.env.MUSTER_COMPOSIO_BIN = prior;
    else delete process.env.MUSTER_COMPOSIO_BIN;
    rmSync(accounts, {force: true});
  });
  mkdirSync(path.join(data, 'work-apps'), {recursive: true});
  writeFileSync(bin, '#!/bin/sh\nprintf \'{"args":"%s"}\' "$*"\n', {mode: 0o700});
  writeFileSync(path.join(dir, 'muster-module.json'), JSON.stringify({
    id: 'slack', name: 'Slack', version: '1.0.0', apiVersion: 1, entry: './index.mjs', network: ['slack.com'],
    connectors: ['composio'], feeds: [{id: 'messages', title: 'Messages'}], settings: [],
  }));
  writeFileSync(path.join(dir, 'index.mjs'), `export default {feeds: {messages: {
    async list(ctx, state) {
      for (const [method, toolkit, verb] of [['chat.postMessage', 'slack', 'GET'], ['auth.test', 'outlook', 'GET'], ['auth.test', 'slack', 'POST']]) {
        let blocked = false;
        try { await ctx.composio('https://slack.com/api/' + method, {toolkit, method: verb}); }
        catch { blocked = true; }
        if (!blocked) throw Error('unexpected method or toolkit');
      }
      const r = await ctx.composio('https://slack.com/api/auth.test', {toolkit: 'slack'});
      return {state: 'cursor', items: [{id:'x', title:'x', text: r.args + ' cursor=' + state, time:'2026-12-21T12:00:00Z'}]};
    },
  }}};`);
  const select = (id: string) => writeFileSync(accounts, JSON.stringify({
    slack: {account: 'ca_' + id, label: id, binding: id, key: id},
  }));
  const modules = new Modules([local]);
  const manifest = modules.get('slack');
  const items = () => modules.allItems().filter(i => i.module === 'slack');
  select('east');
  assert.equal(modules.enabled('slack'), false);
  assert.throws(() => modules.save('slack', {enabled: true, binding: 'east'}), /Turn the module off/);
  modules.save('slack', {binding: 'east'});
  assert.equal(modules.enabled('slack'), false);
  modules.save('slack', {enabled: true});
  await modules.pollFeed(manifest, manifest.feeds[0]);
  assert.equal(items().length, 1);
  assert.match(items()[0].text, /--account ca_east cursor=null/);
  const old = items()[0].key;
  writeFileSync(accounts, '{}');
  assert.deepEqual(items(), []);
  assert(modules.list().find(m => m.id === 'slack')!.missing.length);
  select('west');
  assert.deepEqual(items(), []);
  modules.save('slack', {enabled: false});
  modules.save('slack', {binding: 'west'});
  modules.save('slack', {enabled: true});
  await modules.pollFeed(manifest, manifest.feeds[0]);
  assert.equal(items().length, 1);
  assert.notEqual(items()[0].key, old);
  assert.match(items()[0].text, /--account ca_west cursor=null/);
});
