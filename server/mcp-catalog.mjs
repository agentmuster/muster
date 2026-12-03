// Use the adapter's config, cache and credential inspectors. Stdout carries only display fields.
import {createRequire} from 'node:module';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const [agentDir, cwd] = process.argv.slice(2);
const require = createRequire(path.join(agentDir, 'npm', 'package.json'));

async function credentialInspector(entry, config) {
  try {
    // The adapter ships its public OAuth inspector as TypeScript. Older versions
    // can still provide config and cached tool counts without this inspector.
    const {register} = await import('tsx/esm/api');
    register();
    const dir = path.dirname(entry);
    const {inspectMcpOAuthTokensForUrl} = await import(pathToFileURL(require.resolve('pi-mcp-adapter/oauth')).href);
    const {getAuthStorageOptions} = await import(pathToFileURL(path.join(dir, 'mcp-auth.ts')).href);
    const {resolveServerUrl, resolveBearerToken} = await import(pathToFileURL(path.join(dir, 'dist/utils.js')).href);
    const {inspectBearerTokenForUrl} = await import(pathToFileURL(path.join(dir, 'dist/mcp-bearer-store.js')).href);
    const options = getAuthStorageOptions(config.settings?.oauthDir, cwd);
    return (name, def) => {
      try {
        const url = resolveServerUrl(def);
        if (!url) return;
        if (def.auth === 'bearer') {
          if (resolveBearerToken(def)) return 'saved';
          if (def.bearerToken !== undefined || def.bearerTokenEnv !== undefined || !def.bearerTokenStore) return;
          const {status} = inspectBearerTokenForUrl(name, url);
          if (status === 'present') return 'saved';
          if (status !== 'unavailable') return 'missing';
        } else if (def.auth !== false && def.oauth !== false) {
          const result = inspectMcpOAuthTokensForUrl(name, url, options);
          if (result.status === 'present') {
            if (!result.tokens.expiresAt || result.tokens.expiresAt > Date.now() / 1000 || result.tokens.refreshToken) return 'saved';
            return 'missing';
          }
          if (result.status === 'absent' && def.auth === 'oauth') return 'missing';
        }
      } catch {
        // An unavailable credential store is not evidence the owner has signed out.
      }
    };
  } catch {
    return () => undefined;
  }
}

try {
  const entry = require.resolve('pi-mcp-adapter');
  const {loadMcpConfig} = await import(pathToFileURL(require.resolve('pi-mcp-adapter/config')).href);
  const {loadMetadataCache, isServerCacheValid} = await import(pathToFileURL(require.resolve('pi-mcp-adapter/metadata-cache')).href);
  const config = loadMcpConfig(undefined, cwd);
  const cache = loadMetadataCache();
  const credential = await credentialInspector(entry, config);
  const servers = Object.entries(config.mcpServers).map(([name, def]) => {
    let host;
    try {
      host = new URL(def.url).hostname;
    } catch {}
    const cached = cache?.servers?.[name];
    return {
      name,
      host,
      transport: def.url ? 'http' : 'local',
      auth: def.auth === false ? 'none' : ['oauth', 'bearer'].includes(def.auth) ? def.auth : 'auto',
      disabled: def.disabled === true,
      signIn: !def.disabled && !/browseros/i.test(`${name} ${host ?? ''}`) ? credential(name, def) : undefined,
      cachedTools: Array.isArray(cached?.tools) && isServerCacheValid(cached, def) ? cached.tools.length : undefined,
    };
  });
  process.stdout.write(JSON.stringify({entry, servers}));
} catch {
  // An older or missing adapter cannot provide this catalog. Never relay config parse errors to the UI.
  process.exitCode = 1;
}
