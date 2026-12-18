import assert from 'node:assert/strict';
import {after, test} from 'node:test';
import {mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {isMcpConnected} from '../shared/mcp-panel.js';

const root = mkdtempSync(path.join(os.tmpdir(), 'muster-mcp-panel-'));
const agent = path.join(root, 'agent');
const pkg = path.join(agent, 'npm/node_modules/pi-mcp-adapter');
const file = path.join(agent, 'mcp.json');
process.env.HOME = root;
process.env.MUSTER_DATA_DIR = path.join(root, 'data');
process.env.PI_CODING_AGENT_DIR = agent;
process.env.PI_BIN = path.join(root, 'fake-pi');
delete process.env.PI_MCP_CONFIG_MODE;
mkdirSync(pkg, {recursive: true});
writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({type: 'module', exports: {'.': './index.js', './config': './config.js', './metadata-cache': './cache.js', './oauth': './oauth.ts'}}));
mkdirSync(path.join(pkg, 'dist'));
writeFileSync(path.join(pkg, 'oauth.ts'), `export function inspectMcpOAuthTokensForUrl(name: string, url: string) {
  if (name !== 'acme' || url !== 'https://acme.example/mcp') return {status: 'absent'};
  return {status: 'present', tokens: {accessToken: 'dummy-access-value'}};
}`);
writeFileSync(path.join(pkg, 'mcp-auth.ts'), 'export const getAuthStorageOptions = () => ({});');
writeFileSync(path.join(pkg, 'dist/utils.js'), 'export const resolveServerUrl = def => def.url; export const resolveBearerToken = def => def.bearerToken;');
writeFileSync(path.join(pkg, 'dist/mcp-bearer-store.js'), `export const inspectBearerTokenForUrl = name => ({status: name === 'acme-vault' ? 'present' : 'missing'});`);
writeFileSync(path.join(pkg, 'index.js'), 'export default () => {};');
writeFileSync(path.join(pkg, 'config.js'), `import {readFileSync} from 'node:fs'; export const loadMcpConfig = () => JSON.parse(readFileSync(${JSON.stringify(file)}, 'utf8'));`);
writeFileSync(path.join(pkg, 'cache.js'), 'export const loadMetadataCache = () => ({servers: {acme: {tools: [{},{},{}]}}}); export const isServerCacheValid = () => true;');
const original = {mcpServers: {
  acme: {url: 'https://acme.example/mcp', auth: 'oauth', headers: {'X-Test': 'dummy-private-header'}},
  'browseros-neo': {url: 'https://browser.example/mcp'},
  'acme-vault': {url: 'https://vault.example/mcp', auth: 'bearer', bearerTokenStore: true},
  'acme-unsigned': {url: 'https://unsigned.example/mcp', auth: 'oauth'},
}, settings: {toolPrefix: 'server'}};
writeFileSync(file, JSON.stringify(original));
const redirect = 'http://localhost:8123/callback';
const approval = `https://acme.example/approve?redirect_uri=${encodeURIComponent(redirect)}&state=fixture-state`;
const callback = redirect + '?code=fake-test-value&state=fixture-state';
writeFileSync(process.env.PI_BIN, `#!${process.execPath}
const rl = require('node:readline').createInterface({input: process.stdin});
const emit = record => console.log(JSON.stringify(record));
const notify = message => emit({type: 'extension_ui_request', method: 'notify', message});
let command, fromCheck = false;
const done = () => emit({type: 'response', id: command.id, success: true});
rl.on('line', line => {
  const request = JSON.parse(line);
  if (request.type === 'get_commands') {
    emit({type: 'response', id: request.id, success: true, data: {commands: ['mcp', 'mcp-auth'].map(name => ({name, source: 'extension'}))}});
  } else if (request.type === 'prompt') {
    command = request;
    if (request.message === '/mcp reconnect acme') {
      fromCheck = true;
      notify('MCP: Reconnected to acme (3 tools, 0 resources)');
      done();
    } else if (request.message === '/mcp-auth acme') {
      emit({type: 'extension_ui_request', method: 'input', id: 'oauth-dialog', title: ${JSON.stringify(`Complete acme OAuth\n\nOpen authorization page\n${approval}`)}});
    }
  } else if (request.type === 'extension_ui_response' && !fromCheck) {
    if (request.id !== 'oauth-dialog' || request.value !== ${JSON.stringify(callback)}) process.exit(1);
    notify('OAuth authentication successful for "acme".');
    notify('MCP: Reconnected to acme (3 tools, 0 resources)');
    done();
  }
});`, {mode: 0o700});

const {McpPanel, serverUrl, authorization, matchesCallback} = await import('../server/mcp-panel.js');
const panel = new McpPanel();
after(() => {
  panel.shutdown();
  rmSync(root, {recursive: true, force: true});
});
const owner = 'signed-in-owner';
async function until(check: () => boolean) {
  for (let i = 0; i < 100; i++) {
    if (check()) return;
    await wait(50);
  }
  assert.fail('MCP fixture did not finish in time');
}

test('catalog strips config fields, reports cached tools, and lists BrowserOS like any server', async () => {
  const view = await panel.view(owner);
  assert.equal(view.available, true);
  assert.equal(view.servers.find(s => s.name === 'acme')?.cachedTools, 3);
  assert.equal(view.servers.find(s => s.name === 'acme')?.lastCheck, undefined);
  const browser = view.servers.find(s => s.name === 'browseros-neo')!;
  assert.equal(browser.disabled, false, 'agents get BrowserOS neo');
  assert(!('locked' in browser));
  assert.doesNotMatch(JSON.stringify(view), /dummy-private-header|X-Test|dummy-access-value/);
});

test('saved sign-ins appear as connected without a previous check or a token in the response', async () => {
  const view = await new McpPanel().view(owner);
  assert.deepEqual(view.servers.filter(isMcpConnected).map(s => s.name), ['acme', 'acme-vault']);
  assert.equal(view.servers.find(s => s.name === 'acme-unsigned')?.signIn, 'missing');
  const acme = view.servers.find(s => s.name === 'acme')!;
  assert.equal(acme.signIn, 'saved');
  assert.equal(acme.lastCheck, undefined);
  assert(!isMcpConnected({...acme, disabled: true}));
  assert(!isMcpConnected({...acme, lastCheck: {state: 'needs-auth', at: 1}}));
  assert(!isMcpConnected({...acme, signIn: undefined}), 'a cache alone does not count');
  assert(isMcpConnected({...acme, signIn: undefined, lastCheck: {state: 'reachable', at: 1}}));
});

test('add and toggle preserve existing settings and keep a private backup', async () => {
  await assert.rejects(panel.add('Acme', 'https://example.com/mcp', 'auto'), /already exists/);
  await assert.rejects(panel.add('__proto__', 'https://example.com/mcp', 'auto'), /valid MCP server name/);
  await panel.add('new-acme', 'https://acme.example/help/mcp', 'none');
  assert.equal(statSync(file + '.muster-backup').mode & 0o777, 0o600);
  assert.deepEqual(JSON.parse(readFileSync(file + '.muster-backup', 'utf8')), original);
  await panel.toggle('new-acme', false);
  const saved = JSON.parse(readFileSync(file, 'utf8'));
  assert.deepEqual(saved.mcpServers.acme, original.mcpServers.acme);
  assert.deepEqual(saved.settings, original.settings);
  assert.deepEqual(saved.mcpServers['new-acme'], {url: 'https://acme.example/help/mcp', lifecycle: 'lazy', auth: false, disabled: true});
});

test('a check records the last result separately from the tool cache', async () => {
  await panel.start(owner, 'acme', 'check');
  await until(() => !panel.status(owner).busy);
  const server = (await panel.view(owner)).servers.find(s => s.name === 'acme');
  assert.equal(server?.lastCheck?.state, 'reachable');
  assert.equal(server?.lastCheck?.tools, 3);
  assert.deepEqual(readdirSync(path.join(root, 'data/mcp-panel')), [], 'the helper override is removed when the check finishes');
});

test('OAuth stays bound to its initiating session and callback, outside thread history', async () => {
  const started = await panel.start(owner, 'acme', 'signin');
  const id = started.operation!.id;
  const helper = JSON.parse(readFileSync(path.join(root, 'data/mcp-panel', `${id}.json`), 'utf8'));
  assert.equal(helper.mcpServers['browseros-neo'].disabled, true);
  await until(() => !!panel.status(owner).operation?.authorizationUrl);
  assert.equal(panel.status(owner).operation!.authorizationUrl, approval);
  assert.equal(panel.status('other-device').operation, undefined);
  assert.throws(() => panel.callback('other-device', id, callback), /Start a new sign-in/);
  assert.throws(() => panel.callback(owner, id, callback.replace('fixture-state', 'wrong')), /does not match/);
  panel.callback(owner, id, callback);
  await until(() => !panel.status(owner).busy);
  assert.equal(panel.status(owner).result?.message, 'Signed in and checked the connection.');
  assert.doesNotMatch(JSON.stringify(await panel.view(owner)), /fake-test-value|fixture-state/);
  assert.deepEqual(readdirSync(path.join(root, 'data/mcp-panel')), [], 'sign-in leaves no helper file');
});

test('only token-free HTTPS endpoints and matching OAuth redirects are accepted', () => {
  for (const url of ['file:///tmp/server', 'https://localhost/mcp', 'https://dummy:dummy@acme.example', 'https://acme.example/mcp?token=dummy', 'https://acme.example/mcp#x']) {
    assert.throws(() => serverUrl(url), /HTTPS MCP URL/);
  }
  const expected = authorization(`Complete acme OAuth\n\n${approval}`, 'acme')!;
  assert(!matchesCallback(callback.replace('localhost:8123', 'acme.example'), expected));
  assert(!matchesCallback(callback.replace('/callback?', '/different?'), expected));
  assert(matchesCallback(callback, expected));
});
