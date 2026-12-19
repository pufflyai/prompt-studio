// ADR 0178. A failed import otherwise repeats a multi-megabyte data URL in
// every stack frame. Keep the short-lived object URL inside the sandbox.
export async function importViewModule(url: string) {
  if (!url.startsWith("data:text/javascript;base64,")) return import(/* @vite-ignore */ url);
  const objectUrl = URL.createObjectURL(await (await fetch(url)).blob());
  try {
    return await import(/* @vite-ignore */ objectUrl);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
