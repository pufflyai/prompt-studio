const scenario = await import(process.argv[2]!);
try {
  await scenario[process.argv[3]!]();
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  try {
    await (scenario.cleanupIsolated ?? scenario.cleanup)();
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  }
}

export {};
