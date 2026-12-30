# pstdio-skill-browser

## 0.3.0

_2026-12-30_

### Minor Changes

- 8841156: Pages use less vertical space. The tabs of a page, its search, filters and buttons share one row.

### Patch Changes

- 487095f: Compose controls and panels with their views. Keep extension actions out of workbench chrome while retaining clicked-resource actions and keyboard access.
- 487095f: Compose native view layouts in each extension and use the shared React entry lifecycle for Planner settings, milestones and Needs attention. Existing commands, routes and saved views keep their identities.

## 0.2.3

_2026-12-16_

### Patch Changes

- cd23000: Support the Prompt Studio 0.7 extension API.

## 0.2.2

_2026-12-14_

### Patch Changes

- baa3f9d: Update the Skill Browser guide to describe installation from the extension catalog.

## 0.2.1

_2026-11-29_

### Patch Changes

- 958363f: Keep extensions available on the next host API while retaining compatibility with previously supported hosts.

## 0.2.0

_2026-11-21_

### Minor Changes

- aae2818: Offer a separate Skill Browser through Coding onboarding with automatic selection, extension groups, parameter-based Info, and native workbench header controls above Settings in the footer, and narrow the settings modal with properly spaced navigation groups.

### Patch Changes

- 78b8852: Show session and other tabless page titles in the breadcrumb only and display skill file paths in the file viewer.
- c0545f0: Return to the previous view when navigating back from Skills.
