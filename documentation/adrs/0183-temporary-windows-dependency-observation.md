# Temporary Windows dependency observation

Proposed: 2026-12-19

Status: Proposed, pending native qualification.

## External limitation

A missing dependency should update diagnostics without replacing the accepted extension (RB 6.A.2). Native notifications should let package managers replace the entire dependency tree. In the [Windows trace](https://github.com/pufflyai/prompt-studio/actions/runs/50547431225/job/155968680893), the deleted package reported its own path 2,401 times while the parent reported only a change. Closing that watch restored removal detection, but [renaming the populated tree](https://github.com/pufflyai/prompt-studio/actions/runs/50548036218/job/155970631688) still failed with EPERM. A notification after removal cannot release a child handle before the rename.

## Temporary workaround

On Windows, compare the presence of declared dependencies every 500 ms while a live source has requirements. Use the same manifest lookup as source health, including ancestor packages. Leave no open directory watches inside the dependency tree. Include changes observed by catalog reads between samples. Recheck health through the existing debounce when presence changes. Stop observation on removal and disposal. Other systems retain shallow native watches.

This adds metadata lookups and up to one sampling interval of latency. A removal and restoration between samples can go unnoticed if availability ends unchanged.

## Removal

Restore event-driven Windows observation once it detects scoped package deletion without holding handles that prevent replacement. Require first-attempt Windows evidence from the [live source case](../../packages/pst-api/src/features/extensions/live-source-health.p1.test.ts), including removal during loading, hoisting, two tree replacements, subsequent manifest deletion, recovery and cleanup.
