# ADR 0015: Reference Rewrite Validation Ownership

- Status: Accepted
- Date: 2026-12-14

## Context

`operations.ts` computed a fresh replacement plan and also validated submitted reference rewrites: the protected source set, provider-scoped targets, destination survival, duplicate source handling, and rewrite-chain rejection. The latter rules describe valid model-reference transformations and overlap the domain behavior used to apply rewrites in `model-references.ts`.

## Decision

`src/model-references.ts` owns `validateReferenceRewrites` and the `NormalizedReferenceRewrite` type. `operations.ts` remains responsible for recomputing the plan and supplies its provider, protected models, final model IDs, and removed IDs to the validator. `model-replacement.ts` consumes the normalized domain type while continuing to own final-draft replacement, config mutation retries, and coordination of reference rewrites with Agent metadata synchronization.

The existing behavior is preserved: unknown protected sources are rejected; destinations must be non-empty, belong to the current provider, and survive the computed replacement; later duplicate sources are ignored after validating the source; chains between protected models are rejected; a self-target remains accepted as a no-op.

## Consequences

- Reference transformation validity has one domain owner alongside discovery, protection, rewrite application, and metadata migration.
- Operation orchestration remains responsible for obtaining fresh evidence and passing the relevant plan facts, not for interpreting rewrite semantics.
- Pure tests cover the validator while operation-level tests continue to prove rejection occurs before configuration mutation.
- No operation schema, host action response, or persisted configuration contract changes.
