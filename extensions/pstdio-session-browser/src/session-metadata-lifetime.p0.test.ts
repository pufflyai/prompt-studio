import { expect, test } from "bun:test";

test.each([
  "pending",
  "ready",
  "reading",
] as const)("releasing a %s metadata observer owns its admission and closes through its signal", async (mode) => {
  const source = [
    `import { createSessionMetadataQuery } from ${JSON.stringify(`${import.meta.dir}/session-metadata-query.ts`)};`,
    `const mode = ${JSON.stringify(mode)};`,
    "const unhandled = [];",
    "process.on('unhandledRejection', error => unhandled.push(error.message));",
    "const admission = Promise.withResolvers();",
    "let aborted = 0, remoteCloses = 0, storageCloses = 0;",
    "let readFailure = null;",
    "const ctx = {",
    "  invocationId: 'invocation', projectId: 'project', extensionId: 'sessions',",
    "  signal: new AbortController().signal,",
    "  sessions: { observeMetadata: (_id, _changed, {signal}) => {",
    "    signal.addEventListener('abort', () => aborted++, {once:true});",
    "    return admission.promise;",
    "  } },",
    "  storage: { records: {id: value => value}, observe: () => ({close: () => storageCloses++}) },",
    "};",
    "const metadata = createSessionMetadataQuery(ctx, 'session', () => ({queue:0, run:0}));",
    "const release = metadata.observe(() => {});",
    "if (mode === 'reading') {",
    "  const read = metadata.query.read().catch(error => { readFailure = error.message; });",
    "  admission.reject(new Error('Retired admission'));",
    "  await read;",
    "}",
    "if (mode === 'ready') {",
    "  admission.resolve({close: async () => { remoteCloses++; throw new Error('Retired callback'); }});",
    "  await new Promise(resolve => setImmediate(resolve));",
    "}",
    "release();",
    "metadata.dispose();",
    "if (mode === 'pending') admission.reject(new Error('Retired admission'));",
    "await new Promise(resolve => setImmediate(resolve));",
    "await new Promise(resolve => setImmediate(resolve));",
    "console.log(JSON.stringify({unhandled, aborted, remoteCloses, storageCloses, readFailure}));",
  ].join("\n");
  const child = Bun.spawn([process.execPath, "--no-env-file", "-e", source], {
    cwd: `${import.meta.dir}/..`,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code).toBe(0);
  expect(stderr).toBe("");
  expect(JSON.parse(stdout)).toEqual({
    unhandled: [],
    aborted: 1,
    remoteCloses: 0,
    storageCloses: 1,
    readFailure: mode === "reading" ? "Retired admission" : null,
  });
});
