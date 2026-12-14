# ADR 0011: Provider Discovery Safety Contract

- Status: Accepted
- Date: 2026-12-14

## Context

`fetchProviderModels` combines endpoint construction, guarded HTTP, bounded body reads, provider response parsing, cursor pagination, and model mapping. Its resource/security behavior must survive any future extraction from `model-fetch.ts`. Existing tests covered SSRF policy selection, cursor progression and repetition, and one response-release path, but did not lock the timeout, body-size, total-page, or all-path release bounds.

## Decision

Keep the current implementation in `src/model-fetch.ts` as the canonical discovery path. Contract tests must enforce the 30-second guarded-fetch timeout, 2 MiB successful-body limit, 100-page pagination limit, and release of every acquired guarded response on success and failure. Any future module extraction must preserve these behaviors without introducing a parallel fetch implementation.

## Consequences

- Safety limits remain visible and regression-tested before structural refactoring begins.
- This decision does not change network behavior or create a new abstraction.
- Provider-specific payload support remains in scope for a separate audit; this contract only fixes the transport/resource boundary.
