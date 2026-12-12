# Private project data and conversion

This unreleased host/SDK capability implements the storage and trust boundaries in RB 1.A.3, the public-interface rule in RB 1.A.4, and compatibility/storage rules RB 6.A.32 and RB 7.A.11. It requires the supporting PS-1497 owner-authority host and the matching PS-1507 SDK build. It does not qualify older installed hosts or enable Agents `USER.md`.

## Device-local extension storage

Feature-detect `ctx.storage.private?.version === 1`. Its `read(key)`, `write(key, text)` and `delete(key)` methods address the current extension, project and host device. Keys should be opaque identities. Each entry holds at most 1 MiB of text; encode structured private values within that text. Storage scopes do not create additional private namespaces.

The host requires a verified invocation and positive independently local project ownership for reads and writes. Caller metadata, a generic runtime bearer and an observed `account.projectSyncStatus()` are insufficient. Signed-out owner commands can use this storage through the authenticated native owner dashboard. Standalone runtimes without owner settlement do not expose private storage. A project that has begun conversion cannot accept another private write, even if it later stops syncing.

Private payloads live in protected device files beside the native account state, partitioned by device, project and extension. They never enter extension records, assets, synced project folders, pending document saves, operation receipts or project recovery points. Replacement keeps no private version history. Deletion removes the current file. The host tracks only file references in its private manifest, outside the project database.

Extensions must not copy private text, source paths, provenance or run context into ordinary project storage, command results, automation parameters, activity, logs or session prompts. This API cannot retroactively make already shared content private, or prevent an extension from deliberately exporting values it reads. Do not adopt it for a private workflow until that workflow's complete data path is qualified.

## Owner settlement before sharing

`ctx.account.projectPrivacy.status(projectId?)` lets an owner check the current project. Webviews read this status through `account.read`. A webview can request deletion for its own project through `account.manage` after the trusted dashboard confirms the choice with the owner. Status contains the conversion seal, whether an explicit owner decision remains required, and entry identities. These controls work without Cloud sign-in.

For an owner export use `client.account.projectPrivacy.export(projectId)` through the authenticated owner HTTP session, then save the returned text outside every project folder. Export is a finite, uncached HTTP response, deliberately absent from the extension command surface so its contents do not become a durable command result. Export seals writes before reading content and preserves the private files until the owner explicitly calls `client.account.projectPrivacy.delete(projectId)`. A lost export response can be requested again after restart. Deleting without exporting is also an explicit owner decision. Verify the export before deleting.

Deletion seals first, removes every private file including interrupted temporary writes, then clears the decision requirement. Interrupted deletion remains fenced and can be retried. Explicit owner deletion can settle a corrupt manifest; ordinary sync admission cannot repair unknown state. The seal remains after deletion and across restart, retry, stop-sync and re-enrollment.

Project deletion also waits for the owner to settle device-local private data. After settlement, the ordinary project deletion route can proceed.

Native personal enrollment, team-project reservation/enrollment, background Cloud activation and recovery admission all consult the same host boundary. Private writes and conversion serialize on the same per-device/project manifest. If a private write wins, enrollment waits for explicit owner settlement. If conversion wins, the later private write rejects. Disabled or uninstalled extensions cannot bypass this check. A second device has no access to the first device's private files; any private files already on that second device must be settled there before activation.

## Agents qualification remains pending

PS-1498 deliberately leaves `USER.md` disabled. This host capability alone does not qualify Agents private memory. Adoption must pin an exact supporting published SDK and host, verify a frozen production installation, and prove that private content and its references never reach shared current records, staged saves, receipts, run snapshots or recovery history. Actual two-device project synchronization and interruption/restart coverage are required for that adoption. Private cross-device sharing and account-wide memory remain outside this capability.

The source checks use isolated synthetic data: save/enrollment ordering, background activation with the extension absent, owner export/deletion while signed out, corrupted/interrupted state, permanent sealing, namespace isolation and two PGlite device databases exchanging encrypted record-stream updates through the maintained inert relay. The second database receives the public record without private text or provenance, including after repeated synchronization. This does not certify the deployed Cloud account/relay service or a published frozen host/SDK installation; those release gates still need the exact published candidate.

*Updated at: 2026-12-11*
