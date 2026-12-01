# Temporary Windows Bun setup without the binary cache

Proposed: 2026-12-01

Status: Accepted temporary workaround for release validation repair.

## Intended design

The official Bun setup action installs the root manifest's pinned version. A cached
executable is usable only when restoration produces that executable at the expected
path. An unusable cache should fall back to downloading the pinned release.

## External limitation

In [dry run 46512763561](https://github.com/pufflyai/prompt-studio/actions/runs/46512763561/job/142192957828),
the Windows ARM toolchain job restored binary cache
`bun-xkUuKam78IJZnymCpIJthMZ/HBk=` successfully, but
`C:\Users\runneradmin\.bun\bin\bun.exe` was absent. No test ran.
[The previous dry run](https://github.com/pufflyai/prompt-studio/actions/runs/46350978229/job/141630136216)
used the same cache and successfully executed the same pinned Bun version. The
passing runner extracted from `C:/a`; the failing runner extracted from `D:/a`.
The original archive is no longer available, so that drive difference is evidence
of runner variation, not proof of the archive's contents.

The [setup action's current implementation](https://github.com/oven-sh/setup-bun/blob/0c5077e51419868618aeaa5fe8019c62421857d6/src/action.ts)
calls `getRevision` after a cache hit. Its executable lookup throws when the file
is missing, before the invalid-cache download fallback. Running that unchanged
function with the real Actions execution library and an absent executable
reproduces the lookup failure. The
[unchanged-candidate diagnostic](https://github.com/pufflyai/prompt-studio/actions/runs/46539612822)
passed setup, confirming that this is intermittent setup infrastructure rather
than a failed product test.

## Temporary decision

Disable only the Bun executable cache for Windows rows of the packaged-toolchain
workflow. Keep the official action, pinned version, native architecture, complete
test selection, assertions and finite allowances. The action downloads its normal
release directly; it does not retry the failed setup or any test.

## Limitations

Windows toolchain jobs download Bun on each fresh runner. Other platforms keep
their existing binary caches. This isolates the workaround to the workflow with
the observed failure and does not change benchmark runners or their allowances.

## Removal

Remove the Windows `no-cache` input after the adopted setup action tolerates a
restored cache without its expected executable and a native Windows ARM owning
toolchain run passes with cache restoration enabled, including a runner whose
workspace is on a different drive from its user home.
