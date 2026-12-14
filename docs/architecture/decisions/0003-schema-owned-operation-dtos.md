# ADR 0003: Schema-Owned Operation DTOs

- Status: Accepted
- Date: 2026-12-14

## Context

The preview plan schema already required `affectedSessions`; the apply output schema already required `protectedModels`, `sessionSelectionResets`, and `resetSessionKeys`. `createFeatureClient` derives the operation output type from the contract schema. However, the settings UI overlaid optional variants, accepted a former top-level `affectedSessions` shape, defaulted required arrays and counts, and declared a second `AffectedSession` type. History shows these fallbacks were added in the same commit that introduced the schema fields; the prior commit had no equivalent top-level response contract.

## Decision

`src/schemas.ts` remains the authority for operation DTOs. The UI consumes the required preview/apply response fields directly, imports `AffectedSession`, and keeps no optional compatibility overlays for this response. UI test fixtures use the same schema-derived type.

## Consequences

- A schema change produces compile-visible impact at the consumer instead of silently falling through to an empty value.
- There is one authoritative session-impact DTO.
- A future backward-compatibility path must be justified by an actual supported caller and added as an explicit, tested contract rather than an unverified fallback.
