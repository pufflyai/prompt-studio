# Keep connection preferences across startup

## 1. When to use

- Recovering a device-owned integration after startup, sleep or a lost worker.

## 2. Failure

- Channels treated a temporary offline project status as a disconnect request. The next check read the saved preference and left Slack off even after the account recovered.

## 3. Prevention

- Check the assigned device, workspace and worker before starting a replacement. Keep the saved preference independent of account connectivity.
- Read the default workspace directly. Listing every workspace also loads account history. Test the scheduler’s device checks as well as the recovery command.
- Test an unavailable folder that returns, an interrupted start, a second device and an explicit disconnect. Check both the saved setting and how many workers started.

## 4. Evidence

- [Host scheduler tests](../../packages/pstdio-api/src/features/extensions/extension-scheduler.p0.test.ts)
- [Slack recovery tests](../../extensions/pst-channels/src/recovery.p0.test.ts)
- [Supervisor thread tests](../../extensions/pst-agents/src/external-targets.p1.test.ts)
