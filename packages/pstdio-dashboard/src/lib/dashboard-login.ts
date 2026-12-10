import { takeBrowserLoginCode, waitForBrowserLoginLink } from "./browser-session";

interface DashboardLogin {
  target: Pick<EventTarget, "addEventListener" | "removeEventListener"> & { location: Pick<Location, "hash"> };
  preparingDesktop: boolean;
  hasSession: boolean;
  claim: (login: ReturnType<typeof takeBrowserLoginCode>) => Promise<void>;
  mount: (awaitingLogin: boolean) => Promise<() => Promise<void>>;
  recover: (error: unknown, retry: () => Promise<void>) => Promise<void>;
  reload: () => void;
}

export const connectDashboardLogin = async (input: DashboardLogin) => {
  const initial = takeBrowserLoginCode(input.target.location.hash);
  // Subscribe before mounting: the native link can arrive while cached workbench setup yields.
  const pending = input.preparingDesktop && !initial.code ? waitForBrowserLoginLink(input.target) : undefined;
  let awaitingInitial = Boolean(pending);
  const receive = () => {
    if (!takeBrowserLoginCode(input.target.location.hash).code) return;
    if (awaitingInitial) awaitingInitial = false;
    else input.reload();
  };
  input.target.addEventListener("hashchange", receive);
  let dispose: Awaited<ReturnType<DashboardLogin["mount"]>> | undefined;
  try {
    if (pending && input.hasSession) dispose = await input.mount(true);
    const login = pending ? await pending : initial;
    if (login.code) {
      // Workbenches and transports capture their connection. Retire that owner before claiming
      // the replacement credential, retaining only the separate display cache namespace.
      if (dispose) {
        try {
          await dispose();
        } catch (error) {
          await input.recover(error, dispose);
        }
      }
      dispose = undefined;
      await input.claim(login);
    }
    dispose ??= await input.mount(false);
  } catch (error) {
    input.target.removeEventListener("hashchange", receive);
    throw error;
  }
  return async () => {
    input.target.removeEventListener("hashchange", receive);
    await dispose?.();
  };
};
