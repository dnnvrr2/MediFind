import * as Linking from 'expo-linking';

let latestUrl: string | null = null;
const listeners = new Set<(url: string) => void>();

function recordUrl(url: string | null | undefined) {
  if (!url) return;
  latestUrl = url;
  listeners.forEach(listener => listener(url));
}

if (typeof Linking.getInitialURL === 'function') {
  void Linking.getInitialURL().then(recordUrl).catch(() => undefined);
}
if (typeof Linking.addEventListener === 'function') {
  Linking.addEventListener('url', event => recordUrl(event?.url));
}

export function getLatestDeepLink(): string | null {
  return latestUrl;
}

export function clearLatestDeepLink() {
  latestUrl = null;
}

export function subscribeDeepLink(listener: (url: string) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function decodePart(value: string): string {
  try {
    return decodeURIComponent(value.replace(/\+/g, ' '));
  } catch {
    return value;
  }
}

function parsePairs(segment: string, out: Record<string, string>) {
  if (!segment) return;
  for (const part of segment.split('&')) {
    if (!part) continue;
    const eq = part.indexOf('=');
    const rawKey = eq >= 0 ? part.slice(0, eq) : part;
    const rawVal = eq >= 0 ? part.slice(eq + 1) : '';
    const key = decodePart(rawKey);
    if (key && !(key in out)) {
      out[key] = decodePart(rawVal);
    }
  }
}

/**
 * Pure-JS query + hash parameter parser for deep links (e.g.
 * `medifind://account/auth-callback#access_token=...&refresh_token=...`).
 * Avoids React Native's incomplete URL / URLSearchParams polyfill on Hermes.
 */
export function parseDeepLinkParams(rawUrl: string | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!rawUrl || typeof rawUrl !== 'string') return out;
  const hashIndex = rawUrl.indexOf('#');
  const beforeHash = hashIndex >= 0 ? rawUrl.slice(0, hashIndex) : rawUrl;
  const hashPart = hashIndex >= 0 ? rawUrl.slice(hashIndex + 1) : '';
  const queryIndex = beforeHash.indexOf('?');
  const queryPart = queryIndex >= 0 ? beforeHash.slice(queryIndex + 1) : '';
  // Parse hash first (Supabase implicit OAuth tokens arrive in the fragment), then query.
  parsePairs(hashPart, out);
  parsePairs(queryPart, out);
  return out;
}
