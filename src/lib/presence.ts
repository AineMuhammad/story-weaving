// Best-effort, single-instance presence tracking for the "someone is
// writing..." indicator. It's an in-memory Map, so it only sees clients
// currently routed to the same Fluid Compute instance — acceptable for a
// nice-to-have that never affects correctness. See README's known
// limitations.
const typing = new Map<string, number>();
const TYPING_TTL_MS = 4000;

export function markTyping(ipHash: string) {
  typing.set(ipHash, Date.now());
}

export function isAnyoneElseTyping(excludeIpHash: string): boolean {
  const now = Date.now();
  for (const [ipHash, ts] of typing) {
    if (now - ts > TYPING_TTL_MS) {
      typing.delete(ipHash);
      continue;
    }
    if (ipHash !== excludeIpHash) return true;
  }
  return false;
}
