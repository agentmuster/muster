export const ago = (seconds: number) => {
  const minutes = Math.round((Date.now() / 1000 - seconds) / 60);
  return minutes < 1 ? 'just now' : minutes < 60 ? `${minutes} min ago` : `${Math.round(minutes / 60)} h ago`;
};
export const date = (seconds: number) => new Date(seconds * 1000).toLocaleDateString(undefined, {month: 'short', day: 'numeric'});
export const providerName = (engine: string) => (engine === 'claude' ? 'Claude Code' : engine === 'codex' ? 'Codex' : 'Pi');
