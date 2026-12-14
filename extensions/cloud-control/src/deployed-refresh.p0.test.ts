import { expect, test } from "bun:test";
import { watchDeployedMachines } from "./deployed-refresh";

test("visible workspace lists pick up remote changes and stop when hidden or closed", () => {
  let reads = 0;
  let tick = () => {};
  let visibility = () => {};
  const host = {
    hidden: false,
    addEventListener: (_name: string, fn: () => void) => {
      visibility = fn;
    },
    removeEventListener: (_name: string, fn: () => void) => {
      expect(fn).toBe(visibility);
      visibility = () => {};
    },
    setInterval: (fn: () => void, delay: number) => {
      expect(delay).toBeGreaterThanOrEqual(5000);
      tick = fn;
      return 1;
    },
    clearInterval: (id: number) => {
      expect(id).toBe(1);
      tick = () => {};
    },
  };
  const dispose = watchDeployedMachines(() => reads++, host, host);
  tick();
  expect(reads).toBe(1);
  host.hidden = true;
  tick();
  visibility();
  expect(reads).toBe(1);
  host.hidden = false;
  visibility();
  expect(reads).toBe(2);
  dispose();
  tick();
  visibility();
  expect(reads).toBe(2);
});
