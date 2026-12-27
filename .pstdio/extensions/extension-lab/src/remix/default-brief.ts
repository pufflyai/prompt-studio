export const defaultBrief = `# Zipline 4.2: fast and quiet

Zipline opens too slowly and talks too much. This release fixes both, and adds one thing people asked for in every interview: a digest they can read on Monday morning.

## What we promise

| Promise | Now | Goal | Before |
| --- | --- | --- | --- |
| Open on a slow PC | 1.8 s | 1.5 s | 3.4 s |
| Alerts per person | 4 a day | 2 a day | 9 a day |
| Keyboard ready | 94% | 100% | 71% |

The work behind them is a faster cold start (ZIP-131), batched alerts (ZIP-122) and screen reader announcements (ZIP-134).

## How it ships

\`\`\`mermaid
flowchart LR
  A[Beta] --> B[Candidate]
  B --> C{5% stay healthy?}
  C -->|No| B
  C -->|Yes| D[Everyone]
\`\`\`

Each step waits one day. If errors rise by more than half a percent, we stop and roll back:

\`\`\`sh
zipline rollout pause --release 4.2
zipline rollout revert --release 4.2 --keep-data
\`\`\`

## Not in this release

- Mobile notifications
- Daily digests
- Themes beyond light and dark

## Open questions

- [ ] Do we turn the digest on for new projects?
- [ ] Who answers beta feedback over the weekend?
- [x] Do old saved filters survive a downgrade? Yes, for one release.
`;
