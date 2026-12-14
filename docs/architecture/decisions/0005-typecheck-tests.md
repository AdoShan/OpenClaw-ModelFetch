# ADR 0005: Typecheck Test Sources

- Status: Accepted
- Date: 2026-12-14

## Context

CI ran Vitest, but strict TypeScript checks covered only the server entry and Control UI entry. Tests could drift from plugin SDK contracts while runtime assertions stayed green. A strict whole-test-source check found stale synchronous session-store mocks, outdated callback assumptions, a narrow config assertion, and a navigation mock without its argument type.

## Decision

Add a dedicated `tsconfig.test.json` extending the UI TypeScript settings and include it in `npm run typecheck`. Keep test doubles aligned with current SDK signatures. Where a test intentionally uses a partial public session entry, centralize that explicit fixture cast in a test-only helper rather than weakening production types.

## Consequences

- CI's existing typecheck step covers server, UI, and test sources.
- Vitest remains the behavioral test runner; typechecking adds an independent compile-time contract gate.
- SDK upgrades that change test-double contracts are visible before runtime assertions are evaluated.
