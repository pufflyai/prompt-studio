import { convertSqliteHome } from "./preferences";
export const switchInput = (home: string) => ({
  home,
  startedAt: 129,
  release: "0.53.0",
  deviceId: "device",
  projects: [],
});
if (import.meta.main) {
  const [home, stop] = process.argv.slice(2);
  await convertSqliteHome(switchInput(home), (phase) => {
    if (phase === stop) process.kill(process.pid, "SIGKILL");
  });
}
