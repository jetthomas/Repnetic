// For node tests: just enough of the browser's localStorage. Returns the Map behind it, to clear
// between tests. (Not named *.test.js, so node --test doesn't run it as a test file)
export default function fakeStorage() {
  const store = new Map();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    },
  });
  return store;
}
