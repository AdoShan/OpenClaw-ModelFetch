# ADR 0014: Protected Reference Review Ownership

- Status: Accepted
- Date: 2026-12-14

## Context

`settings-view.ts` mixed DOM interaction with protected-model review decisions: building safe rewrite candidates, preferring surviving case variants, validating the default-model choice against the preview's final model set, and converting selected options into the operation DTO. Those rules were coupled to the mount closure, so their safety conditions could only be exercised indirectly through DOM tests.

## Decision

`src/reference-review.ts` owns candidate projection, default rewrite selection, and conversion of selections to `ReferenceRewrite[]`. It depends only on operation/domain DTOs in `src/schemas.ts`. `settings-view.ts` retains the interaction state, renders the options, stores user choices, and passes the preview plan and selections to this module.

Candidate projection includes only unique models in `selectedIds` or `protectedModels`, excluding removed IDs. Default selection prefers a surviving case-variant spelling, then the default model only if it is a candidate, and otherwise keeps the protected model. The operation contract and server-side validation remain unchanged.

## Consequences

- Rewrite safety rules can be tested as pure logic without mounting the view.
- DOM concerns remain in the settings view; no UI forwarding layer or host/config dependency was introduced.
- The architecture boundary test enforces ownership and the module's schema-only production dependency.
- Hostile or stale inputs continue to be validated by the operation layer; this extraction does not treat UI choices as a security boundary.
