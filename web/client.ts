// A web sample uses the exact in-memory responder that the offline Electron host uses.
// @ts-expect-error The host responder is also executable directly by Node without a build.
import {createPreview, sampleFile} from '../desktop/preview.mjs';
export {sampleFile};
export const sample = !window.musterMac && new URLSearchParams(location.search).get('sample') === '1' ? createPreview() : null;
export const storagePrefix = sample ? 'muster.demo.' : 'muster.';
export async function api(url: string, body?: unknown) {
  const init: RequestInit =
    body === undefined
      ? {credentials: 'same-origin'}
      : {
          credentials: 'same-origin',
          method: 'POST',
          headers: {'content-type': 'application/json'},
          body: JSON.stringify(body),
        };
  let response: Response;
  try {
    response = sample ? await sample.respond(new Request(new URL('/api' + url, location.origin), init)) : await fetch('/api' + url, init);
  } catch (error) {
    if (!sample) await accessExpired();
    throw error;
  }
  const data = await response.json();
  if (!response.ok) {
    if (response.status === 401) window.dispatchEvent(new Event('signed-out'));
    throw new Error(data.error || 'Request failed');
  }
  return data;
}

let reloading = false;
/**
 * When the Cloudflare Access session ends, Cloudflare answers API calls with a redirect to its sign-in
 * page, which fetch reports as a network error. A reload shows that sign-in page instead.
 */
export async function accessExpired() {
  if (reloading || location.hostname === 'localhost' || location.hostname === '127.0.0.1') return;
  try {
    const probe = await fetch('/api/health', {redirect: 'manual', cache: 'no-store'});
    if (probe.type === 'opaqueredirect') {
      reloading = true;
      location.reload();
    }
  } catch {
    // Offline; nothing to do until the connection returns.
  }
}
