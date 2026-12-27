export const createSidecarLaunchArguments = (instanceId: string) => [
  "serve",
  "--foreground",
  "--owner",
  "desktop",
  "--instance-id",
  instanceId,
  "--host",
  "127.0.0.1",
  "--port",
  "0",
];

// Only the exact invocation produced by the desktop can skip yargs. Other
// commands, even serve with one additional option, keep the full CLI parser.
export const desktopServeOptions = (args: string[]) => {
  const instanceId = args[5];
  if (!instanceId || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(instanceId)) return;
  const launch = createSidecarLaunchArguments(instanceId);
  if (args.length !== launch.length || launch.some((value, index) => args[index] !== value)) return;
  return { foreground: true, owner: "desktop" as const, instanceId, host: "127.0.0.1", port: 0 };
};
