import { expect, test } from "bun:test";
import { runInNewContext } from "node:vm";

// Execute exactly the script the GKE edge serves, without TypeScript transforms.
const script = await Bun.file(
  new URL("../../../infra/terraform/modules/gke/support-chart/config/resume.ts", import.meta.url),
).text();
const entry = "https://accounts.example.test/accounts/v1/preview/resume/";
const origin = "https://board.views.example.test";
const page = `${origin}/projects/test?resource=pst%3A%2F%2Fboard#shape`;
const callback = `${origin}/.pc/return`;

function tab() {
  const values = new Map<string, string>();
  return async (href: string, status = href === callback ? 204 : 401) => {
    let next: string | undefined;
    const location = Object.assign(new URL(href), {
      reload: () => {
        next = href;
      },
      replace: (target: string) => {
        next = target;
      },
    });
    await runInNewContext(script, {
      URL,
      location,
      document: { body: { dataset: { entry } } },
      sessionStorage: {
        getItem: (key: string) => values.get(key),
        setItem: (key: string, value: string) => values.set(key, value),
        removeItem: (key: string) => values.delete(key),
      },
      fetch: async (path: string) => ({ status: path === "/.pc/check" ? status : 404 }),
    });
    return next;
  };
}

test("a failed cookie check keeps the deep link and a deliberate reload can sign in again", async () => {
  const visit = tab();
  expect(await visit(page)).toBe(`${entry}board`);
  expect(await visit(callback, 503)).toBeUndefined();
  expect(await visit(callback)).toBe(page);
  expect(await visit(page)).toBe(`${entry}board`);
});

test("a session restored by another tab retries the page once without another sign-in", async () => {
  const visit = tab();
  expect(await visit(page, 204)).toBe(page);
  expect(await visit(page, 204)).toBeUndefined();
  expect(await visit(page, 401)).toBe(`${entry}board`);
});

test("a rejected automatic return cannot loop or prevent another page from recovering", async () => {
  const visit = tab();
  expect(await visit(page)).toBe(`${entry}board`);
  expect(await visit(callback)).toBe(page);
  expect(await visit(page, 204)).toBe(page);
  expect(await visit(page, 204)).toBeUndefined();
  expect(await visit(page)).toBe(`${entry}board`);
  expect(await visit(callback)).toBe(page);
  expect(await visit(`${origin}/.pc/report`)).toBe(`${entry}board`);
});
