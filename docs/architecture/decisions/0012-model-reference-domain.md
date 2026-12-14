# ADR 0012: Model Reference Domain Ownership

- Status: Accepted
- Date: 2026-12-14

## Context

`model-fetch.ts` combined provider transport and model normalization with a second domain: enumerating explicit model references, resolving aliases, protecting removals, rewriting references and migrating case-variant metadata. The reference operations are consumed by both the Agent tool and Control UI workflows, while their behavior must remain consistent across both paths.

## Decision

`src/model-references.ts` owns model-reference paths and behavior: the explicit-reference walker, alias and default-model resolution, usage collection, removal protection, reference rewriting, model-entry migration, and case-variant matching. `model-fetch.ts` may use the canonical `toModelRef` helper when synchronizing provider/model identifiers but does not define or re-export reference-domain operations.

All current consumers import the domain operations directly from `model-references.ts`. The module depends only on Agent config projections and schema-owned DTOs; it does not depend on provider transport, orchestration, or UI modules.

## Consequences

- Reference path coverage remains in `model-fetch.test.ts` as externally observable contract coverage while the implementation is owned by `model-references.ts`.
- The architecture boundary test keeps the reference-domain implementation out of `model-fetch.ts` and the generated module graph documents its dependencies.
- Future config paths are added to the one explicit-reference walker and verified against deletion protection and rewrite behavior.
