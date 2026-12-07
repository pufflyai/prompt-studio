# Temporary Prism initialization in Canvas bundles

Proposed: 2026-12-07

Status: Accepted.

## External limitation

Prism 1 language modules expect a global initialized by the core script. A split Canvas build can put language modules in a shared chunk without an import of the core. Loading that chunk first causes the preview to fail before it renders. The upgraded editor dependency graph exposes this ordering issue.

## Decision

Have Prism 1 language scripts use the core selected by the preview or initialize the default core when none has loaded. Keep their language dependencies and published package files in their original order. This applies only to Canvas builds that import Prism language scripts.

## Removal

Remove the build adapter when the supported Prism packages declare their core dependency in the language modules. Verify Markdown editor and retained workbench previews with the split Canvas build.
