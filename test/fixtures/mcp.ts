// Disposable adapter with a deterministic RPC handshake. No OAuth or MCP traffic leaves this process.
import {mkdirSync, writeFileSync} from 'node:fs';
import path from 'node:path';
export function mcpFixture(root: string) {
  const agent = path.join(root, 'agent');
  const pkg = path.join(agent, 'npm/node_modules/pi-mcp-adapter');
  const file = path.join(agent, 'mcp.json');
  mkdirSync(pkg, {recursive: true});
  writeFileSync(
    path.join(pkg, 'package.json'),
    JSON.stringify({
      type: 'module',
      exports: {'.': './index.js', './config': './config.js', './metadata-cache': './cache.js', './oauth': './oauth.ts'},
    }),
  );
  mkdirSync(path.join(pkg, 'dist'));
  writeFileSync(
    path.join(pkg, 'oauth.ts'),
    `export function inspectMcpOAuthTokensForUrl(name: string, url: string) {
  if (name !== 'acme' || url !== 'https://acme.example/mcp') return {status: 'absent'};
  return {status: 'present', tokens: {accessToken: 'dummy-access-value'}};
}`,
  );
  writeFileSync(path.join(pkg, 'mcp-auth.ts'), 'export const getAuthStorageOptions = () => ({});');
  writeFileSync(
    path.join(pkg, 'dist/utils.js'),
    'export const resolveServerUrl = def => def.url; export const resolveBearerToken = def => def.bearerToken;',
  );
  writeFileSync(
    path.join(pkg, 'dist/mcp-bearer-store.js'),
    `export const inspectBearerTokenForUrl = name => ({status: name === 'acme-vault' ? 'present' : 'missing'});`,
  );
  writeFileSync(path.join(pkg, 'index.js'), 'export default () => {};');
  writeFileSync(
    path.join(pkg, 'config.js'),
    `import {readFileSync} from 'node:fs'; export const loadMcpConfig = () => JSON.parse(readFileSync(${JSON.stringify(file)}, 'utf8'));`,
  );
  writeFileSync(
    path.join(pkg, 'cache.js'),
    'export const loadMetadataCache = () => ({servers: {acme: {tools: [{},{},{}]}}}); export const isServerCacheValid = () => true;',
  );
  const original = {
    mcpServers: {
      acme: {url: 'https://acme.example/mcp', auth: 'oauth', headers: {'X-Test': 'dummy-private-header'}},
      'browseros-neo': {url: 'https://browser.example/mcp'},
      'acme-vault': {url: 'https://vault.example/mcp', auth: 'bearer', bearerTokenStore: true},
      'acme-unsigned': {url: 'https://unsigned.example/mcp', auth: 'oauth'},
    },
    settings: {toolPrefix: 'server'},
  };
  writeFileSync(file, JSON.stringify(original));
  const redirect = 'http://localhost:8123/callback';
  const approval = `https://acme.example/approve?redirect_uri=${encodeURIComponent(redirect)}&state=fixture-state`;
  const callback = redirect + '?code=fake-test-value&state=fixture-state';
  const bin = path.join(root, 'fake-pi');
  writeFileSync(
    bin,
    `#!${process.execPath}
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
});`,
    {mode: 0o700},
  );

  return {agent, bin, file, original, approval, callback};
}
