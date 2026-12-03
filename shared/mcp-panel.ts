export type McpServer = {
  name: string;
  transport: 'http' | 'local';
  host?: string;
  auth: 'auto' | 'oauth' | 'bearer' | 'none';
  disabled: boolean;
  locked: boolean;
  cachedTools?: number;
  signIn?: 'saved' | 'missing';
  lastCheck?: {state: 'reachable' | 'needs-auth' | 'failed'; tools?: number; message?: string; at: number};
};

export type McpOperation = {
  id: string;
  name: string;
  action: 'check' | 'signin';
  authorizationUrl?: string;
};

export type McpPanelData = {
  available: boolean;
  servers: McpServer[];
  busy: boolean;
  operation?: McpOperation;
  result?: {name: string; message: string; error: boolean};
};

/** A saved sign-in is enough to list a server here, unless the latest check failed. */
export function isMcpConnected(server: McpServer): boolean {
  if (server.disabled || server.locked) return false;
  return server.lastCheck ? server.lastCheck.state === 'reachable' : server.signIn === 'saved';
}

export const validMcpName = (name: unknown): name is string =>
  typeof name === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,79}$/.test(name) &&
  !['constructor', 'prototype'].includes(name.toLowerCase());
