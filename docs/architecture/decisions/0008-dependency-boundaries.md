# ADR 0008: Enforce Production Dependency Boundaries

- Status: Accepted
- Date: 2026-12-14

## Context

The module map was manually maintained and could miss new cycles or accidental Control UI imports of server-side runtime/configuration code. TypeScript accepts such imports even though they couple browser bundles to Node/runtime behavior.

## Decision

The architecture test parses every production TypeScript source file, derives local import/export edges, and rejects cycles. It separately prohibits the Control UI entry and settings view from importing the current server-only modules: tool orchestration, model/config/network operations, config replacement, operation orchestration, and session cleanup.

## Consequences

- New production modules and import edges are included automatically in cycle detection.
- The UI boundary remains a small explicit ownership list, reviewed whenever module ownership changes.
- Intentional future exceptions require a documented runtime contract and architecture decision rather than an ad-hoc cross-layer import.
