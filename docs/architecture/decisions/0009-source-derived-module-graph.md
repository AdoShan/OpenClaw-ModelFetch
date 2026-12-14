# ADR 0009: Source-Derived Production Module Graph

- Status: Accepted
- Date: 2026-12-14

## Context

The handwritten dependency graph omitted real modules and import edges. Cycle and layer checks depended on the same source inventory but did not guarantee the documentation showed every module and edge.

## Decision

Derive local TypeScript import/export edges from each production source AST, normalize their order, and compare the complete rendering byte-for-byte with the module graph in `docs/architecture/README.md`. The same graph feeds cycle detection and the Control UI dependency-direction assertion.

## Consequences

- Adding/removing a production module or local dependency requires updating the architecture map in the same change.
- The graph stays auditable as ordinary Markdown and cannot silently become a partial hand-maintained sketch.
- The check covers static relative imports/exports; runtime-computed module loading is outside this repository's current production pattern.
