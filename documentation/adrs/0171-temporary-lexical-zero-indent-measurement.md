# Temporary Lexical zero-indent measurement patch

Proposed: 2026-11-29

Status: Accepted; implementation qualification is pending.

## Intended behavior

Opening a Markdown editor preserves text, indentation, theme classes and selection without forcing layout to compute a value that it will not use. Upstream Lexical should clear zero indentation directly and read the inherited indentation base only for nonzero indentation.

## External limitation

Lexical 0.40.0 reads `getComputedStyle(dom).getPropertyValue('--lexical-indent-base-value')` before checking whether indentation is zero. The zero branch clears `padding-inline-start` and discards that computed value. The current cold Notes profile reaches this read while reconciling the empty editor root. B9 still fails its unchanged strict 1000 ms limit; the profiling run itself failed its trace-size bound and is not acceptance evidence.

## Decision

Use the repository's existing Bun dependency-patch mechanism for exact `lexical@0.40.0`. Keep theme-class handling and zero-padding clearing unchanged. Move only the inherited-base lookup into the nonzero branch in both development and production CommonJS and ES module distributions.

PS-1408 owns this temporary patch. Validate zero and nonzero indentation, inherited custom bases, theme classes, Markdown typing, lossless source handling and collaboration through the owning runners before accepting it.

## Limitations

The patch changes dependency implementation files and must be checked against all four module formats. It adds no cache, runtime classes or application-specific editor branch. Workspace builds apply the patch before bundling the host; verify the compiled host contains the guard. This repository patch does not promise that an independently installed published UI package receives a patched transitive Lexical dependency. Do not bundle another Lexical runtime to extend its reach.

The patch addresses one measured unnecessary operation. It does not establish that B9 meets its budget. Preserve the original failures and require a first changed-input measurement after meaningful source qualification.

## Removal

Remove the patch and its registration when an upstream release implements equivalent zero-indent behavior, this repository adopts that release, and the same indentation, theme, typing, lossless and collaboration checks pass against it. Confirm the host bundle uses that release and the cold Notes workload retains its approved behavior and budget. Keep the patch pinned until those conditions are met.
