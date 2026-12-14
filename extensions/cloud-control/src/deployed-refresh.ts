// CLI launches and controller transitions can occur without a local extension event.
export function watchDeployedMachines(
  refresh: () => void,
  page: {
    hidden: boolean;
    addEventListener(name: "visibilitychange", listener: () => void): void;
    removeEventListener(name: "visibilitychange", listener: () => void): void;
  } = document,
  clock: { setInterval(fn: () => void, delay: number): number; clearInterval(timer: number): void } = window,
) {
  const check = () => {
    if (!page.hidden) refresh();
  };
  const timer = clock.setInterval(check, 5000);
  page.addEventListener("visibilitychange", check);
  return () => {
    clock.clearInterval(timer);
    page.removeEventListener("visibilitychange", check);
  };
}
