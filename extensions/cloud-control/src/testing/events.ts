export { changed } from "../resources";

export const notifyRunChange = (deps: { changed?: () => unknown }) =>
  Promise.resolve()
    .then(() => deps.changed?.())
    .catch(() => {});
