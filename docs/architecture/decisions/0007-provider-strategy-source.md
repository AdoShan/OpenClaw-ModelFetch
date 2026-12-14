# ADR 0007: Provider Strategy Source Precedence

- Status: Accepted
- Date: 2026-12-14

## Context

The saved filter and target Agent resolvers duplicated the same runtime-versus-factory source selection in `model-fetch.ts`. Both the tool and Control UI operations depended on those separate functions, so source precedence could drift by field or caller.

## Decision

`src/provider-strategy.ts` owns one resolver that returns both saved fields from one selected provider entry. A runtime `plugins.entries.model-fetch.config.providers` record takes precedence as a whole. Factory config is used only when the runtime provider map is absent or malformed; if a valid runtime provider map exists but omits a particular provider, that provider resolves to empty defaults and does not inherit factory values.

The tool re-resolves from the final mutation draft for target Agents, preserving its existing final-draft behavior. Operations use the same resolver for saved display, preview and write-time filter drift checks.

## Consequences

- Runtime/factory source precedence has one implementation and direct contract tests.
- Filter and target Agent settings cannot be assembled from different sources.
- The final draft remains authoritative for values used during a config write.
