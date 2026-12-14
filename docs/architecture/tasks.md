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
- [ ] Re-check whether the read-only runtime `agents.list` projection remains required against the installed and minimum supported OpenClaw versions; authored writes are now restricted to `agents.entries`.
- [ ] Continue assessing remaining settings-view state/render/action coupling without introducing forwarding layers; localization data and translation now have an independent, tested owner.
- [ ] Assess whether model discovery parsing has provider-specific contracts that merit focused tests/modules; retain SSRF, response-size, timeout, pagination and release semantics. Transport limits and response release are now enforced by contract tests; payload-specific parsing review remains open.
- [ ] Inventory plugin manifest/package/build version repetition and generate only when a single authoritative source can be verified.

## Tooling and Operations

- [x] Include every Vitest source in strict TypeScript checking and align test doubles with current SDK contracts.
- [ ] Diagnose why `openclaw plugins validate` loaded a host requiring API 2026.12.9 despite `node_modules/openclaw` reporting 2026.10.10; align the validation host and lockfile without masking a real compatibility failure.
- [ ] Run `npm pack --dry-run`, package file-boundary review, CI workflow review, and npm/release contract review for the next release-sized change; make the build prerequisite and hashed Control UI asset presence an enforceable pre-pack invariant.
- [ ] Record module graph, cycle checks, test ownership and all future architecture invariants in CI as those boundaries are established.

## Decision Queue

- [x] Error localization redesign: the Gateway already forwards optional action codes and the public `FeatureTransport` exposes the response before the SDK client drops the code. A plugin-owned adapter preserves coded Model Fetch errors without host changes or a duplicate feature client.
