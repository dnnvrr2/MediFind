import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { setImmediate as nextTurn } from 'node:timers/promises';

const source = readFileSync(new URL('../src/api/client.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const REFRESH_KEY = 'medifind.supabase.refresh';

function loadClient(fetch) {
  const stored = new Map();
  const module = { exports: {} };
  vm.runInNewContext(compiled, {
    module,
    exports: module.exports,
    require: name => {
      if (name === 'react-native') return { Platform: { OS: 'web' } };
      if (name === 'expo-constants') return { default: {} };
      if (name === 'expo-secure-store') return {};
      if (name === 'expo-file-system/legacy') return {};
      throw new Error('Unexpected import: ' + name);
    },
    Headers,
    FormData,
    Response,
    URL,
    fetch,
    __DEV__: false,
    process: { env: { EXPO_PUBLIC_SUPABASE_URL: 'http://test-supabase', EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'test-anon-key' } },
    window: {
      location: { origin: 'http://localhost:8081' },
      sessionStorage: {
        setItem: (key, value) => stored.set(key, value),
        getItem: key => stored.get(key),
        removeItem: key => stored.delete(key),
      },
    },
  });
  return { ...module.exports, stored };
}
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };

test('public authentication never sends the previous account bearer', async () => {
  const client = loadClient(async (url, init) => {
    const headers = new Headers(init?.headers);
    assert.notEqual(headers.get('Authorization'), 'Bearer expired');
    if (String(url).includes('/auth/v1/recover')) return json({});
    return json({ customer: { id: 2 }, access: 'new', refresh: 'new-r' });
  });
  await client.setSession({ access: 'expired', refresh: 'old-r' });
  await client.api.login({ email: 'new@example.com', password: 'password123' });
  await client.api.register({ email: 'new@example.com', password: 'password123', first_name: 'New', last_name: 'Customer', phone: '09171234567' });
  await client.api.requestPasswordReset('new@example.com');
});

test('concurrent unauthorized requests share one rotating token renewal', async () => {
  const renewal = deferred(); let refreshes = 0;
  const client = loadClient(async (url, init) => {
    if (String(url).includes('/auth/v1/token?grant_type=refresh_token')) { refreshes++; return renewal.promise; }
    const headers = new Headers(init?.headers);
    if (headers.get('Authorization') === 'Bearer expired') return json({ detail: 'expired' }, 401);
    assert.equal(headers.get('Authorization'), 'Bearer renewed');
    return json({ id: 1 });
  });
  await client.setSession({ access: 'expired', refresh: 'r1' });
  const a = client.api.me(), b = client.api.listOrders();
  await nextTurn();
  assert.equal(refreshes, 1);
  renewal.resolve(json({ access_token: 'renewed', refresh_token: 'r2' }));
  await Promise.all([a, b]);
  assert.equal(client.stored.get(REFRESH_KEY), 'r2');
  assert.equal(client.hasSession(), true);
});

test('late private responses cannot commit after an account switch', async () => {
  const response = deferred();
  const client = loadClient(() => response.promise);
  await client.setSession({ access: 'a', refresh: 'ra' });
  const oldRequest = client.api.me();
  await client.setSession({ access: 'b', refresh: 'rb' });
  response.resolve(json({ id: 1 }));
  await assert.rejects(oldRequest, /account changed/);
  assert.equal(client.stored.get(REFRESH_KEY), 'rb');
});

test('a late renewal cannot overwrite or clear the next account session', async () => {
  const renewal = deferred();
  const client = loadClient(async url => String(url).includes('/auth/v1/token?grant_type=refresh_token') ? renewal.promise : json({ detail: 'expired' }, 401));
  await client.setSession({ access: 'a', refresh: 'ra' });
  const oldRequest = client.api.me(); await nextTurn();
  await client.setSession({ access: 'b', refresh: 'rb' });
  renewal.resolve(json({ access_token: 'stale-renewed', refresh_token: 'stale-refresh' }));
  await assert.rejects(oldRequest);
  assert.equal(client.stored.get(REFRESH_KEY), 'rb');
  assert.equal(client.hasSession(), true);
});

test('temporary renewal network failures retain the session for retry', async () => {
  const client = loadClient(async url => {
    if (String(url).includes('/auth/v1/token?grant_type=refresh_token')) throw new Error('offline');
    return json({ detail: 'expired' }, 401);
  });
  await client.setSession({ access: 'a', refresh: 'ra' });
  await assert.rejects(client.api.me(), /reconnect/);
  assert.equal(client.hasSession(), true);
  assert.equal(client.stored.get(REFRESH_KEY), 'ra');
});

test('a permanently rejected refresh clears tokens and notifies profile listeners once', async () => {
  const client = loadClient(async () => json({ detail: 'expired' }, 401));
  let cleared = 0; client.onSessionCleared(() => { cleared++; });
  await client.setSession({ access: 'a', refresh: 'ra' });
  await assert.rejects(client.api.me());
  assert.equal(cleared, 1);
  assert.equal(client.hasSession(), false);
  assert.equal(client.stored.has(REFRESH_KEY), false);
});
