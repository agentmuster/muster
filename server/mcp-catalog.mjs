// Read the desktop catalog with the adapter's own merge and cache rules. Stdout carries only display fields.
import {createRequire} from 'node:module';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const [agentDir, cwd] = process.argv.slice(2);
const require = createRequire(path.join(agentDir, 'npm', 'package.json'));
try {
  const entry = require.resolve('pi-mcp-adapter');
  const {loadMcpConfig} = await import(pathToFileURL(require.resolve('pi-mcp-adapter/config')).href);
  const {loadMetadataCache, isServerCacheValid} = await import(pathToFileURL(require.resolve('pi-mcp-adapter/metadata-cache')).href);
  const config = loadMcpConfig(undefined, cwd);
  const cache = loadMetadataCache();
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
      cachedTools: Array.isArray(cached?.tools) && isServerCacheValid(cached, def) ? cached.tools.length : undefined,
    };
  });
  process.stdout.write(JSON.stringify({entry, servers}));
} catch {
  // An older or missing adapter cannot provide this catalog. Never relay config parse errors to the UI.
  process.exitCode = 1;
}
