const pending = new WeakMap<object, Map<string, Promise<unknown>>>();

/** Source files are shared across projects. Serialize preparation/registration, before taking project choice locks. */
export const withCatalogSourceInstallation = <T>(owner: object, id: string, install: () => Promise<T>) => {
  let sources = pending.get(owner);
  if (!sources) {
    sources = new Map();
    pending.set(owner, sources);
  }
  const previous = sources.get(id) ?? Promise.resolve();
  const work = previous.catch(() => {}).then(install);
  sources.set(id, work);
  void work
    .finally(() => {
      if (sources.get(id) === work) sources.delete(id);
    })
    .catch(() => {});
  return work;
};
