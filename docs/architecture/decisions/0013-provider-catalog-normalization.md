# ADR 0013: Provider Catalog Normalization Ownership

- Status: Accepted
- Date: 2026-12-14

## Context

`model-fetch.ts` combined guarded transport and pagination with provider response-envelope parsing and model-row normalization. The parser and mapper do not require network or plugin APIs, and their only production caller is the provider discovery operation. Model and Provider shapes were also declared in that mixed module and imported by replacement and operation workflows.

## Decision

`src/model-catalog.ts` owns `ModelDefinitionLike`, `ProviderLike`, response page extraction, pagination cursor extraction, default model construction, and provider row mapping for OpenAI-compatible and Ollama catalog payloads. It remains dependency-free. `src/model-fetch.ts` owns endpoint construction, authentication headers, SSRF-guarded requests, bounded response reads, pagination progression/limits, and response release.

Internal consumers import Model/Provider types from `model-catalog.ts`. `model-fetch.ts` retains a zero-logic re-export facade for its previously exported `ModelDefinitionLike`, `ProviderLike`, `createDefaultModel`, and `mapFetchedRows` symbols; the established `mapFetchedRows(providerId, provider, rows)` signature remains intact. The existing transport safety contract remains unchanged.

## Consequences

- Catalog payload behavior can be tested without network/runtime setup.
- Existing module-level consumers keep their exported names and call signature while implementation ownership has one home.
- Transport safety tests continue exercising the full fetch path and prove bounded reads, timeout, page limit, cursor-loop rejection, SSRF policy and response release.
- Additional provider-specific mappings belong in the catalog module only when supported by a real configured provider contract and focused fixtures.
