# ADR 0002: Canonical Agent Target Normalization

- Status: Accepted
- Date: 2026-12-14

## Context

`model-fetch.ts`, `operations.ts`, and `settings-view.ts` independently normalized target Agent IDs. The implementations all discarded non-string/blank values, trimmed IDs, removed duplicates while preserving the first occurrence, and returned an empty list for missing/empty input.

## Decision

`src/agent-targets.ts` owns that normalization. Config parsing, model/allowlist synchronization, operation orchestration and UI projections call `normalizeTargetAgentIds`; the UI remains free to sort its checkbox display independently. An AST architecture test requires all three consumer modules to import the function and prevents the old local normalizer names from returning.

## Consequences

- Empty target sets and ID ordering have one documented implementation.
- Malformed persisted values and typed UI payloads follow the same normalization path.
- The helper is independent from filtering policy because Agent scoping is a separate business concept.
