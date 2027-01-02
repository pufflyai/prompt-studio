# Temporary automatic joining for synced canvases

Proposed: 2027-01-02

Status: Proposed

UI Canvas needs to start a visible live view when a project syncs. Other boards retain manual joining. The reusable LiveBoard accepts an initial choice so a person can still leave.

## Limitations

The published UI dependency initializes every view as disconnected. Extensions install independently from the registry and UI previews require a merged revision. Until a preview includes this option, a Bun patch backports the initial choice to the exact pinned version. The checkout and standalone Canvas package share the patch. A version change requires checking the patch against the new package.

## Removal

Once a published UI package includes initialPresence and onPresenceChange, update Canvas to that version, remove the patch and both manifest entries, regenerate both locks and verify automatic participation and manual exit with the installed extension.
