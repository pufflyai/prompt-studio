# pstdio-terminal

## 0.2.4

_2026-12-30_

### Patch Changes

- 487095f: Compose controls and panels with their views. Keep extension actions out of workbench chrome while retaining clicked-resource actions and keyboard access.
- 8841156: Build views from Prompt Studio's components.
- 487095f: Compose native view layouts in each extension and use the shared React entry lifecycle for Planner settings, milestones and Needs attention. Existing commands, routes and saved views keep their identities.

## 0.2.3

_2026-12-16_

### Patch Changes

- cd23000: Support the Prompt Studio 0.7 extension API.

## 0.2.2

_2026-12-13_

### Patch Changes

- e7cb127: Complete first-party extension translation catalogs, including Swedish.

## 0.2.1

_2026-11-29_

### Patch Changes

- 958363f: Keep extensions available on the next host API while retaining compatibility with previously supported hosts.

## 0.2.0

_2026-11-21_

### Minor Changes

- 92fa724: Deliver the default Terminal through an installed tool, preserving workspace selection, native PTY lifetime and legacy commands and placements.
