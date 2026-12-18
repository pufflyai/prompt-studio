# Temporary native filesystem operations for managed folder publication

Proposed: 2026-11-05
Status: Proposed. Amended 2026-12-07: folder capture and restore were removed with the folder copy feature. The native no-replace rename remains only for publishing managed project folders ([ADR 0159](0159-temporary-managed-folder-publication.md)). Platform qualification is in progress.

## Decision

Publish a managed project folder by renaming a verified staging folder beside the destination with an atomic operation that refuses an existing destination. The rename runs relative to a held parent directory, after checking that parent's identity.

Keep native declarations in a small private core adapter: [publish-posix.ts](../../packages/pstdio-api/src/features/projects/publish-posix.ts) and [native-folder-platform.ts](../../packages/pstdio-api/src/features/projects/native-folder-platform.ts). These functions own and close their handles; no native pointer, descriptor or project path crosses the public SDK.

Folder capture and restore, with their directory-relative traversal, link inspection and Windows directory handles, were removed on 2026-12-07. Prompt Studio no longer copies or restores project folders.

## External limitation

The ideal interface is a supported Bun filesystem API for atomic publication without replacement. The current Node-compatible filesystem API does not expose that contract. A path check followed by an ordinary rename can replace an existing empty destination created in between.

TypeScript-only core code therefore uses the existing repository's Bun FFI mechanism for the missing operating-system calls. It does not add a compiler toolchain or shell-command fallback. [Bun documents FFI's experimental status](https://bun.com/docs/runtime/ffi), so platform and packaged qualification are required.

## Platform contracts

macOS uses `renameatx_np` with `RENAME_EXCL`. Linux uses `renameat2` with `RENAME_NOREPLACE`, which needs glibc 2.28 or later and a filesystem that supports the flag. Either refusal leaves publication incomplete. Musl Linux and Windows use the separate adapters in ADR 0159.

## Limitations

Unsupported native calls or filesystems block publication with an actionable error. There is no weaker fallback. Qualification must include actual macOS and Linux behavior, destination races and packaged binaries. A local pass does not complete those gates.

## Removal

Replace the adapter when supported Bun or Node APIs provide atomic no-replace publication on every supported platform. Run the same filesystem and packaged tests before removing the native calls. Do not replace them with separate checks and ordinary rename.
