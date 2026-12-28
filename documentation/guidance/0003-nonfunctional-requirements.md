# Performance validation

Mandatory resource targets and their qualification conditions live in Resource limits and performance (RB14).

[Canonical requirement book](../requirement-book/book.json) · [Reading and editing the book](../requirement-book/README.md). This entry point contains no separate product policy.

Find the relevant records:

- RB 14.A.1 — 1. Scope
- RB 14.A.2 — 2. Size and installation
- RB 14.A.3 — 3. Performance
- RB 14.A.4 — 4. Verification

Use the [benchmark procedure](../guides/development/0016-writing-benchmarks.md) for measurements and the [CI stages guide](../guides/development/0015-ci-stages.md) for the schedule. Missing automated coverage remains a qualification gap, not a target waiver.

## 1. Use performance to choose the architecture

1. Before changing how much work a user action requires, name the action and measure the current design on representative data. Include first use and repeat use separately. For a new operation, use the simplest working design as the baseline.
2. Test the smallest working path through the proposed design before extending it across the product. Use the same data, starting state and finish line. Verify the result is correct. Count setup, writes, memory and storage where the design moves work or keeps extra state.
3. If the result gets worse, trace where work grows with the data. First simplify what the system reads, computes, copies and maintains. Measure again. Consider local optimizations only when the evidence shows the architecture no longer causes the bottleneck.
4. Record the comparison, trade-offs and remaining gaps with the design decision. Recheck the affected operation as the design expands. Follow the [benchmark procedure](../guides/development/0016-writing-benchmarks.md) for formal qualification.

For example, measure opening a populated board from a fresh database through the first usable page. If the first read builds indexes, include that work. If the design builds them during import instead, report import time and disk growth alongside the page timings.
