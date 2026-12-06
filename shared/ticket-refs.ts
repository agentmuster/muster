// Ticket numbers a thread is about, for the stamp on its card: TIC400123, PROJ-1482. Only the title, the Inbox request
// and the owner's first messages count, so a thread that later lists other tickets is not stamped with them.

const REF = /\b(?:[A-Z]{2,5}\d{4,9}|[A-Z][A-Z0-9]{1,9}-\d{1,7})\b/g;
/** Look like ticket numbers but name standards, hashes, models and the like. */
const NOT_TICKETS = new Set(['UTF', 'ISO', 'SHA', 'MD', 'GPT', 'HTTP', 'TLS', 'SSL', 'AES', 'RSA', 'ES', 'RFC', 'COVID', 'UTC', 'GMT', 'IPV', 'X', 'PEP', 'CVE', 'WCAG', 'H', 'P']);

export function ticketRefs(texts: (string | undefined)[], max = 3) {
  const found: string[] = [];
  for (const text of texts) {
    for (const match of String(text ?? '').matchAll(REF)) {
      const ref = match[0];
      if (NOT_TICKETS.has(ref.replace(/[-\d].*$/, '')) || found.includes(ref)) continue;
      found.push(ref);
      if (found.length >= max) return found;
    }
  }
  return found;
}
