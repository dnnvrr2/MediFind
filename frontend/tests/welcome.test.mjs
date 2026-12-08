import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../src/state/welcome.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function loadWelcome({ os = 'web', throwOnStorage = false } = {}) {
  const bag = new Map();
  const module = { exports: {} };
  vm.runInNewContext(compiled, {
    module,
    exports: module.exports,
    require: name => {
      if (name === 'react-native') return { Platform: { OS: os } };
      if (name === 'expo-secure-store') {
        return {
          getItemAsync: async key => {
            if (throwOnStorage) throw new Error('unavailable');
            return bag.get(key) ?? null;
          },
          setItemAsync: async (key, value) => {
            if (throwOnStorage) throw new Error('unavailable');
            bag.set(key, value);
          },
        };
      }
      throw new Error('Unexpected import: ' + name);
    },
    window: {
      localStorage: {
        getItem: key => {
          if (throwOnStorage) throw new Error('blocked');
          return bag.get(key) ?? null;
        },
        setItem: (key, value) => {
          if (throwOnStorage) throw new Error('blocked');
          bag.set(key, value);
        },
      },
    },
  });
  return { ...module.exports, bag };
}

test('web welcome state persists in localStorage without calling SecureStore', async () => {
  const welcome = loadWelcome({ os: 'web' });
  assert.equal(await welcome.hasSeenWelcome(), false);
  await welcome.markWelcomeSeen();
  assert.equal(welcome.bag.get(welcome.WELCOME_KEY), 'yes');
  assert.equal(await welcome.hasSeenWelcome(), true);
});

test('native welcome state persists in SecureStore and falls back to memory on error', async () => {
  const native = loadWelcome({ os: 'android' });
  assert.equal(await native.hasSeenWelcome(), false);
  await native.markWelcomeSeen();
  assert.equal(native.bag.get(native.WELCOME_KEY), 'yes');

  const blocked = loadWelcome({ os: 'web', throwOnStorage: true });
  assert.equal(await blocked.hasSeenWelcome(), false);
  await blocked.markWelcomeSeen();
  assert.equal(await blocked.hasSeenWelcome(), true);
});
