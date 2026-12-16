# Architecture Optimization Pool

Priorities are initial hypotheses from the baseline scan and must be revalidated before implementation.

## High Priority

- [x] Extract the model-reference domain from `model-fetch.ts` after ACE and direct call/reference inspection confirmed a coherent boundary: reference walking, alias resolution, protection, rewriting, migration, case variants and default-model resolution now live in `model-references.ts`.
- [x] Extract provider page parsing and row normalization into the dependency-free `model-catalog.ts`; retain HTTP, SSRF, response bounds, pagination orchestration and response release in `model-fetch.ts`.
- [x] Extract protected-model rewrite candidate projection, safe default selection, and UI-to-operation rewrite DTO conversion from `settings-view.ts` into `reference-review.ts`; retain DOM rendering and user selection state in the view.
- [x] Move server-side model-reference rewrite validation out of operation orchestration and into the canonical `model-references.ts` domain; retain fresh-plan computation in operations and final-draft mutation in `model-replacement.ts`.
- [x] Move the typed settings message catalogs and locale selection out of the large DOM view into `ui-messages.ts`; later replace legacy backend-message lookup with stable coded presentation.
- [x] Extract the shared authored-entry/legacy-list projection to `agent-config.ts` and migrate sync, operation, and session-cleanup callers.
- [x] Use schema-derived preview/apply DTOs in the UI; remove compatibility shadows/fallbacks after verifying required fields, contract typing, and history.
- [x] Replace Chinese-message parsing for backend error localization with stable action error codes, preserving the existing action response contract through a public FeatureTransport adapter.
- [x] Consolidate Agent target normalization after confirming identical filtering, trim, deduplication and order semantics across config, operations and UI.
- [x] Centralize saved filter and target-Agent source precedence and enforce runtime-map/factory fallback semantics with tests.
- [x] Establish the package release version as authoritative and enforce version equality with `openclaw.plugin.json`.

## Medium Priority

- [x] Add AST-enforced production module cycle checks and prevent Control UI modules from importing server writers/orchestration.
- [x] Derive the complete production import graph from source and enforce exact synchronization with the documented architecture map.
- [x] Contract-test `openclaw.plugin.json.configSchema` against the runtime TypeBox schema; OpenClaw requires the root manifest before plugin code loads and its builder does not generate this field.
- [ ] Re-check whether the read-only runtime `agents.list` projection remains required against the installed and minimum supported OpenClaw versions; ACE and call-site inspection confirm it remains used by Agent summaries, session cleanup, alias resolution and optional runtime Agent reference reads. No evidence yet establishes a supported-host contract that permits removing it.
- [x] Bind preview confirmation state to its Provider, plan, rewrite candidates and selections; prevent Provider switches or competing actions until confirm/cancel and release the state on dialog close. UI regressions prove the selection cannot drift and is restored after cancel.
- [ ] Continue assessing remaining settings-view state/render/action coupling without introducing forwarding layers; localization data and translation now have an independent, tested owner, and the pending confirmation is now a cohesive per-preview value.
- [x] Assess provider catalog parsing ownership and duplication: ACE and repository-wide inspection found one dependency-free parser for supported envelopes, Ollama naming, pagination cursor forms, metadata and pricing; existing focused parser and transport-safety tests cover those contracts. Add provider-specific mappings only with a real provider contract/fixture.
- [x] Inventory plugin manifest/package/build version repetition: `package.json` remains npm-version authority, its required manifest copy is contract-tested, API compatibility floor is separately declared, and generated hashed UI paths remain owned by OpenClaw build tooling. No additional generator is justified.

## Tooling and Operations

- [x] Include every Vitest source in strict TypeScript checking and align test doubles with current SDK contracts.
- [x] Diagnose the OpenClaw validator/API mismatch: npm resolves the lockfile-pinned local CLI (2026.10.10); the warning came from that CLI reading the developer's default `~/.openclaw` state, which contains plugins requiring API 2026.12.9/12.10. Isolated-state validation passed. Build and validate now use the local CLI through `scripts/run-openclaw.mjs` with temporary HOME/config/state and without compatibility-version or profile overrides.
- [x] Run npm pack/package-boundary, CI and release-contract review; `plugin:validate` is the single build-and-validation workflow gate, `prepublishOnly` uses it too, and package reports are checked for every manifest-declared Control UI asset.
- [ ] Record module graph, cycle checks, test ownership and all future architecture invariants in CI as those boundaries are established. Current module graph/cycle rules, package metadata checks, and UI ownership invariants have automated tests; continue adding rules when new boundaries are accepted.

## Decision Queue

- [x] Error localization redesign: the Gateway already forwards optional action codes and the public `FeatureTransport` exposes the response before the SDK client drops the code. A plugin-owned adapter preserves coded Model Fetch errors without host changes or a duplicate feature client.
