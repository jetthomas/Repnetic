// Those to tell when something kept outside React changes: `listen` for useSyncExternalStore, and `tell`
export default function listeners() {
  const all = new Set();
  return {
    listen(changed) {
      all.add(changed);
      return () => all.delete(changed);
    },
    tell: () => all.forEach((changed) => changed()),
  };
}
