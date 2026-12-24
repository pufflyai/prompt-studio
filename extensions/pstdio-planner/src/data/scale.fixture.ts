import { beforeEach, describe, test } from "bun:test";

// The host installs base models before commands run. Include that work and writing
// thousands of records (with their collaborative histories) in the fixture.
// Keep the default test deadline for the actual operation and all its assertions.
export const testAtScale = <T>(name: string, seed: () => Promise<T>, verify: (fixture: T) => Promise<void>) => {
  describe("Planner at scale", () => {
    let fixture: T;
    beforeEach(async () => {
      fixture = await seed();
    }, 30_000);
    test(name, () => verify(fixture));
  });
};
